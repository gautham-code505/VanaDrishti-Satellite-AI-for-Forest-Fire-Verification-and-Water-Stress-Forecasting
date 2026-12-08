"""Team hand-check sheets: blind visual checks of the water and fire labels, and their scoring.

make   Picks a stratified sample (seed 42), fetches Sentinel-2 thumbnails from Earth Engine and writes
       self-contained HTML sheets the three reviewers open in a browser:

         ml/outputs/hand_check/water_sheet.html   30 cell-years: did the water halve by late May?
         ml/outputs/hand_check/fire_sheet.html    50 alerts: is there a fresh burn scar at the alert?
         ml/outputs/hand_check/key.csv            what the pipeline said (NOT for reviewers)

       Sheets are blind: no labels, no model output, no coordinates, shuffled order. Each reviewer
       ticks one answer per item and clicks "Download answers", giving a CSV.

form   Same items as Google Forms: one labelled image per question and create_forms.gs, an Apps Script
       that builds both forms and their response Sheets in your Google account.

score  Reads the reviewers' CSVs (HTML-sheet downloads or Google Forms response sheets saved as CSV) and writes hand_check_results.json: Fleiss' kappa between
       reviewers, and how often the majority answer agrees with Sentinel-2, JRC, dNBR and the
       verifier's conformal label.

Water sample: cell-years with a usable JRC record, stratified by (Sentinel-2 says dry, JRC says dry)
so that disagreements are well represented; one year per cell. Fire sample: labelled alerts, half
dNBR-burnt and half not (negatives are rare, so they are over-sampled on purpose), spread across the
verifier's verified / uncertain / likely-false labels.

The output folder stays out of git (ml/outputs/* is ignored): thumbnails show water locations.

Usage (from ml/):
    python -m evaluation.hand_check make  [--dry-run] [--project ID]
    python -m evaluation.hand_check form
    python -m evaluation.hand_check score outputs/hand_check/answers/*.csv
"""
from __future__ import annotations

import argparse
import base64
import csv
import html
import json
import math
import os
import random
import re
import struct
import sys
import urllib.request
import zlib
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Iterable, Sequence

ML_DIR = Path(__file__).resolve().parents[1]
OUT = ML_DIR / "outputs"
SEED = 42
N_WATER, N_FIRE = 30, 50
WORKERS = 4

# Must match water_forecast/train.py
ISSUE_FIRST, N_PERIODS, PERIOD_DAYS, DRY_FRACTION = 3, 10, 16, 0.5
S2_DRY_DAYS = PERIOD_DAYS * (N_PERIODS - 0.5 - ISSUE_FIRST)  # dried by ~end of May, as in jrc_agreement
JRC_MIN_VALID = 0.8

S2_SR = "COPERNICUS/S2_SR_HARMONIZED"
CLOUD_SCORE_PLUS = "GOOGLE/CLOUD_SCORE_PLUS/V1/S2_HARMONIZED"
CLOUD_SCORE_MIN = 0.60
PRE_DAYS, POST_DAYS = 30, 20  # same windows as the dNBR label (fire_verifier/build_dataset.py)
THUMB_PX = 256
WATER_PAD_M, FIRE_HALF_M = 300, 1_000

WATER_ANSWERS = [("halved", "Water clearly shrank to less than half"),
                 ("not_halved", "Still more than half (or grew)"),
                 ("cant_tell", "Can't tell (cloud / no water in January)")]
FIRE_ANSWERS = [("burn", "Fresh burn scar at the circle"),
                ("no_burn", "No new burn scar"),
                ("cant_tell", "Can't tell (cloud / missing image)")]


# --- Labels ---------------------------------------------------------------------------------


def jrc_dry(months: dict[int, tuple[float, float]]) -> bool | None:
    """JRC monthly: dry if any of Mar-May has water < half of January (both >= 80% observed).
    None when January or all of Mar-May are unusable. Same rule as train.jrc_agreement."""
    if 1 not in months:
        return None
    ref, ref_valid = months[1]
    if ref_valid < JRC_MIN_VALID or ref <= 0:
        return None
    observed = False
    for m in (3, 4, 5):
        w, v = months.get(m, (0.0, 0.0))
        if v < JRC_MIN_VALID:
            continue
        observed = True
        if w < DRY_FRACTION * ref:
            return True
    return False if observed else None


def load_jrc(path: Path) -> dict[tuple[str, int], dict[int, tuple[float, float]]]:
    jrc: dict = defaultdict(dict)
    with path.open(encoding="utf-8") as fh:
        for r in csv.DictReader(fh):
            jrc[(r["cell_id"], int(r["year"]))][int(r["month"])] = (float(r["jrc_water_m2"]), float(r["jrc_valid_frac"]))
    return jrc


