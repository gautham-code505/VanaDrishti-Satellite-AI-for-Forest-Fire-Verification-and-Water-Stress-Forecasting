"""Build the water-forecast tables on a 1 km grid: water area per cell per 16-day period.

Three steps (run in order; each is resumable and skips work already saved):

  grid     1 km cells (UTM 43N) covering each reserve -> ml/outputs/water_cells_grid.geojson
           with cell_id, reserve, area inside the reserve, water footprint and n_sources
           (number of water bodies >= 0.1 ha on slope < 15 deg touching the cell).
  periods  for every cell, year 2019–2025 and 16-day period from 1 Jan to 10 Jun
           -> ml/outputs/water_cells_periods.csv:
           water_m2   open water, Sentinel-2 MNDWI > 0 where cloud-free, Sentinel-1 VV < -16 dB
                      filling cloudy pixels; only bodies >= 0.1 ha on slope < 15 deg
           valid_frac share of the cell (inside the reserve) that was observed by S2 or S1
           s1_frac    share of the observed area that needed the Sentinel-1 fallback
           rain_mm, pet_mm, t2m_c   ERA5-Land totals/means for the period (coarse covariates)
  jrc      independent truth from JRC Global Surface Water monthly history (Landsat, to 2021)
           -> ml/outputs/water_cells_jrc.csv: jrc_water_m2, jrc_valid_frac per cell and month

Location safety: the only geometry written anywhere is the 1 km cell polygon. No water-body
outline, centroid or pixel coordinate ever leaves Earth Engine (CLAUDE.md, CONTRACT.md).

Usage (run from ml/):
  python -m water_forecast.build_cells --dry-run                     # synthetic, no Earth Engine
  python -m water_forecast.build_cells --project <id> --reserves Mudumalai --years 2024   # quick test
  python -m water_forecast.build_cells --project <id>                # all steps, all reserves
"""

from __future__ import annotations

import argparse
import csv
import json
import math
import os
import random
import sys
from datetime import date, timedelta
from pathlib import Path
from typing import Iterable, Sequence

if __package__ in (None, ""):  # run by file path, e.g. python ml\water_forecast\build_cells.py: make ml/ importable
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from common.ee_init import init_ee
from common.reserves import RESERVES, reserve_geometry

ML_DIR = Path(__file__).resolve().parents[1]
OUTPUTS = ML_DIR / "outputs"

S2_SR = "COPERNICUS/S2_SR_HARMONIZED"
CLOUD_SCORE_PLUS = "GOOGLE/CLOUD_SCORE_PLUS/V1/S2_HARMONIZED"
S1_GRD = "COPERNICUS/S1_GRD"
DEM = "COPERNICUS/DEM/GLO30"
JRC_MONTHLY = "JRC/GSW1_4/MonthlyHistory"
ERA5_DAILY = "ECMWF/ERA5_LAND/DAILY_AGGR"

UTM = "EPSG:32643"  # UTM 43N covers all five reserves
CELL_M = 1_000
YEARS = tuple(range(2019, 2026))
JRC_LAST_YEAR = 2021
SEASON_START, SEASON_END = (1, 1), (6, 10)  # dry season into monsoon onset (refill)
PERIOD_DAYS = 16
SCALE_M = 20
MNDWI_THRESHOLD = 0.0
S1_VV_WATER_DB = -16.0
CLOUD_SCORE_MIN = 0.60
MAX_SLOPE_DEG = 15.0
MIN_BODY_PIXELS = 3  # 3 x 400 m2 = 0.12 ha >= 0.1 ha at 20 m
MIN_BODY_AREA_M2 = 1_000.0
MAX_CELLS_PER_RESERVE = 9_999  # cell ids are CODE_NNNN
FOOTPRINT_PERIODS = 2  # the two January periods
SEED = 42

GRID_PROPS = ["cell_id", "reserve", "area_in_reserve_m2", "footprint_m2", "n_sources"]
PERIOD_FIELDS = [
    "cell_id", "reserve", "year", "period", "period_start", "period_end",
    "water_m2", "valid_frac", "s1_frac", "rain_mm", "pet_mm", "t2m_c",
]
JRC_FIELDS = ["cell_id", "reserve", "year", "month", "jrc_water_m2", "jrc_valid_frac"]


