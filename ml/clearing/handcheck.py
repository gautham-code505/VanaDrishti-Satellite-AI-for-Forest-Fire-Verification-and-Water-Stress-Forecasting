"""Hand-check sample for clearing alerts: 200 patches + before/after Sentinel-2 chips (CONTRACT.md, M7 hand check).

Sample: seeded, stratified by season (dry Dec-May / wet Jun-Nov) x size (< 2 ha / >= 2 ha), 50 per stratum (all of a
stratum if it has fewer). Chips: true colour, 256 px over 2.5 km, Cloud Score+ masked medians; a yellow ring (250 m)
marks the patch centre. before = the 3 months before the alert month; after = the latest 90 days with clear images.

Usage (run from ml/):
  python -m clearing.handcheck --dry-run          # sample only, no chips (items_dryrun.json)
  python -m clearing.handcheck --project <id>
"""

from __future__ import annotations

import argparse
import csv
import json
import os
import random
import sys
import time
import urllib.request
from datetime import date, timedelta
from pathlib import Path
from typing import Sequence

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from clearing.build_dataset import CS, DRY_RUN_CSV, OUT_CSV, S2

ML_DIR = Path(__file__).resolve().parents[1]
OUT_DIR = ML_DIR / "outputs" / "handcheck_clearing"
PER_STRATUM = 50
SEED = 42
CHIP_PX, HALF_M, RING_M, MAX_BYTES = 256, 1250, 250, 60_000
TODAY = date(2026, 12, 10)


def stratum(r: dict) -> str:
    m = int(r["date"][5:7])
    season = "dry" if m in (12, 1, 2, 3, 4, 5) else "wet"
    return f"{season}_{'large' if float(r['area_ha']) >= 2 else 'small'}"


def draw(rows: Sequence[dict], per: int = PER_STRATUM, seed: int = SEED) -> list[dict]:
    by: dict[str, list[dict]] = {}
    for r in rows:
        by.setdefault(stratum(r), []).append(r)
    rng = random.Random(seed)
    items = []
    for s in sorted(by):
        pool = sorted(by[s], key=lambda r: r["id"])
        pick = pool if len(pool) <= per else rng.sample(pool, per)
        w = round(len(pool) / len(rows), 4)
        for r in pick:
            d = date.fromisoformat(r["date"])
            items.append({"id": "HC_" + r["id"], "family": "CLEARING", "alertId": r["id"], "reserve": r["reserve"],
                          "alertDate": r["date"], "areaHa": float(r["area_ha"]), "lat": round(float(r["lat"]), 3),
                          "lng": round(float(r["lng"]), 3), "beforeDate": before_window(d)[0],
                          "afterDate": after_window(d)[1], "stratum": s, "stratumWeight": w})
    rng.shuffle(items)  # checkers see strata mixed
    return items


def before_window(d: date) -> tuple[str, str]:
    end = d.replace(day=1)
    return (end - timedelta(days=90)).isoformat(), end.isoformat()


def after_window(d: date) -> tuple[str, str]:
    start = max(d + timedelta(days=30), TODAY - timedelta(days=90))
    return start.isoformat(), TODAY.isoformat()


def chip(ee, lat: float, lng: float, start: str, end: str) -> bytes:
    pt = ee.Geometry.Point([lng, lat])
    region = pt.buffer(HALF_M).bounds()
    cs = ee.ImageCollection(CS).filterBounds(region).filterDate(start, end)
    img = (ee.ImageCollection(S2).filterBounds(region).filterDate(start, end).linkCollection(cs, ["cs_cdf"])
           .map(lambda i: i.updateMask(i.select("cs_cdf").gte(0.6))).median()
           .visualize(bands=["B4", "B3", "B2"], min=0, max=2500, gamma=1.3))
    ring = ee.Image().byte().paint(ee.FeatureCollection([ee.Feature(pt.buffer(RING_M))]), 1, 2)
    img = img.blend(ring.visualize(palette=["ffff00"]))
    url = img.getThumbURL({"region": region, "dimensions": CHIP_PX, "format": "jpg"})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(url, timeout=120) as resp:
                data = resp.read()
            if len(data) > MAX_BYTES:
                raise ValueError(f"chip {len(data)} bytes > {MAX_BYTES}")
            return data
        except Exception:
            if attempt == 3:
                raise
            time.sleep(5 * (attempt + 1))
    raise RuntimeError("unreachable")


def main(argv: Sequence[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--project", default=os.environ.get("EE_PROJECT"))
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args(argv)
    src = DRY_RUN_CSV if a.dry_run else OUT_CSV
    rows = list(csv.DictReader(src.open(encoding="utf-8")))
    items = draw(rows)
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    name = "items_dryrun.json" if a.dry_run else "items.json"
    (OUT_DIR / name).write_text(json.dumps(items, indent=1) + "\n", encoding="utf-8")
    counts: dict[str, int] = {}
    for it in items:
        counts[it["stratum"]] = counts.get(it["stratum"], 0) + 1
    print(f"{len(items)} items {counts}", file=sys.stderr)
    if a.dry_run:
        return 0
    from common.ee_init import init_ee

    ee = init_ee(a.project)
    chips = OUT_DIR / "chips"
    chips.mkdir(exist_ok=True)
    failed = 0
    for n, it in enumerate(items, 1):
        d = date.fromisoformat(it["alertDate"])
        for side, (s, e) in (("before", before_window(d)), ("after", after_window(d))):
            path = chips / f"{it['id']}_{side}.jpg"
            if path.exists():
                continue
            try:
                path.write_bytes(chip(ee, it["lat"], it["lng"], s, e))
            except Exception as err:
                failed += 1
                print(f"{it['id']} {side} FAILED: {str(err).splitlines()[0][:150]}", file=sys.stderr)
        if n % 25 == 0:
            print(f"{n}/{len(items)} items", file=sys.stderr)
    print(f"chips done, {failed} failed", file=sys.stderr)
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
