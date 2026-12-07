"""Train and evaluate the fire-alert verifier; write alerts_verified.json for the app.

Input:  ml/outputs/fire_dataset.csv          (from fire_verifier.build_dataset)
Output: ml/outputs/alerts_verified.json      (CONTRACT.md shape, every alert in the table)
        ml/outputs/fire_metrics.json         (per-fold + pooled metrics, model vs baselines)
        ml/outputs/fire_oof_predictions.csv  (one row per labelled alert, for paper figures)

Evaluation is leave-one-reserve-out (LORO): each fold holds out one reserve (small reserves are
pooled into one fold), so every score in the paper comes from a reserve the model never saw.
Inside each fold the training reserves are split by ~11 km spatial blocks into a fit set and a
calibration set. The calibration set gives:
  * p_fire, ci_low, ci_high: inductive Venn–Abers (calibrated probability and its interval);
  * label: 90% Mondrian conformal prediction set ({1} verified, {0} likely_false, else uncertain).
Every alert in alerts_verified.json, labelled or not, is scored by the fold model that did not
see its reserve. top_reasons are the 3 largest exact tree-SHAP contributions (LightGBM pred_contrib).

Baselines on the same folds: the unchanged rule engine (ai/src/rule_engine/rule_evaluator.py) and
the FIRMS confidence flag alone.

Usage (run from ml/):
  python -m fire_verifier.train --dry-run      # on fire_dataset_dryrun.csv, writes *_dryrun files
  python -m fire_verifier.train
"""

from __future__ import annotations

import argparse
import csv
import importlib.util
import json
import math
import random
import sys
from collections import defaultdict
from pathlib import Path
from typing import Sequence

if __package__ in (None, ""):  # run by file path: make ml/ importable
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import numpy as np

from fire_verifier.build_dataset import COMPASS, FEATURE_COLUMNS, NATURAL_CLASSES, SEED
from fire_verifier.build_dataset import DRY_RUN_CSV as DATASET_DRYRUN
from fire_verifier.build_dataset import OUT_CSV as DATASET

ML_DIR = Path(__file__).resolve().parents[1]
REPO_DIR = ML_DIR.parent
OUT = ML_DIR / "outputs"
RULE_ENGINE = REPO_DIR / "ai" / "src" / "rule_engine" / "rule_evaluator.py"

ALPHA = 0.10  # 90% conformal sets
CAL_FRACTION = 0.25  # share of spatial blocks in each fold's training reserves used for calibration
BLOCK_DEG = 0.1  # ~11 km spatial blocks for the fit/calibration split
MIN_FOLD_CLASS = 15  # a reserve needs this many fires AND non-fires to be its own fold
LGB_PARAMS = {
    "objective": "binary", "learning_rate": 0.05, "num_leaves": 15, "min_child_samples": 20,
    "feature_fraction": 0.8, "bagging_fraction": 0.8, "bagging_freq": 1, "lambda_l2": 1.0,
    "seed": SEED, "deterministic": True, "force_row_wise": True, "num_threads": 1, "verbose": -1,
}
NUM_ROUNDS = 300

# wind_dir is a compass string: encode as sin/cos of the bearing so N and NNW are close.
MODEL_FEATURES = [c for c in FEATURE_COLUMNS if c != "wind_dir"] + ["wind_dir_sin", "wind_dir_cos"]
CATEGORICAL = ["lc_point"]
assert not any(c.startswith("lbl_") or c == "label" for c in MODEL_FEATURES), "label leakage"

LANDCOVER_NAMES = {10: "forest", 20: "shrubland", 30: "grassland", 40: "cropland", 50: "built-up",
                   60: "bare ground", 80: "water", 90: "wetland", 95: "mangrove"}