def paths(dry_run: bool) -> dict[str, Path]:
    suffix = "_dryrun" if dry_run else ""  # synthetic data never lands in the real files
    return {
        "grid": OUTPUTS / f"water_cells_grid{suffix}.geojson",
        "periods": OUTPUTS / f"water_cells_periods{suffix}.csv",
        "jrc": OUTPUTS / f"water_cells_jrc{suffix}.csv",
    }


# --- Pure helpers (tested) ----------------------------------------------------


def periods(year: int) -> list[tuple[int, date, date]]:
    """(index, start, end_exclusive) full 16-day periods from SEASON_START, ending by SEASON_END.

    A trailing partial period is dropped: a 2-day "period" has far less imagery than the
    others and would look like a sudden data gap.
    """
    start, stop = date(year, *SEASON_START), date(year, *SEASON_END) + timedelta(days=1)
    out, i = [], 0
    while start + timedelta(days=PERIOD_DAYS) <= stop:
        end = start + timedelta(days=PERIOD_DAYS)
        out.append((i, start, end))
        start, i = end, i + 1
    return out


def _round_or_none(value, ndigits: int = 1):
    return None if value is None else round(value, ndigits)


def period_rows(props: dict, reserve: str, year: int, n_periods: int | None = None) -> list[dict]:
    """Turn one cell's batched Earth Engine sums (bands suffixed _<period>) into table rows.

    valid_frac uses cell_m2, the cell's area inside the reserve measured in the same request,
    so it is a true share in [0, 1].
    """
    cell_m2 = props.get("cell_m2") or 0.0
    rows = []
    for i, start, end in periods(year)[:n_periods]:
        valid = props.get(f"valid_m2_{i}") or 0.0
        rows.append({
            "cell_id": props["cell_id"], "reserve": reserve, "year": year, "period": i,
            "period_start": start.isoformat(), "period_end": (end - timedelta(days=1)).isoformat(),
            "water_m2": round(props.get(f"water_m2_{i}") or 0.0, 1),
            "valid_frac": round(min(1.0, valid / cell_m2), 3) if cell_m2 else 0.0,
            "s1_frac": round(min(1.0, (props.get(f"s1_m2_{i}") or 0.0) / valid), 3) if valid else 0.0,
            "rain_mm": _round_or_none(props.get(f"rain_mm_{i}")),
            "pet_mm": _round_or_none(props.get(f"pet_mm_{i}")),
            "t2m_c": _round_or_none(props.get(f"t2m_c_{i}")),
        })
    return rows


def number_cells(centroids: Sequence[tuple[float, float]], code: str) -> list[str]:
    """Stable ids CODE_0001.. ordered north to south, then west to east (input order kept)."""
    if len(centroids) > MAX_CELLS_PER_RESERVE:
        raise ValueError(f"{code}: {len(centroids)} cells exceed the 4-digit id space")
    order = sorted(range(len(centroids)), key=lambda i: (-round(centroids[i][0], 6), round(centroids[i][1], 6)))
    ids = [""] * len(centroids)
    for rank, i in enumerate(order, 1):
        ids[i] = f"{code}_{rank:04d}"
    return ids


def ring_centroid(ring: Sequence[Sequence[float]]) -> tuple[float, float]:
    pts = ring[:-1] if ring[0] == ring[-1] else ring
    return sum(p[1] for p in pts) / len(pts), sum(p[0] for p in pts) / len(pts)


def done_keys(path: Path, fields: Sequence[str]) -> set[tuple]:
    """(reserve, year) pairs already saved, so a re-run continues where it stopped."""
    if not path.exists():
        return set()
    with path.open(encoding="utf-8") as fh:
        return {(r[fields[0]], int(r[fields[1]])) for r in csv.DictReader(fh)}


def append_rows(rows: Iterable[dict], path: Path, fields: Sequence[str]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    new = not path.exists()
    with path.open("a", newline="", encoding="utf-8") as fh:
        writer = csv.DictWriter(fh, fieldnames=fields)
        if new:
            writer.writeheader()
        for r in rows:
            writer.writerow({k: ("" if r.get(k) is None else r[k]) for k in fields})


def write_grid(features: list[dict], path: Path) -> None:
    for f in features:
        assert f["geometry"]["type"] == "Polygon", "grid must contain cell polygons only"
        f["properties"] = {k: f["properties"].get(k) for k in GRID_PROPS}
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps({"type": "FeatureCollection", "features": features}, indent=1) + "\n", encoding="utf-8")


