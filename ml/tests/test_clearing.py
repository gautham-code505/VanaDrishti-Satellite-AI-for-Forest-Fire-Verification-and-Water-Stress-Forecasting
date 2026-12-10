"""Clearing verifier: label rule, dataset rows, gate, hand-check sample and results (CONTRACT.md, M7)."""
import json
from datetime import date

import numpy as np

from clearing import build_dataset as bd
from clearing import evaluate as ev
from clearing import handcheck as hc
from clearing import train as tr


def test_label_needs_eight_months_and_a_clear_drop():
    assert bd.season_years(date(2025, 12, 5)) == (2025, 2026)
    assert bd.season_years(date(2026, 8, 1)) == (2025, 2026)
    assert bd.label(date(2025, 12, 5), 0.7, 0.5) == 1
    assert bd.label(date(2025, 12, 5), 0.7, 0.68) == 0
    assert bd.label(date(2025, 12, 5), 0.7, 0.6) is None  # middling drop
    assert bd.label(date(2025, 12, 5), 0.4, 0.1) is None  # not vegetated before
    assert bd.label(date(2026, 3, 1), 0.7, 0.4) is None  # only 7 months before the check
    assert bd.label(date(2026, 8, 1), 0.7, 0.4) is None  # monsoon alert, 2 months: the trap the rule avoids


def test_synthetic_rows_have_contract_fields_and_no_leak():
    rows = bd.synthetic("Mudumalai", n=40)
    assert rows and set(bd.FIELDS) <= set(rows[0]) | {"label"}
    assert all(r["id"].startswith("DIST_") and "_MUD_" in r["id"] for r in rows)
    assert all(abs(r["lat"] * 1000 - round(r["lat"] * 1000)) < 1e-6 for r in rows)  # 3 decimals
    assert not any(f.startswith("lbl_") or f == "label" for f in bd.FEATURES)
    again = bd.relabel([{k: ("" if v is None else str(v)) for k, v in r.items()} for r in rows])
    assert [r["label"] for r in again] == [str(r["label"]) for r in rows]


def test_too_few_labels_gives_unverified():
    rows = [{k: ("" if v is None else str(v)) for k, v in r.items()} for r in bd.synthetic("Bandipur", n=30)]
    for r in rows:
        r["label"] = ""
    scored, metrics, bundle = tr.run(rows)
    assert bundle is None and scored == [] and "too few" in metrics["status"]
    out = tr.unverified(rows)
    assert all(o["label"] == "unverified" and o["p_clearing"] is None and o["top_reasons"] == [] for o in out)


def test_gate_requires_gain_over_dist_confidence():
    rng = np.random.default_rng(0)
    y = rng.integers(0, 2, 400)
    blocks = np.array([str(i % 40) for i in range(400)])
    good = y + rng.normal(0, 0.3, 400)
    noise = rng.normal(0, 1, 400)
    assert tr.gate(y, good, noise, blocks)["passed"] is True
    assert tr.gate(y, noise, good, blocks)["passed"] is False


def test_handcheck_sample_is_stratified_and_seeded():
    rows = [{k: ("" if v is None else str(v)) for k, v in r.items()}
            for res in ("Mudumalai", "Anamalai") for r in bd.synthetic(res, n=150)]
    a, b = hc.draw(rows, per=10), hc.draw(rows, per=10)
    assert a == b and len(a) == 40
    assert {i["stratum"] for i in a} == {"dry_small", "dry_large", "wet_small", "wet_large"}
    assert abs(sum({i["stratum"]: i["stratumWeight"] for i in a}.values()) - 1) < 0.01
    assert all(i["beforeDate"] < i["alertDate"] < i["afterDate"] for i in a)


def test_evaluate_kappa_precision_and_proxy():
    export = []
    for i in range(20):
        lab = "CLEARING" if i < 6 else "SEASONAL"
        second = lab if i not in (18, 19) else "BURN"
        export.append({"alertId": f"A{i}", "stratum": "dry_small" if i % 2 else "wet_large", "stratumWeight": 0.5,
                       "labels": [{"label": lab, "checker": "A"}, {"label": second, "checker": "B"}]})
    export.append({"alertId": "A99", "stratum": "dry_small", "stratumWeight": 0.5,
                   "labels": [{"label": "CANT_TELL", "checker": "A"}, {"label": "CLEARING", "checker": "B"}]})
    dataset = [{"id": f"A{i}", "label": "1" if i < 4 else "0"} for i in range(20)]
    res = ev.evaluate(export, dataset, None)
    assert res["n_truth"] == 18 and res["skipped"] == {"checkers disagree": 2, "can't tell": 1}
    assert res["alert_precision"]["unweighted"] == round(6 / 18, 4)
    lo, hi = res["alert_precision"]["ci"]
    assert lo < res["alert_precision"]["estimate"] < hi
    assert 0 < res["kappa"] < 1
    assert res["proxy"]["n"] == 18 and res["proxy"]["agreement"] == round(16 / 18, 4)
    assert "hidden" in res["model"]["status"]
    assert ev.kappa([("A", "A"), ("B", "B")]) == 1.0
    assert ev.wilson(0, 0) is None
    json.dumps(res)
