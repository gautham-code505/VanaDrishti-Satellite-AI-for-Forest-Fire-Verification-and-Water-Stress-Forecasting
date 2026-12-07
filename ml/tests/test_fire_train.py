"""Tests for fire_verifier.train: features, folds, calibration, conformal, reasons, end-to-end LORO."""
import csv
import json
import math
import random
from datetime import date

import numpy as np
import pytest

from fire_verifier import build_dataset as bd
from fire_verifier import train as tr

RESERVES = ["Mudumalai", "Sathyamangalam", "Anamalai", "Bandipur", "Nagarhole"]
CENTRES = {"Mudumalai": (11.58, 76.55), "Sathyamangalam": (11.55, 77.20), "Anamalai": (10.40, 76.95),
           "Bandipur": (11.70, 76.45), "Nagarhole": (12.00, 76.15)}
ALERT_KEYS = {"id", "lat", "lng", "date", "reserve", "source", "p_fire", "ci_low", "ci_high", "label", "top_reasons"}


def synthetic_table(n_per_reserve=120, seed=0, unlabelled=10):
    """Rows shaped like fire_dataset.csv with a real signal: fires have high FRP, low NDMI, forest cover."""
    rng = random.Random(seed)
    rows = []
    for res in RESERVES:
        lat0, lng0 = CENTRES[res]
        for i in range(n_per_reserve + unlabelled):
            fire = rng.random() < 0.4
            d = date(2024, rng.randint(1, 5), rng.randint(1, 28))
            row = {k: "" for k in bd.OUT_FIELDS}
            row.update({
                "id": f"FIRMS_{d:%Y%m%d}_{res[:3]}{i:04d}", "lat": round(lat0 + rng.uniform(-0.2, 0.2), 3),
                "lng": round(lng0 + rng.uniform(-0.2, 0.2), 3), "date": d.isoformat(), "time": "0800",
                "reserve": res, "source": "VIIRS_SNPP_SP",
                "frp": round(rng.gauss(12 if fire else 3, 3), 2), "bright_ti4": round(rng.gauss(340, 8), 1),
                "bright_ti5": round(rng.gauss(295, 4), 1), "scan": 0.4, "track": 0.4,
                "confidence_ord": rng.choice([0, 1, 1, 2]), "is_night": rng.randint(0, 1),
                "pre_ndvi": round(rng.uniform(0.3, 0.8), 3), "pre_ndmi": round(rng.gauss(0.0 if fire else 0.25, 0.08), 3),
                "pre_nbr": round(rng.uniform(0.2, 0.6), 3), "lc_point": rng.choice([10, 20, 30] if fire else [10, 40, 50]),
                "frac_tree": round(rng.uniform(0, 1), 2), "frac_shrub": 0.1, "frac_grass": 0.1,
                "frac_crop": round(rng.uniform(0, 0.4), 2), "frac_built": 0.0,
                "elevation_m": rng.randint(300, 1500), "slope_deg": round(rng.uniform(0, 30), 1),
                "t2m_max_c": round(rng.uniform(28, 38), 1), "rh_pct": round(rng.uniform(15, 70), 1),
                "wind_kmh": round(rng.uniform(2, 20), 1), "wind_dir": rng.choice(bd.COMPASS),
                "rain_7d_mm": 0.0, "rain_30d_mm": round(rng.uniform(0, 30), 1),
                "n_same_fire_1km": rng.randint(0, 4), "n_prev_years_1km": rng.randint(0, 3),
                "month": d.month, "doy": d.timetuple().tm_yday,
                "lbl_dnbr_p90": 0.3 if fire else 0.0,  # perfectly predictive: must never reach the model
                "label": "" if i >= n_per_reserve else int(fire),
            })
            rows.append({k: str(v) for k, v in row.items()})
    return rows


# ---------- features ----------


