"""Forecast days until each 1 km cell's open water halves; evaluate vs baselines; write app files.

Input:  ml/outputs/water_cells_periods.csv, water_cells_grid.geojson, water_cells_jrc.csv (build_cells)
Output: ml/outputs/water_grid.geojson    (CONTRACT.md: every cell, one issue week)
        ml/outputs/tanker_list.json      (CONTRACT.md: 10 most urgent cells)
        ml/outputs/water_metrics.json    (model vs baselines, per fold scheme; JRC agreement)
        ml/outputs/water_oof_predictions.csv (one row per test sample, for paper figures)

Target. For each cell-year, reference = median water area of the first three 16-day periods (January
to mid-February, the post-monsoon level). Only cells with reference >= MIN_REF_M2 (0.2 ha) are
forecast: below that a single 20 m pixel is >= 20% of the area. The water series is smoothed with a
centred 3-period median (target only; features use raw past values). "Dry" = first period from
ISSUE_FIRST on where the smoothed fraction is < 0.5 and stays < 0.5 in the next period; the crossing
time is interpolated linearly between periods. Cell-years that never dry before 10 June are censored.

Model. Discrete-time survival: for each issue period t, LightGBM predicts the hazard of drying in each
following period (person-period rows; lead k is a feature). Survival S(k) = prod(1 - h); days_to_dry
is where S crosses 0.5, the interval is where S crosses 0.95 and 0.05, widened by split-conformal
(CQR) on a held-out calibration year so it reaches 90% coverage.

Baselines (same samples): climatology (the cell's median drying time in training years), persistence
(the last two periods' trend extended linearly), water balance (fractional loss per period
= a + b * (PET - rain), fitted on training years, run forward with the reserve's climatological
PET - rain). Only information available at the issue date is used by every method.

Evaluation. Leave-one-year-out (each year predicted by a model that never saw it) and forward
(train on earlier years only, test 2022-2025). Metrics: MAE in days (observed events), Harrell's
C-index (with censoring), precision@10 (share of the 10 most urgent cells per issue date that really
dry within 32 days), 90% interval coverage. JRC (Landsat, independent of Sentinel) monthly water gives
a second truth for 2019-2021.

Usage (run from ml/):
  python -m water_forecast.train --dry-run          # on *_dryrun tables, writes *_dryrun files
  python -m water_forecast.train                    # real tables; app files for 1 April 2025
  python -m water_forecast.train --issue-date 2025-03-15
"""

from __future__ import annotations

import argparse
import csv
import json
import math
import sys
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date, timedelta
from pathlib import Path
from typing import Sequence

if __package__ in (None, ""):  # run by file path: make ml/ importable
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import numpy as np

from water_forecast import build_cells as bc

ML_DIR = Path(__file__).resolve().parents[1]
OUT = ML_DIR / "outputs"

N_PERIODS = 10  # full 16-day periods per season (build_cells.periods)
PERIOD_DAYS = bc.PERIOD_DAYS
REF_PERIODS = 3  # reference level = median of periods 0..2
ISSUE_FIRST = 3  # first issue period (needs the reference); issues run 3..8
MIN_REF_M2 = 2_000.0  # 0.2 ha
DRY_FRACTION = 0.5
URGENT_DAYS = 32  # precision@K: "dries within two periods"
TOP_K = 10
ALPHA = 0.10  # 90% intervals
NEAR_WATER_KM = 5.0  # no-water cells: stress reaches 1 at this distance from remaining water
SEED = bc.SEED
LGB_PARAMS = {
    "objective": "binary", "learning_rate": 0.05, "num_leaves": 15, "min_child_samples": 20,
    "feature_fraction": 0.9, "bagging_fraction": 0.8, "bagging_freq": 1, "lambda_l2": 1.0,
    "seed": SEED, "deterministic": True, "force_row_wise": True, "num_threads": 1, "verbose": -1,
}
N_ROUNDS = 300
FEATURES = [
    "f_now", "f_prev", "f_prev2", "slope1", "slope2", "log_ref", "n_sources", "foot_share",
    "issue", "rain_cum", "rain_last", "pet_last", "t2m_last", "s1_now",
]
HISTORY_FEATURES = ["hist_lead", "hist_dry_share", "hist_years"]  # from other training years only
HAZARD_FEATURES = FEATURES + HISTORY_FEATURES + ["lead", "target_period"]


