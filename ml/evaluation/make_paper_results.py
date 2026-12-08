"""Paper tables and figures with block-bootstrap confidence intervals.

Reads the out-of-fold prediction files written by the two training scripts:

    ml/outputs/water_oof_predictions.csv   (water_forecast/train.py, leave-one-year-out folds)
    ml/outputs/fire_oof_predictions.csv    (fire_verifier/train.py, leave-one-reserve-out folds)
    ml/outputs/water_metrics.json, fire_metrics.json  (forward-chaining and conformal numbers)

and writes everything the paper needs to ml/outputs/paper/:

    results.json                         every number below, with 95% intervals
    table_water.csv / table_water.tex    MAE, C-index, precision@10 per method (+ paired diff vs model)
    table_fire.csv  / table_fire.tex     ROC-AUC, PR-AUC, Brier per method (+ paired diff vs model)
    fig_water_metrics.(png|pdf)          point estimates with 95% intervals, per metric
    fig_water_pred_vs_true.(png|pdf)     model forecast vs observed days to dry
    fig_water_coverage.(png|pdf)         90% interval coverage by issue date
    fig_fire_roc.(png|pdf)               ROC curves: model, rule engine, FIRMS confidence
    fig_fire_reliability.(png|pdf)       calibration of p_fire

Bootstrap: samples are not independent, so whole blocks are resampled with replacement.
  * water: one block = one 1 km cell (all its years and issue dates together)
  * fire:  one block = one reserve-month (alerts from the same fire episode stay together)
Every method is scored on the same resample, so the "diff vs model" intervals are paired.
No coordinates are read or written: cells are referenced by id only.

Usage:  python ml/evaluation/make_paper_results.py [--dry-run] [--boot 1000] [--seed 42]
"""
from __future__ import annotations

import argparse
import csv
import json
import sys
from collections import defaultdict
from pathlib import Path
from typing import Callable, Sequence

import numpy as np

ML_DIR = Path(__file__).resolve().parents[1]
OUT = ML_DIR / "outputs"

SEED = 42
N_BOOT = 1000
URGENT_DAYS = 32  # same as water_forecast/train.py
TOP_K = 10
WATER_METHODS = ["model", "climatology", "persistence", "water_balance"]
WATER_NAMES = {"model": "Survival model (ours)", "climatology": "Climatology",
               "persistence": "Trend persistence", "water_balance": "Water balance"}
FIRE_METHODS = {"model": "p_model", "rule_engine": "p_rule", "firms_confidence": "p_confidence"}
FIRE_NAMES = {"model": "LightGBM verifier (ours)", "rule_engine": "Rule engine",
              "firms_confidence": "FIRMS confidence"}

# Reference categorical palette, slots 1-4 in fixed order (validated light-mode set).
COLORS = {"model": "#257de0", "climatology": "#f47230", "persistence": "#00b894", "water_balance": "#f2a600",
          "rule_engine": "#f47230", "firms_confidence": "#00b894"}
INK, INK_2, GRID = "#191919", "#666666", "#e6e6e6"


# --- Loading --------------------------------------------------------------------------------


def _read(path: Path) -> list[dict]:
    with path.open(newline="", encoding="utf-8") as fh:
        return list(csv.DictReader(fh))


def load_water(path: Path) -> dict[str, np.ndarray]:
    rows = _read(path)
    d = {
        "cell": np.array([r["cell_id"] for r in rows]),
        "reserve": np.array([r["reserve"] for r in rows]),
        "year": np.array([int(r["year"]) for r in rows]),
        "issue": np.array([int(r["issue_period"]) for r in rows]),
        "days": np.array([float(r["days_true"]) for r in rows]),
        "event": np.array([r["event"] in ("1", "True", "true") for r in rows]),
        "lo": np.array([float(r["model_lo"]) for r in rows]),
        "hi": np.array([float(r["model_hi"]) for r in rows]),
    }
    for m in WATER_METHODS:
        d[m] = np.array([float(r[m]) for r in rows])
    return d


