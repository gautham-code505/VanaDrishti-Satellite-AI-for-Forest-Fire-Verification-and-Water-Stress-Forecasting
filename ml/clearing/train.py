"""Clearing verifier: is a DIST-ALERT patch a real clearing? Same maths as the fire verifier.

Input:  ml/outputs/clearing_dataset.csv (clearing.build_dataset)
Output: ml/outputs/clearing_verified.json  (CONTRACT.md: every patch, scored out of fold where labelled)
        ml/outputs/clearing_metrics.json   (leave-one-reserve-out vs the alert's own DIST confidence)
        ml/models/clearing_verifier/      (final model + calibration for scoring new alerts)

Labels are the persistence proxy (CONTRACT.md); the team's hand check (clearing.evaluate) measures the proxy and the
model against people. Leave-one-reserve-out: every labelled patch is scored by a model that never saw its reserve.
Unlabelled patches (too recent, or a middling drop) are scored by the final model.

Gate: the model's verdicts are shown only if its pooled ROC-AUC beats the alert's own DIST confidence with the 95%
block-bootstrap lower bound of the gain > 0 (0.1 deg blocks). Otherwise, or with too few labels, every alert is
written with label "unverified" and no probability: the team's hand check decides.

Usage (run from ml/):
  python -m clearing.train --dry-run
  python -m clearing.train
"""

from __future__ import annotations

import argparse
import csv
import json
import math
import sys
from pathlib import Path
from typing import Sequence

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import numpy as np

from clearing.build_dataset import DRY_RUN_CSV, FEATURES, OUT_CSV, relabel
from evaluation.metrics import paired_gain_ci
from fire_verifier import train as ft

ML_DIR = Path(__file__).resolve().parents[1]
OUT = ML_DIR / "outputs"
MIN_POSITIVES = 20
WORDS = {"verified": "likely_clearing", "uncertain": "uncertain", "likely_false": "likely_natural"}
REASONS = {  # feature: (text when it pushes towards clearing, text when it pushes away)
    "area_ha": ("Large patch", "Small patch"),
    "compactness": ("Compact, regular shape (cut edges)", "Irregular shape (natural)"),
    "month": ("Outside the leaf-fall season", "Leaf-fall season"),
    "elevation_m": ("Elevation where clearings happen", "Elevation where clearings are rare"),
    "slope_deg": ("Gentle slope (easy to clear)", "Steep slope"),
    "tree_frac": ("Was tree cover", "Was not mainly trees"),
    "crop_frac": ("Next to cropland", "Away from cropland"),
    "built_frac": ("Near buildings or roads", "Away from buildings"),
    "grass_shrub_frac": ("Shrub or grass around", "Little grass or shrub"),
    "treecover2000": ("Dense tree cover in 2000", "Sparse tree cover in 2000"),
    "glad_agrees": ("Landsat GLAD alert agrees", "No Landsat GLAD alert"),
    "pre_ndvi": ("Green before the alert", "Already sparse before"),
    "pre_nbr": ("Healthy vegetation before", "Stressed vegetation before"),
    "pre_ndmi": ("Moist vegetation before", "Dry vegetation before"),
    "post_ndvi": ("Bare after the alert", "Still green after the alert"),
    "post_nbr": ("Low NBR after", "NBR holds up after"),
    "post_ndmi": ("Dry surface after", "Moisture holds up after"),
    "d_ndvi": ("Large drop in vegetation", "Small drop in vegetation"),
    "d_nbr": ("Large NBR drop", "Small NBR drop"),
    "d_ndmi": ("Large moisture drop", "Small moisture drop"),
    "pre_vv": ("Radar: dense canopy before", "Radar: open before"),
    "post_vv": ("Radar: canopy gone after", "Radar: canopy still there"),
    "d_vv": ("Radar backscatter fell", "Radar backscatter steady"),
    "fire_pre": ("Fire nearby before", "No fire before"),
    "fire_post": ("No fire scar signal", "Fire detected nearby (likely a burn)"),
}
assert set(REASONS) == set(FEATURES)


def matrix(rows: Sequence[dict]) -> np.ndarray:
    return np.array([[ft._num(r.get(c, "")) for c in FEATURES] for r in rows], float)


def fit(X: np.ndarray, y: np.ndarray):
    import lightgbm as lgb

    return lgb.train(ft.LGB_PARAMS, lgb.Dataset(X, label=y, feature_name=FEATURES, free_raw_data=False),
                     num_boost_round=ft.NUM_ROUNDS)