# --- Target ------------------------------------------------------------------------------------


def smooth3(x: Sequence[float]) -> list[float]:
    """Centred 3-period median (ends use the two available values)."""
    return [float(np.median(x[max(0, i - 1): i + 2])) for i in range(len(x))]


def dry_time(fractions: Sequence[float], start: int = ISSUE_FIRST) -> float | None:
    """Interpolated period index where the (smoothed) fraction first falls below 0.5 and stays there
    for the next period; None if it never does (censored at N_PERIODS)."""
    n = len(fractions)
    for i in range(start, n):
        if fractions[i] < DRY_FRACTION and (i == n - 1 or fractions[i + 1] < DRY_FRACTION):
            hi, lo = fractions[i - 1], fractions[i]
            if hi <= DRY_FRACTION or hi == lo:
                return float(i)
            return (i - 1) + (hi - DRY_FRACTION) / (hi - lo)
    return None


@dataclass
class Sample:
    cell_id: str
    reserve: str
    year: int
    issue: int  # issue period index
    x: dict[str, float]
    tau: float | None  # true dry time in period units (None = censored)
    meta: dict = field(default_factory=dict)

    @property
    def event(self) -> bool:
        return self.tau is not None

    @property
    def days_true(self) -> float:
        """Days from issue to drying, or to season end when censored."""
        end = self.tau if self.tau is not None else float(N_PERIODS)
        return PERIOD_DAYS * (end - self.issue)


def _num(v: str) -> float:
    return float(v) if v not in ("", None) else float("nan")


def load_series(periods_csv: Path) -> dict[tuple[str, int], dict[str, list[float]]]:
    """(cell_id, year) -> column lists over the N_PERIODS periods."""
    cols = ["water_m2", "rain_mm", "pet_mm", "t2m_c", "s1_frac"]
    out: dict[tuple[str, int], dict[str, list[float]]] = {}
    with periods_csv.open(encoding="utf-8") as fh:
        for r in csv.DictReader(fh):
            p = int(r["period"])
            if p >= N_PERIODS:
                continue
            key = (r["cell_id"], int(r["year"]))
            s = out.setdefault(key, {c: [float("nan")] * N_PERIODS for c in cols} | {"reserve": r["reserve"]})
            for c in cols:
                s[c][p] = _num(r[c])
    return out


def load_grid(grid_geojson: Path) -> dict[str, dict]:
    feats = json.loads(grid_geojson.read_text(encoding="utf-8"))["features"]
    return {f["properties"]["cell_id"]: {"props": f["properties"], "geometry": f["geometry"]} for f in feats}


def issue_features(s: dict[str, list[float]], ref: float, t: int, grid_props: dict) -> dict[str, float]:
    """Features known at issue period t (raw values up to t only)."""
    w = s["water_m2"]
    f = [v / ref for v in w]
    area = grid_props.get("area_in_reserve_m2") or 1.0
    return {
        "f_now": f[t], "f_prev": f[t - 1], "f_prev2": f[t - 2],
        "slope1": f[t] - f[t - 1], "slope2": (f[t] - f[t - 2]) / 2.0,
        "log_ref": math.log10(ref), "n_sources": float(grid_props.get("n_sources") or 0),
        "foot_share": (grid_props.get("footprint_m2") or 0.0) / area,
        "issue": float(t), "rain_cum": float(np.nansum(s["rain_mm"][: t + 1])),
        "rain_last": s["rain_mm"][t], "pet_last": s["pet_mm"][t], "t2m_last": s["t2m_c"][t],
        "s1_now": s["s1_frac"][t],
    }


def build_samples(series: dict, grid: dict, issues: Sequence[int] | None = None) -> list[Sample]:
    """One sample per (cell, year, issue period) while the cell still holds >= half its water."""
    issues = list(issues) if issues is not None else list(range(ISSUE_FIRST, N_PERIODS - 1))
    out = []
    for (cell_id, year), s in sorted(series.items()):
        if cell_id not in grid or any(math.isnan(v) for v in s["water_m2"]):
            continue
        ref = float(np.median(s["water_m2"][:REF_PERIODS]))
        if ref < MIN_REF_M2:
            continue
        tau = dry_time(smooth3([v / ref for v in s["water_m2"]]))
        for t in issues:
            if tau is not None and tau <= t:
                break  # already dry: no longer at risk
            out.append(Sample(cell_id, s["reserve"], year, t, issue_features(s, ref, t, grid[cell_id]["props"]), tau,
                              {"ref": ref}))
    return out


