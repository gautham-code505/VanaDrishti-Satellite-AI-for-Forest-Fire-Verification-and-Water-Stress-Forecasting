"""Live fire feed: fetch new FIRMS VIIRS detections, score them with the packaged verifier, send them to the app.

Runs every 3 hours on GitHub Actions (.github/workflows/firms.yml). Each run:
  1. fetches the last 2 days of VIIRS near-real-time detections (S-NPP, NOAA-20, NOAA-21) over the study area;
  2. keeps detections inside, or within 5 km of, a reserve (the server routes them; it rejects anything farther);
  3. samples the same features the model was trained on in Earth Engine. Live weather: ERA5-Land arrives a few days
     late, so the newest available day is used and `details.weatherLagDays` says how old it is;
  4. scores each detection: Venn-Abers probability + interval, 90% conformal label, 3 SHAP reasons;
  5. POSTs them to /api/ingest as source "firms" (records already sent are skipped by the server).
If Earth Engine fails, the detections are still sent, unscored (`details.scored: false`); the next run re-sends them
scored and the server updates them.

Environment (GitHub): secrets FIRMS_MAP_KEY, VD_INGEST_KEY_FIRMS; variables VD_API_URL, EE_PROJECT; Earth Engine signs in
keylessly through Workload Identity Federation (google-github-actions/auth), or EE_SERVICE_ACCOUNT_KEY if keys are allowed.

Usage (run from ml/):
  python -m fire_verifier.live --dry-run       # synthetic detections + synthetic features, prints records, sends nothing
  python -m fire_verifier.live                 # the real thing
  python -m fire_verifier.live --no-send       # real fetch and scoring, print instead of sending
"""

from __future__ import annotations

import argparse
import csv
import gzip
import io
import json
import math
import os
import random
import sys
import urllib.error
import urllib.request
from collections import defaultdict
from dataclasses import asdict
from datetime import date, datetime, timedelta, timezone
from functools import lru_cache
from pathlib import Path
from typing import Callable, Sequence

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import numpy as np

from common.reserves import STUDY_BBOX
from fire_verifier import train
from fire_verifier.build_dataset import (
    CHUNK, EE_FEATURES, NEIGHBOUR_DAYS, NEIGHBOUR_KM, finish_row, km_between, synthetic_ee_props,
)
from fire_verifier.load_firms import API, clean_map_key, parse_rows, redact, synthetic_alerts
from fire_verifier.package_model import bundle_dir, find_bundle

NRT_SOURCES = ("VIIRS_SNPP_NRT", "VIIRS_NOAA20_NRT", "VIIRS_NOAA21_NRT")
FETCH_DAYS = 2
BUFFER_KM = 5.0  # same margin the server routes with
MAX_RECORDS = 1000  # server limit per call
ERA5_LOOKBACK_DAYS = 21
LANDCOVER_DETAILS = ("lc_point",)
# Model inputs stored on each event (details.features) so field verdicts become training rows as the model saw them.
INPUT_COLUMNS = [f for f in train.MODEL_FEATURES if not f.startswith("wind_dir_")] + ["wind_dir"]


# --- Model bundle -----------------------------------------------------------------------------


class Bundle:
    def __init__(self, path: Path):
        import lightgbm as lgb

        self.meta = json.loads((path / "meta.json").read_text(encoding="utf-8"))
        if self.meta["features"] != train.MODEL_FEATURES:
            raise SystemExit("Model bundle features differ from train.py: re-run fire_verifier.package_model.")
        self.booster = lgb.Booster(model_str=(path / "model.txt").read_text(encoding="utf-8"))
        cal = json.loads((path / "calibration.json").read_text(encoding="utf-8"))
        self.cal_scores, self.cal_y = np.array(cal["scores"]), np.array(cal["labels"])
        self.version = self.meta["version"]
        self.alpha = self.meta["alpha"]
        self.history = _read_history(path / "history.csv.gz")


def _read_history(path: Path) -> dict[tuple[int, int], list[tuple[float, float, int]]]:
    """Past detections on a ~1 km grid: (cell) -> [(lat, lng, year)]."""
    grid: dict[tuple[int, int], list[tuple[float, float, int]]] = defaultdict(list)
    with gzip.open(path, "rt", encoding="utf-8") as fh:
        for r in csv.DictReader(fh):
            lat, lng = float(r["lat"]), float(r["lng"])
            grid[(int(lat / 0.01), int(lng / 0.01))].append((lat, lng, int(r["date"][:4])))
    return grid