# feature -> (text when it pushes towards "real fire", text when it pushes towards "false alert")
REASONS = {
    "frp": ("High fire power (FRP)", "Low fire power (FRP)"),
    "bright_ti4": ("Hot thermal signal", "Weak thermal signal"),
    "bright_ti5": ("Warm background", "Cool background"),
    "scan": ("Pixel size favours a fire", "Pixel size suggests a false alert"),
    "track": ("Pixel size favours a fire", "Pixel size suggests a false alert"),
    "confidence_ord": ("High FIRMS confidence", "Low FIRMS confidence"),
    "is_night": ("Night-time detection pattern", "Day-time detection pattern"),
    "pre_ndvi": ("Vegetation present before alert", "Little vegetation before alert"),
    "pre_ndmi": ("Dry fuel (low NDMI)", "Moist fuel (high NDMI)"),
    "pre_nbr": ("Burnable fuel before alert", "Little burnable fuel"),
    "frac_tree": ("Forest cover nearby", "Little forest nearby"),
    "frac_shrub": ("Shrubland nearby", "Little shrubland nearby"),
    "frac_grass": ("Grassland nearby", "Little grassland nearby"),
    "frac_crop": ("No crop fields nearby", "Crop fields nearby"),
    "frac_built": ("No settlement nearby", "Settlement or industry nearby"),
    "elevation_m": ("Elevation fits fire pattern", "Elevation fits false-alert pattern"),
    "slope_deg": ("Slope fits fire pattern", "Slope fits false-alert pattern"),
    "t2m_max_c": ("Hot day", "Cool day"),
    "rh_pct": ("Dry air (low humidity)", "Humid air"),
    "wind_kmh": ("Wind favours spread", "Calm wind"),
    "wind_dir_sin": ("Wind direction fits fire pattern", "Wind direction fits false-alert pattern"),
    "wind_dir_cos": ("Wind direction fits fire pattern", "Wind direction fits false-alert pattern"),
    "rain_7d_mm": ("No recent rain (7 days)", "Recent rain (7 days)"),
    "rain_30d_mm": ("Dry month (little rain)", "Wet month (rain)"),
    "n_same_fire_1km": ("Several detections of the same fire", "Isolated single detection"),
    "n_prev_years_1km": ("Unlike past repeat burns here", "Repeat burning site (likely farm fire)"),
    "month": ("Peak fire month", "Off-peak month"),
    "doy": ("Peak fire season", "Off-peak season"),
}
assert set(REASONS) | {"lc_point"} == set(MODEL_FEATURES)


# --- Data ---------------------------------------------------------------------------------


def _num(v: str) -> float:
    return float(v) if v not in ("", None) else math.nan


def read_table(path: Path) -> list[dict]:
    with path.open(encoding="utf-8") as fh:
        return list(csv.DictReader(fh))


def feature_matrix(rows: Sequence[dict]) -> np.ndarray:
    """Model inputs only (never lbl_* columns); missing values become NaN for LightGBM."""
    X = np.full((len(rows), len(MODEL_FEATURES)), np.nan)
    for i, r in enumerate(rows):
        for j, c in enumerate(MODEL_FEATURES):
            if c in ("wind_dir_sin", "wind_dir_cos"):
                d = r.get("wind_dir") or ""
                if d in COMPASS:
                    rad = math.radians(COMPASS.index(d) * 22.5)
                    X[i, j] = math.sin(rad) if c == "wind_dir_sin" else math.cos(rad)
            else:
                X[i, j] = _num(r.get(c, ""))
    return X


def labels_of(rows: Sequence[dict]) -> np.ndarray:
    return np.array([int(r["label"]) for r in rows])


def make_folds(rows: Sequence[dict], min_class: int = MIN_FOLD_CLASS) -> dict[str, list[str]]:
    """Fold name -> reserves held out. Reserves with too few fires or non-fires are pooled."""
    counts = defaultdict(lambda: [0, 0])
    for r in rows:
        counts[r["reserve"]][int(r["label"])] += 1
    groups: list[list[str]] = []
    cur, c = [], [0, 0]
    for res in sorted(counts, key=lambda k: (min(counts[k]), k)):  # smallest first, so they pool together
        if min(counts[res]) >= min_class:  # big enough: always its own fold
            groups.append([res])
            continue
        cur.append(res)
        c = [c[0] + counts[res][0], c[1] + counts[res][1]]
        if min(c) >= min_class:
            groups.append(cur)
            cur, c = [], [0, 0]
    if cur:  # leftover too small on its own: join the smallest existing fold
        if groups:
            smallest = min(groups, key=lambda g: min(sum(counts[k][0] for k in g), sum(counts[k][1] for k in g)))
            smallest.extend(cur)
        else:
            groups.append(cur)
    return {(g[0] if len(g) == 1 else "Pooled(" + "+".join(sorted(g)) + ")"): sorted(g) for g in groups}