# --- Cell history (fold-safe) ------------------------------------------------------------------

MODEL_FEATURES = FEATURES + HISTORY_FEATURES


def _history_table(train: Sequence[Sample]) -> tuple[dict, dict]:
    """(cell -> {year: dry time}), (reserve -> {(cell, year): dry time}); censored = season end."""
    by_cell, by_res = defaultdict(dict), defaultdict(dict)
    for s in train:
        t = s.tau if s.tau is not None else float(N_PERIODS)
        by_cell[s.cell_id][s.year] = t
        by_res[s.reserve][(s.cell_id, s.year)] = t
    return by_cell, by_res


def with_history(samples: Sequence[Sample], train: Sequence[Sample]) -> list[Sample]:
    """Copies of `samples` with the cell's drying history from training years other than the
    sample's own year (so a training row never sees its own outcome)."""
    by_cell, by_res = _history_table(train)
    out = []
    for s in samples:
        times = [t for y, t in by_cell.get(s.cell_id, {}).items() if y != s.year]
        n = len(times)
        if not n:
            times = [t for (c, y), t in by_res.get(s.reserve, {}).items() if y != s.year] or [float(N_PERIODS)]
        x = dict(s.x)
        x["hist_lead"] = float(np.median(times)) - s.issue
        x["hist_dry_share"] = float(np.mean([t < N_PERIODS for t in times]))
        x["hist_years"] = float(n)
        out.append(Sample(s.cell_id, s.reserve, s.year, s.issue, x, s.tau, s.meta))
    return out


# --- Survival model ---------------------------------------------------------------------------


def person_period(samples: Sequence[Sample]) -> tuple[np.ndarray, np.ndarray]:
    """Hazard rows: one per (sample, lead) while at risk; y = 1 in the period the cell dries."""
    X, y = [], []
    for s in samples:
        last = N_PERIODS - 1
        event_p = None if s.tau is None else int(math.ceil(s.tau - 1e-9))
        for k in range(1, last - s.issue + 1):
            p = s.issue + k
            X.append([s.x[f] for f in MODEL_FEATURES] + [float(k), float(p)])
            y.append(1 if event_p == p else 0)
            if event_p is not None and p >= event_p:
                break
    return np.asarray(X, dtype=float), np.asarray(y, dtype=int)


class HazardModel:
    def __init__(self, rounds: int = N_ROUNDS):
        self.rounds = rounds
        self.booster = None
        self.base_rate = 0.0

    def fit(self, samples: Sequence[Sample]) -> "HazardModel":
        X, y = person_period(samples)
        self.base_rate = float(y.mean()) if len(y) else 0.0
        if len(y) and 0 < y.sum() < len(y):
            import lightgbm as lgb

            self.booster = lgb.train(LGB_PARAMS, lgb.Dataset(X, y), num_boost_round=self.rounds)
        return self

    def survival(self, s: Sample) -> np.ndarray:
        """S at the end of each following period: array index k = lead k (S[0] = 1)."""
        leads = list(range(1, N_PERIODS - s.issue))
        if not leads:
            return np.ones(1)
        X = np.asarray([[s.x[f] for f in MODEL_FEATURES] + [float(k), float(s.issue + k)] for k in leads], dtype=float)
        h = self.booster.predict(X) if self.booster is not None else np.full(len(leads), self.base_rate)
        return np.concatenate([[1.0], np.cumprod(1.0 - np.clip(h, 0.0, 1.0))])


def crossing(S: np.ndarray, level: float) -> float | None:
    """Lead (in periods, interpolated) where survival falls to `level`; None if not within the season."""
    for k in range(1, len(S)):
        if S[k] <= level:
            a, b = S[k - 1], S[k]
            return (k - 1) + ((a - level) / (a - b) if a != b else 1.0)
    return None