# --- Pure steps (tested) ----------------------------------------------------------------------


def external_id(a: dict) -> str:
    """Stable id for one detection: same pixel, overpass and satellite → same id on every run."""
    return f"{a['source']}_{a['date']}_{a['time']}_{a['satellite']}_{a['lat']:.3f}_{a['lng']:.3f}"


def near_reserves(alerts: Sequence[dict], km: float = BUFFER_KM) -> list[dict]:
    """Detections inside or within `km` of a reserve outline (bbox test, then distance to the outline)."""
    from common.reserves import local_reserve_lookup

    lookup = local_reserve_lookup()
    outlines = _outline_rings()
    keep = []
    for a in alerts:
        if lookup is not None and lookup(a["lat"], a["lng"]) is not None:
            keep.append(a)
        elif any(_km_to_ring(a["lat"], a["lng"], ring) <= km for ring in outlines):
            keep.append(a)
    return keep


@lru_cache(maxsize=1)
def _outline_rings() -> tuple:
    path = Path(__file__).resolve().parents[1] / "common" / "reserve_boundaries.geojson"
    rings = []
    for f in json.loads(path.read_text(encoding="utf-8"))["features"]:
        g = f["geometry"]
        polys = [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]
        rings.extend(tuple(map(tuple, poly[0])) for poly in polys)
    return tuple(rings)


def _km_to_ring(lat: float, lng: float, ring) -> float:
    kx, ky = 111.32 * math.cos(math.radians(lat)), 110.57
    best = float("inf")
    for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
        ax, ay, bx, by = (x1 - lng) * kx, (y1 - lat) * ky, (x2 - lng) * kx, (y2 - lat) * ky
        dx, dy = bx - ax, by - ay
        t = 0.0 if dx == dy == 0 else max(0.0, min(1.0, -(ax * dx + ay * dy) / (dx * dx + dy * dy)))
        best = min(best, math.hypot(ax + t * dx, ay + t * dy))
    return best


def local_features(alerts: Sequence[dict], history) -> dict[str, dict]:
    """Same definitions as build_dataset.local_features: detections within 1 km on ±1 day (this batch) and in
    earlier years (packaged history)."""
    grid = defaultdict(list)
    for a in alerts:
        grid[(int(a["lat"] / 0.01), int(a["lng"] / 0.01))].append(a)
    out = {}
    for a in alerts:
        d = date.fromisoformat(a["date"])
        gi, gj = int(a["lat"] / 0.01), int(a["lng"] / 0.01)
        same = prev = 0
        for di in (-1, 0, 1):
            for dj in (-1, 0, 1):
                for b in grid[(gi + di, gj + dj)]:
                    if b["id"] != a["id"] and km_between(a["lat"], a["lng"], b["lat"], b["lng"]) <= NEIGHBOUR_KM \
                            and abs((date.fromisoformat(b["date"]) - d).days) <= NEIGHBOUR_DAYS:
                        same += 1
                for lat, lng, year in history.get((gi + di, gj + dj), ()):
                    if year < d.year and km_between(a["lat"], a["lng"], lat, lng) <= NEIGHBOUR_KM:
                        prev += 1
        out[a["id"]] = {"n_same_fire_1km": same, "n_prev_years_1km": prev, "month": d.month,
                        "doy": d.timetuple().tm_yday}
    return out


def score(rows: Sequence[dict], bundle: Bundle) -> list[dict]:
    """p_fire, interval, label and reasons for feature rows (same maths as train.run)."""
    X = train.feature_matrix(rows)
    raw = bundle.booster.predict(X)
    va = train.venn_abers(bundle.cal_scores, bundle.cal_y, raw)
    pv = train.mondrian_pvalues(bundle.cal_scores, bundle.cal_y, raw)
    contrib = bundle.booster.predict(X, pred_contrib=True)[:, :-1]
    out = []
    for i in range(len(rows)):
        label = train.conformal_label(pv[i, 0], pv[i, 1], bundle.alpha)
        out.append({"p_fire": round(float(va[i, 2]), 2), "ci_low": math.floor(float(va[i, 0]) * 100) / 100,
                    "ci_high": math.ceil(float(va[i, 1]) * 100) / 100, "label": label,
                    "reasons": train.top_reasons(contrib[i], X[i], label)})
    return out