def test_features_never_include_labels_or_post_fire_columns():
    assert not [c for c in tr.MODEL_FEATURES if c.startswith("lbl_") or c == "label"]
    assert set(bd.FEATURE_COLUMNS) - {"wind_dir"} <= set(tr.MODEL_FEATURES)


def test_feature_matrix_encodes_wind_and_missing():
    rows = [{**{c: "" for c in bd.FEATURE_COLUMNS}, "wind_dir": "E", "frp": "5.5"}, {"wind_dir": ""}]
    X = tr.feature_matrix(rows)
    j_sin, j_cos, j_frp = (tr.MODEL_FEATURES.index(c) for c in ("wind_dir_sin", "wind_dir_cos", "frp"))
    assert X[0, j_sin] == pytest.approx(1.0) and X[0, j_cos] == pytest.approx(0.0, abs=1e-9)
    assert X[0, j_frp] == 5.5
    assert np.isnan(X[1]).all()


# ---------- folds and splits ----------


def test_folds_pool_small_reserves_and_cover_every_reserve():
    rows = ([{"reserve": "Mudumalai", "label": l} for l in "01" * 30]
            + [{"reserve": "Sathyamangalam", "label": l} for l in "01" * 30]
            + [{"reserve": "Bandipur", "label": l} for l in "01" * 5]
            + [{"reserve": "Nagarhole", "label": l} for l in "01" * 5])
    folds = tr.make_folds(rows, min_class=15)
    # Bandipur + Nagarhole (10 per class) are still too small, so they join Mudumalai (PLAN_1WEEK fallback)
    assert folds == {"Pooled(Bandipur+Mudumalai+Nagarhole)": ["Bandipur", "Mudumalai", "Nagarhole"],
                     "Sathyamangalam": ["Sathyamangalam"]}
    rows += [{"reserve": "Anamalai", "label": l} for l in "01" * 10]  # now the small three pool on their own
    folds = tr.make_folds(rows, min_class=15)
    assert folds["Mudumalai"] == ["Mudumalai"] and folds["Pooled(Anamalai+Bandipur+Nagarhole)"]
    held = sorted(r for g in folds.values() for r in g)
    assert held == sorted(RESERVES)  # each reserve held out exactly once


def test_calibration_split_keeps_spatial_blocks_together():
    rows = [r for r in synthetic_table(60) if r["label"]]
    mask = tr.spatial_cal_split(rows)
    side = {}
    for r, m in zip(rows, mask):
        block = (math.floor(float(r["lat"]) / tr.BLOCK_DEG), math.floor(float(r["lng"]) / tr.BLOCK_DEG))
        assert side.setdefault(block, m) == m, "a block is on both sides"
    assert 0 < mask.mean() < 0.6
    assert (mask == tr.spatial_cal_split(rows)).all(), "fixed seed"


# ---------- calibration and conformal ----------


def test_venn_abers_interval_contains_merged_probability():
    rng = np.random.default_rng(0)
    cal_s = rng.uniform(size=300)
    cal_y = (rng.uniform(size=300) < cal_s).astype(int)
    va = tr.venn_abers(cal_s, cal_y, np.array([0.05, 0.5, 0.95]))
    assert (va[:, 0] <= va[:, 2]).all() and (va[:, 2] <= va[:, 1]).all()
    assert va[0, 2] < va[1, 2] < va[2, 2]


def test_mondrian_coverage_holds_per_class():
    rng = np.random.default_rng(1)
    s = rng.uniform(size=4000)
    y = (rng.uniform(size=4000) < s).astype(int)
    pv = tr.mondrian_pvalues(s[:2000], y[:2000], s[2000:])
    cov = tr.conformal_metrics(y[2000:], pv, alpha=0.10)
    assert cov["coverage_fire"] >= 0.88 and cov["coverage_no_fire"] >= 0.88


def test_conformal_label_mapping():
    assert tr.conformal_label(0.05, 0.6) == "verified"
    assert tr.conformal_label(0.6, 0.05) == "likely_false"
    assert tr.conformal_label(0.6, 0.6) == "uncertain"
    assert tr.conformal_label(0.05, 0.05) == "uncertain"