def survival_forecast(S: np.ndarray, issue: int) -> tuple[float, float, float]:
    """(median, low, high) days to dry; values beyond the season are capped at season end."""
    cap = float(N_PERIODS - issue)

    def days(level):
        lead = crossing(S, level)
        return PERIOD_DAYS * (cap if lead is None else lead)

    return days(0.5), days(1 - ALPHA / 2), days(ALPHA / 2)


# --- Baselines --------------------------------------------------------------------------------


def climatology_days(train: Sequence[Sample], test: Sequence[Sample]) -> np.ndarray:
    """Cell's median dry time over training years (censored years count as season end);
    reserve median for cells with no training history."""
    by_cell, by_res = defaultdict(dict), defaultdict(dict)
    for s in train:
        t = s.tau if s.tau is not None else float(N_PERIODS)
        by_cell[s.cell_id][s.year] = t
        by_res[s.reserve][(s.cell_id, s.year)] = t
    out = []
    for s in test:
        vals = list(by_cell[s.cell_id].values()) or list(by_res[s.reserve].values()) or [float(N_PERIODS)]
        tau = float(np.median(vals))
        out.append(PERIOD_DAYS * max(tau - s.issue, 0.5))  # past the usual date: "any day now"
    return np.asarray(out)


def persistence_days(test: Sequence[Sample]) -> np.ndarray:
    """Extend the last two periods' trend linearly until the fraction reaches 0.5."""
    out = []
    for s in test:
        cap = float(N_PERIODS - s.issue)
        slope, f = s.x["slope2"], s.x["f_now"]
        lead = cap if slope >= 0 else min(cap, max(0.0, (f - DRY_FRACTION) / -slope))
        out.append(PERIOD_DAYS * lead)
    return np.asarray(out)


def fit_water_balance(train: Sequence[Sample], series: dict) -> tuple[float, float, dict]:
    """Least squares: loss of fraction per period = a + b * (PET - rain) in that period.
    Also returns the climatological PET - rain per (reserve, period)."""
    xs, ys, net = [], [], defaultdict(list)
    seen = set()
    for s in train:
        key = (s.cell_id, s.year)
        if key in seen:
            continue
        seen.add(key)
        ser = series[key]
        ref = s.meta["ref"]
        f = [v / ref for v in ser["water_m2"]]
        for p in range(1, N_PERIODS):
            n = ser["pet_mm"][p] - ser["rain_mm"][p]
            if math.isnan(n):
                continue
            net[(s.reserve, p)].append(n)
            if s.tau is None or p <= s.tau:
                xs.append(n)
                ys.append(f[p - 1] - f[p])
    if len(xs) < 3:
        return 0.0, 0.0, {}
    b, a = np.polyfit(np.asarray(xs), np.asarray(ys), 1)
    clim = {k: float(np.mean(v)) for k, v in net.items()}
    return float(a), float(b), clim


def water_balance_days(test: Sequence[Sample], a: float, b: float, clim: dict) -> np.ndarray:
    out = []
    for s in test:
        f, lead = s.x["f_now"], None
        for k in range(1, N_PERIODS - s.issue):
            loss = a + b * clim.get((s.reserve, s.issue + k), 0.0)
            if loss > 0 and f - loss < DRY_FRACTION:
                lead = (k - 1) + (f - DRY_FRACTION) / loss
                break
            f -= loss
        out.append(PERIOD_DAYS * (lead if lead is not None else N_PERIODS - s.issue))
    return np.asarray(out)


# --- Metrics ----------------------------------------------------------------------------------


def c_index(pred_days: np.ndarray, samples: Sequence[Sample]) -> float:
    """Harrell's C: among comparable pairs (the earlier one observed drying), share where the model
    also says the earlier one dries sooner. Pairs are compared within the same issue date."""
    groups = defaultdict(list)
    for i, s in enumerate(samples):
        groups[(s.year, s.issue)].append(i)
    num = den = 0.0
    for idx in groups.values():
        for i in idx:
            si = samples[i]
            if not si.event:
                continue
            for j in idx:
                if j == i or samples[j].days_true <= si.days_true:
                    continue
                den += 1
                if pred_days[i] < pred_days[j]:
                    num += 1
                elif pred_days[i] == pred_days[j]:
                    num += 0.5
    return num / den if den else float("nan")