def input_features(row: dict) -> dict:
    """The model's inputs for one row: numbers (None if missing) and wind_dir as a compass word."""
    out = {}
    for c in INPUT_COLUMNS:
        v = row.get(c)
        if c == "wind_dir":
            out[c] = v or None
            continue
        try:
            f = float(v)
            out[c] = None if math.isnan(f) else round(f, 4)
        except (TypeError, ValueError):
            out[c] = None
    return out


def to_record(a: dict, s: dict | None, version: str | None, weather_lag: int | None,
              features: dict | None = None, shadow: dict | None = None) -> dict:
    """One /api/ingest record (ml/CONTRACT.md, "Ingest")."""
    words = {"verified": "verified", "uncertain": "uncertain", "likely_false": "likely false"}
    details = {"satellite": a["source"], "frp": a["frp"], "acqTime": a["time"], "firmsConfidence": a["confidence"],
               "scored": s is not None}
    rec = {"externalId": a["id"], "type": "fire_hotspot", "observedAt": a["date"], "lat": a["lat"], "lng": a["lng"]}
    if s is None:
        rec.update(title=f"New fire detection ({a['confidence']} confidence)", details=details)
        return rec
    details.update(reasons=s["reasons"])
    if features is not None:
        details["features"] = features
    if shadow is not None:
        details["shadow"] = shadow
    if weather_lag is not None:
        details["weatherLagDays"] = weather_lag
    rec.update(title=f"Fire alert, {words[s['label']]} ({round(s['p_fire'] * 100)}%)", confidence=s["p_fire"],
               confidenceLow=s["ci_low"], confidenceHigh=s["ci_high"], confidenceMethod="venn_abers",
               label=s["label"], modelVersion=version, details=details)
    return rec


def build_records(alerts: Sequence[dict], bundle: Bundle | None,
                  sampler: Callable[[Sequence[dict]], tuple[dict[str, dict], int | None]] | None,
                  shadow: Bundle | None = None) -> list[dict]:
    """Detections → ingest records. sampler(alerts) → ({id: Earth Engine props}, weather lag days).

    With a shadow bundle, each scored record also gets details.shadow (never shown; compared in the Model Room)."""
    if not alerts:
        return []
    props, lag = {}, None
    if bundle is not None and sampler is not None:
        try:
            props, lag = sampler(alerts)
        except Exception as err:  # Earth Engine down or quota: send unscored, the next run scores them
            print(f"Earth Engine sampling failed ({type(err).__name__}); sending unscored", file=sys.stderr)
    local = local_features(alerts, bundle.history if bundle else {})
    scored_alerts = [a for a in alerts if a["id"] in props]
    rows = [finish_row(a, "", props[a["id"]], local[a["id"]]) for a in scored_alerts]
    ids = [a["id"] for a in scored_alerts]
    scores = dict(zip(ids, score(rows, bundle))) if rows else {}
    feats = {i: input_features(r) for i, r in zip(ids, rows)}
    shadows = {}
    if shadow is not None and rows:
        shadows = {i: {"version": shadow.version, "pFire": s["p_fire"], "label": s["label"]}
                   for i, s in zip(ids, score(rows, shadow))}
    return [to_record(a, scores.get(a["id"]), bundle.version if bundle else None, lag, feats.get(a["id"]),
                      shadows.get(a["id"])) for a in alerts]


def active_versions(api_url: str | None, key: str | None) -> dict:
    """{"live", "shadow"} from the app; {} if it can't be reached (then the committed bundle is used)."""
    if not api_url or not key:
        return {}
    req = urllib.request.Request(api_url.rstrip("/") + "/api/models/active?family=FIRE", headers={"X-Ingest-Key": key})
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:  # noqa: S310 (our own API)
            return json.loads(resp.read())
    except (urllib.error.URLError, TimeoutError, ValueError) as err:
        print(f"Could not ask the app which model is live ({type(err).__name__}); using the committed one",
              file=sys.stderr)
        return {}


def load_bundles(active: dict) -> tuple[Bundle, Bundle | None]:
    """Live bundle (falls back to ml/models/fire_verifier/) and the shadow bundle if its files are in the repo."""
    live_path = find_bundle(active.get("live"))
    if active.get("live") and live_path is None:
        print(f"Live model {active['live']} is not in the repo; using the committed one", file=sys.stderr)
    live = Bundle(live_path or bundle_dir())
    shadow_path = find_bundle(active.get("shadow"))
    if active.get("shadow") and shadow_path is None:
        print(f"Shadow model {active['shadow']} is not in the repo; no shadow scores this run", file=sys.stderr)
    shadow = Bundle(shadow_path) if shadow_path and shadow_path != (live_path or bundle_dir()) else None
    return live, shadow