def fire_block(alert_id: str, reserve: str) -> str:
    """FIRMS_YYYYMMDD_NNNN -> 'Reserve|YYYYMM'."""
    parts = alert_id.split("_")
    month = parts[1][:6] if len(parts) > 1 else alert_id
    return f"{reserve}|{month}"


def load_fire(path: Path) -> dict[str, np.ndarray]:
    rows = [r for r in _read(path) if r["label"] in ("0", "1")]
    d = {
        "block": np.array([fire_block(r["id"], r["reserve"]) for r in rows]),
        "reserve": np.array([r["reserve"] for r in rows]),
        "y": np.array([int(r["label"]) for r in rows]),
    }
    for m, col in FIRE_METHODS.items():
        d[m] = np.nan_to_num(np.array([float(r[col]) if r[col] not in ("", "nan") else np.nan for r in rows]))
    return d


# --- Water metrics (vectorised; same definitions as water_forecast/train.py) -----------------


def _groups(year: np.ndarray, issue: np.ndarray) -> list[np.ndarray]:
    key = year.astype(np.int64) * 100 + issue
    order = np.argsort(key, kind="stable")
    _, starts = np.unique(key[order], return_index=True)
    return np.split(order, starts[1:])


def c_index(pred: np.ndarray, d: dict, groups: Sequence[np.ndarray] | None = None) -> float:
    """Harrell's C within each issue date: a pair counts when the earlier one was observed drying."""
    groups = groups if groups is not None else _groups(d["year"], d["issue"])
    num = den = 0.0
    for g in groups:
        e, t, p = d["event"][g], d["days"][g], pred[g]
        comp = e[:, None] & (t[None, :] > t[:, None])
        if not comp.any():
            continue
        conc = (p[:, None] < p[None, :]) + 0.5 * (p[:, None] == p[None, :])
        num += float((conc * comp).sum())
        den += float(comp.sum())
    return num / den if den else float("nan")


def precision_at_k(pred: np.ndarray, d: dict, k: int = TOP_K, groups: Sequence[np.ndarray] | None = None) -> float:
    """Per issue date: share of the k cells forecast to dry soonest that dried within URGENT_DAYS."""
    groups = groups if groups is not None else _groups(d["year"], d["issue"])
    hit = d["event"] & (d["days"] <= URGENT_DAYS)
    scores = [hit[g[np.argsort(pred[g], kind="stable")[:k]]].mean() for g in groups if len(g) >= k]
    return float(np.mean(scores)) if scores else float("nan")


def mae(pred: np.ndarray, d: dict) -> float:
    e = d["event"]
    return float(np.abs(pred[e] - d["days"][e]).mean()) if e.any() else float("nan")


def coverage(d: dict) -> float:
    e, t = d["event"], d["days"]
    ok = np.where(e, (d["lo"] <= t) & (t <= d["hi"]), d["hi"] >= t - 1e-6)
    return float(ok.mean()) if len(ok) else float("nan")


def water_scores(d: dict) -> dict[str, float]:
    """All water numbers for one (re)sample, flat 'method:metric' keys."""
    g = _groups(d["year"], d["issue"])
    out = {}
    for m in WATER_METHODS:
        out[f"{m}:mae_days"] = mae(d[m], d)
        out[f"{m}:c_index"] = c_index(d[m], d, g)
        out[f"{m}:precision_at_{TOP_K}"] = precision_at_k(d[m], d, groups=g)
    out["model:interval_coverage_90"] = coverage(d)
    out["model:interval_width_days"] = float(np.mean(d["hi"] - d["lo"])) if len(d["hi"]) else float("nan")
    return out


# --- Fire metrics ---------------------------------------------------------------------------


def fire_scores(d: dict) -> dict[str, float]:
    from sklearn.metrics import average_precision_score, brier_score_loss, roc_auc_score

    y = d["y"]
    out = {}
    two = len(np.unique(y)) == 2
    for m in FIRE_METHODS:
        s = d[m]
        out[f"{m}:roc_auc"] = float(roc_auc_score(y, s)) if two else float("nan")
        out[f"{m}:pr_auc"] = float(average_precision_score(y, s)) if two else float("nan")
        out[f"{m}:brier"] = float(brier_score_loss(y, np.clip(s, 0, 1)))
    out["base_rate"] = float(y.mean()) if len(y) else float("nan")
    return out


