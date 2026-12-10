"""Dry-season stress: leave-year-out percentile scores, cell lookup for fires, index checks, forecast skill."""
import csv
import random

import numpy as np
import pytest

from stress import build_features as bf
from stress import index as ix
from stress import train as st
from water_forecast import build_cells as bc


def _row(cell, year, period, ndmi=None, lst=None, rain=None, water=None, fires=0, reserve="Mudumalai"):
    return {"cell_id": cell, "reserve": reserve, "year": year, "period": period, "period_start": "",
            "ndmi": ndmi, "lst_c": lst, "rain60_mm": rain, "fires": fires, "water_frac": water}


def test_scores_use_other_years_only_and_direction():
    rows = [_row("C1", 2019 + k, 0, ndmi=0.1 * k, lst=30 + k, rain=100 - 10 * k) for k in range(5)]
    ix.percentile_scores(rows)
    driest = rows[0]  # lowest NDMI, coolest, wettest
    assert driest["scores"]["ndmi"] == 1.0 and driest["scores"]["lst"] == 0.0 and driest["scores"]["rain"] == 0.0
    assert rows[4]["scores"]["lst"] == 1.0 and rows[4]["scores"]["rain"] == 1.0
    assert driest["scores"]["water"] is None and driest["index"] == round((1 + 0 + 0) / 3, 3)
    few = [_row("C2", 2019 + k, 0, ndmi=0.1 * k) for k in range(3)]  # only 2 other years
    ix.percentile_scores(few)
    assert all(r["scores"]["ndmi"] is None and r["index"] is None for r in few)


def test_ties_count_half_and_levels():
    rows = [_row("C", 2019 + k, 0, ndmi=0.2, lst=30.0) for k in range(5)]
    ix.percentile_scores(rows)
    assert rows[0]["scores"]["ndmi"] == 0.5 and rows[0]["index"] == 0.5
    assert [ix.level(v) for v in (0.85, 0.65, 0.45, 0.1, None)] == ["severe", "high", "moderate", "normal", None]


def test_water_fraction_join_uses_january_reference(tmp_path):
    f = tmp_path / "f.csv"
    w = tmp_path / "w.csv"
    with f.open("w", newline="") as fh:
        wr = csv.DictWriter(fh, fieldnames=bf.FIELDS)
        wr.writeheader()
        for i in range(5):
            wr.writerow({"cell_id": "A", "reserve": "Mudumalai", "year": 2024, "period": i, "period_start": "",
                         "ndmi": 0.1, "lst_c": 30, "rain60_mm": 10, "fires": 0})
            wr.writerow({"cell_id": "B", "reserve": "Mudumalai", "year": 2024, "period": i, "period_start": "",
                         "ndmi": 0.1, "lst_c": 30, "rain60_mm": 10, "fires": 0})
    with w.open("w", newline="") as fh:
        wr = csv.DictWriter(fh, fieldnames=bc.PERIOD_FIELDS)
        wr.writeheader()
        for i, m2 in enumerate([10000, 10000, 10000, 5000, 4000]):
            wr.writerow({"cell_id": "A", "reserve": "Mudumalai", "year": 2024, "period": i, "water_m2": m2,
                         "valid_frac": 1.0})
            wr.writerow({"cell_id": "B", "reserve": "Mudumalai", "year": 2024, "period": i, "water_m2": 500,
                         "valid_frac": 1.0})  # below 0.2 ha: no water component
    rows = {(r["cell_id"], r["period"]): r for r in ix.load(f, w)}
    assert rows[("A", 3)]["water_frac"] == 0.5 and rows[("A", 4)]["water_frac"] == 0.4
    assert rows[("B", 3)]["water_frac"] is None