# --- Network ----------------------------------------------------------------------------------


def fetch_nrt(key: str, source: str, days: int = FETCH_DAYS, today: date | None = None) -> str:
    today = today or datetime.now(timezone.utc).date()
    start = today - timedelta(days=days - 1)
    url = API.format(key=key, source=source, bbox=",".join(str(v) for v in STUDY_BBOX), days=days,
                     start=start.isoformat())
    try:
        with urllib.request.urlopen(url, timeout=60) as resp:  # noqa: S310 (fixed https host)
            return resp.read().decode("utf-8")
    except urllib.error.URLError as err:
        raise SystemExit(f"FIRMS request failed for {source}: {redact(str(err), key)}") from None


def detections(texts: dict[str, str]) -> list[dict]:
    """FIRMS CSV texts by source → unique detection dicts with stable ids."""
    seen, out = set(), []
    for source, text in texts.items():
        for alert in parse_rows(text, source):
            a = asdict(alert)
            a["id"] = external_id(a)
            if a["id"] not in seen:
                seen.add(a["id"])
                out.append(a)
    return sorted(out, key=lambda a: (a["date"], a["time"], a["id"]))


def ee_sampler(project: str):
    """Earth Engine features for live detections: pre-fire Sentinel-2, land cover, terrain, newest ERA5-Land day."""
    from common.ee_init import init_ee
    from fire_verifier import build_dataset as B

    ee = init_ee(project)
    era = ee.ImageCollection(B.ERA5_DAILY)

    def sample_feature(f):
        point = f.geometry()
        buf = point.buffer(B.BUFFER_M)
        d = ee.Date(f.get("t"))
        pre = B._s2_indices(point.buffer(B.BG_OUTER_M), d.advance(-B.PRE_DAYS, "day"), d)
        idx = pre.select(["ndvi", "ndmi", "nbr"], ["pre_ndvi", "pre_ndmi", "pre_nbr"]).reduceRegion(
            ee.Reducer.mean(), buf, 20)
        wc = ee.ImageCollection(B.WORLDCOVER).first().select("Map")
        lc_point = wc.reduceRegion(ee.Reducer.mode(), point.buffer(15), 10).get("Map")
        fracs = ee.Image.cat(
            wc.eq(10).rename("frac_tree"), wc.eq(20).rename("frac_shrub"), wc.eq(30).rename("frac_grass"),
            wc.eq(40).rename("frac_crop"), wc.eq(50).rename("frac_built"),
        ).reduceRegion(ee.Reducer.mean(), point.buffer(B.LANDCOVER_RADIUS_M), 30)
        tiles = ee.ImageCollection(B.DEM).filterBounds(point).select("DEM")
        dem = tiles.mosaic().setDefaultProjection(tiles.first().projection())
        terrain = ee.Image.cat(dem.rename("elevation_m"), ee.Terrain.slope(dem).rename("slope_deg")).reduceRegion(
            ee.Reducer.first(), point, 30)
        latest = era.filterDate(d.advance(-ERA5_LOOKBACK_DAYS, "day"), d.advance(1, "day")).sort(
            "system:time_start", False).first()
        wd = ee.Date(ee.Image(latest).get("system:time_start"))
        day_vals = ee.Image(latest).select(
            ["temperature_2m_max", "dewpoint_temperature_2m", "u_component_of_wind_10m", "v_component_of_wind_10m"],
            ["t2m_max_k", "dew_k", "u10", "v10"]).reduceRegion(ee.Reducer.first(), point, 11_132)
        # Training: rain over the 7 / 30 days BEFORE the alert day. Live: the same window when that weather exists,
        # else the 7 / 30 days up to the newest available day.
        end = ee.Date(ee.Algorithms.If(wd.advance(1, "day").millis().lt(d.millis()), wd.advance(1, "day"), d))
        rain = era.filterDate(end.advance(-7, "day"), end).select("total_precipitation_sum").sum() \
            .rename("rain_7d_m").addBands(
            era.filterDate(end.advance(-30, "day"), end).select("total_precipitation_sum").sum()
            .rename("rain_30d_m")).reduceRegion(ee.Reducer.first(), point, 11_132)
        props = ee.Dictionary(fracs).combine(terrain).combine(day_vals).combine(rain).combine(idx)
        props = B._set_if_present(props, "lc_point", lc_point)
        lag = d.difference(wd, "day").round()
        return ee.Feature(None, ee.Dictionary(props).set("id", f.get("id")).set("weather_lag", lag))

    def sampler(alerts: Sequence[dict]) -> tuple[dict[str, dict], int | None]:
        props: dict[str, dict] = {}
        for i in range(0, len(alerts), CHUNK):
            chunk = alerts[i:i + CHUNK]
            fc = ee.FeatureCollection([ee.Feature(ee.Geometry.Point([a["lng"], a["lat"]]),
                                                  {"id": a["id"], "t": ee.Date(a["date"]).millis()}) for a in chunk])
            for feat in fc.map(sample_feature).getInfo()["features"]:
                props[feat["properties"]["id"]] = feat["properties"]
        lags = [p.get("weather_lag") for p in props.values() if p.get("weather_lag") is not None]
        return props, int(max(lags)) if lags else None

    return sampler