def reasons(contrib: np.ndarray, label: str, k: int = 3) -> list[str]:
    order = np.argsort(-contrib) if label == "verified" else np.argsort(contrib) if label == "likely_false" \
        else np.argsort(-np.abs(contrib))
    out: list[str] = []
    for j in order:
        t = REASONS[FEATURES[j]][0 if contrib[j] >= 0 else 1]
        if t not in out:
            out.append(t)
        if len(out) == k:
            break
    while len(out) < k:
        out.append("Other factors contribute little")
    return out


def _score(booster, cal_s, cal_y, rows, alpha):
    X = matrix(rows)
    raw = booster.predict(X)
    va = ft.venn_abers(cal_s, cal_y, raw)
    pv = ft.mondrian_pvalues(cal_s, cal_y, raw)
    contrib = booster.predict(X, pred_contrib=True)[:, :-1]
    out = []
    for i, r in enumerate(rows):
        lab = ft.conformal_label(pv[i, 0], pv[i, 1], alpha)
        out.append({"id": r["id"], "reserve": r["reserve"], "lat": float(r["lat"]), "lng": float(r["lng"]),
                    "date": r["date"], "area_ha": float(r["area_ha"]), "p_clearing": round(float(va[i, 2]), 2),
                    "ci_low": math.floor(float(va[i, 0]) * 100) / 100,
                    "ci_high": math.ceil(float(va[i, 1]) * 100) / 100, "label": WORDS[lab],
                    "top_reasons": reasons(contrib[i], lab), "glad_agrees": r.get("glad_agrees") == "1",
                    "_pv": pv[i]})
    return out


def _fit_cal(train_rows):
    mask = ft.spatial_cal_split(train_rows)
    fit_rows = [r for r, c in zip(train_rows, mask) if not c]
    cal_rows = [r for r, c in zip(train_rows, mask) if c]
    b = fit(matrix(fit_rows), ft.labels_of(fit_rows))
    return b, b.predict(matrix(cal_rows)), ft.labels_of(cal_rows), len(fit_rows), len(cal_rows)


