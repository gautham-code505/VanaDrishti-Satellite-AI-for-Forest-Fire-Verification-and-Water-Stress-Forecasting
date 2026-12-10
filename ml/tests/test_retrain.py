"""Learning loop on the ML side: stored inputs reproduce the model's view, shadow scores, retrain, model card."""
import json

import numpy as np
import pytest

from fire_verifier import live, package_model, retrain, train
from fire_verifier.model_card import make_card

from .test_fire_train import synthetic_table

pytest.importorskip("lightgbm")


@pytest.fixture(scope="module")
def bundles(tmp_path_factory):
    root = tmp_path_factory.mktemp("b")
    hist = [{"lat": "11.6", "lng": "76.5", "date": "2023-03-01"}]
    package_model.package(synthetic_table(), hist, root / "a", "a")
    package_model.package(synthetic_table(seed=3), hist, root / "b", "b")
    return live.Bundle(root / "a"), live.Bundle(root / "b")


def test_stored_inputs_rebuild_the_same_feature_matrix():
    rows = [r for r in synthetic_table(n_per_reserve=5, unlabelled=0)]
    stored = [live.input_features(r) for r in rows]
    items = [{"eventId": f"E{i}", "observedAt": r["date"], "reserve": r["reserve"], "lat": float(r["lat"]),
              "lng": float(r["lng"]), "label": int(r["label"]), "features": json.loads(json.dumps(f))}
             for i, (r, f) in enumerate(zip(rows, stored))]
    back = retrain.field_rows(items)
    assert np.allclose(train.feature_matrix(back), train.feature_matrix(rows), equal_nan=True)
    assert all(b["id"].startswith("field:") and b["source"] == "field" for b in back)
    assert retrain.field_rows([{**items[0], "features": None}]) == []  # no stored inputs → not a training row


def test_records_carry_features_and_shadow(bundles):
    live_b, shadow_b = bundles
    alerts = [{"id": "X1", "source": "VIIRS_NOAA20_NRT", "date": "2026-02-10", "time": "0745", "lat": 11.6,
               "lng": 76.55, "frp": 9.0, "confidence": "nominal", "bright_ti4": 340, "bright_ti5": 295,
               "scan": 0.4, "track": 0.4, "daynight": "D"}]
    props = {"X1": {k: v for k, v in synthetic_table(n_per_reserve=1, unlabelled=0)[0].items()}}
    rec = live.build_records(alerts, live_b, lambda al: (props, 3), shadow_b)[0]
    d = rec["details"]
    assert set(d["features"]) == set(live.INPUT_COLUMNS)
    assert d["shadow"]["version"] == shadow_b.version and 0 <= d["shadow"]["pFire"] <= 1
    assert rec["modelVersion"] == live_b.version
    plain = live.build_records(alerts, live_b, lambda al: (props, 3))[0]["details"]
    assert "shadow" not in plain and "features" in plain


def test_load_bundles_falls_back_and_skips_missing_shadow(capsys):
    lv, sh = live.load_bundles({"live": "fire-verifier@nothere", "shadow": "fire-verifier@gone"})
    assert lv.version == json.loads((package_model.bundle_dir() / "meta.json").read_text())["version"] and sh is None
    err = capsys.readouterr().err
    assert "not in the repo" in err
    lv2, sh2 = live.load_bundles({})
    assert lv2.version == lv.version and sh2 is None
    assert package_model.find_bundle(lv.version) == package_model.bundle_dir()


def test_retrain_stops_without_field_labels(tmp_path, capsys):
    out = retrain.retrain(synthetic_table(), {"items": []}, [], tmp_path, "base@1", "h")
    assert out is None and "nothing to learn from" in capsys.readouterr().err and not any(tmp_path.iterdir())


def test_retrain_writes_bundle_card_and_metrics(tmp_path):
    table = synthetic_table()
    labels = retrain.synthetic_labels(table, n=40)
    out = retrain.retrain(table, labels, [{"lat": "11.6", "lng": "76.5", "date": "2023-03-01"}], tmp_path,
                          "base@1", "h", dry_run=True)
    m = out["metrics"]
    assert m["labels"]["field"] == 40 and m["cv"]["live"]["roc_auc"] > 0.8
    assert abs(m["cvAucDelta"] - (m["cv"]["candidate"]["roc_auc"] - m["cv"]["live"]["roc_auc"])) < 1e-3
    for f in ("model.txt", "calibration.json", "meta.json", "history.csv.gz", "metrics.json", "card.md"):
        assert (out["path"] / f).exists()
    assert live.Bundle(out["path"]).version == m["version"]
    assert m["version"] in out["card"] and "Dry run" in out["card"] and "30" in out["card"]
    # cv metrics are computed on satellite rows only: same n for live and candidate
    assert m["cv"]["live"]["n"] == m["cv"]["candidate"]["n"]


def test_card_handles_missing_auc():
    m = {"version": "v@1", "baseVersion": "b@1", "trainedAt": "t", "cvAucDelta": 0.0,
         "labels": {"dnbr": 1, "dnbrFire": 0, "field": 1, "fieldFire": 1, "fieldNoFeatures": 0,
                    "dropped": {"conflict": 0, "cannotReach": 0}},
         "cv": {"live": {"roc_auc": None, "pr_auc": None, "brier": 0.2},
                "candidate": {"roc_auc": None, "pr_auc": None, "brier": 0.2}}}
    assert "n/a" in make_card(m)
