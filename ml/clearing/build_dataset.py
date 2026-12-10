"""Clearing alerts table: DIST-ALERT patches in the reserves, features at alert time, and the persistence label.

See ml/CONTRACT.md, "Clearing verifier (M7)". One Earth Engine request per reserve:
  patches    confirmed DIST-ALERT vegetation-loss pixels (status 3/6/7/8) since 26 Nov 2025, joined (8-connected)
             into patches; patches < 0.5 ha dropped
  monthly    Sentinel-2 NDVI / NBR / NDMI medians (Cloud Score+ masked) and Sentinel-1 VV medians, Oct 2025 – Nov 2026;
             each patch's features use only the months before its alert (pre) and the alert month + next (post)
  static     elevation, slope, ESA WorldCover shares, Hansen tree cover 2000, GLAD-L alert overlap,
             FIRMS (MODIS) fire pixels within 500 m per month
  label      NDVI 1 Oct – 30 Nov of the year before vs the year after (only when that check starts >= 8 months
             after the alert: a first try with 2-4 months labelled monsoon cloud and slow green-up as clearing)
Only per-patch numbers come back (centre rounded to 3 decimals ≈ 100 m).

Usage (run from ml/):
  python -m clearing.build_dataset --dry-run
  python -m clearing.build_dataset --project <id> --reserves Mudumalai
  python -m clearing.build_dataset --project <id>
"""

from __future__ import annotations

import argparse
import csv
import math
import os
import random
import sys
from datetime import date, timedelta
from pathlib import Path
from typing import Sequence

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from common.ee_init import init_ee
from common.reserves import RESERVES, reserve_geometry

ML_DIR = Path(__file__).resolve().parents[1]
OUT_CSV = ML_DIR / "outputs" / "clearing_dataset.csv"
DRY_RUN_CSV = ML_DIR / "outputs" / "clearing_dataset_dryrun.csv"

DIST = "projects/glad/HLSDIST/current/"
DIST_EPOCH = date(2020, 12, 31)  # VEG-DIST-DATE = days since this date
DIST_FIRST = 1791  # 26 Nov 2025: the live product's first day
CONFIRMED = (3, 6, 7, 8)
MIN_PIXELS = 6  # 6 x 900 m2 = 0.54 ha
S2 = "COPERNICUS/S2_SR_HARMONIZED"
CS = "GOOGLE/CLOUD_SCORE_PLUS/V1/S2_HARMONIZED"
S1 = "COPERNICUS/S1_GRD"
DEM = "COPERNICUS/DEM/GLO30"
WORLDCOVER = "ESA/WorldCover/v200"
HANSEN = "UMD/hansen/global_forest_change_2025_v1_13"
GLAD = "projects/glad/alert/UpdResult"
FIRMS = "FIRMS"
MONTHS = [(2025, m) for m in (10, 11, 12)] + [(2026, m) for m in range(1, 12)]
MIN_GAP_DAYS = 240  # the Oct-Nov check must start >= 8 months after the alert (one full wet season to regrow)
DROP_CLEARING, DROP_RECOVERED, MIN_NDVI_BEFORE = 0.15, 0.05, 0.5
INDICES = ("ndvi", "nbr", "ndmi")

FEATURES = [  # model inputs (all known within ~2 months of the alert)
    "area_ha", "compactness", "month", "elevation_m", "slope_deg", "tree_frac", "crop_frac", "built_frac",
    "grass_shrub_frac", "treecover2000", "glad_agrees",
    "pre_ndvi", "pre_nbr", "pre_ndmi", "post_ndvi", "post_nbr", "post_ndmi", "d_ndvi", "d_nbr", "d_ndmi",
    "pre_vv", "post_vv", "d_vv", "fire_pre", "fire_post",
]
FIELDS = ["id", "reserve", "lat", "lng", "date", "dist_conf", *FEATURES, "lbl_ndvi_before", "lbl_ndvi_after", "label"]


def mkey(y: int, m: int) -> str:
    return f"{y}{m:02d}"


def months_around(d: date) -> tuple[list[str], list[str]]:
    """Up to 3 months before the alert month, and the alert month + the next one."""
    idx = next((i for i, (y, m) in enumerate(MONTHS) if (y, m) == (d.year, d.month)), None)
    if idx is None:
        return [], []
    pre = [mkey(*MONTHS[j]) for j in range(max(0, idx - 3), idx)]
    post = [mkey(*MONTHS[j]) for j in range(idx, min(len(MONTHS), idx + 2))]
    return pre, post


