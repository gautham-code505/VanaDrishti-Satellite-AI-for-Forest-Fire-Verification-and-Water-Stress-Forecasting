"""Hand-check results: how many clearing alerts are real clearings, and how far people agree.

Input:  the hand-check export (GET /api/handcheck/export?family=CLEARING, saved as JSON), clearing_dataset.csv
        (for the proxy label) and clearing_verified.json (for the model label, when the gate passed).
Output: ml/outputs/clearing_handcheck_results.json

Truth per item: the label both checkers agree on (CANT_TELL and disagreements left out, and counted).
- alert precision: share of DIST-ALERT patches that are real clearings, stratified estimate over the sample strata
  (weights = each stratum's share of all alerts) with a 95% interval (Olofsson et al. 2014, eq. for a proportion
  under stratified random sampling); plus the unweighted share with a Wilson interval
- per-class shares (CLEARING / BURN / SEASONAL / OTHER) the same way
- Cohen's kappa between checker A and B (all five labels)
- proxy agreement: on items with an automatic label, how often it matches (1 = CLEARING, 0 = anything else)
- model: precision of "likely_clearing" when the model's verdicts are shown (gate passed)
Producer's accuracy needs a sample of places without alerts, which the hand check doesn't have: not reported.

Usage (run from ml/):  python -m clearing.evaluate --export handcheck_export.json
"""

from __future__ import annotations

import argparse
import csv
import json
import math
import sys
from collections import Counter
from pathlib import Path
from typing import Sequence

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from clearing.build_dataset import OUT_CSV, relabel

ML_DIR = Path(__file__).resolve().parents[1]
OUT = ML_DIR / "outputs" / "clearing_handcheck_results.json"
CLASSES = ("CLEARING", "BURN", "SEASONAL", "OTHER")
Z = 1.96


def wilson(k: int, n: int) -> list[float] | None:
    if n == 0:
        return None
    p = k / n
    d = 1 + Z * Z / n
    c = (p + Z * Z / (2 * n)) / d
    h = Z * math.sqrt(p * (1 - p) / n + Z * Z / (4 * n * n)) / d
    return [round(max(0.0, c - h), 4), round(min(1.0, c + h), 4)]


def stratified_share(items: Sequence[dict], cls: str) -> dict:
    """Stratified estimate of the share of alerts whose truth is cls, with a 95% interval."""
    by: dict[str, list[int]] = {}
    w: dict[str, float] = {}
    for it in items:
        by.setdefault(it["stratum"], []).append(int(it["truth"] == cls))
        w[it["stratum"]] = it["stratumWeight"]
    if not by:
        return {"estimate": None, "ci": None}
    tot = sum(w[s] for s in by)  # renormalise over strata that have usable items
    est, var = 0.0, 0.0
    for s, ys in by.items():
        ws, n = w[s] / tot, len(ys)
        p = sum(ys) / n
        est += ws * p
        if n > 1:
            var += ws * ws * p * (1 - p) / (n - 1)
    se = math.sqrt(var)
    return {"estimate": round(est, 4), "ci": [round(max(0.0, est - Z * se), 4), round(min(1.0, est + Z * se), 4)]}


def kappa(pairs: Sequence[tuple[str, str]]) -> float | None:
    if not pairs:
        return None
    n = len(pairs)
    po = sum(a == b for a, b in pairs) / n
    ca, cb = Counter(a for a, _ in pairs), Counter(b for _, b in pairs)
    pe = sum(ca[k] * cb[k] for k in set(ca) | set(cb)) / (n * n)
    return None if pe == 1 else round((po - pe) / (1 - pe), 4)


def evaluate(export: Sequence[dict], dataset: Sequence[dict], verified: Sequence[dict] | None) -> dict:
    pairs, items, skipped = [], [], Counter()
    for e in export:
        labs = [lb["label"] for lb in e["labels"]]
        if len(labs) < 2:
            skipped["fewer than two labels"] += 1
            continue
        pairs.append((labs[0], labs[1]))
        if "CANT_TELL" in labs:
            skipped["can't tell"] += 1
        elif labs[0] != labs[1]:
            skipped["checkers disagree"] += 1
        else:
            items.append({**e, "truth": labs[0]})
    n = len(items)
    k = sum(it["truth"] == "CLEARING" for it in items)
    out = {"n_export": len(export), "n_double": len(pairs), "n_truth": n, "skipped": dict(skipped),
           "kappa": kappa(pairs),
           "alert_precision": {**stratified_share(items, "CLEARING"), "unweighted": round(k / n, 4) if n else None,
                               "wilson": wilson(k, n)},
           "classes": {c: stratified_share(items, c) for c in CLASSES}}
    proxy = {r["id"]: r["label"] for r in dataset if r.get("label") in ("0", "1")}
    both = [(int(it["truth"] == "CLEARING"), int(proxy[it["alertId"]])) for it in items if it["alertId"] in proxy]
    out["proxy"] = {"n": len(both), "agreement": round(sum(a == b for a, b in both) / len(both), 4) if both else None,
                    "wilson": wilson(sum(a == b for a, b in both), len(both))}
    shown = {v["id"]: v["label"] for v in (verified or []) if v.get("label") != "unverified"}
    sel = [it for it in items if shown.get(it["alertId"]) == "likely_clearing"]
    ks = sum(it["truth"] == "CLEARING" for it in sel)
    out["model"] = {"n_likely_clearing": len(sel), "precision": round(ks / len(sel), 4) if sel else None,
                    "wilson": wilson(ks, len(sel))} if shown else {"status": "model verdicts hidden (gate not passed)"}
    return out


def main(argv: Sequence[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--export", required=True, type=Path)
    a = ap.parse_args(argv)
    export = json.loads(a.export.read_text(encoding="utf-8"))
    dataset = relabel(list(csv.DictReader(OUT_CSV.open(encoding="utf-8")))) if OUT_CSV.exists() else []
    vpath = ML_DIR / "outputs" / "clearing_verified.json"
    verified = json.loads(vpath.read_text(encoding="utf-8")) if vpath.exists() else None
    res = evaluate(export, dataset, verified)
    OUT.write_text(json.dumps(res, indent=1) + "\n", encoding="utf-8")
    ap_ = res["alert_precision"]
    print(f"{res['n_truth']} items with agreed truth (of {res['n_double']} double-labelled); kappa {res['kappa']}; "
          f"real clearings among alerts {ap_['estimate']} {ap_['ci']}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
