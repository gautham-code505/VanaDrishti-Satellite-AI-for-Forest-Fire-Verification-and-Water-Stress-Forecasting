"""Paper results: fast metrics match the training code, block bootstrap is seeded and blocked, files written."""
import csv
import json

import numpy as np
import pytest

from evaluation import make_paper_results as P
from water_forecast import train as T


def _water_rows(n_cells=24, years=(2021, 2022, 2023), issues=(3, 4, 5), seed=0):
    rng = np.random.default_rng(seed)
    rows = []
    for c in range(n_cells):
        speed = rng.uniform(0.5, 2.0)
        for y in years:
            for i in issues:
                tau = i + speed * rng.uniform(0.5, 3.0)
                event = tau < T.N_PERIODS
                days = T.PERIOD_DAYS * ((tau if event else T.N_PERIODS) - i)
                model = days + rng.normal(0, 5)
                rows.append({"cell_id": f"MUD_{c:04d}", "reserve": "Mudumalai", "year": y, "issue_period": i,
                             "days_true": round(days, 1), "event": int(event), "model": round(model, 1),
                             "climatology": round(days + rng.normal(0, 25), 1),
                             "persistence": round(days + rng.normal(0, 30), 1),
                             "water_balance": round(rng.uniform(0, 100), 1),
                             "model_lo": round(max(0, model - 12), 1), "model_hi": round(model + 12, 1)})
    return rows


def _write(path, rows):
    with path.open("w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)


def _fire_rows(n=300, seed=0):
    rng = np.random.default_rng(seed)
    rows = []
    for k in range(n):
        y = int(rng.random() < 0.85)
        res = ["Anamalai", "Bandipur", "Sathyamangalam"][k % 3]
        month = 1 + k % 5
        rows.append({"id": f"FIRMS_2024{month:02d}{1 + k % 28:02d}_{k:04d}", "reserve": res, "fold": res,
                     "label": y, "p_model": round(float(np.clip(0.5 + 0.3 * (y - 0.5) + rng.normal(0, 0.2), 0, 1)), 4),
                     "p_rule": round(float(rng.random()), 4), "p_confidence": rng.choice([0.0, 0.5, 1.0])})
    return rows


def _as_samples(d):
    return [T.Sample(c, "Mudumalai", int(y), int(i), {}, (i + t / T.PERIOD_DAYS) if e else None)
            for c, y, i, t, e in zip(d["cell"], d["year"], d["issue"], d["days"], d["event"])]


def test_vectorised_metrics_match_training_code(tmp_path):
    _write(tmp_path / "w.csv", _water_rows())
    d = P.load_water(tmp_path / "w.csv")
    samples = _as_samples(d)
    assert np.allclose([s.days_true for s in samples], d["days"])
    for m in P.WATER_METHODS:
        assert P.c_index(d[m], d) == pytest.approx(T.c_index(d[m], samples))
        assert P.precision_at_k(d[m], d) == pytest.approx(T.precision_at_k(d[m], samples))
        assert P.mae(d[m], d) == pytest.approx(T.mae_days(d[m], samples))
    assert P.coverage(d) == pytest.approx(T.coverage(d["lo"], d["hi"], samples))


def test_fire_block_is_reserve_month():
    assert P.fire_block("FIRMS_20250310_0002", "Anamalai") == "Anamalai|202503"


def test_bootstrap_is_seeded_and_resamples_whole_blocks(tmp_path):
    _write(tmp_path / "w.csv", _water_rows())
    d = P.load_water(tmp_path / "w.csv")
    a = P.block_bootstrap(d, "cell", P.water_scores, n_boot=40, seed=7)
    b = P.block_bootstrap(d, "cell", P.water_scores, n_boot=40, seed=7)
    assert a == b
    assert a["_blocks"]["n_blocks"] == 24
    mae = a["model:mae_days"]
    assert mae["ci_low"] <= mae["estimate"] <= mae["ci_high"]
    # model is far better than climatology on this synthetic set: paired gain is positive
    gain = a["diff:climatology:mae_days"]
    assert gain["estimate"] > 0 and gain["ci_low"] > 0 and gain["model_better_share"] == 1.0


def test_make_writes_tables_figures_and_json(tmp_path):
    _write(tmp_path / "w.csv", _water_rows())
    _write(tmp_path / "f.csv", _fire_rows())
    out = tmp_path / "paper"
    res = P.make(out, tmp_path / "w.csv", tmp_path / "f.csv", tmp_path / "none.json", tmp_path / "none.json",
                 n_boot=20, seed=1, figures=True)
    for name in ["results.json", "table_water.csv", "table_water.tex", "table_fire.csv", "table_fire.tex",
                 "fig_water_metrics.png", "fig_water_pred_vs_true.pdf", "fig_water_coverage.png",
                 "fig_fire_roc.png", "fig_fire_reliability.pdf"]:
        assert (out / name).stat().st_size > 0, name
    saved = json.loads((out / "results.json").read_text(encoding="utf-8"))
    assert saved["settings"]["n_boot"] == 20
    assert res["fire_leave_one_reserve_out"]["_blocks"]["n_blocks"] == 15  # 3 reserves x 5 months
    tex = (out / "table_water.tex").read_text(encoding="utf-8")
    assert r"\toprule" in tex and "Survival model (ours)" in tex


def test_outputs_carry_no_coordinates(tmp_path):
    _write(tmp_path / "w.csv", _water_rows())
    out = tmp_path / "paper"
    P.make(out, tmp_path / "w.csv", tmp_path / "missing.csv", tmp_path / "x.json", tmp_path / "x.json",
           n_boot=5, figures=False)
    text = (out / "results.json").read_text() + (out / "table_water.csv").read_text()
    for word in ("lat", "lon", "lng", "coordinates"):
        assert word not in text.lower()
