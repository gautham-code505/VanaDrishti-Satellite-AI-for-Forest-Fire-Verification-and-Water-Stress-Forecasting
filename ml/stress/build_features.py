"""Dry-season stress features per 1 km cell and 16-day period (ml/CONTRACT.md, "Dry-season stress (M6)").

Same cells (water_cells_grid.geojson) and periods (1 Jan - 10 Jun) as the water forecast. Per cell-period:
  ndmi        MODIS MOD09A1 (500 m, 8-day) mean NDMI = (NIR - SWIR1) / (NIR + SWIR1), cloud/shadow masked
  lst_c       MODIS MOD11A2 (1 km, 8-day) mean daytime land surface temperature, good-quality pixels only
  rain60_mm   CHIRPS daily rain over the 60 days ending with the period (rain shortfall builds up slowly)
  fires       FIRMS detections inside the cell in the period (from firms_alerts.csv, no Earth Engine)
Only numbers per cell id come back from Earth Engine; the only geometry anywhere is the 1 km cell.

Usage (run from ml/):
  python -m stress.build_features --dry-run                               # synthetic, no Earth Engine
  python -m stress.build_features --project <id> --reserves Mudumalai --years 2024
  python -m stress.build_features --project <id>                          # all reserves, 2019-2026
"""

from __future__ import annotations

import argparse
import csv
import math
import os
import random
import sys
from collections import defaultdict
from datetime import date, timedelta
from pathlib import Path
from typing import Sequence

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from common.ee_init import init_ee
from common.reserves import RESERVES
from fire_verifier.load_firms import DRY_RUN_CSV as FIRMS_DRYRUN
from fire_verifier.load_firms import OUT_CSV as FIRMS
from water_forecast import build_cells as bc

OUTPUTS = bc.OUTPUTS
YEARS = tuple(range(2019, 2027))
RAIN_WINDOW_DAYS = 60
MOD09 = "MODIS/061/MOD09A1"
MOD11 = "MODIS/061/MOD11A2"
CHIRPS = "UCSB-CHG/CHIRPS/DAILY"
FIELDS = ["cell_id", "reserve", "year", "period", "period_start", "ndmi", "lst_c", "rain60_mm", "fires"]


def paths(dry_run: bool) -> dict[str, Path]:
    sfx = "_dryrun" if dry_run else ""
    return {"grid": OUTPUTS / f"water_cells_grid{sfx}.geojson", "features": OUTPUTS / f"stress_cells_periods{sfx}.csv",
            "firms": FIRMS_DRYRUN if dry_run else FIRMS}


# --- Fires per cell (pure, tested) ------------------------------------------------------------


def _in_ring(lng: float, lat: float, ring) -> bool:
    inside = False
    for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
        if (y1 > lat) != (y2 > lat) and lng < x1 + (lat - y1) * (x2 - x1) / (y2 - y1):
            inside = not inside
    return inside


class CellIndex:
    """Find the 1 km cell containing a point (grid bucket on 0.01 degrees, then point-in-polygon)."""

    STEP = 0.01

    def __init__(self, cells: Sequence[dict]):
        self.buckets: dict[tuple[int, int], list] = defaultdict(list)
        for c in cells:
            ring = c["geometry"]["coordinates"][0]
            xs, ys = [p[0] for p in ring], [p[1] for p in ring]
            for i in range(math.floor(min(xs) / self.STEP), math.floor(max(xs) / self.STEP) + 1):
                for j in range(math.floor(min(ys) / self.STEP), math.floor(max(ys) / self.STEP) + 1):
                    self.buckets[(i, j)].append((c["properties"]["cell_id"], ring))

    def find(self, lat: float, lng: float) -> str | None:
        for cid, ring in self.buckets.get((math.floor(lng / self.STEP), math.floor(lat / self.STEP)), ()):
            if _in_ring(lng, lat, ring):
                return cid
        return None


def fire_counts(alerts: Sequence[dict], cells: Sequence[dict]) -> dict[tuple[str, int, int], int]:
    """{(cell_id, year, period): detections}."""
    idx = CellIndex(cells)
    starts = {y: bc.periods(y) for y in YEARS}
    out: dict[tuple[str, int, int], int] = defaultdict(int)
    for a in alerts:
        d = date.fromisoformat(a["date"])
        for i, s, e in starts.get(d.year, ()):
            if s <= d < e:
                cid = idx.find(float(a["lat"]), float(a["lng"]))
                if cid:
                    out[(cid, d.year, i)] += 1
                break
    return out


# --- Earth Engine ------------------------------------------------------------------------------


def _ndmi(img):
    qa = img.select("StateQA")
    clear = qa.bitwiseAnd(3).eq(0).And(qa.bitwiseAnd(1 << 2).eq(0))  # cloud state clear, no cloud shadow
    return img.normalizedDifference(["sur_refl_b02", "sur_refl_b06"]).rename("ndmi").updateMask(clear)


