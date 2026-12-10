"""Live fire feed: packaging, detection ids, reserve filter, local features, scoring, records (fire_verifier.live)."""
import gzip
import json

import pytest

from fire_verifier import live, package_model
from fire_verifier.build_dataset import synthetic_ee_props

from .test_fire_train import synthetic_table

HEADER = "latitude,longitude,bright_ti4,scan,track,acq_date,acq_time,satellite,instrument,confidence,version,bright_ti5,frp,daynight"


def firms_csv(*rows):
    return "\n".join([HEADER, *rows]) + "\n"


def row(lat, lng, day="2026-02-10", time="0745", sat="N", conf="n", frp=8.5):
    return f"{lat},{lng},340.1,0.4,0.4,{day},{time},{sat},VIIRS,{conf},2.0NRT,295.3,{frp},D"


@pytest.fixture(scope="module")
def bundle(tmp_path_factory):
    out = tmp_path_factory.mktemp("bundle")
    history = [{"lat": "11.600", "lng": "76.550", "date": "2023-02-01"},
               {"lat": "11.603", "lng": "76.551", "date": "2024-03-01"}]
    package_model.package(synthetic_table(), history, out, "test")
    return live.Bundle(out)


def test_package_writes_a_loadable_reproducible_bundle(bundle, tmp_path):
    assert bundle.version.startswith("fire-verifier@") and bundle.meta["n_cal"] > 0
    assert len(bundle.cal_scores) == bundle.meta["n_cal"] and set(bundle.cal_y) == {0, 1}
    package_model.package(synthetic_table(), [{"lat": "1", "lng": "2", "date": "2020-01-01"}], tmp_path / "a", "x")
    package_model.package(synthetic_table(), [{"lat": "1", "lng": "2", "date": "2020-01-01"}], tmp_path / "b", "x")
    a, b = (tmp_path / d / "history.csv.gz" for d in "ab")
    assert a.read_bytes() == b.read_bytes()  # same input, same bytes
    assert gzip.decompress(a.read_bytes()).decode().splitlines()[0] == "lat,lng,date"
    assert json.loads((tmp_path / "a" / "meta.json").read_text())["version"] == \
        json.loads((tmp_path / "b" / "meta.json").read_text())["version"]  # deterministic model


def test_detections_have_stable_ids_and_no_duplicates():
    text = firms_csv(row(11.6, 76.55), row(11.6, 76.55), row(11.7, 76.6, sat="1"))
    first = live.detections({"VIIRS_NOAA20_NRT": text})
    again = live.detections({"VIIRS_NOAA20_NRT": text})
    assert len(first) == 2 and [a["id"] for a in first] == [a["id"] for a in again]
    assert "VIIRS_NOAA20_NRT_2026-02-10_0745_N_11.600_76.550" in {a["id"] for a in first}
    with pytest.raises(ValueError):
        live.detections({"VIIRS_SNPP_NRT": "Invalid MAP_KEY."})


def test_only_detections_near_a_reserve_are_kept():
    inside = {"id": "in", "lat": 11.58, "lng": 76.6}  # Mudumalai
    edge = {"id": "edge", "lat": 11.585, "lng": 76.48}  # a few km west of the Mudumalai outline
    far = {"id": "far", "lat": 10.9, "lng": 76.0}
    kept = {a["id"] for a in live.near_reserves([inside, edge, far])}
    assert "in" in kept and "far" not in kept
    assert ("edge" in kept) == (min(live._km_to_ring(11.585, 76.48, r) for r in live._outline_rings()) <= 5)


def test_local_features_use_the_batch_and_the_history(bundle):
    a = {"id": "a", "lat": 11.601, "lng": 76.550, "date": "2026-02-10"}
    b = {"id": "b", "lat": 11.604, "lng": 76.552, "date": "2026-02-11"}  # 0.4 km, next day
    c = {"id": "c", "lat": 11.70, "lng": 76.70, "date": "2026-02-10"}
    loc = live.local_features([a, b, c], bundle.history)
    assert loc["a"]["n_same_fire_1km"] == 1 and loc["c"]["n_same_fire_1km"] == 0
    assert loc["a"]["n_prev_years_1km"] == 2 and loc["c"]["n_prev_years_1km"] == 0
    assert loc["a"]["month"] == 2 and loc["a"]["doy"] == 41


def _alerts():
    return live.detections({"VIIRS_NOAA20_NRT": firms_csv(row(11.6, 76.55, frp=30), row(11.58, 76.6, conf="l", frp=1.2))})


def test_scored_records_match_the_ingest_contract(bundle):
    import random

    rng = random.Random(3)
    recs = live.build_records(_alerts(), bundle, lambda al: ({a["id"]: synthetic_ee_props(rng, a) for a in al}, 5))
    assert len(recs) == 2
    for r in recs:
        assert r["type"] == "fire_hotspot" and r["modelVersion"] == bundle.version
        assert r["confidenceLow"] <= r["confidence"] <= r["confidenceHigh"]
        assert r["label"] in ("verified", "uncertain", "likely_false") and r["confidenceMethod"] == "venn_abers"
        assert r["details"]["scored"] is True and len(r["details"]["reasons"]) == 3
        assert r["details"]["weatherLagDays"] == 5 and str(round(r["confidence"] * 100)) in r["title"]
    again = live.build_records(_alerts(), bundle, lambda al: ({a["id"]: synthetic_ee_props(random.Random(3), a)
                                                                for a in al}, 5))
    assert [r["confidence"] for r in again][0] == recs[0]["confidence"]


def test_earth_engine_failure_sends_unscored_detections(bundle, capsys):
    def broken(_):
        raise RuntimeError("quota")

    recs = live.build_records(_alerts(), bundle, broken)
    assert len(recs) == 2 and all(r["details"]["scored"] is False and "confidence" not in r for r in recs)
    assert "sending unscored" in capsys.readouterr().err
    assert live.build_records([], bundle, broken) == []
