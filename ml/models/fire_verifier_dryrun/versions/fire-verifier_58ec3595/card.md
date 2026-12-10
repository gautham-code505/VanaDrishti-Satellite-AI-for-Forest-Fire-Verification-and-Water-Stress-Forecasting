# fire-verifier@58ec3595

Trained 2026-12-10T07:07:04+00:00 from `fire-verifier@5fde9886`'s recipe plus field verdicts. **Dry run: synthetic data, not for the paper.**

## Training data
- Satellite (dNBR) labels: 149 (38 fire)
- Field verdict labels: 60 (18 fire, 42 no fire); 0 skipped (no stored model inputs), 0 dropped as conflicts, 0 could-not-reach

## Cross-validation (leave one reserve out, satellite labels only)
| | ROC-AUC | PR-AUC | Brier |
|---|---|---|---|
| Live recipe | 0.499 | 0.259 | 0.197 |
| Candidate | 0.424 | 0.218 | 0.259 |

ROC-AUC change: **-0.075** (the gate allows at most −0.020).

## How it is judged
It now runs in shadow: it scores every new detection but is never shown. The Model Room compares it with the
live model on field verdicts filed after today, which it never trained on. Promotion needs at least 30 such
labels (8 of each class), a lower Brier score with a 95% interval above zero, and no ROC-AUC drop above 0.02.

## Known limits
- Field verdicts come from patrols that chose where to go: they are not a random sample of detections.
- Satellite labels are a proxy (burn scar after the fire), not ground truth.
- Weather inputs are coarse (ERA5-Land ~9 km).
