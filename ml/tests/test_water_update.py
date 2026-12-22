"""The scheduled water forecast: which period is usable, when to do nothing, and when to refuse to publish."""
import json
from datetime import date

import pytest

from water_forecast import build_cells as bc
from water_forecast import update as up


@pytest.mark.parametrize("today,expected", [
    (date(2026, 12, 22), None),  # after the season
    (date(2027, 1, 20), None),
    (date(2027, 3, 14), None),   # period 3 ended 5 March: 9 days old
    (date(2027, 3, 15), 3),
    (date(2027, 4, 1), 4),
    (date(2027, 6, 10), 8),      # never past the last issue period
    (date(2027, 7, 5), None),
])
def test_latest_period(today, expected):
    assert up.latest_period(today) == expected


def _rows(cells=("A_1", "A_2"), t=3, valid=1.0):
    return [{"cell_id": c, "period": i, "valid_frac": valid} for c in cells for i in range(t + 1)]


def test_check_accepts_complete_rows():
    up.check(_rows(), {"A_1", "A_2"}, 3)


@pytest.mark.parametrize("rows", [_rows(cells=("A_1",)), _rows(t=2), _rows(valid=0.2)])
def test_check_refuses_incomplete_or_unobserved_rows(rows):
    with pytest.raises(SystemExit):
        up.check(rows, {"A_1", "A_2"}, 3)


def test_period_rows_can_stop_before_unfinished_periods():
    rows = bc.period_rows({"cell_id": "MUD_0001", "cell_m2": 1.0}, "Mudumalai", 2027, n_periods=4)
    assert [r["period"] for r in rows] == [0, 1, 2, 3]


def test_nothing_to_do_outside_season_or_when_already_published(tmp_path, monkeypatch, capsys):
    grid = tmp_path / "water_grid.geojson"
    grid.write_text(json.dumps({"features": [{"properties": {"week": "2027-W07"}}]}), encoding="utf-8")
    monkeypatch.setattr(up, "GRID_OUT", grid)
    monkeypatch.setattr(up, "fetch", lambda *a: pytest.fail("must not call Earth Engine"))
    assert up.main(["--as-of", "2026-12-22"]) == 0
    assert up.main(["--as-of", "2027-03-15"]) == 0  # period 3 starts 18 February = week 7
    assert capsys.readouterr().out.count("Nothing to do") == 2


def _setup(tmp_path, monkeypatch, fetch):
    """A small synthetic history and published grid, built with the dry-run generators."""
    import csv
    import gzip
    import random

    cells = bc.synthetic_grid(random.Random(1), "Mudumalai", n_side=8)
    hist = tmp_path / "history"
    hist.mkdir()
    (hist / "grid.geojson").write_text(json.dumps({"type": "FeatureCollection", "features": cells}), encoding="utf-8")
    with gzip.open(hist / "periods.csv.gz", "wt", encoding="utf-8", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=bc.PERIOD_FIELDS)
        w.writeheader()
        for year in range(2019, 2026):
            for c in cells:
                w.writerows(bc.synthetic_periods(random.Random(f"{c['properties']['cell_id']}{year}"), c, year))
    grid_out, tankers = tmp_path / "water_grid.geojson", tmp_path / "tanker_list.json"
    grid_out.write_text(json.dumps({"features": [
        {"properties": {"cell_id": c["properties"]["cell_id"], "week": "2025-W14"}} for c in cells]}), encoding="utf-8")
    monkeypatch.setattr(up, "HISTORY", hist)
    monkeypatch.setattr(up, "GRID_OUT", grid_out)
    monkeypatch.setattr(up, "TANKERS_OUT", tankers)
    monkeypatch.setattr(up, "fetch", fetch(cells))
    return grid_out, tankers


def test_publishes_a_forecast_for_the_new_week(tmp_path, monkeypatch):
    import random

    def fetch(cells):
        return lambda project, year, n, by_reserve: [
            r for c in cells
            for r in bc.synthetic_periods(random.Random(f"{c['properties']['cell_id']}{year}"), c, year)[:n]]

    grid_out, tankers = _setup(tmp_path, monkeypatch, fetch)
    assert up.main(["--as-of", "2027-03-15"]) == 0
    feats = json.loads(grid_out.read_text(encoding="utf-8"))["features"]
    assert {f["properties"]["week"] for f in feats} == {"2027-W07"}
    assert any(f["properties"]["days_to_dry"] is not None for f in feats)
    assert json.loads(tankers.read_text(encoding="utf-8"))


def test_keeps_the_old_forecast_when_the_fetch_is_incomplete(tmp_path, monkeypatch):
    grid_out, _ = _setup(tmp_path, monkeypatch, lambda cells: lambda *a: [])
    before = grid_out.read_text(encoding="utf-8")
    with pytest.raises(SystemExit):
        up.main(["--as-of", "2027-03-15"])
    assert grid_out.read_text(encoding="utf-8") == before