def water_candidates(oof_csv: Path, jrc_csv: Path) -> list[dict]:
    jrc = load_jrc(jrc_csv)
    out = []
    with oof_csv.open(encoding="utf-8") as fh:
        for r in csv.DictReader(fh):
            if int(r["issue_period"]) != ISSUE_FIRST:
                continue
            key = (r["cell_id"], int(r["year"]))
            j = jrc_dry(jrc.get(key, {}))
            if j is None:
                continue
            s2 = r["event"] in ("1", "True", "true") and float(r["days_true"]) <= S2_DRY_DAYS
            out.append({"cell_id": key[0], "reserve": r["reserve"], "year": key[1], "s2_dry": s2, "jrc_dry": j,
                        "model_days": float(r["model"])})
    return out


def stratified(items: Sequence[dict], key, n: int, rng: random.Random, unique=None) -> list[dict]:
    """Round-robin across strata (sorted for determinism) until n items, at most one per `unique`."""
    strata: dict = defaultdict(list)
    for it in items:
        strata[key(it)].append(it)
    for k in strata:
        rng.shuffle(strata[k])
    order = sorted(strata, key=str)
    picked, seen = [], set()
    while len(picked) < n and any(strata[k] for k in order):
        for k in order:
            while strata[k]:
                it = strata[k].pop()
                u = unique(it) if unique else id(it)
                if u in seen:
                    continue
                seen.add(u)
                picked.append(it)
                break
            if len(picked) >= n:
                break
    return picked


def sample_water(cands: Sequence[dict], n: int = N_WATER, seed: int = SEED) -> list[dict]:
    rng = random.Random(seed)
    return stratified(cands, lambda c: (c["s2_dry"], c["jrc_dry"]), n, rng, unique=lambda c: c["cell_id"])


def fire_candidates(dataset_csv: Path, alerts_json: Path, oof_csv: Path) -> list[dict]:
    conf = {}
    if alerts_json.exists():
        conf = {a["id"]: a for a in json.loads(alerts_json.read_text(encoding="utf-8"))}
    p_model = {}
    if oof_csv.exists():
        with oof_csv.open(encoding="utf-8") as fh:
            p_model = {r["id"]: float(r["p_model"]) for r in csv.DictReader(fh)}
    out = []
    with dataset_csv.open(encoding="utf-8") as fh:
        for r in csv.DictReader(fh):
            if r["label"] not in ("0", "1"):
                continue
            a = conf.get(r["id"], {})
            out.append({"id": r["id"], "reserve": r["reserve"], "date": r["date"], "lat": float(r["lat"]),
                        "lng": float(r["lng"]), "dnbr_label": int(r["label"]),
                        "conformal_label": a.get("label", ""), "p_fire": a.get("p_fire", ""),
                        "p_model_oof": p_model.get(r["id"], "")})
    return out


def sample_fire(cands: Sequence[dict], n: int = N_FIRE, seed: int = SEED) -> list[dict]:
    rng = random.Random(seed)
    half = n // 2
    pos = stratified([c for c in cands if c["dnbr_label"] == 1], lambda c: c["conformal_label"], n - half, rng)
    neg = stratified([c for c in cands if c["dnbr_label"] == 0], lambda c: c["conformal_label"], half, rng)
    return pos + neg


# --- Thumbnails -----------------------------------------------------------------------------


def _s2_rgb(ee, region, start, end):
    cs = ee.ImageCollection(CLOUD_SCORE_PLUS).filterBounds(region).filterDate(start, end)
    col = (ee.ImageCollection(S2_SR).filterBounds(region).filterDate(start, end).linkCollection(cs, ["cs_cdf"])
           .map(lambda img: img.select(["B2", "B3", "B4", "B8", "B11", "B12"])
                .updateMask(img.select("cs_cdf").gte(CLOUD_SCORE_MIN))))
    return col.median()


def _thumb(ee, img, bands, vmax, region, outline) -> str:
    vis = img.visualize(bands=bands, min=0, max=vmax, gamma=1.2)
    base = ee.Image.constant([25, 25, 25]).visualize(min=0, max=255)  # cloud / no data shows dark grey
    ring = ee.Image().byte().paint(outline, 1, 2).visualize(palette=["ffd400"])
    return ee.ImageCollection([base, vis, ring]).mosaic().getThumbURL(
        {"region": region, "dimensions": THUMB_PX, "format": "png"})


def water_thumb_urls(ee, item: dict, cell_geom: dict) -> dict[str, str]:
    cell = ee.Geometry(cell_geom)
    region = cell.buffer(WATER_PAD_M).bounds()
    y = item["year"]
    jan = _s2_rgb(ee, region, f"{y}-01-01", f"{y}-02-18")  # reference periods 0-2
    late = _s2_rgb(ee, region, f"{y}-04-15", f"{y}-06-01")  # by end of May, as the dry label (June is monsoon cloud)
    fc = ee.FeatureCollection([ee.Feature(cell)])
    return {"jan_true": _thumb(ee, jan, ["B4", "B3", "B2"], 1800, region, fc),
            "late_true": _thumb(ee, late, ["B4", "B3", "B2"], 1800, region, fc),
            "jan_false": _thumb(ee, jan, ["B11", "B8", "B4"], 4000, region, fc),
            "late_false": _thumb(ee, late, ["B11", "B8", "B4"], 4000, region, fc)}