def _lst(img):
    good = img.select("QC_Day").bitwiseAnd(3).eq(0)
    return img.select("LST_Day_1km").multiply(0.02).subtract(273.15).rename("lst").updateMask(good)


def sample(reserve: str, year: int, cells: list[dict]) -> list[dict]:
    """All periods of one reserve-year in one request."""
    import ee

    fc = bc._cells_fc(cells)
    bands = []
    for i, s, e in bc.periods(year):
        ss, es = s.isoformat(), e.isoformat()
        bands += [
            ee.ImageCollection(MOD09).filterDate(ss, es).map(_ndmi).mean().rename(f"ndmi_{i}"),
            ee.ImageCollection(MOD11).filterDate(ss, es).map(_lst).mean().rename(f"lst_{i}"),
            ee.ImageCollection(CHIRPS).filterDate((e - timedelta(days=RAIN_WINDOW_DAYS)).isoformat(), es)
            .select("precipitation").sum().rename(f"rain_{i}"),
        ]
    stats = ee.Image.cat(bands).reduceRegions(collection=fc, reducer=ee.Reducer.mean(), scale=500, crs=bc.UTM)
    feats = stats.map(lambda f: ee.Feature(None, f.toDictionary())).getInfo()["features"]
    return [r for f in feats for r in rows_from_props(f["properties"], reserve, year)]


def rows_from_props(p: dict, reserve: str, year: int) -> list[dict]:
    rows = []
    for i, s, _ in bc.periods(year):
        rows.append({"cell_id": p["cell_id"], "reserve": reserve, "year": year, "period": i,
                     "period_start": s.isoformat(), "ndmi": _r(p.get(f"ndmi_{i}"), 4), "lst_c": _r(p.get(f"lst_{i}"), 2),
                     "rain60_mm": _r(p.get(f"rain_{i}"), 1)})
    return rows


def _r(v, n):
    return None if v is None else round(float(v), n)


def synthetic(cells: list[dict], year: int) -> list[dict]:
    """Dry run: a dry season that worsens through the periods, with some drought years."""
    rows = []
    drought = random.Random(year).random() < 0.3
    for c in cells:
        rng = random.Random(f"{c['properties']['cell_id']}{year}")
        base = rng.uniform(0.05, 0.35)
        for i, s, _ in bc.periods(year):
            dry = i / 10 + (0.15 if drought else 0)
            rows.append({"cell_id": c["properties"]["cell_id"], "reserve": c["properties"]["reserve"], "year": year,
                         "period": i, "period_start": s.isoformat(),
                         "ndmi": round(base - 0.25 * dry + rng.gauss(0, 0.03), 4),
                         "lst_c": round(30 + 8 * dry + rng.gauss(0, 1), 2),
                         "rain60_mm": round(max(0.0, 120 * (1 - dry) - (40 if drought else 0) + rng.gauss(0, 15)), 1)})
    return rows


# --- Main --------------------------------------------------------------------------------------


def main(argv: Sequence[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--project", default=os.environ.get("EE_PROJECT"))
    ap.add_argument("--reserves", nargs="+", choices=sorted(RESERVES), default=list(RESERVES))
    ap.add_argument("--years", nargs="+", type=int, default=list(YEARS))
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args(argv)
    p = paths(a.dry_run)
    grid = bc.read_grid(p["grid"])
    if not grid:
        raise SystemExit(f"Missing {p['grid']}: run python -m water_forecast.build_cells --step grid first.")
    if not a.dry_run:
        init_ee(a.project)
    by_res = defaultdict(list)
    for c in grid:
        by_res[c["properties"]["reserve"]].append(c)
    alerts = list(csv.DictReader(p["firms"].open(encoding="utf-8"))) if p["firms"].exists() else []
    if not alerts:
        print(f"No {p['firms'].name}: fire counts will be empty", file=sys.stderr)
    fires = fire_counts(alerts, grid)
    done = bc.done_keys(p["features"], ["reserve", "year"])
    failed = 0
    for reserve in a.reserves:
        for year in a.years:
            if (reserve, year) in done or not by_res.get(reserve):
                continue
            try:
                rows = synthetic(by_res[reserve], year) if a.dry_run else sample(reserve, year, by_res[reserve])
            except Exception as err:  # keep going; a re-run retries only what is missing
                print(f"[{reserve} {year}] FAILED: {str(err).splitlines()[0][:200]}", file=sys.stderr)
                failed += 1
                continue
            for r in rows:
                r["fires"] = fires.get((r["cell_id"], year, r["period"]), 0)
            bc.append_rows(rows, p["features"], FIELDS)
            print(f"[{reserve} {year}] {len(rows)} rows", file=sys.stderr)
    if a.dry_run:
        print("Dry run only: synthetic data, not for the paper.", file=sys.stderr)
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