def read_grid(path: Path) -> list[dict]:
    return json.loads(path.read_text(encoding="utf-8"))["features"] if path.exists() else []


# --- Synthetic data for --dry-run -------------------------------------------------

DRY_RUN_CENTRES = {
    "Mudumalai": (11.58, 76.55), "Sathyamangalam": (11.60, 77.20), "Anamalai": (10.40, 77.00),
    "Bandipur": (11.70, 76.50), "Nagarhole": (12.05, 76.15),
}


def synthetic_grid(rng: random.Random, reserve: str, n_side: int = 6) -> list[dict]:
    lat0, lng0 = DRY_RUN_CENTRES[reserve]
    dlat = CELL_M / 110_574.0
    dlng = CELL_M / (111_320.0 * math.cos(math.radians(lat0)))
    feats, cents = [], []
    for r in range(n_side):
        for c in range(n_side):
            s, w = lat0 + r * dlat, lng0 + c * dlng
            ring = [[round(w, 6), round(s, 6)], [round(w + dlng, 6), round(s, 6)], [round(w + dlng, 6), round(s + dlat, 6)],
                    [round(w, 6), round(s + dlat, 6)], [round(w, 6), round(s, 6)]]
            n_src = rng.choice([0, 0, 1, 1, 2, 3])
            feats.append({"type": "Feature", "geometry": {"type": "Polygon", "coordinates": [ring]}, "properties": {
                "reserve": reserve, "area_in_reserve_m2": 1e6,
                "footprint_m2": 0.0 if n_src == 0 else round(rng.uniform(2_000, 60_000)), "n_sources": n_src}})
            cents.append(ring_centroid(ring))
    for f, cid in zip(feats, number_cells(cents, RESERVES[reserve].code)):
        f["properties"]["cell_id"] = cid
    return feats


def synthetic_periods(rng: random.Random, cell: dict, year: int) -> list[dict]:
    """Recession curve: water shrinks through the dry season, refills after monsoon onset."""
    p = cell["properties"]
    foot = p["footprint_m2"] or 0.0
    k = rng.uniform(0.04, 0.16)  # fraction of footprint lost per period
    rows = []
    for i, start, end in periods(year):
        refill = start >= date(year, 6, 1)
        water = foot * (0.9 if refill else max(0.0, 0.95 - k * i + rng.uniform(-0.05, 0.05)))
        cloudy = rng.random() < (0.1 if start.month < 5 else 0.4)
        rows.append({
            "cell_id": p["cell_id"], "reserve": p["reserve"], "year": year, "period": i,
            "period_start": start.isoformat(), "period_end": (end - timedelta(days=1)).isoformat(),
            "water_m2": round(water * (0.5 if cloudy else 1.0), 1), "valid_frac": round(rng.uniform(0.2, 0.6) if cloudy else 1.0, 3),
            "s1_frac": round(rng.uniform(0.3, 1.0) if cloudy else 0.0, 3),
            "rain_mm": round(rng.uniform(40, 120) if refill else rng.uniform(0, 25), 1),
            "pet_mm": round(rng.uniform(50, 90), 1), "t2m_c": round(rng.uniform(24, 33), 1),
        })
    return rows


def synthetic_jrc(rng: random.Random, period_rows: list[dict]) -> list[dict]:
    by_month: dict[tuple, list[float]] = {}
    for r in period_rows:
        if r["year"] > JRC_LAST_YEAR:
            continue
        key = (r["cell_id"], r["reserve"], r["year"], int(r["period_start"][5:7]))
        by_month.setdefault(key, []).append(r["water_m2"])
    return [{"cell_id": c, "reserve": res, "year": y, "month": m,
             "jrc_water_m2": round(sum(v) / len(v) * rng.uniform(0.8, 1.2), 1), "jrc_valid_frac": round(rng.uniform(0.6, 1.0), 3)}
            for (c, res, y, m), v in sorted(by_month.items())]


# --- Earth Engine -----------------------------------------------------------------


def _ee():
    import ee

    return ee


def _flat(region):
    ee = _ee()
    tiles = ee.ImageCollection(DEM).filterBounds(region).select("DEM")
    dem = tiles.mosaic().setDefaultProjection(tiles.first().projection())
    return ee.Terrain.slope(dem).lt(MAX_SLOPE_DEG)