def send(api_url: str, key: str, run_id: str, version: str | None, records: list[dict]) -> list[dict]:
    """POST in batches of 1000; returns the server's IngestRun for each batch."""
    runs = []
    for n, i in enumerate(range(0, max(len(records), 1), MAX_RECORDS)):
        body = json.dumps({"sourceId": "firms", "runId": f"{run_id}-{n}", "version": version,
                           "records": records[i:i + MAX_RECORDS]}).encode()
        req = urllib.request.Request(api_url.rstrip("/") + "/api/ingest", data=body, method="POST",
                                     headers={"Content-Type": "application/json", "X-Ingest-Key": key})
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:  # noqa: S310 (our own API)
                runs.append(json.loads(resp.read()))
        except urllib.error.HTTPError as err:
            raise SystemExit(f"Ingest refused ({err.code}): {err.read().decode(errors='replace')[:300]}") from None
    return runs


# --- Main -------------------------------------------------------------------------------------


def main(argv: Sequence[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--dry-run", action="store_true", help="synthetic detections and features; sends nothing")
    ap.add_argument("--no-send", action="store_true", help="print records instead of sending")
    ap.add_argument("--project", default=os.environ.get("EE_PROJECT"))
    ap.add_argument("--days", type=int, choices=range(1, 6), default=FETCH_DAYS,
                    help="how far back to fetch (more than the default re-sends missed days)")
    a = ap.parse_args(argv)

    if a.dry_run:
        path = bundle_dir(dry_run=True)
        if not (path / "model.txt").exists():
            path = bundle_dir()
        bundle = Bundle(path)
        alerts = [{**asdict(x), "id": external_id(asdict(x))} for x in synthetic_alerts(seed=7, n=30)]
        rng = random.Random(7)
        records = build_records(near_reserves(alerts), bundle, lambda al: ({x["id"]: synthetic_ee_props(rng, x)
                                                                            for x in al}, 4))
        print(json.dumps(records[:3], indent=1))
        print(f"{len(records)} records (dry run, nothing sent)")
        return 0

    key = clean_map_key(os.environ.get("FIRMS_MAP_KEY"))
    api, ingest_key = os.environ.get("VD_API_URL"), os.environ.get("VD_INGEST_KEY_FIRMS")
    bundle, shadow = load_bundles(active_versions(api, ingest_key))
    print(f"Live model {bundle.version}; shadow {shadow.version if shadow else 'none'}")
    texts = {src: fetch_nrt(key, src, a.days) for src in NRT_SOURCES}
    alerts = near_reserves(detections(texts))
    print(f"{len(alerts)} detections near the reserves in the last {a.days} days")
    # Sign in to Earth Engine every run (even with nothing to score) so a broken sign-in shows up at once.
    sampler = ee_sampler(a.project) if a.project else None
    if sampler is None:
        print("EE_PROJECT not set: sending unscored detections", file=sys.stderr)
    records = build_records(alerts, bundle, sampler, shadow)
    if a.no_send:
        print(json.dumps(records[:5], indent=1))
        return 0
    if not api or not ingest_key:
        raise SystemExit("Set VD_API_URL and VD_INGEST_KEY_FIRMS to send.")
    run_id = "firms-" + datetime.now(timezone.utc).strftime("%Y-%m-%dT%H")
    # An empty batch is still sent: it records the run and keeps the source's lastSuccessAt fresh in quiet months.
    for run in send(api, ingest_key, run_id, bundle.version, records):
        print(json.dumps({k: run[k] for k in ("status", "received", "created", "merged", "updated", "skipped",
                                               "rejected")}))
        if run["status"] == "failed":
            return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
