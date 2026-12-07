"""Tests for the fire data pipeline: FIRMS parsing, labels, features, leakage guard, dry runs."""
import csv
import sys
from datetime import date

import pytest

from fire_verifier import build_dataset as bd
from fire_verifier import load_firms as lf

API_CSV = """latitude,longitude,bright_ti4,scan,track,acq_date,acq_time,satellite,instrument,confidence,version,bright_ti5,frp,daynight
11.58012,76.55049,341.2,0.39,0.36,2024-03-12,812,N,VIIRS,n,2.0NRT,296.1,7.4,D
11.58012,76.55049,341.2,0.39,0.36,2024-03-12,812,N,VIIRS,n,2.0NRT,296.1,7.4,D
11.6,77.2,330.0,0.4,0.4,2024-03-12,2006,N20,VIIRS,h,2.0NRT,290.0,3.1,N
28.6,77.2,330.0,0.4,0.4,2024-03-12,2006,N20,VIIRS,l,2.0NRT,290.0,3.1,N
"""


# ---------- load_firms ----------


def test_date_windows_cover_season_without_gaps():
    windows = list(lf.date_windows([2024]))
    assert windows[0] == (date(2024, 1, 1), 5)
    assert all(1 <= n <= lf.API_MAX_DAYS for _, n in windows)
    assert sum(n for _, n in windows) == (date(2024, 5, 31) - date(2024, 1, 1)).days + 1  # 152 days, leap year
    for (s1, n1), (s2, _) in zip(windows, windows[1:]):
        assert (s2 - s1).days == n1


def test_parse_filters_bbox_rounds_and_maps_confidence():
    alerts = lf.parse_rows(API_CSV, "VIIRS_SNPP_NRT")
    assert len(alerts) == 3  # Delhi row dropped by the study bbox
    a = alerts[0]
    assert (a.lat, a.lng, a.time, a.confidence) == (11.58, 76.55, "0812", "nominal")
    assert alerts[2].confidence == "high" and alerts[2].daynight == "N"


def test_parse_rejects_api_error_text():
    with pytest.raises(ValueError):
        lf.parse_rows("Invalid MAP_KEY.", "VIIRS_SNPP_SP")


def test_dedupe_and_ids():
    rows = lf.dedupe_and_number(lf.parse_rows(API_CSV, "VIIRS_SNPP_SP"))
    assert [r["id"] for r in rows] == ["FIRMS_20240312_0001", "FIRMS_20240312_0002"]


def test_fetch_uses_cache_and_never_puts_key_in_filename(tmp_path, monkeypatch):
    def fake_urlopen(url, timeout):
        assert "SECRETKEY" in url and "/VIIRS_SNPP_SP/" in url
        fake_urlopen.calls += 1

        class Resp:
            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False

            def read(self):
                return API_CSV.encode()

        return Resp()

    fake_urlopen.calls = 0
    monkeypatch.setattr(lf.urllib.request, "urlopen", fake_urlopen)
    monkeypatch.setattr(lf, "REQUEST_PAUSE_S", 0)
    for _ in range(2):
        lf.fetch_window("SECRETKEY", "VIIRS_SNPP_SP", date(2024, 3, 10), 5, cache_dir=tmp_path)
    assert fake_urlopen.calls == 1
    cached = list(tmp_path.rglob("*.csv"))
    assert len(cached) == 1 and "SECRETKEY" not in str(cached[0])


# ---------- labels and derived features ----------


@pytest.mark.parametrize(
    "dnbr, lc, pre, post, bg, expected",
    [
        (0.25, 10, 0.9, 0.9, 0.0, 1),  # burn scar in forest
        (0.25, 40, 0.9, 0.9, 0.0, 0),  # burn on cropland = not a forest fire
        (0.02, 10, 0.9, 0.9, 0.0, 0),  # no scar
        (0.07, 10, 0.9, 0.9, 0.0, None),  # ambiguous
        (0.25, 10, 0.9, 0.2, 0.0, None),  # too cloudy after
        (None, 50, None, None, None, 0),  # built-up, no imagery needed
        (0.25, 80, 0.9, 0.9, 0.0, None),  # scar on water class: suspicious, leave for review
        (0.12, 10, 0.9, 0.9, 0.09, 0),  # leaf drop everywhere (ring 0.09): no fire after the offset
        (0.30, 10, 0.9, 0.9, 0.09, 1),  # clearly above the background: fire
        (0.25, 10, 0.9, 0.9, None, None),  # no background (ring cloudy): can't tell
    ],
)
def test_label_rule(dnbr, lc, pre, post, bg, expected):
    assert bd.label_alert(dnbr, lc, pre, post, bg) == expected


def test_relative_humidity_and_wind():
    assert bd.relative_humidity(30.0, 30.0) == pytest.approx(100.0)
    assert 30 < bd.relative_humidity(35.0, 15.0) < 35
    speed, direction = bd.wind_from_uv(0.0, -5.0)  # blowing toward south = from the north
    assert speed == pytest.approx(18.0) and direction == "N"
    assert bd.wind_from_uv(5.0, 0.0)[1] == "W"