def _water_image(region, flat, start: str, end: str):
    """Bands: water (0/1, bodies >= 0.1 ha on flat ground), valid (0/1), s1 (0/1 = S1 used)."""
    ee = _ee()
    cs = ee.ImageCollection(CLOUD_SCORE_PLUS).filterBounds(region).filterDate(start, end)
    s2 = (
        ee.ImageCollection(S2_SR).filterBounds(region).filterDate(start, end)
        .linkCollection(cs, ["cs_cdf"])
        .map(lambda img: img.normalizedDifference(["B3", "B11"]).rename("mndwi")
             .updateMask(img.select("cs_cdf").gte(CLOUD_SCORE_MIN)))
    )
    s1 = (
        ee.ImageCollection(S1_GRD).filterBounds(region).filterDate(start, end)
        .filter(ee.Filter.eq("instrumentMode", "IW"))
        .filter(ee.Filter.listContains("transmitterReceiverPolarisation", "VV"))
        .select("VV")
    )
    masked = ee.Image.constant(0).updateMask(ee.Image.constant(0))
    mndwi = ee.Image(ee.Algorithms.If(s2.size().gt(0), s2.median(), masked)).rename("mndwi")
    vv = ee.Image(ee.Algorithms.If(s1.size().gt(0), s1.median(), masked)).rename("vv")
    s2_valid = mndwi.mask().gt(0)
    s1_valid = vv.mask().gt(0)
    use_s1 = s2_valid.Not().And(s1_valid)
    raw = mndwi.gt(MNDWI_THRESHOLD).unmask(0).where(use_s1, vv.lt(S1_VV_WATER_DB).unmask(0))
    raw = raw.And(flat).And(s2_valid.Or(s1_valid))
    big = raw.selfMask().connectedPixelCount(MIN_BODY_PIXELS + 1, True).gte(MIN_BODY_PIXELS).unmask(0)
    return ee.Image.cat(
        raw.And(big).rename("water"), s2_valid.Or(s1_valid).rename("valid"), use_s1.rename("s1")
    ).clip(region)


def _footprint(region, flat):
    """Anywhere that was water in January of any year (post-monsoon maximum extent; bodies
    >= 0.1 ha, flat). Two periods x 7 years keeps the request inside Earth Engine limits."""
    ee = _ee()
    ever = ee.Image.constant(0)
    for year in YEARS:
        for _, start, end in periods(year)[:FOOTPRINT_PERIODS]:
            ever = ever.Or(_water_image(region, flat, start.isoformat(), end.isoformat()).select("water").unmask(0))
    return ever.clip(region)


def build_grid(reserve: str, boundaries: str | None) -> list[dict]:
    ee = _ee()
    region, _ = reserve_geometry(RESERVES[reserve], boundaries)
    cells = region.coveringGrid(ee.Projection(UTM).atScale(CELL_M))
    flat = _flat(region)
    ever = _footprint(region, flat)
    bodies = ever.selfMask().addBands(ee.Image.pixelArea()).reduceToVectors(
        geometry=region, scale=SCALE_M, crs=UTM, geometryType="polygon", eightConnected=True,
        reducer=ee.Reducer.sum(), maxPixels=1e10,
    ).filter(ee.Filter.gte("sum", MIN_BODY_AREA_M2))
    stats = ee.Image.cat(
        ee.Image.pixelArea().clip(region).rename("area_in_reserve_m2"),
        ee.Image.pixelArea().updateMask(ever).rename("footprint_m2"),
    ).reduceRegions(collection=cells, reducer=ee.Reducer.sum(), scale=SCALE_M, crs=UTM)
    joined = ee.Join.saveAll("bodies").apply(stats, bodies, ee.Filter.intersects(leftField=".geo", rightField=".geo", maxError=10))
    counted = ee.FeatureCollection(joined).map(
        lambda c: ee.Feature(c.geometry().transform("EPSG:4326", 1), {
            "area_in_reserve_m2": c.get("area_in_reserve_m2"), "footprint_m2": c.get("footprint_m2"),
            "n_sources": ee.List(c.get("bodies")).size(),
        })
    )
    # Cells with no body are absent from the join result; add them back with zero counts.
    empty = stats.filter(ee.Filter.inList("system:index", ee.FeatureCollection(joined).aggregate_array("system:index")).Not())
    zeros = empty.map(lambda c: ee.Feature(c.geometry().transform("EPSG:4326", 1), {
        "area_in_reserve_m2": c.get("area_in_reserve_m2"), "footprint_m2": c.get("footprint_m2"), "n_sources": 0}))
    feats = counted.merge(zeros).getInfo()["features"]
    feats = [f for f in feats if (f["properties"].get("area_in_reserve_m2") or 0) > 0]
    ids = number_cells([ring_centroid(f["geometry"]["coordinates"][0]) for f in feats], RESERVES[reserve].code)
    for f, cid in zip(feats, ids):
        f["properties"].update({"cell_id": cid, "reserve": reserve, "footprint_m2": f["properties"].get("footprint_m2") or 0.0})
        f.pop("id", None)
    return feats


