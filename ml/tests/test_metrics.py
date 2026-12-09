"""ml/evaluation/metrics.py: known values and properties."""
import numpy as np
import pytest

from evaluation import metrics as M


def _surv_data(n=400, seed=0, censor=True):
    rng = np.random.default_rng(seed)
    risk = rng.normal(size=n)
    true_t = rng.exponential(30 * np.exp(-risk))
    if not censor:
        return true_t, np.ones(n, bool), risk
    c = rng.uniform(0, 60, n)
    return np.minimum(true_t, c), true_t <= c, risk


def test_kaplan_meier_textbook():
    t, s = M.kaplan_meier(np.array([1, 2, 3, 4]), np.array([1, 1, 1, 1], bool))
    assert t.tolist() == [1, 2, 3, 4]
    assert np.allclose(s, [0.75, 0.5, 0.25, 0.0])
    # censored at 2: risk set shrinks, no drop at 2
    t, s = M.kaplan_meier(np.array([1, 2, 3, 4]), np.array([1, 0, 1, 1], bool))
    assert t.tolist() == [1, 3, 4] and np.allclose(s, [0.75, 0.375, 0.0])


def test_concordance_perfect_reversed_random():
    t, e, r = _surv_data(censor=False)
    order_risk = -t  # sooner event = higher risk
    assert M.harrell_c(t, e, order_risk) == pytest.approx(1.0)
    assert M.harrell_c(t, e, -order_risk) == pytest.approx(0.0)
    assert M.harrell_c(t, e, np.random.default_rng(1).normal(size=len(t))) == pytest.approx(0.5, abs=0.05)


def test_uno_equals_harrell_without_censoring():
    t, e, r = _surv_data(censor=False)
    assert M.uno_c(t, e, r, tau=np.inf) == pytest.approx(M.harrell_c(t, e, r), abs=1e-9)


def test_uno_and_time_auc_see_signal_under_censoring():
    t, e, r = _surv_data()
    assert 0.6 < M.uno_c(t, e, r) < 0.9
    assert 0.6 < M.time_auc(t, e, r, 16) < 0.95
    assert M.time_auc(t, e, -r, 16) < 0.4


def test_brier_perfect_and_coinflip():
    t = np.array([5.0, 10, 20, 30])
    e = np.ones(4, bool)
    times = np.array([1.0, 15, 25])
    perfect = (t[:, None] > times[None, :]).astype(float)
    assert M.integrated_brier(t, e, perfect, times) == pytest.approx(0.0)
    assert M.integrated_brier(t, e, np.full((4, 3), 0.5), times) == pytest.approx(0.25)


def test_false_alarms_removed_at_recall():
    y = np.array([1, 1, 1, 1, 0, 0, 0, 0])
    s = np.array([0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.65, 0.1])
    assert M.false_alarms_removed_at_recall(y, s, 1.0) == pytest.approx(0.75)  # keep >= 0.6: 0.65 survives


def test_reliability_perfectly_calibrated_has_small_ece():
    rng = np.random.default_rng(3)
    p = rng.uniform(size=20000)
    y = rng.uniform(size=20000) < p
    assert M.reliability(y, p)["ece"] < 0.02


def test_boyce_and_capture():
    rng = np.random.default_rng(4)
    background = rng.uniform(size=5000)
    informative = rng.beta(5, 1, 500)  # events concentrate at high suitability
    assert M.continuous_boyce(informative, background) > 0.8
    assert abs(M.continuous_boyce(rng.uniform(size=500), background)) < 0.5
    assert M.capture_at_area(informative, background, 0.10) > 0.3


def test_skill_vs_reference():
    y = np.array([1.0, 2, 3])
    assert M.skill_vs_reference(y, y, np.zeros(3)) == 1.0
    assert M.skill_vs_reference(y, np.zeros(3), np.zeros(3)) == 0.0


def test_block_bootstrap_and_paired_gain():
    rng = np.random.default_rng(5)
    y = rng.uniform(size=600) < 0.5
    good = y + rng.normal(0, 0.5, 600)
    bad = rng.normal(size=600)
    blocks = np.repeat(np.arange(60), 10)
    from sklearn.metrics import roc_auc_score

    auc = lambda yy, ss: roc_auc_score(yy, ss) if len(np.unique(yy)) == 2 else np.nan
    point, lo, hi = M.block_bootstrap_ci(auc, [y, good], blocks, n_boot=200)
    assert lo < point < hi and lo > 0.75
    gain, glo, ghi = M.paired_gain_ci(auc, good, bad, [y], blocks, n_boot=200)
    assert gain > 0.25 and glo > 0
    # same seed, same result
    assert M.block_bootstrap_ci(auc, [y, good], blocks, n_boot=50) == M.block_bootstrap_ci(auc, [y, good], blocks, n_boot=50)