def precision_at_k(pred_days: np.ndarray, samples: Sequence[Sample], k: int = TOP_K) -> float:
    """Per issue date: of the k cells predicted to dry soonest, the share that dried within URGENT_DAYS."""
    groups = defaultdict(list)
    for i, s in enumerate(samples):
        groups[(s.year, s.issue)].append(i)
    scores = []
    for idx in groups.values():
        if len(idx) < k:
            continue
        top = sorted(idx, key=lambda i: pred_days[i])[:k]
        scores.append(np.mean([samples[i].event and samples[i].days_true <= URGENT_DAYS for i in top]))
    return float(np.mean(scores)) if scores else float("nan")


def mae_days(pred_days: np.ndarray, samples: Sequence[Sample]) -> float:
    err = [abs(pred_days[i] - s.days_true) for i, s in enumerate(samples) if s.event]
    return float(np.mean(err)) if err else float("nan")


def coverage(lo: np.ndarray, hi: np.ndarray, samples: Sequence[Sample]) -> float:
    """Observed events inside [lo, hi]; censored samples count when hi reaches season end."""
    ok = []
    for i, s in enumerate(samples):
        if s.event:
            ok.append(lo[i] <= s.days_true <= hi[i])
        else:
            ok.append(hi[i] >= s.days_true - 1e-6)
    return float(np.mean(ok)) if ok else float("nan")


def all_metrics(pred: np.ndarray, samples: Sequence[Sample]) -> dict:
    return {
        "mae_days": round(mae_days(pred, samples), 2),
        "c_index": round(c_index(pred, samples), 4),
        f"precision_at_{TOP_K}": round(precision_at_k(pred, samples), 4),
    }


# --- Conformal widening (CQR) -------------------------------------------------------------------


def cqr_margin(lo: np.ndarray, hi: np.ndarray, samples: Sequence[Sample], alpha: float = ALPHA) -> float:
    """Split-conformal quantile of max(lo - y, y - hi) over observed events of a calibration set."""
    scores = sorted(max(lo[i] - s.days_true, s.days_true - hi[i]) for i, s in enumerate(samples) if s.event)
    if not scores:
        return 0.0
    rank = min(len(scores), math.ceil((len(scores) + 1) * (1 - alpha)))
    return max(0.0, float(scores[rank - 1]))


# --- Folds ------------------------------------------------------------------------------------


def predict_model(model: HazardModel, samples: Sequence[Sample], margin: float = 0.0):
    med, lo, hi = [], [], []
    for s in samples:
        m, a, b = survival_forecast(model.survival(s), s.issue)
        cap = PERIOD_DAYS * (N_PERIODS - s.issue)
        med.append(m)
        lo.append(max(0.0, a - margin))
        hi.append(min(cap, b + margin) if b < cap else cap)
    return np.asarray(med), np.asarray(lo), np.asarray(hi)


def fit_with_calibration(train: Sequence[Sample]) -> tuple[HazardModel, float]:
    """Hold out the latest training year for the conformal margin; fit the hazard model on the rest.
    `train` must already carry history features (with_history)."""
    years = sorted({s.year for s in train})
    if len(years) < 3:
        return HazardModel().fit(train), 0.0
    cal_year = years[-1]
    fit_set = [s for s in train if s.year != cal_year]
    cal_set = [s for s in train if s.year == cal_year]
    model = HazardModel().fit(fit_set)
    _, lo, hi = predict_model(model, cal_set)
    return model, cqr_margin(lo, hi, cal_set)


def run_fold(train: Sequence[Sample], test: Sequence[Sample], series: dict) -> dict[str, np.ndarray]:
    model, margin = fit_with_calibration(with_history(train, train))
    med, lo, hi = predict_model(model, with_history(test, train), margin)
    a, b, clim = fit_water_balance(train, series)
    return {
        "model": med, "model_lo": lo, "model_hi": hi,
        "climatology": climatology_days(train, test),
        "persistence": persistence_days(test),
        "water_balance": water_balance_days(test, a, b, clim),
        "margin": np.full(len(test), margin),
    }


METHODS = ["model", "climatology", "persistence", "water_balance"]


