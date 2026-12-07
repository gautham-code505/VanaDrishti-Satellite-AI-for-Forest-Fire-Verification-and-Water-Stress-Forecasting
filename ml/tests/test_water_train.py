"""Water dry-up forecast: target definition, survival maths, metrics, leakage guards, dry-run end to end."""
import json
import sys

import numpy as np
import pytest

from water_forecast import build_cells as bc
from water_forecast import train as T


def sample(cell="MUD_0001", year=2022, issue=3, tau=None, **x):
    feats = {f: 0.0 for f in T.MODEL_FEATURES}
    feats.update(x)
    return T.Sample(cell, "Mudumalai", year, issue, feats, tau, {"ref": 5_000.0})


# ---------- target ----------


def test_dry_time_interpolates_and_needs_two_periods_below_half():
    f = [1, 1, 1, 0.9, 0.7, 0.4, 0.3, 0.2, 0.2, 0.2]
    assert T.dry_time(f) == pytest.approx(4 + (0.7 - 0.5) / (0.7 - 0.4))
    blip = [1, 1, 1, 0.9, 0.4, 0.9, 0.8, 0.8, 0.8, 0.8]  # one low period then refills
    assert T.dry_time(blip) is None


def test_smoothing_removes_single_period_spikes():
    assert T.smooth3([1, 1, 1, 0.1, 1, 1]) == [1, 1, 1, 1, 1, 1]


def test_build_samples_stops_once_dry_and_skips_tiny_ponds():
    water = [5000, 5000, 5000, 4500, 4000, 1000, 900, 800, 700, 600]
    nan = float("nan")
    series = {
        ("MUD_0001", 2022): {"water_m2": water, "rain_mm": [1.0] * 10, "pet_mm": [100.0] * 10,
                             "t2m_c": [25.0] * 10, "s1_frac": [0.0] * 10, "reserve": "Mudumalai"},
        ("MUD_0002", 2022): {"water_m2": [800.0] * 10, "rain_mm": [nan] * 10, "pet_mm": [nan] * 10,
                             "t2m_c": [nan] * 10, "s1_frac": [0.0] * 10, "reserve": "Mudumalai"},
    }
    grid = {c: {"props": {"area_in_reserve_m2": 1e6, "footprint_m2": 5e3, "n_sources": 1}} for c in ("MUD_0001", "MUD_0002")}
    out = T.build_samples(series, grid)
    assert {s.cell_id for s in out} == {"MUD_0001"}  # 800 m2 pond is below MIN_REF_M2
    assert [s.issue for s in out] == [3, 4]  # dry between periods 4 and 5: not at risk from 5 on
    assert out[0].x["f_now"] == pytest.approx(0.9) and out[0].x["slope1"] == pytest.approx(-0.1)


def test_features_use_only_the_past():
    water = [5000.0] * 4 + [1.0] * 6  # collapse after period 3
    s = {"water_m2": water, "rain_mm": [0.0] * 10, "pet_mm": [0.0] * 10, "t2m_c": [0.0] * 10, "s1_frac": [0.0] * 10}
    x = T.issue_features(s, 5000.0, 3, {"area_in_reserve_m2": 1e6})
    assert x["f_now"] == 1.0 and x["slope1"] == 0.0 and x["slope2"] == 0.0


# ---------- survival ----------


def test_person_period_rows_stop_at_event():
    X, y = T.person_period([sample(issue=3, tau=5.4)])
    assert list(y) == [0, 0, 1]  # leads to periods 4, 5, 6: event lands in period 6
    X, y = T.person_period([sample(issue=3, tau=None)])
    assert len(y) == T.N_PERIODS - 1 - 3 and y.sum() == 0


