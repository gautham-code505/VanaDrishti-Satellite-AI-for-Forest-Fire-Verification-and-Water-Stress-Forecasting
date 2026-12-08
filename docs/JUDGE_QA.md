# Judge Q&A

Short, evidence-backed answers. Numbers are from `ml/outputs/paper/results.json` (95% block-bootstrap
intervals in brackets) unless stated.

## Fire verifier

**Where do the "true" fire labels come from?**
From Sentinel-2 burn scars. For each alert we compare a 30-day pre-fire and a 20-day post-fire cloud-free
composite (dNBR) within 200 m, minus the median change in a 1-3 km ring to remove seasonal browning. Our team is
checking 50 alerts by eye (blind) to measure how reliable these labels are.

**How do you know it works on a reserve it has never seen?**
Leave-one-reserve-out cross-validation: the model is trained without the reserve it is tested on. Pooled over
2,436 labelled alerts: ROC-AUC 0.676 [0.618, 0.746], against 0.511 for the existing rule engine and 0.525 for
FIRMS' own confidence flag. The gain over both is significant (intervals above zero).

**Most alerts are real fires (92%). Isn't high accuracy trivial?**
Yes, which is why we report ROC-AUC, PR-AUC against the 0.917 base rate (ours 0.948), and Brier score
(0.074 vs 0.653 for the rule engine), not accuracy.

**What does "verified" mean exactly?**
A 90% conformal prediction set that contains only "fire". Coverage on held-out reserves was 0.909 (target 0.90).
In 2019-2025: 822 verified, 1,572 uncertain, 302 likely false. "Uncertain" is honest: the model says when
the satellites cannot decide.

**Why should an officer trust the score?**
Each alert shows a calibrated probability (Venn-Abers), its interval, and the three SHAP reasons behind it.

## Water forecast

**Why not just show current water?**
Officers need lead time to send tankers. We forecast the days until each 1 km cell loses half its January water,
with a 90% interval.

**How is it validated?**
Leave-one-year-out (2019-2025) and forward-in-time (train on past years only, test 2022-2025). Against
climatology, the model ranks which cells dry first significantly better: C-index 0.743 [0.719, 0.768] vs 0.708,
and precision@10 0.543 vs 0.414. Forward-in-time: C-index 0.757 vs 0.741.

**Is the error in days better too?**
Comparable, not clearly better: MAE 30.2 days vs 32.1 for climatology, and the paired interval of the gain
includes zero. The value is in ranking, which is what a tanker list needs.

**Are the intervals reliable?**
90% intervals covered 94.5% of outcomes (mean width 50 days), at every issue date from mid-February to late April.

**Independent check?**
JRC Global Surface Water (Landsat, independent of our Sentinel data): the model's dry-up order agrees with JRC's
dry month in 72% of comparable cell pairs. Sentinel-2 and JRC agree on whether a cell dried in 66% of
cell-years. Our team is checking 30
cells by eye.

**Why not show the waterholes on the map?**
Exact waterhole locations would help poachers. Everything public is aggregated to 1 km cells; this is enforced by
a test on every output file.

## System

**What if the AI service is down?**
The models run offline and their outputs are files; the explanation falls back from Groq to Gemini to a
deterministic template. The dashboard keeps working on the last outputs.

**Can it replace the officer?**
No. It recommends; a human approves every dispatch.

**Can others reproduce it?**
Yes. Fixed seeds, public data (FIRMS, Sentinel, ERA5, JRC, OpenStreetMap boundaries), and every step is one command
in the README. It runs on a laptop with a free Earth Engine account.
