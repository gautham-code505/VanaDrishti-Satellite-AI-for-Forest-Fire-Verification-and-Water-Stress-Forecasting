# AI Decision Engine

VanaDrishti uses decision intelligence rather than relying on an LLM alone.

```text
Incident telemetry → rule evaluation → confidence score → AI explanation → officer approval
```

The rule engine calculates a deterministic wildfire risk score from weather and location. The confidence engine explains data quality. Groq is preferred when `GROQ_API_KEY` is configured; Gemini is used next when `GEMINI_API_KEY` is configured. If neither service is available, the application returns a deterministic explanation and recommendation.

AI output is advisory only. A human officer approves every dispatch.