def test_crossing_and_forecast_order():
    S = np.array([1.0, 0.9, 0.6, 0.4, 0.04])
    assert T.crossing(S, 0.5) == pytest.approx(2.5)
    med, lo, hi = T.survival_forecast(S, issue=5)
    assert lo <= med <= hi and med == pytest.approx(16 * 2.5)
    flat = np.ones(5)
    assert T.survival_forecast(flat, issue=5)[0] == 16 * (T.N_PERIODS - 5)  # capped at season end


def test_cqr_margin_reaches_coverage():
    samples = [sample(issue=3, tau=3 + d / 16) for d in range(1, 41)]
    lo, hi = np.full(40, 10.0), np.full(40, 20.0)
    m = T.cqr_margin(lo, hi, samples)
    covered = np.mean([lo[i] - m <= s.days_true <= hi[i] + m for i, s in enumerate(samples)])
    assert covered >= 0.9


# ---------- leakage guard ----------


def test_history_never_uses_own_year():
    train = [sample(year=y, tau=(4.0 if y == 2022 else None)) for y in (2020, 2021, 2022)]
    hist = T.with_history(train, train)
    own = next(s for s in hist if s.year == 2022)
    assert own.x["hist_dry_share"] == 0.0 and own.x["hist_years"] == 2  # its own drying is hidden
    other = next(s for s in hist if s.year == 2020)
    assert other.x["hist_dry_share"] == pytest.approx(0.5)


# ---------- metrics ----------


def test_c_index_perfect_and_reversed():
    s = [sample(cell=f"C{i}", tau=3 + i) for i in range(1, 5)]
    good = np.array([16.0, 32.0, 48.0, 64.0])
    assert T.c_index(good, s) == 1.0 and T.c_index(good[::-1].copy(), s) == 0.0


def test_precision_at_k():
    s = [sample(cell=f"C{i}", tau=(3 + 1.0 if i < 5 else None)) for i in range(12)]
    pred = np.array([1.0] * 5 + [99.0] * 7)
    assert T.precision_at_k(pred, s, k=5) == 1.0
    assert T.precision_at_k(pred[::-1].copy(), s, k=5) == 0.0


def test_baselines_shapes_and_persistence_logic():
    s = [sample(issue=4, f_now=0.8, slope2=-0.1), sample(issue=4, f_now=0.8, slope2=0.05)]
    p = T.persistence_days(s)
    assert p[0] == pytest.approx(16 * 3) and p[1] == 16 * (T.N_PERIODS - 4)


def test_issue_period_for_dates():
    assert T.issue_period_for(__import__("datetime").date(2025, 4, 1)) == 5
    assert T.issue_period_for(__import__("datetime").date(2025, 1, 5)) == T.ISSUE_FIRST


# ---------- end to end on synthetic tables ----------


@pytest.fixture
def dry_files(tmp_path, monkeypatch):
    monkeypatch.setitem(sys.modules, "ee", None)
    monkeypatch.setattr(bc, "OUTPUTS", tmp_path)
    monkeypatch.setattr(T, "OUT", tmp_path)
    assert bc.main(["--dry-run"]) == 0
    assert T.main(["--dry-run"]) == 0
    return T.paths(True)


def test_dry_run_writes_contract_files(dry_files):
    grid = json.loads(dry_files["grid_out"].read_text())
    tankers = json.loads(dry_files["tankers"].read_text())
    assert all(f["geometry"]["type"] == "Polygon" for f in grid["features"])
    assert '"Point"' not in dry_files["grid_out"].read_text()
    assert [t["rank"] for t in tankers] == list(range(1, len(tankers) + 1)) and len(tankers) == T.TOP_K
    metrics = json.loads(dry_files["metrics"].read_text())
    for scheme in ("leave_one_year_out", "forward"):
        assert set(T.METHODS) <= set(metrics[scheme])
    assert "jrc" in metrics


def test_oof_has_no_coordinates(dry_files):
    header = dry_files["oof"].read_text().splitlines()[0].split(",")
    assert not {"lat", "lng", "lon", "latitude", "longitude", "geometry"} & set(header)