def _mean(vals) -> float | None:
    v = [x for x in vals if x is not None]
    return sum(v) / len(v) if v else None


def season_years(d: date) -> tuple[int, int]:
    """The Oct-Nov season before the alert and the one after the next monsoon."""
    return (d.year, d.year + 1) if d.month >= 10 else (d.year - 1, d.year)


def label(d: date, before: float | None, after: float | None) -> int | None:
    if (date(season_years(d)[1], 10, 1) - d).days < MIN_GAP_DAYS or before is None or after is None or before < MIN_NDVI_BEFORE:
        return None
    drop = before - after
    if drop >= DROP_CLEARING:
        return 1
    if drop <= DROP_RECOVERED:
        return 0
    return None


def relabel(rows: list[dict]) -> list[dict]:
    """Re-apply the label rule to saved rows (the rule can change without re-sampling Earth Engine)."""
    for r in rows:
        lab = label(date.fromisoformat(r["date"]), _rnd(r.get("lbl_ndvi_before") or None, 4),
                    _rnd(r.get("lbl_ndvi_after") or None, 4))
        r["label"] = "" if lab is None else str(lab)
    return rows


def row_from_props(p: dict, reserve: str, pid: str) -> dict | None:
    days = p.get("dist_date")
    if days is None:
        return None
    d = DIST_EPOCH + timedelta(days=int(round(days)))
    pre, post = months_around(d)
    r = {"id": pid, "reserve": reserve, "lat": round(p["lat"], 3), "lng": round(p["lng"], 3), "date": d.isoformat(),
         "dist_conf": _rnd(p.get("dist_conf"), 1), "area_ha": round(p["count"] * 0.09, 2),
         "compactness": _rnd(p.get("compactness"), 3), "month": d.month,
         "elevation_m": _rnd(p.get("elevation"), 0), "slope_deg": _rnd(p.get("slope"), 1),
         "tree_frac": _rnd(p.get("wc10"), 3), "crop_frac": _rnd(p.get("wc40"), 3), "built_frac": _rnd(p.get("wc50"), 3),
         "grass_shrub_frac": _rnd((p.get("wc20") or 0) + (p.get("wc30") or 0), 3),
         "treecover2000": _rnd(p.get("treecover2000"), 1), "glad_agrees": int((p.get("glad") or 0) > 0)}
    for ix in INDICES:
        a = _mean(p.get(f"{ix}_{k}") for k in pre)
        b = _mean(p.get(f"{ix}_{k}") for k in post)
        r[f"pre_{ix}"], r[f"post_{ix}"] = _rnd(a, 4), _rnd(b, 4)
        r[f"d_{ix}"] = _rnd(None if a is None or b is None else b - a, 4)
    a = _mean(p.get(f"vv_{k}") for k in pre)
    b = _mean(p.get(f"vv_{k}") for k in post)
    r["pre_vv"], r["post_vv"], r["d_vv"] = _rnd(a, 2), _rnd(b, 2), _rnd(None if a is None or b is None else b - a, 2)
    r["fire_pre"] = int(sum(p.get(f"fire_{k}") or 0 for k in pre) > 0)
    r["fire_post"] = int(sum(p.get(f"fire_{k}") or 0 for k in post) > 0)
    yb, ya = season_years(d)
    before, after = p.get(f"lbl_ndvi_{yb}"), p.get(f"lbl_ndvi_{ya}")
    r["lbl_ndvi_before"], r["lbl_ndvi_after"] = _rnd(before, 4), _rnd(after, 4)
    lab = label(d, before, after)
    r["label"] = "" if lab is None else lab
    return r


def _rnd(v, n):
    if v is None:
        return None
    try:
        x = float(v)
    except (TypeError, ValueError):
        return None
    return None if math.isnan(x) else round(x, n)


def number_patches(rows: list[dict], code: str) -> None:
    """Stable ids: DIST_<date>_<CODE>_<nnnn>, numbered north to south, west to east within the reserve."""
    for i, r in enumerate(sorted(rows, key=lambda r: (-r["lat"], r["lng"], r["date"]))):
        r["id"] = f"DIST_{r['date']}_{code}_{i:04d}"


# --- Earth Engine ------------------------------------------------------------------------------


