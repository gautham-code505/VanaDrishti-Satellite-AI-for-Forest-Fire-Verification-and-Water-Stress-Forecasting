"""Tests for the week-1 water audit: loss logic, summary, dry-run CLI (no Earth Engine needed)."""
import csv
import sys

import pytest

from water_forecast import audit_week1 as audit
from water_forecast.audit_week1 import band, year_loss

FOOT = 1_000.0


def body(year, feb, later, valid=None):
    """One body with February area `feb` and Mar/Apr/May areas `later` (fully clear unless `valid` given)."""
    rec = {"footprint_m2": FOOT, band("w", year, 2): feb, band("v", year, 2): FOOT}
    for month, water in zip((3, 4, 5), later):
        rec[band("w", year, month)] = water
        rec[band("v", year, month)] = FOOT if valid is None else valid
    return rec


def test_loss_of_half_or_more_counts():
    assert year_loss(body(2022, 800, [700, 500, 400]), 2022) is True  # exactly 50% lost
    assert year_loss(body(2022, 800, [790, 600, 410]), 2022) is False  # 48.75% lost


def test_cloudy_months_are_not_mistaken_for_drying():
    # Water "vanishes" only because the later months are 50% cloud-covered -> not assessable.
    assert year_loss(body(2022, 800, [0, 0, 0], valid=FOOT * 0.5), 2022) is None


def test_unassessable_cases():
    assert year_loss(body(2022, 0, [0, 0, 0]), 2022) is None  # dry already in February
    assert year_loss(body(2022, 800, [100, 100, 100]), 2021) is None  # year not observed
    assert year_loss({"footprint_m2": 0}, 2022) is None


def test_summary_counts_bodies_once_across_years():
    records = [
        {**body(2021, 800, [100, 100, 100]), **body(2022, 800, [100, 100, 100])},  # lost in two years
        body(2022, 800, [790, 790, 790]),  # stable
        body(2022, 0, [0, 0, 0]),  # never assessable
    ]
    s = audit.summarise_reserve("Bandipur", 900.0, records)
    assert (s.n_water_bodies, s.n_bodies_assessable, s.n_bodies_lost_50pct_any_year) == (3, 2, 1)
    assert s.years_with_data == [2021, 2022]
    assert s.lost_by_year == {2021: 1, 2022: 1}
    assert s.water_area_ha == pytest.approx(0.3)


def test_paper_decision_threshold():
    def summary(lost, status="ok"):
        s = audit.ReserveSummary("Mudumalai", 1.0, status=status)
        s.n_bodies_lost_50pct_any_year = lost
        return s

    assert "WATER" in audit.paper_decision([summary(30), summary(20)])
    assert "FIRE" in audit.paper_decision([summary(30), summary(19)])
    assert "FIRE" in audit.paper_decision([summary(30), summary(40, status="error: timeout")])


def test_dry_run_writes_csv_without_earth_engine(tmp_path, monkeypatch):
    monkeypatch.setitem(sys.modules, "ee", None)  # any `import ee` would now fail
    out = tmp_path / "audit.csv"
    assert audit.main(["--dry-run", "--out", str(out)]) == 0

    rows = list(csv.DictReader(out.open(encoding="utf-8")))
    assert [r["reserve"] for r in rows] == list(audit.RESERVES)
    assert list(rows[0]) == audit.CSV_FIELDS
    for r in rows:
        assert r["status"] == "dry-run"
        assert int(r["n_bodies_lost_50pct_any_year"]) <= int(r["n_bodies_assessable"]) <= int(r["n_water_bodies"])


def test_dry_run_is_deterministic(tmp_path):
    a, b = tmp_path / "a.csv", tmp_path / "b.csv"
    audit.main(["--dry-run", "--out", str(a)])
    audit.main(["--dry-run", "--out", str(b)])
    assert a.read_text() == b.read_text()


def test_csv_has_no_location_columns():
    banned = {"lat", "lng", "lon", "latitude", "longitude", "geometry", "x", "y", "coordinates"}
    assert not banned & {c.lower() for c in audit.CSV_FIELDS}


def test_dry_run_and_check_are_mutually_exclusive():
    with pytest.raises(SystemExit):
        audit.main(["--dry-run", "--check"])


# ---------- strict (robustness) rule ----------


def test_persistent_loss_needs_drop_still_there_in_last_clear_month():
    assert audit.year_loss_persistent(body(2022, 800, [700, 500, 300]), 2022) is True  # dry by May
    assert audit.year_loss_persistent(body(2022, 800, [300, 700, 780]), 2022) is False  # March blip, refilled


def test_persistent_loss_unassessable_when_last_clear_month_is_march():
    rec = body(2022, 800, [100, 100, 100])
    rec[band("v", 2022, 4)] = rec[band("v", 2022, 5)] = 0.0  # April and May cloudy
    assert audit.year_loss(rec, 2022) is True
    assert audit.year_loss_persistent(rec, 2022) is None


def test_strict_count_needs_two_years():
    one_year = body(2022, 800, [100, 100, 100])
    two_years = {**body(2021, 800, [100, 100, 100]), **body(2022, 800, [100, 100, 100])}
    blips = {**body(2021, 800, [100, 700, 790]), **body(2022, 800, [100, 700, 790])}
    s = audit.summarise_reserve("Bandipur", 900.0, [one_year, two_years, blips])
    assert s.n_bodies_lost_50pct_any_year == 3
    assert s.n_bodies_lost_strict == 1
    assert s.as_row()["n_bodies_lost_50pct_strict"] == 1


def test_decision_reports_robustness():
    s = audit.ReserveSummary("Mudumalai", 1.0)
    s.n_bodies_lost_50pct_any_year, s.n_bodies_lost_strict = 60, 55
    assert "holds" in audit.paper_decision([s])
    s.n_bodies_lost_strict = 20
    assert "FLIPS" in audit.paper_decision([s])