def _cells_fc(cells: list[dict]):
    ee = _ee()
    return ee.FeatureCollection([
        ee.Feature(ee.Geometry.Polygon(c["geometry"]["coordinates"]), {
            "cell_id": c["properties"]["cell_id"], "area": c["properties"]["area_in_reserve_m2"]})
        for c in cells
    ])


def sample_periods(reserve: str, year: int, cells: list[dict], boundaries: str | None,
                   n_periods: int | None = None) -> list[dict]:
    """All periods of one reserve-year (or the first n_periods) in one Earth Engine request (footprint computed once).

    Water is counted only inside the January footprint, i.e. inside the water bodies the grid
    counted, so shadows, flooded fields or rain puddles elsewhere never count as water.
    Weather is sampled at 1 km so every cell gets a value (ERA5-Land itself is ~11 km).
    """
    ee = _ee()
    region, _ = reserve_geometry(RESERVES[reserve], boundaries)
    flat = _flat(region)
    foot = _footprint(region, flat)
    fc = _cells_fc(cells)
    era = ee.ImageCollection(ERA5_DAILY)
    area = ee.Image.pixelArea()
    water_bands = [area.clip(region).rename("cell_m2")]
    met_bands = []
    for i, start, end in periods(year)[:n_periods]:
        s, e = start.isoformat(), end.isoformat()
        wat = _water_image(region, flat, s, e)
        water_bands += [
            area.updateMask(wat.select("water").And(foot)).rename(f"water_m2_{i}"),
            area.updateMask(wat.select("valid")).rename(f"valid_m2_{i}"),
            area.updateMask(wat.select("s1")).rename(f"s1_m2_{i}"),
        ]
        weather = era.filterDate(s, e)
        met_bands += [
            weather.select("total_precipitation_sum").sum().multiply(1000).rename(f"rain_mm_{i}"),
            weather.select("potential_evaporation_sum").sum().multiply(-1000).rename(f"pet_mm_{i}"),  # ERA5 sign: negative = loss
            weather.select("temperature_2m").mean().subtract(273.15).rename(f"t2m_c_{i}"),
        ]
    water = ee.Image.cat(water_bands).reduceRegions(collection=fc, reducer=ee.Reducer.sum(), scale=SCALE_M, crs=UTM)
    both = ee.Image.cat(met_bands).reduceRegions(collection=water, reducer=ee.Reducer.mean(), scale=CELL_M, crs=UTM)
    # Drop geometry server-side: only numbers per cell id come back.
    feats = both.map(lambda f: ee.Feature(None, f.toDictionary())).getInfo()["features"]
    return [row for f in feats for row in period_rows(f["properties"], reserve, year, n_periods)]


def sample_jrc(reserve: str, year: int, cells: list[dict], boundaries: str | None) -> list[dict]:
    ee = _ee()
    region, _ = reserve_geometry(RESERVES[reserve], boundaries)
    flat = _flat(region)
    fc = _cells_fc(cells)
    rows = []
    for month in range(SEASON_START[0], SEASON_END[0] + 1):
        img = ee.ImageCollection(JRC_MONTHLY).filter(ee.Filter.eq("year", year)).filter(ee.Filter.eq("month", month)).first()
        wat = ee.Image(img).select("water")
        area = ee.Image.pixelArea()
        stack = ee.Image.cat(
            area.updateMask(wat.eq(2).And(flat)).rename("jrc_water_m2"),
            area.updateMask(wat.gt(0)).rename("jrc_valid_m2"),
        ).clip(region)
        out = stack.reduceRegions(collection=fc, reducer=ee.Reducer.sum(), scale=30, crs=UTM)
        keep = ["cell_id", "area", "jrc_water_m2", "jrc_valid_m2"]
        for f in out.map(lambda f: ee.Feature(None, f.toDictionary(keep))).getInfo()["features"]:
            p = f["properties"]
            cell_area = p.get("area") or 0.0
            rows.append({"cell_id": p["cell_id"], "reserve": reserve, "year": year, "month": month,
                         "jrc_water_m2": round(p.get("jrc_water_m2") or 0.0, 1),
                         "jrc_valid_frac": round((p.get("jrc_valid_m2") or 0.0) / cell_area, 3) if cell_area else 0.0})
    return rows


