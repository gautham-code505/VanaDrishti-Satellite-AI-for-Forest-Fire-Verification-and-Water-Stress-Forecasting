# VanaDrishti — rules for Antigravity (and other agents)

## Your area (Antigravity)
- Edit **only `frontend/`**. Do not touch `ml/`, `backend/`, `ai/`.
- Branch: `ui`.

## What to build
- Map centred on the Western Ghats (Mudumalai ≈ 11.58° N, 76.55° E). Remove all California / Sierra Nevada labels and coordinates.
- Fire alerts with a badge (`verified` / `uncertain` / `likely_false`), a confidence bar (`ci_low`–`ci_high`) and a "Why" panel showing `top_reasons`.
- Water-stress layer: 1 km cells coloured by `stress_0_1`; weekly tanker list page.

## Rules
- Data shapes come from `ml/CONTRACT.md`. Use `ml/outputs/mock_*.json` until the API exists; never invent fields.
- Never show exact water-source points: only 1 km cells.
- After every UI change, run the app, open it in the browser and attach a screenshot.
- Commits: plain messages, no AI attribution lines.
