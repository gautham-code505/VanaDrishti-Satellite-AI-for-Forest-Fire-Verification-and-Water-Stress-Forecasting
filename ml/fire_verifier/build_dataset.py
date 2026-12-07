"""Build the fire-verifier training table: one row per FIRMS alert inside a reserve.

Input:  ml/outputs/firms_alerts.csv          (from fire_verifier.load_firms)
Output: ml/outputs/fire_dataset.csv          (resumable: re-running skips alerts already done)

For each alert this script, in Earth Engine:
  * assigns the reserve with the bundled OSM reserve polygons (alerts outside all five are dropped);
  * samples FEATURES known at alert time only:
      - FIRMS detection: FRP, brightness (I4, I5), scan/track, confidence, day/night
      - Sentinel-2 pre-fire (30 days before, Cloud Score+ masked) NDVI, NDMI, NBR in a 200 m buffer
      - ESA WorldCover land cover at the point + tree/shrub/grass/crop/built fraction within 1 km
      - Copernicus DEM elevation and slope
      - ERA5-Land day-of max temperature, relative humidity, wind; rain over the previous 7 and 30 days
    plus two local features from the alert table: detections within 1 km on ±1 day (same fire),
    and detections within 1 km in earlier years (recurring farm burning);
  * computes the LABEL from Sentinel-2 dNBR (pre NBR − post NBR, 20 days after) in the 200 m buffer,
    minus a background offset: the median dNBR in a 1–3 km ring around the alert. In the dry season
    deciduous forest drops its leaves, so NBR falls everywhere (ring median ~0.09 in Jan–Feb 2019,
    43% of rings >= 0.10); the offset removes that phenology (the "dNBR offset" of Key & Benson 2006).

Label rule (see `label_alert`), on offset dNBR = dNBR p90 − ring median: 1 = real vegetation fire
(>= 0.10, the USGS low-severity threshold, on tree/shrub/grass), 0 = false or non-forest (< 0.05, or
cropland/built-up), blank = ambiguous or too cloudy (kept for review, excluded from training).
Every post-fire column starts with `lbl_` and must never be used as a model feature.

Usage (run from ml/):
  python -m fire_verifier.build_dataset --dry-run                     # synthetic, no Earth Engine
  python -m fire_verifier.build_dataset --project <gcp-project-id>
  python -m fire_verifier.build_dataset --project <id> --limit 200    # quick first test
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
from typing import Iterable, Sequence

if __package__ in (None, ""):  # run by file path, e.g. python ml\fire_verifier\build_dataset.py: make ml/ importable
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from common.ee_init import init_ee
from common.reserves import RESERVES, local_reserve_lookup, reserve_geometry
from fire_verifier.load_firms import OUT_CSV as ALERTS_CSV
from fire_verifier.load_firms import dedupe_and_number, read_alerts, synthetic_alerts

ML_DIR = Path(__file__).resolve().parents[1]
OUT_CSV = ML_DIR / "outputs" / "fire_dataset.csv"
DRY_RUN_CSV = ML_DIR / "outputs" / "fire_dataset_dryrun.csv"  # never mixed with real data

S2_SR = "COPERNICUS/S2_SR_HARMONIZED"
CLOUD_SCORE_PLUS = "GOOGLE/CLOUD_SCORE_PLUS/V1/S2_HARMONIZED"
WORLDCOVER = "ESA/WorldCover/v200"
DEM = "COPERNICUS/DEM/GLO30"
ERA5_DAILY = "ECMWF/ERA5_LAND/DAILY_AGGR"

PRE_DAYS, POST_DAYS = 30, 20
BUFFER_M = 200  # ~ half a VIIRS 375 m pixel plus geolocation error
BG_INNER_M, BG_OUTER_M = 1_000, 3_000  # background ring for the dNBR phenology offset
LANDCOVER_RADIUS_M = 1_000
CLOUD_SCORE_MIN = 0.60
MIN_VALID_FRACTION = 0.5  # of the buffer, for pre and post composites
BURN_DNBR, UNBURNED_DNBR = 0.10, 0.05
NATURAL_CLASSES = {10, 20, 30}  # tree, shrub, grassland
NON_FOREST_CLASSES = {40, 50}  # cropland, built-up
NEIGHBOUR_KM, NEIGHBOUR_DAYS = 1.0, 1
CHUNK = 40  # alerts per Earth Engine request
WORKERS = 4  # parallel requests; Earth Engine allows several concurrent requests per user
SEED = 42

FIRMS_FEATURES = ["frp", "bright_ti4", "bright_ti5", "scan", "track", "confidence_ord", "is_night"]
EE_FEATURES = [
    "pre_ndvi", "pre_ndmi", "pre_nbr", "lc_point",
    "frac_tree", "frac_shrub", "frac_grass", "frac_crop", "frac_built",
    "elevation_m", "slope_deg",
    "t2m_max_c", "rh_pct", "wind_kmh", "wind_dir", "rain_7d_mm", "rain_30d_mm",
]
LOCAL_FEATURES = ["n_same_fire_1km", "n_prev_years_1km", "month", "doy"]
LABEL_COLUMNS = ["lbl_dnbr_p90", "lbl_dnbr_mean", "lbl_dnbr_bg", "lbl_pre_valid", "lbl_post_valid", "label"]
OUT_FIELDS = (
    ["id", "lat", "lng", "date", "time", "reserve", "source"]
    + FIRMS_FEATURES + EE_FEATURES + LOCAL_FEATURES + LABEL_COLUMNS
)
FEATURE_COLUMNS = FIRMS_FEATURES + EE_FEATURES + LOCAL_FEATURES  # what train.py may use

CONFIDENCE_ORD = {"low": 0, "nominal": 1, "high": 2}
COMPASS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"]


# --- Pure helpers (tested) ----------------------------------------------------


def label_alert(dnbr_p90, lc_point, pre_valid, post_valid, dnbr_bg) -> int | None:
    """1 = real vegetation fire, 0 = false / non-forest, None = ambiguous or not observable.

    dnbr_bg is the background (1–3 km ring median) dNBR; the rule uses dnbr_p90 − dnbr_bg.
    """
    if lc_point is not None and int(lc_point) in NON_FOREST_CLASSES:
        return 0
    if dnbr_p90 is None or dnbr_bg is None or pre_valid is None or post_valid is None:
        return None
    if pre_valid < MIN_VALID_FRACTION or post_valid < MIN_VALID_FRACTION:
        return None
    dnbr_p90 = dnbr_p90 - dnbr_bg
    if dnbr_p90 >= BURN_DNBR:
        return 1 if lc_point is not None and int(lc_point) in NATURAL_CLASSES else None
    if dnbr_p90 < UNBURNED_DNBR:
        return 0
    return None


def relative_humidity(t_c: float, dew_c: float) -> float:
    """Magnus formula, percent."""
    def es(t):
        return math.exp(17.625 * t / (243.04 + t))

    return max(0.0, min(100.0, 100.0 * es(dew_c) / es(t_c)))


def wind_from_uv(u: float, v: float) -> tuple[float, str]:
    """(speed km/h, 16-point compass direction the wind blows FROM)."""
    speed = math.hypot(u, v) * 3.6
    direction = (270.0 - math.degrees(math.atan2(v, u))) % 360.0
    return speed, COMPASS[int((direction + 11.25) // 22.5) % 16]


def km_between(lat1, lng1, lat2, lng2) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * 6371.0 * math.asin(math.sqrt(a))


def local_features(alerts: Sequence[dict]) -> dict[str, dict]:
    """Neighbour counts per alert id, using every alert (inside or outside reserves).

    n_same_fire_1km: other detections within 1 km and ±1 day (fire size / persistence).
    n_prev_years_1km: detections within 1 km in any EARLIER year (recurring burns). Uses past only.
    """
    cell = 0.01  # ~1.1 km grid for candidate lookup
    grid = defaultdict(list)
    for a in alerts:
        grid[(int(a["lat"] / cell), int(a["lng"] / cell))].append(a)
    out = {}
    for a in alerts:
        d = date.fromisoformat(a["date"])
        gi, gj = int(a["lat"] / cell), int(a["lng"] / cell)
        same, prev = 0, 0
        for di in (-1, 0, 1):
            for dj in (-1, 0, 1):
                for b in grid[(gi + di, gj + dj)]:
                    if b["id"] == a["id"] or km_between(a["lat"], a["lng"], b["lat"], b["lng"]) > NEIGHBOUR_KM:
                        continue
                    db = date.fromisoformat(b["date"])
                    if abs((db - d).days) <= NEIGHBOUR_DAYS:
                        same += 1
                    if db.year < d.year:
                        prev += 1
        out[a["id"]] = {"n_same_fire_1km": same, "n_prev_years_1km": prev, "month": d.month, "doy": d.timetuple().tm_yday}
    return out


def firms_features(a: dict) -> dict:
    return {
        "frp": a["frp"], "bright_ti4": a["bright_ti4"], "bright_ti5": a["bright_ti5"],
        "scan": a["scan"], "track": a["track"],
        "confidence_ord": CONFIDENCE_ORD.get(a["confidence"], 1), "is_night": int(a["daynight"] == "N"),
    }


def finish_row(alert: dict, reserve: str, ee_props: dict, local: dict) -> dict:
    """Combine alert, Earth Engine samples and local features into one output row (with label)."""
    row = {k: alert[k] for k in ("id", "lat", "lng", "date", "time", "source")}
    row["reserve"] = reserve
    row.update(firms_features(alert))
    t2m = ee_props.get("t2m_max_k")
    dew = ee_props.get("dew_k")
    u, v = ee_props.get("u10"), ee_props.get("v10")
    derived = {
        "t2m_max_c": None if t2m is None else round(t2m - 273.15, 2),
        "rh_pct": None if t2m is None or dew is None else round(relative_humidity(t2m - 273.15, dew - 273.15), 1),
        "wind_kmh": None, "wind_dir": None,
        "rain_7d_mm": None if ee_props.get("rain_7d_m") is None else round(ee_props["rain_7d_m"] * 1000, 2),
        "rain_30d_mm": None if ee_props.get("rain_30d_m") is None else round(ee_props["rain_30d_m"] * 1000, 2),
    }
    if u is not None and v is not None:
        speed, direction = wind_from_uv(u, v)
        derived["wind_kmh"], derived["wind_dir"] = round(speed, 1), direction
    for k in EE_FEATURES:
        row[k] = derived[k] if k in derived else ee_props.get(k)
    row.update(local)
    row["lbl_dnbr_p90"] = ee_props.get("dnbr_p90")
    row["lbl_dnbr_mean"] = ee_props.get("dnbr_mean")
    row["lbl_dnbr_bg"] = ee_props.get("dnbr_bg")
    row["lbl_pre_valid"] = ee_props.get("pre_valid")
    row["lbl_post_valid"] = ee_props.get("post_valid")
    lab = label_alert(row["lbl_dnbr_p90"], row["lc_point"], row["lbl_pre_valid"], row["lbl_post_valid"], row["lbl_dnbr_bg"])
    row["label"] = "" if lab is None else lab
    return row


def done_ids(path: Path) -> set[str]:
    if not path.exists():
        return set()
    with path.open(encoding="utf-8") as fh:
        reader = csv.DictReader(fh)
        if reader.fieldnames and list(reader.fieldnames) != OUT_FIELDS:
            raise SystemExit(
                f"{path} was written by an older version (different columns). "
                f"Rename or delete it, then run again."
            )
        return {r["id"] for r in reader}


def append_rows(rows: Iterable[dict], path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    new = not path.exists()
    with path.open("a", newline="", encoding="utf-8") as fh:
        writer = csv.DictWriter(fh, fieldnames=OUT_FIELDS)
        if new:
            writer.writeheader()
        for r in rows:
            writer.writerow({k: ("" if r.get(k) is None else r[k]) for k in OUT_FIELDS})


def synthetic_ee_props(rng: random.Random, alert: dict) -> dict:
    """Fake Earth Engine samples for --dry-run, loosely tied to FRP so a model has signal."""
    burned = rng.random() < min(0.9, 0.2 + alert["frp"] / 40)
    lc = rng.choice([10, 10, 10, 20, 30, 40, 50]) if not burned else rng.choice([10, 10, 20, 30, 40])
    pre_nbr = rng.uniform(0.2, 0.6)
    dnbr = rng.uniform(0.1, 0.5) if burned else rng.uniform(-0.05, 0.08)
    return {
        "pre_ndvi": round(rng.uniform(0.3, 0.8), 3), "pre_ndmi": round(rng.uniform(-0.1, 0.4), 3),
        "pre_nbr": round(pre_nbr, 3), "lc_point": lc,
        "frac_tree": round(rng.uniform(0.2, 0.9), 2), "frac_shrub": round(rng.uniform(0, 0.3), 2),
        "frac_grass": round(rng.uniform(0, 0.3), 2), "frac_crop": round(rng.uniform(0, 0.4), 2),
        "frac_built": round(rng.uniform(0, 0.1), 2),
        "elevation_m": round(rng.uniform(300, 1500)), "slope_deg": round(rng.uniform(0, 30), 1),
        "t2m_max_k": rng.uniform(301, 312), "dew_k": rng.uniform(280, 293),
        "u10": rng.uniform(-4, 4), "v10": rng.uniform(-4, 4),
        "rain_7d_m": rng.uniform(0, 0.004), "rain_30d_m": rng.uniform(0, 0.03),
        "dnbr_p90": round(dnbr + 0.05, 3), "dnbr_mean": round(dnbr * 0.7, 3), "dnbr_bg": 0.05,
        "pre_valid": round(rng.uniform(0.3, 1.0), 2), "post_valid": round(rng.uniform(0.3, 1.0), 2),
    }


# --- Earth Engine -----------------------------------------------------------------


def _ee():
    import ee

    return ee


def assign_reserves(alerts: Sequence[dict], boundaries: str | None) -> dict[str, str]:
    """alert id -> reserve name, using the bundled OSM reserve polygons; alerts outside all reserves are omitted.

    With the bundled outlines this runs locally in seconds; only a --boundaries asset needs Earth Engine.
    """
    lookup = None if boundaries else local_reserve_lookup()
    if lookup is not None:
        return {a["id"]: name for a in alerts if (name := lookup(a["lat"], a["lng"])) is not None}
    ee = _ee()
    geoms = {name: reserve_geometry(spec, boundaries)[0] for name, spec in RESERVES.items()}
    out: dict[str, str] = {}
    for i in range(0, len(alerts), 500):
        chunk = alerts[i : i + 500]
        fc = ee.FeatureCollection([ee.Feature(ee.Geometry.Point([a["lng"], a["lat"]]), {"id": a["id"]}) for a in chunk])
        for name, geom in geoms.items():
            for alert_id in fc.filterBounds(geom).aggregate_array("id").getInfo():
                out.setdefault(alert_id, name)
    return out


def _s2_indices(region, start, end):
    ee = _ee()
    cs = ee.ImageCollection(CLOUD_SCORE_PLUS).filterBounds(region).filterDate(start, end)
    col = (
        ee.ImageCollection(S2_SR).filterBounds(region).filterDate(start, end)
        .linkCollection(cs, ["cs_cdf"])
        .map(lambda img: ee.Image.cat(
            img.normalizedDifference(["B8", "B4"]).rename("ndvi"),
            img.normalizedDifference(["B8", "B11"]).rename("ndmi"),
            img.normalizedDifference(["B8", "B12"]).rename("nbr"),
        ).updateMask(img.select("cs_cdf").gte(CLOUD_SCORE_MIN)))
    )
    empty = ee.Image.constant([0, 0, 0]).rename(["ndvi", "ndmi", "nbr"]).updateMask(ee.Image.constant(0))
    return ee.Image(ee.Algorithms.If(col.size().gt(0), col.median(), empty))


def _sample_feature(f):
    """Server-side: all Earth Engine features + label inputs for one alert point."""
    ee = _ee()
    point = f.geometry()
    buf = point.buffer(BUFFER_M)
    ring = point.buffer(BG_OUTER_M).difference(point.buffer(BG_INNER_M), 1)
    d = ee.Date(f.get("t"))
    region = point.buffer(BG_OUTER_M)  # composites cover the ring too
    pre = _s2_indices(region, d.advance(-PRE_DAYS, "day"), d)
    post = _s2_indices(region, d.advance(1, "day"), d.advance(1 + POST_DAYS, "day"))
    dnbr = pre.select("nbr").subtract(post.select("nbr")).rename("dnbr")
    # Share of the buffer with a cloud-free composite pixel (masked pixels count as 0).
    valid = ee.Image.cat(
        pre.select("nbr").mask().rename("pre_valid"),
        post.select("nbr").mask().rename("post_valid"),
    ).reduceRegion(ee.Reducer.mean(), buf, 20)
    idx = pre.select(["ndvi", "ndmi", "nbr"], ["pre_ndvi", "pre_ndmi", "pre_nbr"]).reduceRegion(ee.Reducer.mean(), buf, 20)
    dn = dnbr.reduceRegion(ee.Reducer.mean().combine(ee.Reducer.percentile([90]), sharedInputs=True), buf, 20)
    bg = dnbr.reduceRegion(ee.Reducer.median(), ring, 20)  # phenology offset; median resists burned patches

    wc = ee.ImageCollection(WORLDCOVER).first().select("Map")
    lc_point = wc.reduceRegion(ee.Reducer.mode(), point.buffer(15), 10).get("Map")
    fracs = ee.Image.cat(
        wc.eq(10).rename("frac_tree"), wc.eq(20).rename("frac_shrub"), wc.eq(30).rename("frac_grass"),
        wc.eq(40).rename("frac_crop"), wc.eq(50).rename("frac_built"),
    ).reduceRegion(ee.Reducer.mean(), point.buffer(LANDCOVER_RADIUS_M), 30)

    dem_tiles = ee.ImageCollection(DEM).filterBounds(point).select("DEM")
    dem = dem_tiles.mosaic().setDefaultProjection(dem_tiles.first().projection())
    terrain = ee.Image.cat(dem.rename("elevation_m"), ee.Terrain.slope(dem).rename("slope_deg")).reduceRegion(
        ee.Reducer.first(), point, 30
    )

    era = ee.ImageCollection(ERA5_DAILY)
    day = era.filterDate(d, d.advance(1, "day")).first()
    day_vals = ee.Image(day).select(
        ["temperature_2m_max", "dewpoint_temperature_2m", "u_component_of_wind_10m", "v_component_of_wind_10m"],
        ["t2m_max_k", "dew_k", "u10", "v10"],
    ).reduceRegion(ee.Reducer.first(), point, 11_132)
    rain7 = era.filterDate(d.advance(-7, "day"), d).select("total_precipitation_sum").sum().rename("rain_7d_m")
    rain30 = era.filterDate(d.advance(-30, "day"), d).select("total_precipitation_sum").sum().rename("rain_30d_m")
    rain = rain7.addBands(rain30).reduceRegion(ee.Reducer.first(), point, 11_132)

    props = ee.Dictionary(fracs).combine(terrain).combine(day_vals).combine(rain).combine(valid).combine(idx)
    # Fully masked areas (e.g. a cloudy ring) give null; leave the key out instead of failing the chunk.
    for key, value in (("dnbr_mean", dn.get("dnbr_mean")), ("dnbr_p90", dn.get("dnbr_p90")),
                       ("dnbr_bg", bg.get("dnbr")), ("lc_point", lc_point)):
        props = _set_if_present(props, key, value)
    return ee.Feature(None, props.set("id", f.get("id")))  # geometry dropped server-side


def _set_if_present(d, key: str, value):
    """Server-side: d.set(key, value) unless value is null (ee.Dictionary.set rejects null)."""
    ee = _ee()
    return ee.Dictionary(ee.Algorithms.If(ee.Algorithms.IsEqual(value, None), d, ee.Dictionary(d).set(key, value)))


def sample_chunk(alerts: Sequence[dict]) -> dict[str, dict]:
    ee = _ee()
    fc = ee.FeatureCollection([
        ee.Feature(ee.Geometry.Point([a["lng"], a["lat"]]),
                   {"id": a["id"], "t": ee.Date(a["date"]).millis()})
        for a in alerts
    ])
    result = fc.map(_sample_feature).getInfo()
    return {feat["properties"]["id"]: feat["properties"] for feat in result["features"]}


def _error_text(err: Exception) -> str:
    """Whole Earth Engine message on one line (the first line alone is just "Error in map(ID=..):")."""
    return " ".join(str(err).split())[:300]


def sample_resilient(alerts: Sequence[dict], sampler) -> tuple[dict[str, dict], dict[str, str]]:
    """Run `sampler` on a chunk; if it fails, split in halves until single bad alerts are isolated.

    One alert with a missing image must not throw away the other 39 in its chunk.
    Returns (props by alert id, error text by failed alert id).
    """
    try:
        return sampler(alerts), {}
    except Exception as err:
        if len(alerts) == 1:
            return {}, {alerts[0]["id"]: _error_text(err)}
    mid = len(alerts) // 2
    left, left_err = sample_resilient(alerts[:mid], sampler)
    right, right_err = sample_resilient(alerts[mid:], sampler)
    return {**left, **right}, {**left_err, **right_err}


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Build the fire-verifier training table.")
    parser.add_argument("--project", default=os.environ.get("EE_PROJECT"))
    parser.add_argument("--alerts", type=Path, default=ALERTS_CSV)
    parser.add_argument("--out", type=Path, help="default ml/outputs/fire_dataset[_dryrun].csv")
    parser.add_argument("--boundaries", help="FeatureCollection asset with a 'reserve' property")
    parser.add_argument("--limit", type=int, help="only process this many new alerts (quick test)")
    parser.add_argument("--dry-run", action="store_true", help="synthetic alerts and samples, no Earth Engine")
    parser.add_argument("--workers", type=int, default=WORKERS, help="parallel Earth Engine requests (default 4)")
    args = parser.parse_args(argv)
    args.out = args.out or (DRY_RUN_CSV if args.dry_run else OUT_CSV)

    if args.dry_run:
        rng = random.Random(SEED)
        alerts = dedupe_and_number(synthetic_alerts(SEED))
        reserves = {a["id"]: rng.choice(list(RESERVES)) for a in alerts if rng.random() < 0.6}
    else:
        if not args.alerts.exists():
            parser.error(f"{args.alerts} not found: run  python -m fire_verifier.load_firms  first")
        alerts = read_alerts(args.alerts)
        ee = init_ee(args.project)
        reserves = assign_reserves(alerts, args.boundaries)
        print(f"{len(reserves)} of {len(alerts)} alerts fall inside the five reserves", file=sys.stderr)

    local = local_features(alerts)
    already = done_ids(args.out)
    todo = [a for a in alerts if a["id"] in reserves and a["id"] not in already]
    if args.limit:
        todo = todo[: args.limit]
    print(f"{len(already)} already done, {len(todo)} to process", file=sys.stderr)

    failed = done = 0
    chunks = [todo[i : i + CHUNK] for i in range(0, len(todo), CHUNK)]

    def work(chunk):
        if args.dry_run:
            return chunk, {a["id"]: synthetic_ee_props(rng, a) for a in chunk}, {}
        return (chunk, *sample_resilient(chunk, sample_chunk))

    def save(chunk, props, errors):
        nonlocal failed, done
        for alert_id, text in errors.items():  # skipped, not written: a re-run retries only these
            print(f"{alert_id} failed: {text}", file=sys.stderr)
        failed += len(errors)
        done += len(chunk)
        append_rows([finish_row(a, reserves[a["id"]], props[a["id"]], local[a["id"]]) for a in chunk if a["id"] in props], args.out)
        print(f"{done}/{len(todo)} alerts sampled", file=sys.stderr)

    if args.dry_run or args.workers <= 1:
        for chunk in chunks:
            save(*work(chunk))
    else:
        # Requests run in threads; only this (main) thread writes the CSV, so rows never interleave.
        from concurrent.futures import ThreadPoolExecutor, as_completed

        with ThreadPoolExecutor(max_workers=args.workers) as pool:
            for fut in as_completed([pool.submit(work, c) for c in chunks]):
                save(*fut.result())

    labels = []
    if args.out.exists():
        with args.out.open(encoding="utf-8") as fh:
            labels = [r["label"] for r in csv.DictReader(fh)]
    print(
        f"Wrote {args.out}: {len(labels)} rows, {labels.count('1')} real fires, {labels.count('0')} false/non-forest, "
        f"{labels.count('')} unlabelled" + (f"; {failed} failed (re-run to retry)" if failed else ""),
        file=sys.stderr,
    )
    if args.dry_run:
        print("Dry run only: synthetic data, not for training or the paper.", file=sys.stderr)
    return 0 if not failed else 1


if __name__ == "__main__":
    raise SystemExit(main())