# --- CLI ----------------------------------------------------------------------------


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Build 1 km water-forecast tables.")
    parser.add_argument("--project", default=os.environ.get("EE_PROJECT"))
    parser.add_argument("--step", choices=["grid", "periods", "jrc", "all"], default="all")
    parser.add_argument("--reserves", nargs="+", choices=sorted(RESERVES), default=list(RESERVES))
    parser.add_argument("--years", nargs="+", type=int, default=list(YEARS))
    parser.add_argument("--boundaries", help="FeatureCollection asset with a 'reserve' property")
    parser.add_argument("--dry-run", action="store_true", help="synthetic data, no Earth Engine")
    args = parser.parse_args(argv)
    out = paths(args.dry_run)
    rng = random.Random(SEED)
    failed = 0

    if not args.dry_run:
        ee = init_ee(args.project)

    def run(step: str, func) -> int:
        try:
            func()
            return 0
        except Exception as err:  # keep going with the other reserves / years; re-run resumes
            print(f"{step} FAILED: {str(err).splitlines()[0][:200]}", file=sys.stderr)
            return 1

    if args.step in ("grid", "all"):
        grid = [f for f in read_grid(out["grid"]) if f["properties"]["reserve"] not in args.reserves]
        have = {f["properties"]["reserve"] for f in read_grid(out["grid"])}
        for reserve in args.reserves:
            if reserve in have:
                grid += [f for f in read_grid(out["grid"]) if f["properties"]["reserve"] == reserve]
                print(f"[grid {reserve}] already built", file=sys.stderr)
                continue

            def make(reserve=reserve):
                cells = synthetic_grid(rng, reserve) if args.dry_run else build_grid(reserve, args.boundaries)
                grid.extend(cells)
                write_grid(grid, out["grid"])  # save after each reserve
                print(f"[grid {reserve}] {len(cells)} cells, {sum(c['properties']['n_sources'] > 0 for c in cells)} with water", file=sys.stderr)

            failed += run(f"[grid {reserve}]", make)

    cells_by_reserve: dict[str, list[dict]] = {}
    for f in read_grid(out["grid"]):
        cells_by_reserve.setdefault(f["properties"]["reserve"], []).append(f)

    for step, path, fields, sampler in (
        ("periods", out["periods"], PERIOD_FIELDS, sample_periods),
        ("jrc", out["jrc"], JRC_FIELDS, sample_jrc),
    ):
        if args.step not in (step, "all"):
            continue
        done = done_keys(path, ["reserve", "year"])
        for reserve in args.reserves:
            cells = cells_by_reserve.get(reserve)
            if not cells:
                print(f"[{step} {reserve}] no grid yet: run --step grid first", file=sys.stderr)
                failed += 1
                continue
            for year in args.years:
                if step == "jrc" and year > JRC_LAST_YEAR:
                    continue
                if (reserve, year) in done:
                    continue

                def sample(step=step, reserve=reserve, year=year, cells=cells, path=path, fields=fields, sampler=sampler):
                    if args.dry_run:
                        prow = [r for c in cells for r in synthetic_periods(random.Random(f"{c['properties']['cell_id']}{year}"), c, year)]
                        rows = prow if step == "periods" else synthetic_jrc(rng, prow)
                    else:
                        rows = sampler(reserve, year, cells, args.boundaries)
                    append_rows(rows, path, fields)
                    print(f"[{step} {reserve} {year}] {len(rows)} rows", file=sys.stderr)

                failed += run(f"[{step} {reserve} {year}]", sample)

    print(f"Outputs: {', '.join(str(p) for p in out.values() if p.exists())}", file=sys.stderr)
    if args.dry_run:
        print("Dry run only: synthetic data, not for training or the paper.", file=sys.stderr)
    if failed:
        print(f"{failed} step(s) failed: re-run the same command to retry only those.", file=sys.stderr)
    return 0 if not failed else 1


if __name__ == "__main__":
    raise SystemExit(main())