def _s2_month(ee, region, y: int, m: int):
    start = date(y, m, 1)
    end = date(y + (m == 12), m % 12 + 1, 1)
    cs = ee.ImageCollection(CS).filterBounds(region).filterDate(start.isoformat(), end.isoformat())
    col = (ee.ImageCollection(S2).filterBounds(region).filterDate(start.isoformat(), end.isoformat())
           .linkCollection(cs, ["cs_cdf"])
           .map(lambda i: ee.Image.cat(i.normalizedDifference(["B8", "B4"]).rename("ndvi"),
                                       i.normalizedDifference(["B8", "B12"]).rename("nbr"),
                                       i.normalizedDifference(["B8", "B11"]).rename("ndmi"))
                .updateMask(i.select("cs_cdf").gte(0.6))))
    k = mkey(y, m)
    return col.median().rename([f"ndvi_{k}", f"nbr_{k}", f"ndmi_{k}"])


def _season_ndvi(ee, region, year: int):
    cs = ee.ImageCollection(CS).filterBounds(region).filterDate(f"{year}-10-01", f"{year}-12-01")
    return (ee.ImageCollection(S2).filterBounds(region).filterDate(f"{year}-10-01", f"{year}-12-01")
            .linkCollection(cs, ["cs_cdf"])
            .map(lambda i: i.normalizedDifference(["B8", "B4"]).updateMask(i.select("cs_cdf").gte(0.6)))
            .median().rename(f"lbl_ndvi_{year}"))


def sample(reserve: str) -> list[dict]:
    import ee

    region, _ = reserve_geometry(RESERVES[reserve], None)
    st = ee.ImageCollection(DIST + "VEG-DIST-STATUS").mosaic()
    dt = ee.ImageCollection(DIST + "VEG-DIST-DATE").mosaic()
    conf = ee.ImageCollection(DIST + "VEG-DIST-CONF").mosaic()
    mask = st.remap(list(CONFIRMED), [1] * len(CONFIRMED), 0).And(dt.gte(DIST_FIRST)).selfMask().rename("m")
    vec = mask.reduceToVectors(geometry=region, scale=30, geometryType="polygon", eightConnected=True,
                               labelProperty="m", reducer=ee.Reducer.countEvery(), maxPixels=1e10, tileScale=4)
    patches = vec.filter(ee.Filter.gte("count", MIN_PIXELS)).map(lambda f: f.set({
        "compactness": ee.Number(4 * math.pi).multiply(f.geometry().area(1)).divide(
            f.geometry().perimeter(1).pow(2)),
        "lat": f.geometry().centroid(1).coordinates().get(1), "lng": f.geometry().centroid(1).coordinates().get(0)}))
    dem = ee.ImageCollection(DEM).filterBounds(region).select("DEM")
    dem = dem.mosaic().setDefaultProjection(dem.first().projection())
    wc = ee.ImageCollection(WORLDCOVER).first()
    # UpdResult images are dated snapshots (not tiles); older ones still carry the 2025 band
    gc = ee.ImageCollection(GLAD)
    g25 = gc.filter(ee.Filter.listContains("system:band_names", "conf25")).select("conf25").max().unmask(0)
    g26 = gc.filter(ee.Filter.listContains("system:band_names", "conf26")).select("conf26").max().unmask(0)
    fire_months, s2_months, vv_months = [], [], []
    for y, m in MONTHS:
        s, e = date(y, m, 1).isoformat(), date(y + (m == 12), m % 12 + 1, 1).isoformat()
        k = mkey(y, m)
        s2_months.append(_s2_month(ee, region, y, m))
        vv_months.append(ee.ImageCollection(S1).filterBounds(region).filterDate(s, e)
                         .filter(ee.Filter.eq("instrumentMode", "IW")).select("VV").median().rename(f"vv_{k}"))
        fire = ee.ImageCollection(FIRMS).filterDate(s, e).select("T21").max().gt(0).unmask(0)
        fire_months.append(fire.focalMax(500, "circle", "meters").rename(f"fire_{k}"))
    stack = ee.Image.cat([
        dt.rename("dist_date"), conf.rename("dist_conf"), dem.rename("elevation"),
        ee.Terrain.slope(dem).rename("slope"),
        *[wc.eq(c).rename(f"wc{c}") for c in (10, 20, 30, 40, 50)],
        ee.Image(HANSEN).select("treecover2000").rename("treecover2000"),
        g25.add(g26).gt(0).rename("glad"),
        *s2_months, *vv_months, *fire_months,
        _season_ndvi(ee, region, 2025), _season_ndvi(ee, region, 2026),
    ])
    out = stack.reduceRegions(collection=patches, reducer=ee.Reducer.mean(), scale=30, tileScale=4)
    feats = out.map(lambda f: ee.Feature(None, f.toDictionary())).getInfo()["features"]
    rows = [r for f in feats if (r := row_from_props(f["properties"], reserve, "")) is not None]
    number_patches(rows, RESERVES[reserve].code)
    return rows