# --- Block bootstrap ------------------------------------------------------------------------


def subset(d: dict, idx: np.ndarray) -> dict:
    return {k: v[idx] for k, v in d.items()}


def block_bootstrap(d: dict, block_key: str, score: Callable[[dict], dict], n_boot: int = N_BOOT,
                    seed: int = SEED) -> dict[str, dict]:
    """Point estimate + 95% percentile interval for every score, plus paired diffs vs the model.

    Diffs are (baseline - model) for lower-is-better metrics (MAE, Brier) and (model - baseline)
    otherwise, so a positive diff always means the model is better."""
    point = score(d)
    blocks = d[block_key]
    uniq, inv = np.unique(blocks, return_inverse=True)
    members = [np.flatnonzero(inv == b) for b in range(len(uniq))]
    rng = np.random.default_rng(seed)
    draws = defaultdict(list)
    for _ in range(n_boot):
        pick = rng.integers(0, len(uniq), len(uniq))
        idx = np.concatenate([members[b] for b in pick])
        s = score(subset(d, idx))
        for k, v in s.items():
            draws[k].append(v)
        for k, v in s.items():
            method, _, metric = k.partition(":")
            if method in ("model", "base_rate") or not metric:
                continue
            ref = s.get(f"model:{metric}")
            if ref is None:
                continue
            draws[f"diff:{method}:{metric}"].append(v - ref if _lower_better(metric) else ref - v)

    def summary(values, est):
        arr = np.asarray(values, dtype=float)
        arr = arr[np.isfinite(arr)]
        lo, hi = (np.percentile(arr, [2.5, 97.5]) if len(arr) else (np.nan, np.nan))
        return {"estimate": _r(est), "ci_low": _r(lo), "ci_high": _r(hi), "n_boot": int(len(arr))}

    result = {}
    for k, v in point.items():
        result[k] = summary(draws[k], v)
    for k, v in draws.items():
        if k.startswith("diff:"):
            _, method, metric = k.split(":")
            ref, base = point[f"model:{metric}"], point[f"{method}:{metric}"]
            est = base - ref if _lower_better(metric) else ref - base
            s = summary(v, est)
            s["model_better_share"] = _r(float(np.mean(np.asarray(v) > 0)))
            result[k] = s
    result["_blocks"] = {"key": block_key, "n_blocks": int(len(uniq)), "n_rows": int(len(blocks)), "seed": seed}
    return result


def _lower_better(metric: str) -> bool:
    return metric in ("mae_days", "brier", "interval_width_days")


def _r(x) -> float | None:
    x = float(x)
    return None if not np.isfinite(x) else round(x, 4)


# --- Tables ---------------------------------------------------------------------------------


def _fmt(cell: dict | None, digits: int) -> str:
    if not cell or cell["estimate"] is None:
        return "--"
    f = f"{{:.{digits}f}}"
    return f"{f.format(cell['estimate'])} [{f.format(cell['ci_low'])}, {f.format(cell['ci_high'])}]"


def table_rows(res: dict, methods: Sequence[str], names: dict, metrics: Sequence[tuple[str, str, int]]) -> list[list[str]]:
    header = ["Method"] + [label for _, label, _ in metrics]
    rows = [header]
    for m in methods:
        rows.append([names[m]] + [_fmt(res.get(f"{m}:{k}"), dg) for k, _, dg in metrics])
    for m in methods[1:]:
        rows.append([f"Gain over {names[m]}"] + [_fmt(res.get(f"diff:{m}:{k}"), dg) for k, _, dg in metrics])
    return rows