def spatial_cal_split(rows: Sequence[dict], frac: float = CAL_FRACTION, seed: int = SEED) -> np.ndarray:
    """Boolean mask, True = calibration. Whole ~11 km blocks go to one side (no spatial leakage)."""
    blocks = sorted({(math.floor(float(r["lat"]) / BLOCK_DEG), math.floor(float(r["lng"]) / BLOCK_DEG)) for r in rows})
    rng = random.Random(seed)
    rng.shuffle(blocks)
    cal_blocks = set(blocks[: max(1, round(len(blocks) * frac))])
    mask = np.array([(math.floor(float(r["lat"]) / BLOCK_DEG), math.floor(float(r["lng"]) / BLOCK_DEG)) in cal_blocks
                     for r in rows])
    y = labels_of(rows)
    if len(set(y[mask])) < 2 or len(set(y[~mask])) < 2:  # too few blocks for a clean split: fall back by row
        idx = list(range(len(rows)))
        rng.shuffle(idx)
        mask = np.zeros(len(rows), dtype=bool)
        mask[idx[: max(2, round(len(rows) * frac))]] = True
    return mask


# --- Calibration and conformal --------------------------------------------------------------


def _isotonic_at(scores: np.ndarray, y: np.ndarray, s: float) -> float:
    from sklearn.isotonic import IsotonicRegression

    iso = IsotonicRegression(out_of_bounds="clip", y_min=0.0, y_max=1.0)
    iso.fit(scores, y)
    return float(iso.predict([s])[0])


def venn_abers(cal_scores: np.ndarray, cal_y: np.ndarray, test_scores: np.ndarray) -> np.ndarray:
    """Inductive Venn–Abers: rows of (p0, p1, p_merged) with p0 <= p_merged <= p1."""
    out = np.empty((len(test_scores), 3))
    for i, s in enumerate(test_scores):
        sc = np.append(cal_scores, s)
        p0 = _isotonic_at(sc, np.append(cal_y, 0), s)
        p1 = _isotonic_at(sc, np.append(cal_y, 1), s)
        p0, p1 = min(p0, p1), max(p0, p1)
        merged = p1 / (1.0 - p0 + p1) if (1.0 - p0 + p1) > 0 else 0.5
        out[i] = (p0, p1, min(max(merged, p0), p1))
    return out


def mondrian_pvalues(cal_scores: np.ndarray, cal_y: np.ndarray, test_scores: np.ndarray) -> np.ndarray:
    """Class-conditional conformal p-values, columns (p for 'no fire', p for 'fire').

    Nonconformity of class 1 is 1 - score, of class 0 is score; each class uses only its own
    calibration examples, so coverage holds for fires and non-fires separately.
    """
    out = np.empty((len(test_scores), 2))
    for cls in (0, 1):
        a_cal = np.sort(cal_scores[cal_y == cls] if cls == 0 else 1.0 - cal_scores[cal_y == cls])
        a_test = test_scores if cls == 0 else 1.0 - test_scores
        n_ge = len(a_cal) - np.searchsorted(a_cal, a_test, side="left")
        out[:, cls] = (n_ge + 1) / (len(a_cal) + 1)
    return out


def conformal_label(p_no: float, p_yes: float, alpha: float = ALPHA) -> str:
    in_set = (p_no > alpha, p_yes > alpha)
    if in_set == (False, True):
        return "verified"
    if in_set == (True, False):
        return "likely_false"
    return "uncertain"


# --- Baselines --------------------------------------------------------------------------------


def _load_rule_engine():
    spec = importlib.util.spec_from_file_location("rule_evaluator", RULE_ENGINE)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod.evaluate_rules