def evaluate(samples: Sequence[Sample], series: dict) -> tuple[dict, list[dict]]:
    years = sorted({s.year for s in samples})
    schemes = {
        "leave_one_year_out": [(y, [s for s in samples if s.year != y]) for y in years],
        "forward": [(y, [s for s in samples if s.year < y]) for y in years if y >= 2022 and any(s.year < y for s in samples)],
    }
    metrics, oof = {}, []
    for scheme, folds in schemes.items():
        all_test, preds = [], defaultdict(list)
        for year, train in folds:
            test = [s for s in samples if s.year == year]
            if not test or not train:
                continue
            res = run_fold(train, test, series)
            all_test.extend(test)
            for k, v in res.items():
                preds[k].extend(v.tolist())
            if scheme == "leave_one_year_out":
                for i, s in enumerate(test):
                    oof.append({"cell_id": s.cell_id, "reserve": s.reserve, "year": s.year, "issue_period": s.issue,
                                "days_true": round(s.days_true, 1), "event": int(s.event),
                                **{m: round(res[m][i], 1) for m in METHODS},
                                "model_lo": round(res["model_lo"][i], 1), "model_hi": round(res["model_hi"][i], 1)})
        if not all_test:
            continue
        P = {k: np.asarray(v) for k, v in preds.items()}
        metrics[scheme] = {
            "n_samples": len(all_test), "n_cells": len({s.cell_id for s in all_test}),
            "n_events": sum(s.event for s in all_test),
            "test_years": sorted({s.year for s in all_test}),
            **{m: all_metrics(P[m], all_test) for m in METHODS},
            "model_interval_coverage_90": round(coverage(P["model_lo"], P["model_hi"], all_test), 4),
            "model_interval_mean_width_days": round(float(np.mean(P["model_hi"] - P["model_lo"])), 1),
        }
    return metrics, oof


# --- JRC (independent truth) ------------------------------------------------------------------


def jrc_agreement(jrc_csv: Path, oof: Sequence[dict], samples: Sequence[Sample]) -> dict:
    """Do Sentinel-derived dry events agree with Landsat JRC? And does the model rank cells the way
    JRC sees them dry? JRC is monthly: dry month = first of Mar-May with JRC water < 50% of January
    (both months >= 80% observed)."""
    if not jrc_csv.exists():
        return {}
    jrc = defaultdict(dict)
    with jrc_csv.open(encoding="utf-8") as fh:
        for r in csv.DictReader(fh):
            jrc[(r["cell_id"], int(r["year"]))][int(r["month"])] = (float(r["jrc_water_m2"]), float(r["jrc_valid_frac"]))
    first_issue = {}
    for s in samples:
        key = (s.cell_id, s.year)
        if s.issue == ISSUE_FIRST:
            first_issue[key] = s
    pairs_s2, pairs_rank = [], []
    preds = {(r["cell_id"], r["year"]): r["model"] for r in oof if r["issue_period"] == ISSUE_FIRST}
    for key, months in jrc.items():
        if key not in first_issue or 1 not in months:
            continue
        ref, ref_valid = months[1]
        if ref_valid < 0.8 or ref <= 0:
            continue
        dry_month = None
        observed = False
        for m in (3, 4, 5):
            w, v = months.get(m, (0.0, 0.0))
            if v < 0.8:
                continue
            observed = True
            if w < DRY_FRACTION * ref:
                dry_month = m
                break
        if not observed:
            continue
        s = first_issue[key]
        s2_dry = s.event and s.tau <= N_PERIODS - 0.5  # dried by ~end of May in the Sentinel series
        pairs_s2.append((dry_month is not None, s2_dry))
        if key in preds:
            pairs_rank.append((preds[key], dry_month if dry_month is not None else 7))
    out = {"n_cell_years": len(pairs_s2)}
    if pairs_s2:
        agree = sum(a == b for a, b in pairs_s2) / len(pairs_s2)
        out["sentinel_vs_jrc_dry_agreement"] = round(agree, 4)
        out["jrc_dry_share"] = round(sum(a for a, _ in pairs_s2) / len(pairs_s2), 4)
    if len(pairs_rank) > 1:
        num = den = 0.0
        for i, (pi, mi) in enumerate(pairs_rank):
            for pj, mj in pairs_rank[i + 1:]:
                if mi == mj:
                    continue
                den += 1
                num += 1.0 if (pi < pj) == (mi < mj) else (0.5 if pi == pj else 0.0)
        out["model_vs_jrc_month_concordance"] = round(num / den, 4) if den else None
    return out


