# AI Decision Engine

VanaDrishti combines trained models with deterministic rules; a language model only writes the explanation.

```text
Satellite alert ─► fire verifier (p_fire, interval, label, reasons) ─┐
Incident telemetry ─► rule evaluation ─► confidence score ───────────┴─► explanation ─► officer approval
```

1. **Fire verifier** (offline, `ml/fire_verifier/`). Each FIRMS alert gets a calibrated probability of being a
   real vegetation fire, a Venn-Abers interval, a conformal label (verified / uncertain / likely false) and
   three SHAP reasons.
2. **Rule engine** (`ai/src/rule_engine/rule_evaluator.py`). Deterministic risk score from weather and location.
   It is the baseline the ML is measured against and is never changed.
3. **Confidence engine** (`ai/src/evaluation/confidence_engine.py`). If a verified alert lies within 1 km and
   1 day of the incident, the confidence is the verifier's `p_fire` with its interval and label
   (`method: "conformal"`). Otherwise it scores how complete the incident data is
   (`method: "data_completeness"`).
4. **Explanation.** Groq is used when `GROQ_API_KEY` is set, then Gemini (`GEMINI_API_KEY`); with neither, a
   deterministic explanation and recommendation are returned.

The water forecast does not pass through this engine: its stress map and tanker list are served directly.

AI output is advisory only. A human officer approves every dispatch.