def test_local_features_use_only_past_years_and_same_fire_window():
    alerts = [
        {"id": "a", "lat": 11.580, "lng": 76.550, "date": "2024-03-12"},
        {"id": "b", "lat": 11.585, "lng": 76.551, "date": "2024-03-13"},  # same fire, next day
        {"id": "c", "lat": 11.581, "lng": 76.550, "date": "2023-03-01"},  # earlier year, same spot
        {"id": "d", "lat": 11.581, "lng": 76.550, "date": "2025-03-01"},  # later year: must not count
        {"id": "e", "lat": 11.700, "lng": 76.550, "date": "2024-03-12"},  # 13 km away
    ]
    f = bd.local_features(alerts)
    assert f["a"]["n_same_fire_1km"] == 1 and f["a"]["n_prev_years_1km"] == 1
    assert f["c"]["n_prev_years_1km"] == 0
    assert f["e"]["n_same_fire_1km"] == 0
    assert (f["a"]["month"], f["a"]["doy"]) == (3, 72)


def test_no_label_or_post_fire_column_is_a_feature():
    assert not set(bd.FEATURE_COLUMNS) & set(bd.LABEL_COLUMNS)
    assert all(not c.startswith("lbl_") and "dnbr" not in c and "post" not in c for c in bd.FEATURE_COLUMNS)
    assert set(bd.FEATURE_COLUMNS) <= set(bd.OUT_FIELDS)


def test_finish_row_converts_units_and_labels():
    alert = {"id": "x", "lat": 11.58, "lng": 76.55, "date": "2024-03-12", "time": "0812", "source": "S",
             "frp": 7.4, "bright_ti4": 341.2, "bright_ti5": 296.1, "scan": 0.39, "track": 0.36,
             "confidence": "high", "daynight": "D"}
    props = {"t2m_max_k": 308.15, "dew_k": 288.15, "u10": 0.0, "v10": -5.0, "rain_7d_m": 0.0015,
             "rain_30d_m": 0.02, "lc_point": 10, "dnbr_p90": 0.3, "dnbr_bg": 0.05, "pre_valid": 1.0, "post_valid": 1.0}
    row = bd.finish_row(alert, "Mudumalai", props, {"n_same_fire_1km": 0, "n_prev_years_1km": 0, "month": 3, "doy": 72})
    assert row["t2m_max_c"] == 35.0 and row["rain_7d_mm"] == 1.5 and row["wind_dir"] == "N"
    assert row["confidence_ord"] == 2 and row["is_night"] == 0 and row["label"] == 1


# ---------- end-to-end dry runs (no network, no Earth Engine) ----------


def test_dry_runs_end_to_end_and_resume(tmp_path, monkeypatch):
    monkeypatch.setitem(sys.modules, "ee", None)
    alerts_csv, dataset_csv = tmp_path / "alerts.csv", tmp_path / "dataset.csv"
    assert lf.main(["--dry-run", "--out", str(alerts_csv)]) == 0
    assert bd.main(["--dry-run", "--out", str(dataset_csv)]) == 0
    rows = list(csv.DictReader(dataset_csv.open(encoding="utf-8")))
    assert rows and list(rows[0]) == bd.OUT_FIELDS
    assert {r["label"] for r in rows} <= {"0", "1", ""}
    assert {r["reserve"] for r in rows} <= set(bd.RESERVES)
    assert len({r["id"] for r in rows}) == len(rows)

    assert bd.main(["--dry-run", "--out", str(dataset_csv)]) == 0  # resume: nothing new appended
    assert len(list(csv.DictReader(dataset_csv.open(encoding="utf-8")))) == len(rows)

    old = tmp_path / "old.csv"  # written before a column change: refuse to mix schemas
    old.write_text("id,lat,lng,label\nx,11.5,76.5,1\n", encoding="utf-8")
    with pytest.raises(SystemExit, match="older version"):
        bd.main(["--dry-run", "--out", str(old)])


def test_dry_run_never_writes_to_real_output_paths():
    assert bd.DRY_RUN_CSV != bd.OUT_CSV and lf.DRY_RUN_CSV != lf.OUT_CSV


# ---------- resilient sampling ----------


def test_one_bad_alert_does_not_drop_its_chunk():
    from fire_verifier.build_dataset import sample_resilient

    alerts = [{"id": f"A{i}"} for i in range(40)]
    calls = []

    def sampler(chunk):
        calls.append(len(chunk))
        if any(a["id"] == "A17" for a in chunk):
            raise RuntimeError("Error in map(ID=17):\n  Image.select: Parameter 'input' is required.")
        return {a["id"]: {"ok": 1} for a in chunk}

    props, errors = sample_resilient(alerts, sampler)
    assert set(props) == {f"A{i}" for i in range(40)} - {"A17"}
    assert list(errors) == ["A17"] and "Parameter 'input' is required" in errors["A17"]
    assert len(calls) < 20  # halving, not one request per alert
