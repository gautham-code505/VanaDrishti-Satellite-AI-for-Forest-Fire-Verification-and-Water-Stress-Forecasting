"""Validate ml/outputs/mock_*.json and, when they exist, the real output files against ml/CONTRACT.md."""
import json
import math
import re
from datetime import date
from pathlib import Path

import pytest

OUT = Path(__file__).resolve().parents[1] / "outputs"
RESERVES = {"Mudumalai", "Sathyamangalam", "Anamalai", "Bandipur", "Nagarhole"}
LABELS = {"verified", "uncertain", "likely_false"}
WEEK_RE = re.compile(r"^\d{4}-W(0[1-9]|[1-4]\d|5[0-3])$")
CELL_RE = re.compile(r"^[A-Z]{3}_\d{4}$")
# Loose bounding box around the five Western Ghats reserves
LAT_RANGE, LNG_RANGE = (10.0, 12.6), (75.8, 77.8)


def load(name):
    path = OUT / name
    if not path.exists():
        pytest.skip(f"{name} not generated - run: python ml/tools/make_mocks.py")
    return json.loads(path.read_text())


@pytest.fixture(params=["mock_", ""], ids=["mock", "real"])
def prefix(request):
    """Every contract test runs on the mock files and on the real files (skipped until generated)."""
    return request.param


def is_num(x):
    return isinstance(x, (int, float)) and not isinstance(x, bool)


def km_between(lat1, lng1, lat2, lng2):
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


# ---------- alerts_verified ----------
ALERT_KEYS = {"id", "lat", "lng", "date", "reserve", "source", "p_fire", "ci_low", "ci_high", "label", "top_reasons"}


def test_alerts_schema_and_ranges(prefix):
    alerts = load(f"{prefix}alerts_verified.json")
    assert isinstance(alerts, list) and (len(alerts) == 20 if prefix else len(alerts) > 0)
    ids = set()
    for a in alerts:
        assert set(a) == ALERT_KEYS, f"wrong keys in {a.get('id')}"
        assert isinstance(a["id"], str) and a["id"] not in ids
        ids.add(a["id"])
        assert is_num(a["lat"]) and LAT_RANGE[0] <= a["lat"] <= LAT_RANGE[1]
        assert is_num(a["lng"]) and LNG_RANGE[0] <= a["lng"] <= LNG_RANGE[1]
        assert round(a["lat"], 3) == a["lat"] and round(a["lng"], 3) == a["lng"], "rounded to 3 decimals"
        date.fromisoformat(a["date"])
        assert a["reserve"] in RESERVES
        assert isinstance(a["source"], str) and a["source"]
        for k in ("p_fire", "ci_low", "ci_high"):
            assert is_num(a[k]) and 0.0 <= a[k] <= 1.0
        assert a["ci_low"] <= a["p_fire"] <= a["ci_high"]
        assert a["label"] in LABELS
        assert isinstance(a["top_reasons"], list) and len(a["top_reasons"]) == 3
        assert all(isinstance(r, str) and r.strip() for r in a["top_reasons"])


def test_alerts_cover_both_reserves(prefix):
    reserves = {a["reserve"] for a in load(f"{prefix}alerts_verified.json")}
    assert {"Mudumalai", "Sathyamangalam"} <= reserves


# ---------- water_grid ----------
CELL_KEYS = {"cell_id", "reserve", "week", "stress_0_1", "days_to_dry", "ci_days", "n_sources"}


def test_grid_schema_and_ranges(prefix):
    grid = load(f"{prefix}water_grid.geojson")
    assert grid["type"] == "FeatureCollection"
    feats = grid["features"]
    assert len(feats) == 30 if prefix else len(feats) > 0
    ids = set()
    for f in feats:
        assert f["type"] == "Feature"
        p = f["properties"]
        assert set(p) == CELL_KEYS, f"wrong keys in {p.get('cell_id')}"
        assert CELL_RE.match(p["cell_id"]) and p["cell_id"] not in ids
        ids.add(p["cell_id"])
        assert p["reserve"] in RESERVES
        assert WEEK_RE.match(p["week"])
        assert is_num(p["stress_0_1"]) and 0.0 <= p["stress_0_1"] <= 1.0
        assert isinstance(p["n_sources"], int) and p["n_sources"] >= 0
        if p["days_to_dry"] is None:
            assert p["ci_days"] is None
        else:
            assert isinstance(p["days_to_dry"], int) and p["days_to_dry"] >= 0
            lo, hi = p["ci_days"]
            assert isinstance(lo, int) and isinstance(hi, int) and 0 <= lo <= p["days_to_dry"] <= hi


def test_grid_cells_are_1km_squares(prefix):
    for f in load(f"{prefix}water_grid.geojson")["features"]:
        geom = f["geometry"]
        assert geom["type"] == "Polygon", "water data must be cells, never points"
        ring = geom["coordinates"][0]
        assert len(ring) == 5 and ring[0] == ring[-1]
        for lng, lat in ring:
            assert LAT_RANGE[0] <= lat <= LAT_RANGE[1] and LNG_RANGE[0] <= lng <= LNG_RANGE[1]
        (w, s), (e, _), (_, n) = ring[0], ring[1], ring[2]
        width = km_between(s, w, s, e)
        height = km_between(s, w, n, w)
        assert 0.95 <= width <= 1.05, f"{f['properties']['cell_id']} width {width:.3f} km"
        assert 0.95 <= height <= 1.05, f"{f['properties']['cell_id']} height {height:.3f} km"


def test_grid_has_no_point_data(prefix):
    path = OUT / f"{prefix}water_grid.geojson"
    text = path.read_text() if path.exists() else ""
    if not text:
        pytest.skip("grid not generated")
    assert '"Point"' not in text and '"MultiPoint"' not in text
    for f in json.loads(text)["features"]:
        assert not {"lat", "lng", "lon", "latitude", "longitude"} & set(f["properties"])


def test_grid_covers_both_reserves(prefix):
    reserves = {f["properties"]["reserve"] for f in load(f"{prefix}water_grid.geojson")["features"]}
    assert {"Mudumalai", "Sathyamangalam"} <= reserves


# ---------- tanker_list ----------
TANKER_KEYS = {"rank", "cell_id", "reserve", "days_to_dry", "stress_0_1"}


def test_tanker_list_matches_grid(prefix):
    tankers = load(f"{prefix}tanker_list.json")
    cells = {f["properties"]["cell_id"]: f["properties"] for f in load(f"{prefix}water_grid.geojson")["features"]}
    assert len(tankers) == 10
    assert [t["rank"] for t in tankers] == list(range(1, 11))
    for t in tankers:
        assert set(t) == TANKER_KEYS
        cell = cells.get(t["cell_id"])
        assert cell is not None, f"{t['cell_id']} not in grid"
        assert t["reserve"] == cell["reserve"]
        assert t["days_to_dry"] == cell["days_to_dry"] and t["days_to_dry"] is not None
        assert t["stress_0_1"] == cell["stress_0_1"]
    days = [t["days_to_dry"] for t in tankers]
    assert days == sorted(days), "most urgent (fewest days to dry) first"
