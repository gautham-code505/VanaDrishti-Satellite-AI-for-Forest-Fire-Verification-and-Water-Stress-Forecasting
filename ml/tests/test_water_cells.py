"""Tests for the 1 km water-cell builder: periods, ids, grid safety, dry-run outputs and resume."""
import csv
import json
import math
import re
import sys
from datetime import date, timedelta

import pytest

from water_forecast import build_cells as bc

CELL_RE = re.compile(r"^[A-Z]{3}_\d{4}$")


def test_periods_cover_season_contiguously():
    ps = bc.periods(2024)
    assert ps[0][1] == date(2024, 1, 1)
    assert ps[-1][2] <= date(2024, 6, 11)  # end is exclusive: season ends by 10 June
    assert [p[0] for p in ps] == list(range(len(ps)))
    for (_, s1, e1), (_, s2, _) in zip(ps, ps[1:]):
        assert e1 == s2
    assert all((e - s).days == bc.PERIOD_DAYS for _, s, e in ps)  # no short trailing period


def test_every_year_has_ten_full_periods():
    assert {len(bc.periods(y)) for y in bc.YEARS} == {10}


def test_period_rows_fraction_bounds_and_missing_weather():
    props = {"cell_id": "MUD_0001", "cell_m2": 400_000.0}
    for i, _, _ in bc.periods(2024):
        props.update({f"water_m2_{i}": 2_000.0, f"valid_m2_{i}": 400_050.0, f"s1_m2_{i}": 100_000.0,
                      f"rain_mm_{i}": 3.04, f"pet_mm_{i}": 120.0, f"t2m_c_{i}": 25.0})
    props.pop("t2m_c_0")
    rows = bc.period_rows(props, "Mudumalai", 2024)
    assert len(rows) == len(bc.periods(2024)) and list(rows[0]) == bc.PERIOD_FIELDS
    assert rows[0]["valid_frac"] == 1.0  # edge rounding never pushes it above 1
    assert rows[0]["s1_frac"] == 0.25 and rows[0]["rain_mm"] == 3.0
    assert rows[0]["t2m_c"] is None and rows[1]["t2m_c"] == 25.0


def test_period_rows_empty_cell_gives_zeros():
    rows = bc.period_rows({"cell_id": "MUD_0002", "cell_m2": 0.0}, "Mudumalai", 2024)
    assert all(r["valid_frac"] == 0.0 and r["s1_frac"] == 0.0 and r["water_m2"] == 0.0 for r in rows)


def test_number_cells_is_north_to_south_then_west_to_east():
    cents = [(11.50, 76.60), (11.60, 76.50), (11.60, 76.40), (11.50, 76.50)]
    assert bc.number_cells(cents, "MUD") == ["MUD_0004", "MUD_0002", "MUD_0001", "MUD_0003"]
    with pytest.raises(ValueError):
        bc.number_cells([(0.0, 0.0)] * 10_000, "MUD")


def test_write_grid_refuses_points_and_drops_extra_properties(tmp_path):
    ring = [[76.5, 11.5], [76.51, 11.5], [76.51, 11.51], [76.5, 11.51], [76.5, 11.5]]
    poly = {"type": "Feature", "geometry": {"type": "Polygon", "coordinates": [ring]},
            "properties": {"cell_id": "MUD_0001", "reserve": "Mudumalai", "area_in_reserve_m2": 1e6,
                           "footprint_m2": 5e3, "n_sources": 2, "lat": 11.5}}
    bc.write_grid([poly], tmp_path / "g.geojson")
    props = json.loads((tmp_path / "g.geojson").read_text())["features"][0]["properties"]
    assert set(props) == set(bc.GRID_PROPS)  # the stray "lat" never reaches disk
    point = {"type": "Feature", "geometry": {"type": "Point", "coordinates": [76.5, 11.5]}, "properties": {}}
    with pytest.raises(AssertionError):
        bc.write_grid([point], tmp_path / "p.geojson")


def test_no_location_columns_in_tables():
    banned = {"lat", "lng", "lon", "latitude", "longitude", "x", "y", "geometry", "centroid"}
    assert not banned & set(bc.PERIOD_FIELDS) and not banned & set(bc.JRC_FIELDS) and not banned & set(bc.GRID_PROPS)


def km(lat1, lng1, lat2, lng2):
    p1, p2 = math.radians(lat1), math.radians(lat2)
    a = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lng2 - lng1) / 2) ** 2
    return 2 * 6371.0 * math.asin(math.sqrt(a))


@pytest.fixture()
def dry_outputs(tmp_path, monkeypatch):
    monkeypatch.setitem(sys.modules, "ee", None)  # proves no Earth Engine call happens
    monkeypatch.setattr(bc, "OUTPUTS", tmp_path)
    assert bc.main(["--dry-run"]) == 0
    return bc.paths(True)


def test_dry_run_grid_is_1km_cells_with_contract_ids(dry_outputs):
    feats = json.loads(dry_outputs["grid"].read_text())["features"]
    assert {f["properties"]["reserve"] for f in feats} == set(bc.RESERVES)
    ids = [f["properties"]["cell_id"] for f in feats]
    assert len(ids) == len(set(ids)) and all(CELL_RE.match(i) for i in ids)
    for f in feats:
        assert f["geometry"]["type"] == "Polygon"
        (w, s), (e, _), (_, n) = f["geometry"]["coordinates"][0][:3]
        assert 0.95 <= km(s, w, s, e) <= 1.05 and 0.95 <= km(s, w, n, w) <= 1.05


def test_dry_run_period_and_jrc_tables(dry_outputs):
    grid_ids = {f["properties"]["cell_id"] for f in json.loads(dry_outputs["grid"].read_text())["features"]}
    rows = list(csv.DictReader(dry_outputs["periods"].open(encoding="utf-8")))
    assert list(rows[0]) == bc.PERIOD_FIELDS
    assert {r["cell_id"] for r in rows} == grid_ids
    n_periods = len(bc.periods(2024))
    assert len(rows) == len(grid_ids) * len(bc.YEARS) * n_periods
    for r in rows[:500]:
        assert 0.0 <= float(r["valid_frac"]) <= 1.0 and 0.0 <= float(r["s1_frac"]) <= 1.0
        assert float(r["water_m2"]) >= 0.0
        assert date.fromisoformat(r["period_end"]) >= date.fromisoformat(r["period_start"])

    jrc = list(csv.DictReader(dry_outputs["jrc"].open(encoding="utf-8")))
    assert list(jrc[0]) == bc.JRC_FIELDS
    assert max(int(r["year"]) for r in jrc) == bc.JRC_LAST_YEAR  # JRC monthly history ends in 2021


def test_rerun_resumes_without_duplicates(dry_outputs):
    before = dry_outputs["periods"].read_text()
    assert bc.main(["--dry-run"]) == 0
    assert dry_outputs["periods"].read_text() == before


def test_periods_step_without_grid_reports_failure(tmp_path, monkeypatch):
    monkeypatch.setitem(sys.modules, "ee", None)
    monkeypatch.setattr(bc, "OUTPUTS", tmp_path)
    assert bc.main(["--dry-run", "--step", "periods"]) == 1


def test_dry_run_paths_never_match_real_paths():
    real, dry = bc.paths(False), bc.paths(True)
    assert not set(real.values()) & set(dry.values())