def rule_scores(rows: Sequence[dict]) -> np.ndarray:
    """Rule-engine risk_score / 100. No KBDI in our data, so droughtIndex = 0 for every alert."""
    evaluate = _load_rule_engine()
    out = []
    for r in rows:
        lc = _num(r.get("lc_point", ""))
        weather = {
            "tempCelsius": 0.0 if math.isnan(_num(r.get("t2m_max_c", ""))) else _num(r["t2m_max_c"]),
            "humidityPercent": 100.0 if math.isnan(_num(r.get("rh_pct", ""))) else _num(r["rh_pct"]),
            "windSpeedKmh": 0.0 if math.isnan(_num(r.get("wind_kmh", ""))) else _num(r["wind_kmh"]),
            "windDirection": r.get("wind_dir") or "N",
            "droughtIndex": 0,
        }
        location = {
            "sector": "scrub" if lc == 20 else "",
            "altitudeMeters": 0.0 if math.isnan(_num(r.get("elevation_m", ""))) else _num(r["elevation_m"]),
            "lat": float(r["lat"]), "lng": float(r["lng"]),
        }
        out.append(evaluate(weather, location)["risk_score"] / 100.0)
    return np.array(out)


def confidence_scores(rows: Sequence[dict]) -> np.ndarray:
    return np.array([_num(r.get("confidence_ord", "")) / 2.0 for r in rows])


# --- Metrics ----------------------------------------------------------------------------------


def binary_metrics(y: np.ndarray, score: np.ndarray) -> dict:
    from sklearn.metrics import average_precision_score, brier_score_loss, f1_score, roc_auc_score

    score = np.nan_to_num(score, nan=0.0)
    two = len(set(y.tolist())) == 2
    return {
        "n": int(len(y)), "n_fire": int(y.sum()),
        "roc_auc": round(float(roc_auc_score(y, score)), 4) if two else None,
        "pr_auc": round(float(average_precision_score(y, score)), 4) if two else None,
        "brier": round(float(brier_score_loss(y, np.clip(score, 0, 1))), 4),
        "f1_at_0.5": round(float(f1_score(y, score >= 0.5, zero_division=0)), 4),
    }


def conformal_metrics(y: np.ndarray, pvals: np.ndarray, alpha: float = ALPHA) -> dict:
    in_set = pvals > alpha
    covered = in_set[np.arange(len(y)), y]
    singleton = in_set.sum(axis=1) == 1
    out = {"coverage": round(float(covered.mean()), 4), "singleton_rate": round(float(singleton.mean()), 4)}
    for cls, name in ((1, "fire"), (0, "no_fire")):
        m = y == cls
        out[f"coverage_{name}"] = round(float(covered[m].mean()), 4) if m.any() else None
    return out


# --- SHAP reasons -------------------------------------------------------------------------


def top_reasons(contrib: np.ndarray, x: np.ndarray, label: str, k: int = 3) -> list[str]:
    """Plain-English reasons from one row of SHAP contributions (log-odds, without the bias column).

    verified -> strongest pushes towards fire; likely_false -> strongest pushes away; uncertain ->
    largest in either direction. Always exactly k distinct texts.
    """
    if label == "verified":
        order = np.argsort(-contrib)
    elif label == "likely_false":
        order = np.argsort(contrib)
    else:
        order = np.argsort(-np.abs(contrib))
    reasons: list[str] = []
    for j in order:
        feat = MODEL_FEATURES[j]
        if feat == "lc_point":
            name = LANDCOVER_NAMES.get(int(x[j]), "unknown land") if not math.isnan(x[j]) else "unknown land"
            text = f"Land cover: {name}" + (" (burnable)" if not math.isnan(x[j]) and int(x[j]) in NATURAL_CLASSES else "")
        else:
            text = REASONS[feat][0 if contrib[j] >= 0 else 1]
        if text not in reasons:
            reasons.append(text)
        if len(reasons) == k:
            break
    while len(reasons) < k:  # only if almost every feature ties: pad honestly
        reasons.append("Other factors contribute little")
    return reasons


# --- Model --------------------------------------------------------------------------------


def fit_lgb(X: np.ndarray, y: np.ndarray):
    import lightgbm as lgb

    ds = lgb.Dataset(X, label=y, feature_name=MODEL_FEATURES, categorical_feature=CATEGORICAL, free_raw_data=False)
    return lgb.train(LGB_PARAMS, ds, num_boost_round=NUM_ROUNDS)