def write_table(rows: list[list[str]], stem: Path, caption: str, label: str) -> None:
    with stem.with_suffix(".csv").open("w", newline="", encoding="utf-8") as fh:
        csv.writer(fh).writerows(rows)
    esc = lambda s: s.replace("%", r"\%").replace("_", r"\_").replace("@", r"@")
    lines = [r"\begin{table}[t]", r"\centering", rf"\caption{{{esc(caption)}}}", rf"\label{{{label}}}",
             r"\small", r"\begin{tabular}{l" + "c" * (len(rows[0]) - 1) + "}", r"\toprule",
             " & ".join(esc(c) for c in rows[0]) + r" \\", r"\midrule"]
    for i, row in enumerate(rows[1:], 1):
        if row[0].startswith("Gain") and not rows[i - 1][0].startswith("Gain"):
            lines.append(r"\midrule")
        lines.append(" & ".join(esc(c) for c in row) + r" \\")
    lines += [r"\bottomrule", r"\end{tabular}", r"\end{table}"]
    stem.with_suffix(".tex").write_text("\n".join(lines) + "\n", encoding="utf-8")


WATER_TABLE = [("mae_days", "MAE (days)", 1), ("c_index", "C-index", 3), (f"precision_at_{TOP_K}", "Precision@10", 3)]
FIRE_TABLE = [("roc_auc", "ROC-AUC", 3), ("pr_auc", "PR-AUC", 3), ("brier", "Brier", 3)]


# --- Figures --------------------------------------------------------------------------------


def _plt():
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    plt.rcParams.update({
        "font.family": "DejaVu Sans", "font.size": 9, "axes.edgecolor": INK_2, "axes.labelcolor": INK,
        "xtick.color": INK_2, "ytick.color": INK_2, "axes.spines.top": False, "axes.spines.right": False,
        "axes.grid": True, "grid.color": GRID, "grid.linewidth": 0.6, "legend.frameon": False,
        "savefig.dpi": 300, "savefig.bbox": "tight", "pdf.fonttype": 42,
    })
    return plt


def _save(fig, stem: Path) -> None:
    for ext in (".png", ".pdf"):
        fig.savefig(stem.with_suffix(ext))


def fig_water_metrics(res: dict, stem: Path) -> None:
    plt = _plt()
    fig, axes = plt.subplots(1, 3, figsize=(7.2, 2.4), sharey=True)
    ypos = np.arange(len(WATER_METHODS))[::-1]
    for ax, (key, label, _) in zip(axes, WATER_TABLE):
        for y, m in zip(ypos, WATER_METHODS):
            c = res[f"{m}:{key}"]
            if c["estimate"] is None:
                continue
            ax.plot([c["ci_low"], c["ci_high"]], [y, y], color=COLORS[m], lw=2, solid_capstyle="round")
            ax.plot(c["estimate"], y, "o", ms=8, color=COLORS[m], mec="white", mew=2)
        ax.set_title(label + (" (lower is better)" if key == "mae_days" else " (higher is better)"),
                     fontsize=8.5, color=INK, loc="left")
        ax.grid(axis="y", visible=False)
    axes[0].set_yticks(ypos, [WATER_NAMES[m] for m in WATER_METHODS])
    fig.suptitle("Dry-up forecast, leave-one-year-out (95% cell-block bootstrap)", fontsize=9.5, x=0.01,
                 ha="left", color=INK)
    fig.tight_layout()
    _save(fig, stem)
    plt.close(fig)


def fig_water_pred_vs_true(d: dict, stem: Path) -> None:
    plt = _plt()
    e = d["event"]
    t, p = d["days"][e], d["model"][e]
    fig, ax = plt.subplots(figsize=(3.4, 3.2))
    hb = ax.hexbin(t, p, gridsize=28, cmap="Blues", mincnt=1, linewidths=0.2, edgecolors="white")
    top = float(max(t.max(), p.max())) if len(t) else 1.0
    ax.plot([0, top], [0, top], color=INK_2, lw=1, ls="--")
    ax.text(top * 0.97, top * 0.9, "perfect forecast", ha="right", fontsize=7.5, color=INK_2)
    ax.set_xlabel("Observed days to dry")
    ax.set_ylabel("Forecast days to dry (median)")
    ax.set_title(f"Survival model, {e.sum()} observed dry-ups", fontsize=9, loc="left", color=INK)
    cb = fig.colorbar(hb, ax=ax, shrink=0.8)
    cb.set_label("Samples", color=INK)
    _save(fig, stem)
    plt.close(fig)


