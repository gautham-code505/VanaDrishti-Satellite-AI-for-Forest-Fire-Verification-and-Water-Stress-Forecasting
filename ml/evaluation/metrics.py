"""Evaluation metrics shared by every VanaDrishti model (docs/SYSTEM_DESIGN.md, section 3.8).

NumPy only, vectorised, no scikit-survival. Conventions:
- survival: `time` = days until the event or until censoring, `event` = True if the event was observed;
  `risk` = higher means the event comes sooner (pass -predicted_days for a days forecast).
- `surv` = predicted survival probabilities S(t) at the grid `times`, shape (n, len(times)).
- presence-only: `scores_presence` at known events, `scores_background` over the whole area.
"""

from __future__ import annotations

from collections.abc import Callable, Sequence

import numpy as np

SEED = 42


# --- Kaplan-Meier (used for censoring weights) -------------------------------------------------


def kaplan_meier(time: np.ndarray, event: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Distinct event times and the Kaplan-Meier survival just after each."""
    time = np.asarray(time, float)
    event = np.asarray(event, bool)
    uniq = np.unique(time[event])
    at_risk = (time[None, :] >= uniq[:, None]).sum(1)
    deaths = ((time[None, :] == uniq[:, None]) & event[None, :]).sum(1)
    return uniq, np.cumprod(1.0 - deaths / at_risk)


def step_eval(knots: np.ndarray, values: np.ndarray, t: np.ndarray, left: bool = False) -> np.ndarray:
    """Right-continuous step function (1 before the first knot) at t; left=True gives the value just before t."""
    t = np.asarray(t, float)
    if len(knots) == 0:  # e.g. no censoring at all: G(t) = 1
        return np.ones_like(t)
    idx = np.searchsorted(knots, t, side="left" if left else "right") - 1
    return np.where(idx >= 0, values[np.clip(idx, 0, None)], 1.0)


def censoring_survival(train_time, train_event) -> Callable[[np.ndarray, bool], np.ndarray]:
    """G(t) = P(censoring time > t), estimated by Kaplan-Meier with the roles of event and censoring swapped."""
    knots, values = kaplan_meier(np.asarray(train_time, float), ~np.asarray(train_event, bool))

    def g(t: np.ndarray, left: bool = False) -> np.ndarray:
        return np.clip(step_eval(knots, values, t, left), 1e-12, None)

    return g


# --- Survival metrics ---------------------------------------------------------------------------


def harrell_c(time, event, risk) -> float:
    """Harrell's concordance: among comparable pairs (i had the event before j's time), share ranked right."""
    time, event, risk = (np.asarray(a) for a in (time, event, risk))
    comp = event.astype(bool)[:, None] & (time[:, None] < time[None, :])
    if not comp.any():
        return float("nan")
    conc = (risk[:, None] > risk[None, :]) + 0.5 * (risk[:, None] == risk[None, :])
    return float((conc * comp).sum() / comp.sum())


def uno_c(time, event, risk, train_time=None, train_event=None, tau: float | None = None) -> float:
    """Uno's C (2011): Harrell's pairs weighted by 1/G(t_i)^2, so heavy censoring doesn't bias it.

    Censoring is estimated on the training set (defaults to the test set). Pairs with t_i >= tau are ignored;
    tau defaults to the largest observed event time.
    """
    time = np.asarray(time, float)
    event = np.asarray(event, bool)
    risk = np.asarray(risk, float)
    g = censoring_survival(time if train_time is None else train_time, event if train_event is None else train_event)
    tau = float(time[event].max()) if tau is None and event.any() else tau
    if tau is None:
        return float("nan")
    use = event & (time < tau)
    w = np.where(use, 1.0 / g(time, left=True) ** 2, 0.0)
    comp = (time[:, None] < time[None, :]) & use[:, None]
    if not comp.any():
        return float("nan")
    conc = (risk[:, None] > risk[None, :]) + 0.5 * (risk[:, None] == risk[None, :])
    num = (w[:, None] * conc * comp).sum()
    den = (w[:, None] * comp).sum()
    return float(num / den)


def time_auc(time, event, risk, t: float, train_time=None, train_event=None) -> float:
    """Cumulative/dynamic AUC at horizon t (Uno et al. 2007): cases had the event by t (IPCW-weighted),
    controls were still event-free after t."""
    time = np.asarray(time, float)
    event = np.asarray(event, bool)
    risk = np.asarray(risk, float)
    g = censoring_survival(time if train_time is None else train_time, event if train_event is None else train_event)
    cases = event & (time <= t)
    controls = time > t
    if not cases.any() or not controls.any():
        return float("nan")
    w = 1.0 / g(time[cases], left=True)
    rc, rn = risk[cases], risk[controls]
    conc = (rc[:, None] > rn[None, :]) + 0.5 * (rc[:, None] == rn[None, :])
    return float((w[:, None] * conc).sum() / (w.sum() * len(rn)))


def brier_at(time, event, surv_t: np.ndarray, t: float, train_time=None, train_event=None) -> float:
    """IPCW Brier score at time t (Graf et al. 1999) for predicted S(t)."""
    time = np.asarray(time, float)
    event = np.asarray(event, bool)
    surv_t = np.asarray(surv_t, float)
    g = censoring_survival(time if train_time is None else train_time, event if train_event is None else train_event)
    died = event & (time <= t)
    alive = time > t
    loss = np.zeros_like(surv_t)
    loss[died] = surv_t[died] ** 2 / g(time[died], left=True)
    loss[alive] = (1.0 - surv_t[alive]) ** 2 / g(np.full(alive.sum(), t))
    return float(loss.mean())


def integrated_brier(time, event, surv: np.ndarray, times: Sequence[float], train_time=None,
                     train_event=None) -> float:
    """IPCW Brier score integrated over `times` (trapezoid) and divided by the time span. Lower is better."""
    times = np.asarray(times, float)
    surv = np.asarray(surv, float)
    if len(times) < 2:
        raise ValueError("need at least two times")
    scores = np.array([brier_at(time, event, surv[:, k], t, train_time, train_event) for k, t in enumerate(times)])
    trapezoid = getattr(np, "trapezoid", None) or np.trapz  # NumPy 1.x has only trapz
    return float(trapezoid(scores, times) / (times[-1] - times[0]))


# --- Classification helpers ---------------------------------------------------------------------


def false_alarms_removed_at_recall(y, score, recall: float = 0.95) -> float:
    """Share of false alerts (y=0) filtered out by the lowest threshold that still keeps `recall` of real ones."""
    y = np.asarray(y, bool)
    score = np.asarray(score, float)
    if not y.any() or y.all():
        return float("nan")
    pos = np.sort(score[y])
    k = int(np.floor((1.0 - recall) * len(pos)))
    threshold = pos[k]
    return float((score[~y] < threshold).mean())


def reliability(y, prob, bins: int = 10) -> dict[str, np.ndarray | float]:
    """Equal-width reliability curve and expected calibration error."""
    y = np.asarray(y, float)
    prob = np.clip(np.asarray(prob, float), 0, 1)
    idx = np.minimum((prob * bins).astype(int), bins - 1)
    count = np.bincount(idx, minlength=bins)
    mean_p = np.bincount(idx, prob, bins) / np.maximum(count, 1)
    frac = np.bincount(idx, y, bins) / np.maximum(count, 1)
    ece = float((count * np.abs(mean_p - frac)).sum() / max(len(y), 1))
    return {"count": count, "mean_predicted": mean_p, "fraction_positive": frac, "ece": ece}


# --- Presence-only (conflict risk) ---------------------------------------------------------------


def continuous_boyce(scores_presence, scores_background, window: float | None = None, n_points: int = 101) -> float:
    """Continuous Boyce index (Hirzel et al. 2006): Spearman correlation between suitability and the
    predicted-to-expected ratio of presences in a moving window. +1 good, 0 random, -1 inverted."""
    p = np.asarray(scores_presence, float)
    b = np.asarray(scores_background, float)
    lo, hi = float(min(p.min(), b.min())), float(max(p.max(), b.max()))
    window = (hi - lo) / 10 if window is None else window
    starts = np.linspace(lo, hi - window, n_points)
    ratios = []
    for s in starts:
        e = ((b >= s) & (b <= s + window)).mean()
        f = ((p >= s) & (p <= s + window)).mean()
        ratios.append(f / e if e > 0 else np.nan)
    ratios = np.array(ratios)
    ok = ~np.isnan(ratios)
    if ok.sum() < 3:
        return float("nan")
    return spearman(starts[ok] + window / 2, ratios[ok])


def capture_at_area(scores_presence, scores_background, area_share: float = 0.10) -> float:
    """Share of known events inside the top `area_share` of the area by predicted risk."""
    cut = np.quantile(np.asarray(scores_background, float), 1.0 - area_share)
    return float((np.asarray(scores_presence, float) >= cut).mean())


def spearman(x, y) -> float:
    def ranks(a):
        a = np.asarray(a, float)
        order = a.argsort(kind="stable")
        r = np.empty(len(a))
        r[order] = np.arange(len(a))
        # average ties
        for v in np.unique(a):
            m = a == v
            if m.sum() > 1:
                r[m] = r[m].mean()
        return r

    rx, ry = ranks(x), ranks(y)
    if rx.std() == 0 or ry.std() == 0:
        return float("nan")
    return float(np.corrcoef(rx, ry)[0, 1])


def skill_vs_reference(y, pred, ref) -> float:
    """1 - MSE(pred) / MSE(ref): 1 perfect, 0 no better than the reference, < 0 worse."""
    y, pred, ref = (np.asarray(a, float) for a in (y, pred, ref))
    ref_mse = float(((y - ref) ** 2).mean())
    return float("nan") if ref_mse == 0 else 1.0 - float(((y - pred) ** 2).mean()) / ref_mse


# --- Block bootstrap for any metric -------------------------------------------------------------


def block_bootstrap_ci(metric: Callable[..., float], arrays: Sequence[np.ndarray], blocks: np.ndarray,
                       n_boot: int = 1000, seed: int = SEED, alpha: float = 0.05) -> tuple[float, float, float]:
    """Point estimate and (1-alpha) percentile interval, resampling whole blocks (cells, reserve-months)."""
    arrays = [np.asarray(a) for a in arrays]
    point = metric(*arrays)
    uniq, inv = np.unique(np.asarray(blocks), return_inverse=True)
    members = [np.flatnonzero(inv == k) for k in range(len(uniq))]
    rng = np.random.default_rng(seed)
    draws = []
    for _ in range(n_boot):
        idx = np.concatenate([members[k] for k in rng.integers(0, len(uniq), len(uniq))])
        v = metric(*(a[idx] for a in arrays))
        if not np.isnan(v):
            draws.append(v)
    if not draws:
        return point, float("nan"), float("nan")
    lo, hi = np.quantile(draws, [alpha / 2, 1 - alpha / 2])
    return float(point), float(lo), float(hi)


def paired_gain_ci(metric: Callable[..., float], model_score: np.ndarray, baseline_score: np.ndarray,
                   arrays: Sequence[np.ndarray], blocks: np.ndarray, higher_is_better: bool = True,
                   n_boot: int = 1000, seed: int = SEED) -> tuple[float, float, float]:
    """Gain of the model over a baseline on the same resamples; positive always means the model is better.

    `metric(*arrays, score)` must accept the score array last."""
    sign = 1.0 if higher_is_better else -1.0

    def gain(*cols):
        *rest, m, b = cols
        return sign * (metric(*rest, m) - metric(*rest, b))

    return block_bootstrap_ci(gain, [*arrays, model_score, baseline_score], blocks, n_boot, seed)