# --- App outputs ------------------------------------------------------------------------------


def iso_week(d: date) -> str:
    y, w, _ = d.isocalendar()
    return f"{y}-W{w:02d}"


def issue_period_for(d: date) -> int:
    """Latest full period starting on or before `d` (at least ISSUE_FIRST)."""
    ps = bc.periods(d.year)
    started = [i for i, s, _ in ps if s <= d]
    return max(ISSUE_FIRST, min(started[-1] if started else ISSUE_FIRST, N_PERIODS - 2))


def _centroid(geom: dict) -> tuple[float, float]:
    ring = geom["coordinates"][0][:-1]
    return sum(p[1] for p in ring) / len(ring), sum(p[0] for p in ring) / len(ring)


def _km(a: tuple[float, float], b: tuple[float, float]) -> float:
    lat = math.radians((a[0] + b[0]) / 2)
    return math.hypot((a[0] - b[0]) * 110.57, (a[1] - b[1]) * 111.32 * math.cos(lat))


def app_outputs(series: dict, grid: dict, samples_all: Sequence[Sample], issue_date: date) -> tuple[dict, list[dict]]:
    """Forecast every cell for `issue_date` with a model trained on earlier years only."""
    year, t = issue_date.year, issue_period_for(issue_date)
    train = [s for s in samples_all if s.year < year]
    model, margin = fit_with_calibration(with_history(train, train))
    week = iso_week(issue_date)
    cell_rows: dict[str, dict] = {}
    holding = []  # centroids of cells with >= 0.1 ha of open water at issue
    for cell_id, g in grid.items():
        s = series.get((cell_id, year))
        props = g["props"]
        row = {"cell_id": cell_id, "reserve": props["reserve"], "week": week, "stress_0_1": None,
               "days_to_dry": None, "ci_days": None, "n_sources": int(props.get("n_sources") or 0)}
        if s is not None and not math.isnan(s["water_m2"][t]) and s["water_m2"][t] >= bc.MIN_BODY_AREA_M2:
            holding.append(_centroid(g["geometry"]))  # >= 0.1 ha of open water now: animals can drink here
        if s is not None and not any(math.isnan(v) for v in s["water_m2"][: t + 1]):
            ref = float(np.median(s["water_m2"][:REF_PERIODS]))
            if ref >= MIN_REF_M2:
                f_now = s["water_m2"][t] / ref
                if f_now < DRY_FRACTION:
                    row.update(days_to_dry=0, ci_days=[0, 0], stress_0_1=1.0)
                else:
                    sample = with_history([Sample(cell_id, props["reserve"], year, t, issue_features(s, ref, t, props), None)], train)[0]
                    S = model.survival(sample)
                    med, lo, hi = survival_forecast(S, t)
                    cap = PERIOD_DAYS * (N_PERIODS - t)
                    lo, hi = max(0.0, lo - margin), (min(cap, hi + margin) if hi < cap else cap)
                    lead2 = URGENT_DAYS / PERIOD_DAYS
                    k = min(len(S) - 1, int(lead2))
                    p_dry_month = 1.0 - float(S[k])
                    row.update(days_to_dry=int(round(med)), ci_days=[int(math.floor(lo)), int(math.ceil(hi))],
                               stress_0_1=round(min(1.0, max(0.0, p_dry_month)), 2))
                    row["ci_days"][0] = min(row["ci_days"][0], row["days_to_dry"])
                    row["ci_days"][1] = max(row["ci_days"][1], row["days_to_dry"])
        cell_rows[cell_id] = row
    # Cells without (much) open water: stress grows with distance to the nearest cell still holding water.
    for cell_id, row in cell_rows.items():
        if row["stress_0_1"] is None:
            c = _centroid(grid[cell_id]["geometry"])
            d = min((_km(c, h) for h in holding), default=NEAR_WATER_KM)
            row["stress_0_1"] = round(min(1.0, d / NEAR_WATER_KM), 2)
    features = [{"type": "Feature", "geometry": grid[c]["geometry"], "properties": cell_rows[c]} for c in sorted(cell_rows)]
    forecastable = [r for r in cell_rows.values() if r["days_to_dry"] is not None and r["days_to_dry"] > 0]
    top = sorted(forecastable, key=lambda r: (r["days_to_dry"], -r["stress_0_1"], r["cell_id"]))[:TOP_K]
    tankers = [{"rank": i + 1, "cell_id": r["cell_id"], "reserve": r["reserve"], "days_to_dry": r["days_to_dry"],
                "stress_0_1": r["stress_0_1"]} for i, r in enumerate(top)]
    return {"type": "FeatureCollection", "features": features}, tankers