def fig_water_coverage(d: dict, stem: Path, alpha: float = 0.1) -> None:
    plt = _plt()
    issues = sorted(set(d["issue"].tolist()))
    cov = [coverage(subset(d, np.flatnonzero(d["issue"] == i))) for i in issues]
    n = [int((d["issue"] == i).sum()) for i in issues]
    fig, ax = plt.subplots(figsize=(3.6, 2.6))
    x = np.arange(len(issues))
    ax.bar(x, cov, width=0.6, color=COLORS["model"], edgecolor="white", linewidth=2)
    ax.axhline(1 - alpha, color=INK_2, lw=1, ls="--")
    ax.text(1.01, 1 - alpha, "90%\ntarget", transform=ax.get_yaxis_transform(), ha="left", va="center",
            fontsize=7.5, color=INK_2)
    ax.set_xticks(x, [f"P{i}\n(n={k})" for i, k in zip(issues, n)], fontsize=7)
    ax.set_ylim(0, 1.05)
    ax.set_xlabel("Issue period (16-day steps from 1 Jan)")
    ax.set_ylabel("Interval coverage")
    ax.set_title("Conformal 90% intervals by issue date", fontsize=9, loc="left", color=INK)
    ax.grid(axis="x", visible=False)
    _save(fig, stem)
    plt.close(fig)


def fig_fire_roc(d: dict, res: dict, stem: Path) -> None:
    from sklearn.metrics import roc_curve

    plt = _plt()
    fig, ax = plt.subplots(figsize=(3.4, 3.2))
    ax.plot([0, 1], [0, 1], color=INK_2, lw=1, ls="--")
    for m in FIRE_METHODS:
        fpr, tpr, _ = roc_curve(d["y"], d[m])
        c = res[f"{m}:roc_auc"]
        ax.plot(fpr, tpr, lw=2, color=COLORS[m],
                label=f"{FIRE_NAMES[m]}  {c['estimate']:.3f} [{c['ci_low']:.3f}, {c['ci_high']:.3f}]")
    ax.set_xlabel("False positive rate")
    ax.set_ylabel("True positive rate")
    ax.set_title("Fire verification, leave-one-reserve-out", fontsize=9, loc="left", color=INK)
    ax.legend(loc="upper left", bbox_to_anchor=(0, -0.18), fontsize=7, title="ROC-AUC [95% CI]",
              title_fontsize=7.5, alignment="left")
    ax.set_aspect("equal")
    _save(fig, stem)
    plt.close(fig)


def fig_fire_reliability(d: dict, stem: Path, bins: int = 10) -> None:
    plt = _plt()
    p, y = d["model"], d["y"]
    edges = np.quantile(p, np.linspace(0, 1, bins + 1))
    edges = np.unique(edges)
    which = np.clip(np.searchsorted(edges, p, side="right") - 1, 0, len(edges) - 2)
    mp = [p[which == b].mean() for b in range(len(edges) - 1) if (which == b).any()]
    fy = [y[which == b].mean() for b in range(len(edges) - 1) if (which == b).any()]
    fig, ax = plt.subplots(figsize=(3.4, 3.2))
    lo = min(min(mp), min(fy), 0.5) if mp else 0.0
    ax.plot([lo, 1], [lo, 1], color=INK_2, lw=1, ls="--")
    ax.plot(mp, fy, "-o", color=COLORS["model"], lw=2, ms=8, mec="white", mew=2)
    ax.set_xlabel("Predicted p_fire (decile mean)")
    ax.set_ylabel("Observed burn-scar rate")
    ax.set_title("Calibration of p_fire (Venn-Abers)", fontsize=9, loc="left", color=INK)
    _save(fig, stem)
    plt.close(fig)


# --- Main -----------------------------------------------------------------------------------


def _json(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}