def fire_thumb_urls(ee, item: dict) -> dict[str, str]:
    pt = ee.Geometry.Point([item["lng"], item["lat"]])
    region = pt.buffer(FIRE_HALF_M).bounds()
    d = ee.Date(item["date"])
    pre = _s2_rgb(ee, region, d.advance(-PRE_DAYS, "day"), d)
    post = _s2_rgb(ee, region, d.advance(1, "day"), d.advance(1 + POST_DAYS, "day"))
    fc = ee.FeatureCollection([ee.Feature(pt.buffer(200))])
    return {"pre_false": _thumb(ee, pre, ["B12", "B8", "B4"], 4000, region, fc),
            "post_false": _thumb(ee, post, ["B12", "B8", "B4"], 4000, region, fc),
            "post_true": _thumb(ee, post, ["B4", "B3", "B2"], 1800, region, fc)}


def _download(url: str, path: Path) -> None:
    with urllib.request.urlopen(url, timeout=120) as resp:
        path.write_bytes(resp.read())


def solid_png(rgb: tuple[int, int, int], px: int = 32) -> bytes:
    """Tiny valid PNG of one colour (dry-run thumbnails, no imaging library needed)."""
    raw = b"".join(b"\x00" + bytes(rgb) * px for _ in range(px))

    def chunk(tag: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", px, px, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b""))


def fetch_thumbs(jobs: Sequence[tuple[str, callable]], thumb_dir: Path, workers: int = WORKERS) -> dict[str, list[str]]:
    """jobs: (item_id, fn returning {name: url}). Cached on disk, so a rerun only fetches what is missing."""
    thumb_dir.mkdir(parents=True, exist_ok=True)
    failed: dict[str, list[str]] = {}

    def run(job):
        item_id, fn = job
        names = sorted(fn.names) if hasattr(fn, "names") else None
        if names and all((thumb_dir / f"{item_id}_{n}.png").exists() for n in names):
            return item_id, []
        errs = []
        try:
            for name, url in fn().items():
                p = thumb_dir / f"{item_id}_{name}.png"
                if not p.exists():
                    _download(url, p)
        except Exception as err:  # keep going; the sheet shows a grey "missing" tile
            errs.append(str(err).splitlines()[0][:200])
        return item_id, errs

    with ThreadPoolExecutor(max_workers=workers) as pool:
        for item_id, errs in pool.map(run, jobs):
            if errs:
                failed[item_id] = errs
    return failed


# --- Sheets ---------------------------------------------------------------------------------

_CSS = """
body{font-family:system-ui,Segoe UI,sans-serif;margin:0;background:#f6f6f4;color:#191919}
header{position:sticky;top:0;background:#fff;border-bottom:1px solid #ddd;padding:12px 24px;z-index:2;
 display:flex;gap:16px;align-items:center;flex-wrap:wrap}
header h1{font-size:18px;margin:0 16px 0 0}
main{max-width:1180px;margin:0 auto;padding:16px 24px 80px}
.help{background:#fff;border:1px solid #ddd;border-radius:8px;padding:12px 16px;margin-bottom:16px;line-height:1.5}
.card{background:#fff;border:1px solid #ddd;border-radius:8px;padding:12px 16px;margin:12px 0}
.card.done{border-left:6px solid #00b894}
.card h2{font-size:15px;margin:0 0 8px}
.imgs{display:flex;gap:10px;flex-wrap:wrap}
figure{margin:0}figure img{width:220px;height:220px;image-rendering:pixelated;border-radius:4px;background:#333}
figcaption{font-size:12px;color:#666;margin-top:2px}
.ans{display:flex;gap:16px;flex-wrap:wrap;margin-top:10px}
.ans label{cursor:pointer;padding:6px 10px;border:1px solid #ccc;border-radius:6px}
.ans input:checked+span{font-weight:600}
input[type=text]{padding:6px 8px;border:1px solid #bbb;border-radius:6px}
button{padding:8px 14px;border:0;border-radius:6px;background:#257de0;color:#fff;font-weight:600;cursor:pointer}
#progress{color:#666}
"""

_JS = """
const KEY = 'vd_hand_check_' + SHEET;
const saved = JSON.parse(localStorage.getItem(KEY) || '{}');
function persist(){ localStorage.setItem(KEY, JSON.stringify(saved)); update(); }
function update(){
  let n = 0;
  document.querySelectorAll('.card').forEach(c => {
    const done = saved.answers && saved.answers[c.dataset.id];
    c.classList.toggle('done', !!done); if (done) n++;
  });
  document.getElementById('progress').textContent = n + ' / ' + TOTAL + ' answered';
}
saved.answers = saved.answers || {}; saved.notes = saved.notes || {};
document.getElementById('reviewer').value = saved.reviewer || '';
document.getElementById('reviewer').addEventListener('input', e => { saved.reviewer = e.target.value.trim(); persist(); });
document.querySelectorAll('.ans input').forEach(i => {
  if (saved.answers[i.name] === i.value) i.checked = true;
  i.addEventListener('change', () => { saved.answers[i.name] = i.value; persist(); });
});
document.querySelectorAll('.note').forEach(i => {
  i.value = saved.notes[i.dataset.id] || '';
  i.addEventListener('input', () => { saved.notes[i.dataset.id] = i.value; persist(); });
});
document.getElementById('download').addEventListener('click', () => {
  if (!saved.reviewer) { alert('Type your name first.'); return; }
  const q = s => '"' + String(s).replace(/"/g, '""') + '"';
  const rows = [['sheet','item_id','reviewer','answer','note']];
  document.querySelectorAll('.card').forEach(c => {
    const id = c.dataset.id;
    rows.push([SHEET, id, saved.reviewer, saved.answers[id] || '', saved.notes[id] || '']);
  });
  const blob = new Blob([rows.map(r => r.map(q).join(',')).join('\\n')], {type: 'text/csv'});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = SHEET + '_answers_' + saved.reviewer.replace(/\\W+/g, '_') + '.csv';
  a.click();
});
update();
"""


def _img_tag(path: Path, caption: str) -> str:
    data = base64.b64encode(path.read_bytes()).decode() if path.exists() else base64.b64encode(solid_png((90, 90, 90))).decode()
    return (f'<figure><img alt="{html.escape(caption)}" src="data:image/png;base64,{data}">'
            f"<figcaption>{html.escape(caption)}</figcaption></figure>")


def render_sheet(sheet: str, title: str, help_html: str, items: Sequence[dict], panels: Sequence[tuple[str, str]],
                 answers: Sequence[tuple[str, str]], thumb_dir: Path) -> str:
    """items carry only 'item_id' and 'heading' - nothing that reveals a label or a location."""
    cards = []
    for it in items:
        iid = html.escape(it["item_id"])
        imgs = "".join(_img_tag(thumb_dir / f"{it['item_id']}_{name}.png", cap) for name, cap in panels)
        opts = "".join(f'<label><input type="radio" name="{iid}" value="{v}"> <span>{html.escape(t)}</span></label>'
                       for v, t in answers)
        cards.append(f'<section class="card" data-id="{iid}"><h2>{html.escape(it["heading"])}</h2>'
                     f'<div class="imgs">{imgs}</div><div class="ans">{opts}</div>'
                     f'<input class="note" data-id="{iid}" type="text" placeholder="Optional note" size="60"></section>')
    return f"""<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>{html.escape(title)}</title>
<meta name="viewport" content="width=device-width, initial-scale=1"><style>{_CSS}</style></head>
<body><header><h1>{html.escape(title)}</h1>
<label>Your name <input id="reviewer" type="text" size="16"></label>
<span id="progress"></span><button id="download" type="button">Download answers</button></header>
<main><div class="help">{help_html}</div>{''.join(cards)}</main>
<script>const SHEET = {json.dumps(sheet)}; const TOTAL = {len(items)};{_JS}</script></body></html>
"""


WATER_HELP = """<b>Task.</b> Each card is one 1 km cell (yellow box) in one year. Compare January with 15 April to
31 May. Did the open water inside the box shrink to <b>less than half</b> of its January area?
<br><b>True colour</b>: water looks dark blue/black. <b>False colour</b> (SWIR-NIR-red): water is very dark,
vegetation green, bare soil pink/brown. Dark grey means cloud or no image.
<br>Answer from the pictures only. Your answers are saved in this browser; click <b>Download answers</b> at the end
and send the CSV to Gautham. Do not share this file outside the team (it shows water locations)."""

FIRE_HELP = """<b>Task.</b> Each card is one satellite fire alert (yellow circle, 200 m radius) in a 2 km box.
Compare the image <b>before</b> the alert with the one <b>after</b> it. Is there a <b>new burn scar</b> at or touching
the circle?
<br><b>False colour</b> (SWIR2-NIR-red): healthy vegetation is green, fresh burn scars are dark red/maroon or
dark brown, bare soil is pink. Dark grey means cloud or no image. The true-colour "after" image is for context.
<br>Answer from the pictures only; click <b>Download answers</b> at the end and send the CSV to Gautham."""


def build(out_dir: Path, water_items: Sequence[dict], fire_items: Sequence[dict], seed: int = SEED) -> dict:
    """Write key.csv and both sheets. Items need 'item_id'; thumbnails are read from out_dir/thumbs."""
    thumbs = out_dir / "thumbs"
    rng = random.Random(seed)
    w = list(water_items)
    f = list(fire_items)
    rng.shuffle(w)
    rng.shuffle(f)
    key_fields = ["item_id", "sheet", "ref_id", "reserve", "when", "s2_dry", "jrc_dry", "model_days",
                  "dnbr_label", "conformal_label", "p_fire", "p_model_oof"]
    with (out_dir / "key.csv").open("w", newline="", encoding="utf-8") as fh:
        wr = csv.DictWriter(fh, fieldnames=key_fields)
        wr.writeheader()
        for it in w:
            wr.writerow({"item_id": it["item_id"], "sheet": "water", "ref_id": it["cell_id"], "reserve": it["reserve"],
                         "when": it["year"], "s2_dry": int(it["s2_dry"]), "jrc_dry": int(it["jrc_dry"]),
                         "model_days": round(it["model_days"], 1)})
        for it in f:
            wr.writerow({"item_id": it["item_id"], "sheet": "fire", "ref_id": it["id"], "reserve": it["reserve"],
                         "when": it["date"], "dnbr_label": it["dnbr_label"], "conformal_label": it["conformal_label"],
                         "p_fire": it["p_fire"], "p_model_oof": it["p_model_oof"]})
    (out_dir / "water_sheet.html").write_text(render_sheet(
        "water", "VanaDrishti hand check: water (30 cells)", WATER_HELP,
        [{"item_id": it["item_id"], "heading": f"Cell {i + 1} of {len(w)}  ·  {it['year']}"} for i, it in enumerate(w)],
        [("jan_true", "January, true colour"), ("late_true", "15 Apr-31 May, true colour"),
         ("jan_false", "January, false colour"), ("late_false", "15 Apr-31 May, false colour")],
        WATER_ANSWERS, thumbs), encoding="utf-8")
    (out_dir / "fire_sheet.html").write_text(render_sheet(
        "fire", "VanaDrishti hand check: fire alerts (50)", FIRE_HELP,
        [{"item_id": it["item_id"], "heading": f"Alert {i + 1} of {len(f)}"} for i, it in enumerate(f)],
        [("pre_false", f"Before ({PRE_DAYS} days), false colour"), ("post_false", f"After ({POST_DAYS} days), false colour"),
         ("post_true", "After, true colour")], FIRE_ANSWERS, thumbs), encoding="utf-8")
    return {"water": len(w), "fire": len(f)}


def make(out_dir: Path, dry_run: bool = False, project: str | None = None) -> dict:
    sfx = "_dryrun" if dry_run else ""
    out_dir.mkdir(parents=True, exist_ok=True)
    water = sample_water(water_candidates(OUT / f"water_oof_predictions{sfx}.csv", OUT / f"water_cells_jrc{sfx}.csv"))
    fire = sample_fire(fire_candidates(OUT / f"fire_dataset{sfx}.csv", OUT / f"alerts_verified{sfx}.json",
                                       OUT / f"fire_oof_predictions{sfx}.csv"))
    for i, it in enumerate(water):
        it["item_id"] = f"W{i + 1:02d}"
    for i, it in enumerate(fire):
        it["item_id"] = f"F{i + 1:02d}"
    thumbs = out_dir / "thumbs"
    failed: dict = {}
    if dry_run:
        thumbs.mkdir(parents=True, exist_ok=True)
        for it in water:
            for n in ("jan_true", "late_true", "jan_false", "late_false"):
                (thumbs / f"{it['item_id']}_{n}.png").write_bytes(solid_png((30, 90, 160)))
        for it in fire:
            for n in ("pre_false", "post_false", "post_true"):
                (thumbs / f"{it['item_id']}_{n}.png").write_bytes(solid_png((120, 40, 40)))
    else:
        from common.ee_init import init_ee

        ee = init_ee(project)
        grid = {f["properties"]["cell_id"]: f["geometry"]
                for f in json.loads((OUT / "water_cells_grid.geojson").read_text(encoding="utf-8"))["features"]}

        def job(fn, names):
            fn.names = names
            return fn

        jobs = [(it["item_id"], job(lambda it=it: water_thumb_urls(ee, it, grid[it["cell_id"]]),
                                    ["jan_true", "late_true", "jan_false", "late_false"])) for it in water]
        jobs += [(it["item_id"], job(lambda it=it: fire_thumb_urls(ee, it), ["pre_false", "post_false", "post_true"]))
                 for it in fire]
        failed = fetch_thumbs(jobs, thumbs)
    counts = build(out_dir, water, fire)
    strata_w = Counter((it["s2_dry"], it["jrc_dry"]) for it in water)
    strata_f = Counter((it["dnbr_label"], it["conformal_label"]) for it in fire)
    return {"counts": counts, "failed_thumbnails": failed,
            "water_strata": {f"s2_dry={a},jrc_dry={b}": n for (a, b), n in sorted(strata_w.items())},
            "fire_strata": {f"dnbr={a},{b or 'none'}": n for (a, b), n in sorted(strata_f.items(), key=str)}}


# --- Google Forms ---------------------------------------------------------------------------

FORM_FOLDER = "VanaDrishti hand check images"
FORM_ID_RE = re.compile(r"\[([WF]\d{2})\]")
WATER_PANELS = [("jan_true", "January, true colour"), ("late_true", "15 Apr-31 May, true colour"),
                ("jan_false", "January, false colour"), ("late_false", "15 Apr-31 May, false colour")]
FIRE_PANELS = [("pre_false", f"Before ({PRE_DAYS} days), false colour"),
               ("post_false", f"After ({POST_DAYS} days), false colour"), ("post_true", "After, true colour")]
WATER_HELP_TEXT = ("Each question shows one 1 km cell (yellow box) in one year. Compare January (left) with "
                   "15 April-31 May (right). Did the open water inside the box shrink to LESS THAN HALF of its "
                   "January area?\n\nTrue colour: water looks dark blue/black. False colour: water is very dark, "
                   "vegetation green, bare soil pink/brown. Dark grey = cloud or no image.\n\nAnswer from the "
                   "pictures only and do not discuss with the others until everyone has submitted. Do not share "
                   "this form outside the team: it shows water locations.")
FIRE_HELP_TEXT = ("Each question shows one satellite fire alert (yellow circle, 200 m radius) in a 2 km box. "
                  "Compare BEFORE the alert (left) with AFTER it (middle). Is there a NEW burn scar at or "
                  "touching the circle?\n\nFalse colour: healthy vegetation green, fresh burn scars dark "
                  "red/maroon or dark brown, bare soil pink. Dark grey = cloud or no image. The true-colour "
                  "picture (right) is for context.\n\nAnswer from the pictures only and do not discuss with the "
                  "others until everyone has submitted.")


def sheet_order(html_path: Path) -> list[str]:
    """Item ids in the order the HTML sheet shows them (the shuffled, blind order)."""
    return re.findall(r'class="card" data-id="([WF]\d{2})"', html_path.read_text(encoding="utf-8"))


def composite(item_id: str, panels: Sequence[tuple[str, str]], thumb_dir: Path, out_png: Path, cols: int) -> None:
    """One labelled image per question (Forms shows one picture per image item)."""
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.image as mpimg
    import matplotlib.pyplot as plt

    rows = math.ceil(len(panels) / cols)
    fig, axes = plt.subplots(rows, cols, figsize=(2.5 * cols, 2.75 * rows), squeeze=False)
    for ax, (name, caption) in zip(axes.flat, panels):
        p = thumb_dir / f"{item_id}_{name}.png"
        ax.imshow(mpimg.imread(p) if p.exists() else [[[0.35, 0.35, 0.35]]])
        ax.set_title(caption, fontsize=9)
        ax.axis("off")
    for ax in list(axes.flat)[len(panels):]:
        ax.axis("off")
    fig.tight_layout(pad=0.4)
    fig.savefig(out_png, dpi=110, bbox_inches="tight", pad_inches=0.08)
    plt.close(fig)


def form_spec(out_dir: Path) -> list[dict]:
    """Both forms in the sheets' blind order: titles, help text, choices, image file and question per item."""
    key = {}
    with (out_dir / "key.csv").open(encoding="utf-8") as fh:
        key = {r["item_id"]: r for r in csv.DictReader(fh)}
    specs = []
    for sheet, title, help_text, answers, noun, question in (
        ("water", "VanaDrishti hand check: water (30 cells)", WATER_HELP_TEXT, WATER_ANSWERS, "Cell",
         "did the water halve?"),
        ("fire", "VanaDrishti hand check: fire alerts (50)", FIRE_HELP_TEXT, FIRE_ANSWERS, "Alert",
         "is there a fresh burn scar?"),
    ):
        order = sheet_order(out_dir / f"{sheet}_sheet.html")
        items = []
        for i, iid in enumerate(order, 1):
            when = f"  ·  {key[iid]['when']}" if sheet == "water" and iid in key else ""
            items.append({"id": iid, "image": f"{iid}.png", "heading": f"{noun} {i} of {len(order)}{when}",
                          "question": f"{noun} {i} [{iid}]: {question}"})
        specs.append({"sheet": sheet, "title": title, "help": help_text, "choices": [t for _, t in answers],
                      "items": items})
    return specs


APPS_SCRIPT = """// VanaDrishti hand check: builds the two Google Forms and their response Sheets.
// 1. Upload the folder "__FOLDER__" (all the PNGs) to the top level of your Google Drive.
// 2. Open https://script.google.com, New project, paste this whole file, Save.
// 3. Choose createForms in the toolbar, click Run, allow access with your own Google account.
// 4. View > Logs (or Execution log) shows the links to send to the team.
const FOLDER_NAME = __FOLDER_JSON__;
const SPECS = __SPECS__;

function createForms() {
  const folders = DriveApp.getFoldersByName(FOLDER_NAME);
  if (!folders.hasNext()) throw new Error('Upload the folder "' + FOLDER_NAME + '" to My Drive first.');
  const folder = folders.next();
  const files = {};
  const it = folder.getFiles();
  while (it.hasNext()) { const f = it.next(); files[f.getName()] = f; }
  const lines = [];
  SPECS.forEach(spec => {
    const missing = spec.items.filter(q => !files[q.image]).map(q => q.image);
    if (missing.length) throw new Error('Missing images: ' + missing.join(', '));
    const form = FormApp.create(spec.title);
    form.setDescription(spec.help);
    form.setProgressBar(true);
    form.setAllowResponseEdits(true);
    form.setConfirmationMessage('Thank you! Your answers are saved.');
    form.addTextItem().setTitle('Your name').setRequired(true);
    spec.items.forEach((q, i) => {
      if (i > 0 && i % 10 === 0) form.addPageBreakItem().setTitle(spec.title + ' (continued)');
      form.addImageItem().setTitle(q.heading).setImage(files[q.image].getBlob()).setWidth(740);
      form.addMultipleChoiceItem().setTitle(q.question).setChoiceValues(spec.choices).setRequired(true);
    });
    const ss = SpreadsheetApp.create(spec.title + ' (responses)');
    form.setDestination(FormApp.DestinationType.SPREADSHEET, ss.getId());
    lines.push(spec.title + '\\n  send to team: ' + form.getPublishedUrl() +
               '\\n  edit form:    ' + form.getEditUrl() + '\\n  responses:    ' + ss.getUrl());
  });
  Logger.log(lines.join('\\n\\n'));
}
"""


def make_form(out_dir: Path) -> dict:
    """Composite images (one per question) and the Apps Script that builds the Google Forms."""
    specs = form_spec(out_dir)
    img_dir = out_dir / FORM_FOLDER
    img_dir.mkdir(parents=True, exist_ok=True)
    for spec in specs:
        panels, cols = (WATER_PANELS, 2) if spec["sheet"] == "water" else (FIRE_PANELS, 3)
        for q in spec["items"]:
            composite(q["id"], panels, out_dir / "thumbs", img_dir / q["image"], cols)
    script = (APPS_SCRIPT.replace("__FOLDER_JSON__", json.dumps(FORM_FOLDER)).replace("__FOLDER__", FORM_FOLDER)
              .replace("__SPECS__", json.dumps(specs, indent=1, ensure_ascii=False)))
    (out_dir / "create_forms.gs").write_text(script, encoding="utf-8")
    return {s["sheet"]: len(s["items"]) for s in specs}


def read_form_csv(path: Path) -> list[dict]:
    """A Google Forms response sheet downloaded as CSV -> long rows (item_id, reviewer, answer code)."""
    to_code = {t: v for v, t in WATER_ANSWERS + FIRE_ANSWERS}
    rows = []
    with Path(path).open(encoding="utf-8-sig") as fh:
        reader = csv.DictReader(fh)
        name_col = next((c for c in reader.fieldnames or [] if c.strip().lower() == "your name"), None)
        for r in reader:
            reviewer = (r.get(name_col) or "").strip() if name_col else ""
            for col, val in r.items():
                m = FORM_ID_RE.search(col or "")
                if m and val:
                    rows.append({"item_id": m.group(1), "reviewer": reviewer, "answer": to_code.get(val.strip(), "")})
    return rows


# --- Scoring --------------------------------------------------------------------------------


def read_answers(paths: Iterable[Path]) -> dict[str, dict[str, str]]:
    """item_id -> {reviewer: answer}. Reads both the HTML sheets' CSVs and Google Forms response CSVs.
    Blank answers dropped; a later row for the same reviewer wins."""
    out: dict = defaultdict(dict)
    for p in paths:
        with Path(p).open(encoding="utf-8-sig") as fh:
            header = next(csv.reader(fh), [])
        if any(FORM_ID_RE.search(h) for h in header):
            rows = read_form_csv(Path(p))
        else:
            with Path(p).open(encoding="utf-8-sig") as fh:
                rows = list(csv.DictReader(fh))
        for r in rows:
            if r.get("answer"):
                out[r["item_id"]][r["reviewer"].strip().lower()] = r["answer"]
    return out


def fleiss_kappa(ratings: Sequence[Sequence[str]], categories: Sequence[str]) -> float | None:
    """Fleiss' kappa for items that all have the same number (>= 2) of ratings."""
    if not ratings:
        return None
    n = len(ratings[0])
    if n < 2 or any(len(r) != n for r in ratings):
        raise ValueError("every item needs the same number (>= 2) of ratings")
    counts = [[r.count(c) for c in categories] for r in ratings]
    N = len(counts)
    p_j = [sum(row[j] for row in counts) / (N * n) for j in range(len(categories))]
    P_i = [(sum(x * x for x in row) - n) / (n * (n - 1)) for row in counts]
    P_bar, P_e = sum(P_i) / N, sum(p * p for p in p_j)
    return None if P_e == 1 else round((P_bar - P_e) / (1 - P_e), 4)


def majority(votes: Sequence[str]) -> str | None:
    """Most common definite answer; ties and all-'cant_tell' give None."""
    c = Counter(v for v in votes if v != "cant_tell")
    if not c:
        return None
    top = c.most_common(2)
    return None if len(top) == 2 and top[0][1] == top[1][1] else top[0][0]


def _agree(pairs: Sequence[tuple[bool, bool]]) -> dict:
    if not pairs:
        return {"n": 0, "agreement": None}
    return {"n": len(pairs), "agreement": round(sum(a == b for a, b in pairs) / len(pairs), 4)}


def score(answer_paths: Sequence[Path], key_csv: Path) -> dict:
    answers = read_answers(answer_paths)
    with key_csv.open(encoding="utf-8") as fh:
        key = {r["item_id"]: r for r in csv.DictReader(fh)}
    reviewers = sorted({rv for a in answers.values() for rv in a})
    res: dict = {"reviewers": reviewers}
    for sheet, cats in (("water", [v for v, _ in WATER_ANSWERS]), ("fire", [v for v, _ in FIRE_ANSWERS])):
        items = [i for i, k in key.items() if k["sheet"] == sheet]
        full = [i for i in items if len(answers.get(i, {})) == len(reviewers)]
        kappa = fleiss_kappa([list(answers[i].values()) for i in full], cats) if len(reviewers) >= 2 and full else None
        maj = {i: majority(list(answers.get(i, {}).values())) for i in items}
        decided = {i: m for i, m in maj.items() if m is not None}
        out = {"n_items": len(items), "n_rated_by_all": len(full), "fleiss_kappa": kappa,
               "n_majority_decided": len(decided),
               "cant_tell_share": round(sum(v == "cant_tell" for i in items for v in answers.get(i, {}).values())
                                        / max(1, sum(len(answers.get(i, {})) for i in items)), 4)}
        if sheet == "water":
            hand = {i: m == "halved" for i, m in decided.items()}
            out["sentinel2_vs_hand"] = _agree([(key[i]["s2_dry"] == "1", h) for i, h in hand.items()])
            out["jrc_vs_hand"] = _agree([(key[i]["jrc_dry"] == "1", h) for i, h in hand.items()])
        else:
            hand = {i: m == "burn" for i, m in decided.items()}
            out["dnbr_label_vs_hand"] = _agree([(key[i]["dnbr_label"] == "1", h) for i, h in hand.items()])
            sure = {i: h for i, h in hand.items() if key[i]["conformal_label"] in ("verified", "likely_false")}
            out["conformal_vs_hand"] = _agree([(key[i]["conformal_label"] == "verified", h) for i, h in sure.items()])
            out["hand_burn_share"] = round(sum(hand.values()) / len(hand), 4) if hand else None
        res[sheet] = out
    return res


def main(argv: Sequence[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    mk = sub.add_parser("make")
    mk.add_argument("--dry-run", action="store_true")
    mk.add_argument("--project", default=os.environ.get("EE_PROJECT"))
    sub.add_parser("form", help="images + Apps Script for Google Forms (after make)").add_argument("--dry-run", action="store_true")
    sc = sub.add_parser("score")
    sc.add_argument("answers", nargs="+", type=Path)
    sc.add_argument("--dry-run", action="store_true")
    a = ap.parse_args(argv)
    out_dir = OUT / ("hand_check_dryrun" if a.dry_run else "hand_check")
    if a.cmd == "make":
        info = make(out_dir, a.dry_run, a.project)
        print(json.dumps(info, indent=1))
        print(f"Wrote {out_dir / 'water_sheet.html'}, {out_dir / 'fire_sheet.html'}, {out_dir / 'key.csv'}",
              file=sys.stderr)
    elif a.cmd == "form":
        counts = make_form(out_dir)
        print(json.dumps(counts))
        print(f"Wrote {out_dir / FORM_FOLDER} and {out_dir / 'create_forms.gs'}", file=sys.stderr)
    else:
        res = score(a.answers, out_dir / "key.csv")
        (out_dir / "hand_check_results.json").write_text(json.dumps(res, indent=1), encoding="utf-8")
        print(json.dumps(res, indent=1))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