def synthetic(reserve: str, n: int = 160, seed: int = 0) -> list[dict]:
    """Dry run: clearings keep low NDVI and lie near crops/edges; recoveries have fire or leaf-off."""
    rng = random.Random(f"{reserve}{seed}")
    lat0, lng0 = {"Mudumalai": (11.58, 76.55), "Sathyamangalam": (11.6, 77.2), "Anamalai": (10.4, 77.0),
                  "Bandipur": (11.7, 76.5), "Nagarhole": (12.05, 76.15)}[reserve]
    rows = []
    for i in range(n):
        clearing = rng.random() < 0.3
        d = DIST_EPOCH + timedelta(days=rng.randint(DIST_FIRST, 2160))
        pre = rng.uniform(0.55, 0.8)
        drop = rng.uniform(0.15, 0.4) if clearing else rng.uniform(-0.05, 0.12)
        p = {"dist_date": (d - DIST_EPOCH).days, "lat": lat0 + rng.uniform(-0.1, 0.1),
             "lng": lng0 + rng.uniform(-0.1, 0.1), "count": rng.randint(6, 80),
             "dist_conf": rng.uniform(50, 3000) * (1.3 if clearing else 1), "compactness": rng.uniform(0.2, 0.9),
             "elevation": rng.uniform(300, 1500), "slope": rng.uniform(0, 30),
             "wc10": rng.uniform(0.3, 1), "wc40": rng.uniform(0.1, 0.5) if clearing else rng.uniform(0, 0.1),
             "wc50": 0.0, "wc20": 0.1, "wc30": 0.1, "treecover2000": rng.uniform(20, 90), "glad": int(clearing and rng.random() < 0.6),
             "lbl_ndvi_2025": pre, "lbl_ndvi_2026": pre - drop}
        for y, m in MONTHS:
            k = mkey(y, m)
            after = (y, m) >= (d.year, d.month)
            v = pre - (drop + 0.1 if after and clearing else (0.15 if after else 0)) + rng.gauss(0, 0.03)
            p[f"ndvi_{k}"], p[f"nbr_{k}"], p[f"ndmi_{k}"] = v, v - 0.2, v - 0.4
            p[f"vv_{k}"] = -8 - (2 if after and clearing else 0) + rng.gauss(0, 0.5)
            p[f"fire_{k}"] = int(not clearing and after and rng.random() < 0.3)
        r = row_from_props(p, reserve, "")
        if r:
            rows.append(r)
    number_patches(rows, RESERVES[reserve].code)
    return rows


def main(argv: Sequence[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--project", default=os.environ.get("EE_PROJECT"))
    ap.add_argument("--reserves", nargs="+", choices=sorted(RESERVES), default=list(RESERVES))
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args(argv)
    path = DRY_RUN_CSV if a.dry_run else OUT_CSV
    done = set()
    if path.exists():
        done = {r["reserve"] for r in csv.DictReader(path.open(encoding="utf-8"))}
    if not a.dry_run:
        init_ee(a.project)
    failed = 0
    for reserve in a.reserves:
        if reserve in done:
            print(f"[{reserve}] already done", file=sys.stderr)
            continue
        try:
            rows = synthetic(reserve) if a.dry_run else sample(reserve)
        except Exception as err:
            print(f"[{reserve}] FAILED: {str(err).splitlines()[0][:200]}", file=sys.stderr)
            failed += 1
            continue
        new = not path.exists()
        with path.open("a", newline="", encoding="utf-8") as fh:
            w = csv.DictWriter(fh, fieldnames=FIELDS)
            if new:
                w.writeheader()
            for r in rows:
                w.writerow({k: "" if r.get(k) is None else r[k] for k in FIELDS})
        lab = [r for r in rows if r["label"] != ""]
        print(f"[{reserve}] {len(rows)} patches, {len(lab)} labelled ({sum(r['label'] == 1 for r in lab)} clearings)",
              file=sys.stderr)
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