# ---------- reasons and baselines ----------


def test_top_reasons_are_three_distinct_and_follow_direction():
    contrib = np.zeros(len(tr.MODEL_FEATURES))
    x = np.full(len(tr.MODEL_FEATURES), np.nan)
    contrib[tr.MODEL_FEATURES.index("frp")] = 2.0
    contrib[tr.MODEL_FEATURES.index("pre_ndmi")] = 1.0
    contrib[tr.MODEL_FEATURES.index("frac_crop")] = -1.5
    x[tr.MODEL_FEATURES.index("lc_point")] = 10
    contrib[tr.MODEL_FEATURES.index("lc_point")] = 0.5
    v = tr.top_reasons(contrib, x, "verified")
    assert v == ["High fire power (FRP)", "Dry fuel (low NDMI)", "Land cover: forest (burnable)"]
    f = tr.top_reasons(contrib, x, "likely_false")
    assert f[0] == "Crop fields nearby" and len(set(f)) == 3


def test_rule_baseline_uses_the_unchanged_rule_engine():
    row = {"t2m_max_c": "39", "rh_pct": "10", "wind_kmh": "45", "wind_dir": "SW", "elevation_m": "900",
           "lc_point": "20", "lat": "11.58", "lng": "76.55"}
    # 25 (temp) + 25 (humidity) + 25 (wind) + 0 (no KBDI) + 5 (scrub) = 80
    assert tr.rule_scores([row])[0] == pytest.approx(0.80)


# ---------- end to end ----------


def test_loro_run_beats_rule_engine_and_matches_contract():
    pytest.importorskip("lightgbm")
    rows = synthetic_table()
    alerts, metrics, oof = tr.run(rows)
    assert len(alerts) == len(rows) and len({a["id"] for a in alerts}) == len(rows)  # unlabelled scored too
    for a in alerts:
        assert set(a) == ALERT_KEYS
        assert 0 <= a["ci_low"] <= a["p_fire"] <= a["ci_high"] <= 1
        assert a["label"] in {"verified", "uncertain", "likely_false"}
        assert len(a["top_reasons"]) == 3 and len(set(a["top_reasons"])) == 3
        assert round(a["lat"], 3) == a["lat"] and a["reserve"] in RESERVES
    assert set(metrics["folds"]) == set(RESERVES)  # 120 labelled each: every reserve its own fold
    pm, pr = metrics["pooled"]["model"], metrics["pooled"]["rule_engine"]
    assert pm["roc_auc"] > 0.9 > pr["roc_auc"]
    assert metrics["beats_rule_engine"]["folds_won"] == "5/5"
    assert metrics["pooled"]["conformal"]["coverage"] >= 0.85
    assert all(o["fold"] == o["reserve"] for o in oof)  # each alert scored by the fold that held out its reserve


def test_run_is_deterministic():
    pytest.importorskip("lightgbm")
    rows = synthetic_table(60)
    assert tr.run(rows)[0] == tr.run(rows)[0]


def test_dry_run_writes_only_dryrun_files(tmp_path, monkeypatch):
    pytest.importorskip("lightgbm")
    data = tmp_path / "fire_dataset_dryrun.csv"
    rows = synthetic_table(60)
    with data.open("w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=bd.OUT_FIELDS)
        w.writeheader()
        w.writerows(rows)
    monkeypatch.setattr(tr, "OUT", tmp_path)
    monkeypatch.setattr(tr, "DATASET_DRYRUN", data)
    assert tr.main(["--dry-run"]) == 0
    names = sorted(p.name for p in tmp_path.iterdir())
    assert names == ["alerts_verified_dryrun.json", "fire_dataset_dryrun.csv",
                     "fire_metrics_dryrun.json", "fire_oof_predictions_dryrun.csv"]
    assert json.loads((tmp_path / "fire_metrics_dryrun.json").read_text())["split"] == "leave-one-reserve-out"