def test_fire_counts_find_the_containing_cell():
    rng = random.Random(1)
    grid = bc.synthetic_grid(rng, "Mudumalai", n_side=3)
    ring = grid[4]["geometry"]["coordinates"][0]
    lat = (ring[0][1] + ring[2][1]) / 2
    lng = (ring[0][0] + ring[2][0]) / 2
    alerts = [{"date": "2024-02-20", "lat": lat, "lng": lng}, {"date": "2024-02-21", "lat": lat, "lng": lng},
              {"date": "2024-07-01", "lat": lat, "lng": lng},  # outside the season
              {"date": "2024-02-20", "lat": 0.0, "lng": 0.0}]  # outside every cell
    counts = bf.fire_counts(alerts, grid)
    p = next(i for i, s, e in bc.periods(2024) if s.isoformat() <= "2024-02-20" < e.isoformat())
    assert dict(counts) == {(grid[4]["properties"]["cell_id"], 2024, p): 2}


def test_rows_from_earth_engine_props():
    props = {"cell_id": "MUD_0001", "ndmi_0": 0.12345, "lst_0": 31.234, "rain_0": 12.34}
    rows = bf.rows_from_props(props, "Mudumalai", 2024)
    assert rows[0]["ndmi"] == 0.1235 and rows[0]["lst_c"] == 31.23 and rows[0]["rain60_mm"] == 12.3
    assert rows[1]["ndmi"] is None and len(rows) == len(bc.periods(2024))


def _synthetic_season(seed=0, n_cells=40, years=range(2019, 2025)):
    """Stress that predicts next-period water loss, so a forecast should beat climatology."""
    rng = random.Random(seed)
    rows = []
    for c in range(n_cells):
        for y in years:
            dry = rng.random()
            w = 1.0
            for p in range(10):
                loss = 0.02 + 0.08 * dry * (p / 10) + rng.gauss(0, 0.005)
                rows.append(_row(f"C{c}", y, p, ndmi=0.3 - 0.3 * dry - 0.01 * p + rng.gauss(0, 0.01),
                                 lst=30 + 6 * dry + rng.gauss(0, 0.3), rain=100 * (1 - dry) + rng.gauss(0, 3),
                                 water=max(0.0, w), fires=int(rng.random() < 0.3 * dry)))
                w -= loss
    return rows


@pytest.mark.filterwarnings("ignore")
def test_forecast_beats_climatology_on_a_real_signal_and_index_tracks_loss():
    pytest.importorskip("lightgbm")
    rows = _synthetic_season()
    ix.percentile_scores(rows)
    ev = ix.evaluate_index(rows, [])
    assert ev["spearman_next_water_loss"]["index"] > 0.3
    fc = st.evaluate_forecast(st.samples(rows))
    wl = fc["water_loss"]
    assert wl["beatsClimatology"] and 0 < wl["skillLow"] <= wl["skillVsClimatology"] <= wl["skillHigh"] < 1
    assert fc["fire_next"]["positives"] >= st.MIN_POSITIVES


def test_forecast_not_shown_with_too_few_fires():
    pytest.importorskip("lightgbm")
    rows = _synthetic_season(n_cells=20)
    for r in rows:
        r["fires"] = 0
    rows[5]["fires"] = 1
    ix.percentile_scores(rows)
    fc = st.evaluate_forecast(st.samples(rows))
    assert fc["fire_next"].get("beatsClimatology") in (False, None)


def test_known_event_check_reports_days_early():
    rows = []
    for y in range(2019, 2025):
        for p in range(10):
            for c in range(3):
                r = _row(f"C{c}", y, p)
                r["index"] = 0.95 if (y == 2024 and p >= 2) else 0.3
                rows.append(r)
    out = ix.check_event(rows, {"id": "e", "name": "x", "date": "2024-04-15", "reserves": ["Mudumalai", "Anamalai"]})
    mud, ana = out["reserves"]
    assert mud["caught"] and mud["daysEarly"] == (np.datetime64("2024-04-15") - np.datetime64(
        bc.periods(2024)[2][1].isoformat())).astype(int)
    assert ana["caught"] is None