def run(rows: Sequence[dict], alpha: float = ft.ALPHA) -> tuple[list[dict], dict, object]:
    lab = [r for r in rows if r.get("label") in ("0", "1")]
    pos = sum(r["label"] == "1" for r in lab)
    metrics = {"n_patches": len(rows), "n_labelled": len(lab), "n_clearing": pos, "alpha": alpha,
               "split": "leave-one-reserve-out", "features": FEATURES}
    if pos < MIN_POSITIVES or len(lab) - pos < MIN_POSITIVES:
        metrics["status"] = (f"Only {pos} clearings and {len(lab) - pos} recoveries among labelled alerts: too few to "
                             f"train (need {MIN_POSITIVES} of each). The hand check decides.")
        return [], metrics, None
    folds = ft.make_folds(lab, min_class=max(3, min(ft.MIN_FOLD_CLASS, pos // 5)))
    oof, ys, pm, pc, pvs, bl = {}, [], [], [], [], []
    per_fold = {}
    for name, held in folds.items():
        tr = [r for r in lab if r["reserve"] not in held]
        te = [r for r in lab if r["reserve"] in held]
        if len({r["label"] for r in tr}) < 2:
            continue
        b, cs, cy, nf, nc = _fit_cal(tr)
        sc = _score(b, cs, cy, te, alpha)
        y = ft.labels_of(te)
        conf = np.array([ft._num(r["dist_conf"]) for r in te])
        per_fold[name] = {"held_out": held, "model": ft.binary_metrics(y, np.array([s["p_clearing"] for s in sc])),
                          "dist_confidence": ft.binary_metrics(y, conf / np.nanmax(conf) if np.nanmax(conf) else conf)}
        for s in sc:
            oof[s["id"]] = s
        ys.append(y)
        pm.append(np.array([s["p_clearing"] for s in sc]))
        pc.append(conf)
        pvs.append(np.array([s["_pv"] for s in sc]))
        bl += [f"{math.floor(float(r['lat']) / 0.1)}_{math.floor(float(r['lng']) / 0.1)}" for r in te]
    y = np.concatenate(ys)
    conf = np.concatenate(pc)
    blocks = np.array(bl)
    metrics["folds"] = per_fold
    metrics["pooled"] = {"model": ft.binary_metrics(y, np.concatenate(pm)),
                         "dist_confidence": ft.binary_metrics(y, conf / np.nanmax(conf)),
                         "conformal": ft.conformal_metrics(y, np.concatenate(pvs), alpha)}
    metrics["gate"] = gate(y, np.concatenate(pm), conf, blocks)
    metrics["status"] = "trained" if metrics["gate"]["passed"] else "no skill over DIST confidence: verdicts hidden"
    final, cs, cy, nf, nc = _fit_cal(lab)
    metrics["final"] = {"n_fit": nf, "n_cal": nc}
    unl = [r for r in rows if r["id"] not in oof]
    scored = list(oof.values()) + (_score(final, cs, cy, unl, alpha) if unl else [])
    for s in scored:
        s.pop("_pv", None)
    scored.sort(key=lambda s: (s["date"], s["id"]))
    return scored, metrics, (final, cs, cy)


def unverified(rows: Sequence[dict]) -> list[dict]:
    out = [{"id": r["id"], "reserve": r["reserve"], "lat": float(r["lat"]), "lng": float(r["lng"]), "date": r["date"],
            "area_ha": float(r["area_ha"]), "p_clearing": None, "ci_low": None, "ci_high": None,
            "label": "unverified", "top_reasons": [], "glad_agrees": r.get("glad_agrees") == "1"} for r in rows]
    return sorted(out, key=lambda s: (s["date"], s["id"]))


def gate(y: np.ndarray, p_model: np.ndarray, conf: np.ndarray, blocks: np.ndarray) -> dict:
    from sklearn.metrics import roc_auc_score

    def auc(yy, ss):
        return float("nan") if len(set(yy.tolist())) < 2 else roc_auc_score(yy, np.nan_to_num(ss))

    g, lo, hi = paired_gain_ci(auc, p_model, conf, [y], blocks, n_boot=1000)
    return {"auc_gain_vs_dist": round(g, 4), "ci": [round(lo, 4), round(hi, 4)], "passed": bool(lo > 0)}


def save_bundle(path: Path, bundle, alpha: float) -> None:
    final, cs, cy = bundle
    path.mkdir(parents=True, exist_ok=True)
    (path / "model.txt").write_text(final.model_to_string(), encoding="utf-8")
    (path / "calibration.json").write_text(json.dumps({"scores": [round(float(s), 6) for s in cs],
                                                       "labels": [int(v) for v in cy]}), encoding="utf-8")
    (path / "meta.json").write_text(json.dumps({"features": FEATURES, "alpha": alpha}, indent=1), encoding="utf-8")


def main(argv: Sequence[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args(argv)
    src = DRY_RUN_CSV if a.dry_run else OUT_CSV
    if not src.exists():
        raise SystemExit(f"Missing {src}: run python -m clearing.build_dataset first.")
    rows = relabel(list(csv.DictReader(src.open(encoding="utf-8"))))
    scored, metrics, bundle = run(rows)
    sfx = "_dryrun" if a.dry_run else ""
    metrics["dryRun"] = a.dry_run
    (OUT / f"clearing_metrics{sfx}.json").write_text(json.dumps(metrics, indent=1) + "\n", encoding="utf-8")
    print(f"{metrics['n_patches']} patches, {metrics['n_labelled']} labelled, {metrics['n_clearing']} clearings",
          file=sys.stderr)
    if bundle is None or not metrics["gate"]["passed"]:
        print(metrics["status"], metrics.get("gate", ""), file=sys.stderr)
        (OUT / f"clearing_verified{sfx}.json").write_text(json.dumps(unverified(rows), indent=1) + "\n",
                                                           encoding="utf-8")
        print(f"Wrote clearing_verified{sfx}.json: {len(rows)} alerts, all unverified", file=sys.stderr)
        return 0
    (OUT / f"clearing_verified{sfx}.json").write_text(json.dumps(scored, indent=1) + "\n", encoding="utf-8")
    save_bundle(ML_DIR / "models" / f"clearing_verifier{sfx}", bundle, ft.ALPHA)
    pm, pc = metrics["pooled"]["model"], metrics["pooled"]["dist_confidence"]
    cf = metrics["pooled"]["conformal"]
    print(f"Pooled ROC-AUC model {pm['roc_auc']} vs DIST confidence {pc['roc_auc']}; PR-AUC {pm['pr_auc']} vs "
          f"{pc['pr_auc']}; conformal coverage {cf['coverage']}", file=sys.stderr)
    counts = {k: sum(s["label"] == k for s in scored) for k in WORDS.values()}
    print(f"Wrote clearing_verified{sfx}.json: {counts}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