def make(out_dir: Path, water_csv: Path, fire_csv: Path, water_json: Path, fire_json: Path,
         n_boot: int = N_BOOT, seed: int = SEED, figures: bool = True) -> dict:
    out_dir.mkdir(parents=True, exist_ok=True)
    results: dict = {"settings": {"n_boot": n_boot, "seed": seed, "interval": "95% percentile, block bootstrap"}}

    if water_csv.exists():
        w = load_water(water_csv)
        wres = block_bootstrap(w, "cell", water_scores, n_boot, seed)
        results["water_leave_one_year_out"] = wres
        results["water_counts"] = {"n_samples": int(len(w["cell"])), "n_cells": int(len(set(w["cell"]))),
                                   "n_events": int(w["event"].sum()), "years": sorted(set(w["year"].tolist()))}
        wj = _json(water_json)
        if wj:
            results["water_forward"] = wj.get("forward")
            results["water_jrc"] = wj.get("jrc")
        write_table(table_rows(wres, WATER_METHODS, WATER_NAMES, WATER_TABLE), out_dir / "table_water",
                    "Dry-up forecast, leave-one-year-out. Point estimate [95% cell-block bootstrap interval]. "
                    "Gain rows: model advantage (positive = model better).", "tab:water")
        if figures:
            fig_water_metrics(wres, out_dir / "fig_water_metrics")
            fig_water_pred_vs_true(w, out_dir / "fig_water_pred_vs_true")
            fig_water_coverage(w, out_dir / "fig_water_coverage")

    if fire_csv.exists():
        f = load_fire(fire_csv)
        fres = block_bootstrap(f, "block", fire_scores, n_boot, seed)
        results["fire_leave_one_reserve_out"] = fres
        fj = _json(fire_json)
        if fj:
            results["fire_conformal"] = fj.get("pooled", {}).get("conformal")
            results["fire_label_counts"] = fj.get("label_counts")
            results["fire_per_fold_roc_auc"] = {k: {m: v[m]["roc_auc"] for m in FIRE_METHODS if m in v}
                                                for k, v in fj.get("folds", {}).items()}
        write_table(table_rows(fres, list(FIRE_METHODS), FIRE_NAMES, FIRE_TABLE), out_dir / "table_fire",
                    "Fire alert verification, leave-one-reserve-out. Point estimate [95% reserve-month block "
                    "bootstrap interval]. Gain rows: model advantage (positive = model better).", "tab:fire")
        if figures:
            fig_fire_roc(f, fres, out_dir / "fig_fire_roc")
            fig_fire_reliability(f, out_dir / "fig_fire_reliability")

    (out_dir / "results.json").write_text(json.dumps(results, indent=1), encoding="utf-8")
    return results


def main(argv: Sequence[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--dry-run", action="store_true", help="use the *_dryrun files, write to outputs/paper_dryrun")
    ap.add_argument("--boot", type=int, default=N_BOOT)
    ap.add_argument("--seed", type=int, default=SEED)
    ap.add_argument("--no-figures", action="store_true")
    a = ap.parse_args(argv)
    sfx = "_dryrun" if a.dry_run else ""
    out_dir = OUT / f"paper{sfx}"
    res = make(out_dir, OUT / f"water_oof_predictions{sfx}.csv", OUT / f"fire_oof_predictions{sfx}.csv",
               OUT / f"water_metrics{sfx}.json", OUT / f"fire_metrics{sfx}.json", a.boot, a.seed, not a.no_figures)
    for key, metrics in (("water_leave_one_year_out", WATER_TABLE), ("fire_leave_one_reserve_out", FIRE_TABLE)):
        r = res.get(key)
        if not r:
            print(f"{key}: no input file", file=sys.stderr)
            continue
        methods = WATER_METHODS if key.startswith("water") else list(FIRE_METHODS)
        print(f"\n{key}  ({r['_blocks']['n_blocks']} blocks, {a.boot} resamples)")
        for m in methods:
            print(f"  {m:18s} " + "  ".join(f"{lab}={_fmt(r.get(f'{m}:{k}'), dg)}" for k, lab, dg in metrics))
        for m in methods[1:]:
            print(f"  gain vs {m:10s} " + "  ".join(f"{lab}={_fmt(r.get(f'diff:{m}:{k}'), dg)}" for k, lab, dg in metrics))
    print(f"\nWrote {out_dir}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