def run(rows: Sequence[dict], alpha: float = ALPHA) -> tuple[list[dict], dict, list[dict]]:
    """LORO CV. Returns (alerts_verified rows, metrics, out-of-fold prediction rows)."""
    labelled = [r for r in rows if r.get("label") in ("0", "1")]
    if len(labelled) < 50:
        raise SystemExit(f"Only {len(labelled)} labelled alerts: need at least 50 to train.")
    folds = make_folds(labelled)
    min_class = MIN_FOLD_CLASS
    while len(folds) < 2 and min_class > 1:  # tiny tables (dry run): accept smaller folds, say so
        min_class //= 2
        folds = make_folds(labelled, min_class)
        print(f"Too few alerts for {MIN_FOLD_CLASS}-per-class folds; using {min_class}", file=sys.stderr)
    if len(folds) < 2:
        raise SystemExit(f"Need at least 2 reserve folds, got {list(folds)}: add more alerts.")

    alerts, oof = [], []
    per_fold = {}
    pooled = {"y": [], "model": [], "rule": [], "confidence": [], "pvals": []}
    for fold, held in folds.items():
        train_rows = [r for r in labelled if r["reserve"] not in held]
        test_lab = [r for r in labelled if r["reserve"] in held]
        test_all = [r for r in rows if r["reserve"] in held]
        cal_mask = spatial_cal_split(train_rows)
        fit_rows = [r for r, c in zip(train_rows, cal_mask) if not c]
        cal_rows = [r for r, c in zip(train_rows, cal_mask) if c]

        booster = fit_lgb(feature_matrix(fit_rows), labels_of(fit_rows))
        cal_s = booster.predict(feature_matrix(cal_rows))
        cal_y = labels_of(cal_rows)

        X_all = feature_matrix(test_all)
        raw = booster.predict(X_all)
        va = venn_abers(cal_s, cal_y, raw)
        pv = mondrian_pvalues(cal_s, cal_y, raw)
        contrib = booster.predict(X_all, pred_contrib=True)[:, :-1]  # drop bias column

        for i, r in enumerate(test_all):
            lab = conformal_label(pv[i, 0], pv[i, 1], alpha)
            alerts.append({
                "id": r["id"], "lat": round(float(r["lat"]), 3), "lng": round(float(r["lng"]), 3),
                "date": r["date"], "reserve": r["reserve"], "source": r.get("source") or "VIIRS",
                "p_fire": round(float(va[i, 2]), 2),
                "ci_low": math.floor(float(va[i, 0]) * 100) / 100,
                "ci_high": math.ceil(float(va[i, 1]) * 100) / 100,
                "label": lab, "top_reasons": top_reasons(contrib[i], X_all[i], lab),
            })

        idx = {r["id"]: i for i, r in enumerate(test_all)}
        sel = np.array([idx[r["id"]] for r in test_lab])
        y = labels_of(test_lab)
        p_model, p_rule, p_conf = va[sel, 2], rule_scores(test_lab), confidence_scores(test_lab)
        per_fold[fold] = {
            "held_out": held, "n_fit": len(fit_rows), "n_cal": len(cal_rows),
            "model": binary_metrics(y, p_model), "rule_engine": binary_metrics(y, p_rule),
            "firms_confidence": binary_metrics(y, p_conf), "conformal": conformal_metrics(y, pv[sel], alpha),
        }
        for key, val in (("y", y), ("model", p_model), ("rule", p_rule), ("confidence", p_conf), ("pvals", pv[sel])):
            pooled[key].append(val)
        for r, pm, pr, pc in zip(test_lab, p_model, p_rule, p_conf):
            oof.append({"id": r["id"], "reserve": r["reserve"], "fold": fold, "label": r["label"],
                        "p_model": round(float(pm), 4), "p_rule": round(float(pr), 4), "p_confidence": round(float(pc), 4)})

    y = np.concatenate(pooled["y"])
    metrics = {
        "split": "leave-one-reserve-out", "alpha": alpha, "seed": SEED, "features": MODEL_FEATURES,
        "n_alerts": len(rows), "n_labelled": len(labelled), "folds": per_fold,
        "pooled": {
            "model": binary_metrics(y, np.concatenate(pooled["model"])),
            "rule_engine": binary_metrics(y, np.concatenate(pooled["rule"])),
            "firms_confidence": binary_metrics(y, np.concatenate(pooled["confidence"])),
            "conformal": conformal_metrics(y, np.concatenate(pooled["pvals"]), alpha),
        },
        "label_counts": {k: sum(a["label"] == k for a in alerts) for k in ("verified", "uncertain", "likely_false")},
    }
    fold_wins = [f["model"]["roc_auc"] > f["rule_engine"]["roc_auc"] for f in per_fold.values()
                 if f["model"]["roc_auc"] is not None and f["rule_engine"]["roc_auc"] is not None]
    metrics["beats_rule_engine"] = {
        "pooled_roc_auc": metrics["pooled"]["model"]["roc_auc"] > metrics["pooled"]["rule_engine"]["roc_auc"],
        "folds_won": f"{sum(fold_wins)}/{len(fold_wins)}",
    }
    alerts.sort(key=lambda a: (a["date"], a["id"]))
    return alerts, metrics, oof