# --- CLI --------------------------------------------------------------------------------------


def paths(dry_run: bool) -> dict[str, Path]:
    s = "_dryrun" if dry_run else ""
    inputs = bc.paths(dry_run)
    return {
        "periods": inputs["periods"], "grid_in": inputs["grid"], "jrc": inputs["jrc"],
        "grid_out": OUT / f"water_grid{s}.geojson", "tankers": OUT / f"tanker_list{s}.json",
        "metrics": OUT / f"water_metrics{s}.json", "oof": OUT / f"water_oof_predictions{s}.csv",
    }


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Train and evaluate the water dry-up forecast.")
    parser.add_argument("--dry-run", action="store_true", help="use the *_dryrun tables from build_cells --dry-run")
    parser.add_argument("--issue-date", type=date.fromisoformat, default=date(2025, 4, 1),
                        help="date the app files are issued for (default 2025-04-01)")
    args = parser.parse_args(argv)
    p = paths(args.dry_run)
    for key in ("periods", "grid_in"):
        if not p[key].exists():
            parser.error(f"{p[key]} not found: run  python -m water_forecast.build_cells{' --dry-run' if args.dry_run else ''}  first")

    series, grid = load_series(p["periods"]), load_grid(p["grid_in"])
    samples = build_samples(series, grid)
    print(f"{len(samples)} forecast samples from {len({(s.cell_id, s.year) for s in samples})} cell-years, "
          f"{len({s.cell_id for s in samples})} cells", file=sys.stderr)
    metrics, oof = evaluate(samples, series)
    metrics["jrc"] = jrc_agreement(p["jrc"], oof, samples)
    metrics["settings"] = {"min_ref_m2": MIN_REF_M2, "dry_fraction": DRY_FRACTION, "period_days": PERIOD_DAYS,
                           "urgent_days": URGENT_DAYS, "top_k": TOP_K, "alpha": ALPHA, "seed": SEED}

    grid_out, tankers = app_outputs(series, grid, samples, args.issue_date)
    p["grid_out"].write_text(json.dumps(grid_out) + "\n", encoding="utf-8")
    p["tankers"].write_text(json.dumps(tankers, indent=1) + "\n", encoding="utf-8")
    p["metrics"].write_text(json.dumps(metrics, indent=1) + "\n", encoding="utf-8")
    if oof:
        with p["oof"].open("w", newline="", encoding="utf-8") as fh:
            w = csv.DictWriter(fh, fieldnames=list(oof[0]))
            w.writeheader()
            w.writerows(oof)

    for scheme in ("leave_one_year_out", "forward"):
        m = metrics.get(scheme)
        if not m:
            continue
        print(f"[{scheme}] {m['n_samples']} samples, {m['n_events']} dry events, years {m['test_years']}", file=sys.stderr)
        for meth in METHODS:
            print(f"  {meth:14s} MAE {m[meth]['mae_days']:6.1f} d   C-index {m[meth]['c_index']:.3f}   "
                  f"P@{TOP_K} {m[meth][f'precision_at_{TOP_K}']:.3f}", file=sys.stderr)
        print(f"  90% interval coverage {m['model_interval_coverage_90']:.3f}, mean width "
              f"{m['model_interval_mean_width_days']} d", file=sys.stderr)
    if metrics["jrc"]:
        print(f"[jrc] {metrics['jrc']}", file=sys.stderr)
    print(f"Wrote {p['grid_out'].name} ({len(grid_out['features'])} cells, {iso_week(args.issue_date)}), "
          f"{p['tankers'].name}, {p['metrics'].name}, {p['oof'].name}", file=sys.stderr)
    if args.dry_run:
        print("Dry run only: synthetic data, not for the paper.", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