def paths(dry_run: bool) -> dict[str, Path]:
    sfx = "_dryrun" if dry_run else ""
    return {
        "dataset": DATASET_DRYRUN if dry_run else DATASET,
        "alerts": OUT / f"alerts_verified{sfx}.json",
        "metrics": OUT / f"fire_metrics{sfx}.json",
        "oof": OUT / f"fire_oof_predictions{sfx}.csv",
    }


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Train/evaluate the fire verifier (leave-one-reserve-out).")
    parser.add_argument("--dataset", type=Path, help="default ml/outputs/fire_dataset[_dryrun].csv")
    parser.add_argument("--dry-run", action="store_true", help="use the synthetic dry-run table; writes *_dryrun files")
    args = parser.parse_args(argv)
    p = paths(args.dry_run)
    dataset = args.dataset or p["dataset"]
    if not dataset.exists():
        hint = "python -m fire_verifier.build_dataset --dry-run" if args.dry_run else "python -m fire_verifier.build_dataset --project <id>"
        parser.error(f"{dataset} not found: run  {hint}  first")

    alerts, metrics, oof = run(read_table(dataset))
    OUT.mkdir(parents=True, exist_ok=True)
    p["alerts"].write_text(json.dumps(alerts, indent=1), encoding="utf-8")
    p["metrics"].write_text(json.dumps(metrics, indent=1), encoding="utf-8")
    with p["oof"].open("w", newline="", encoding="utf-8") as fh:
        w = csv.DictWriter(fh, fieldnames=list(oof[0]))
        w.writeheader()
        w.writerows(oof)

    pm, pr, pc = (metrics["pooled"][k] for k in ("model", "rule_engine", "firms_confidence"))
    cf = metrics["pooled"]["conformal"]
    print(f"Folds: {', '.join(metrics['folds'])}", file=sys.stderr)
    print(f"Pooled ROC-AUC  model {pm['roc_auc']}  rule engine {pr['roc_auc']}  FIRMS confidence {pc['roc_auc']}", file=sys.stderr)
    print(f"Pooled PR-AUC   model {pm['pr_auc']}  rule engine {pr['pr_auc']}  FIRMS confidence {pc['pr_auc']}", file=sys.stderr)
    print(f"Conformal 90%: coverage {cf['coverage']} (fire {cf['coverage_fire']}, no fire {cf['coverage_no_fire']}), "
          f"singleton {cf['singleton_rate']}", file=sys.stderr)
    print(f"Beats rule engine: pooled {metrics['beats_rule_engine']['pooled_roc_auc']}, "
          f"folds {metrics['beats_rule_engine']['folds_won']}", file=sys.stderr)
    print(f"Wrote {p['alerts']} ({len(alerts)} alerts: {metrics['label_counts']}), {p['metrics'].name}, {p['oof'].name}",
          file=sys.stderr)
    if args.dry_run:
        print("Dry run only: synthetic data, not for the paper.", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
