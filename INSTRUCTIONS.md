# VanaDrishti — Instructions for Claude Code and Antigravity

> Put this file in the repo root. Start every new Claude Code or Antigravity session with:
> **"Read INSTRUCTIONS.md first and follow it."**

---

## 1. What this project is
VanaDrishti is an AI decision-support system for forest officers in five Western Ghats protected areas
(Mudumalai, Sathyamangalam, Anamalai, Bandipur, Nagarhole). It does two things:

1. **Fire alert verification:** checks satellite fire alerts (NASA FIRMS / FSI) with a LightGBM model,
   gives a confidence range (conformal prediction) and 3 plain-language reasons (SHAP).
2. **Water-stress forecasting:** maps open water from Sentinel-2 / Sentinel-1, predicts days until each
   1 km area dries up, and makes a weekly water-tanker priority list.

## 2. Most important rule: extend FIOS, don't rewrite it
This repo is the **old FIOS app, upgraded**.
- Do **not** rewrite or delete working pages, models, components or tests.
- Reuse existing components, styles and API patterns; add new features alongside them.
- **Ask before removing anything.**

| | What | Who |
|---|---|---|
| **Keep** | Dashboard layout and pages (Dashboard, Incidents, Patrols, Missions, Reports, Settings), FastAPI backend, Incident / Patrol / DispatchUnit models, LLM reports (Gemini / Groq), existing tests | Both |
| **Keep as baseline** | `ai/src/rule_engine/rule_evaluator.py`: never edit it; the ML must beat it | Claude Code |
| **Change** | California seed data → Western Ghats reserves | Claude Code |
| **Change** | "Sierra Nevada" map, labels, coordinates → Mudumalai (11.58 N, 76.55 E) / Sathyamangalam | Antigravity |
| **Change** | `confidence_engine.py` (only checks data completeness) → real model confidence (conformal intervals) | Claude Code |
| **Change** | Patrol suggestions → ranked by verified alerts + water stress | Claude Code |
| **Add** | `ml/`: fire verifier, water forecast, data pipeline, evaluation | Claude Code |
| **Add** | API: `/alerts/verified`, `/water/stress`, `/water/tankers` | Claude Code |
| **Add** | Alert badges, confidence bar, "Why" panel, water-stress map layer, tanker list page | Antigravity |
| **Add** | Verified alerts become Incidents; tanker list becomes Patrol tasks | Claude Code (backend) + Antigravity (UI) |

## 3. Who does what

| Tool | Edits only | Branch | Role |
|---|---|---|---|
| **Claude Code** | `ml/`, `backend/`, `ai/`, `database/`, tests | `ml` | The brain: Python, ML, backend |
| **Antigravity** | `frontend/` | `ui` | The face: dashboard and UI |
| **Team** | — | — | Run scripts on laptops, label data, review results |

## 4. Rules for both tools
1. **Stay in your folders.** Claude Code never edits `frontend/`; Antigravity edits only `frontend/`.
2. **Data shapes come from `ml/CONTRACT.md`.** Never invent fields. If a shape must change, update the contract first.
3. **Use the mock files** in `ml/outputs/mock_*.json` until the real API exists.
4. **No exact water-source locations** anywhere (outputs, logs, UI, commits). Water data is 1 km grid cells only (poaching risk).
5. **Everything runs on our laptops.** No Colab. Earth Engine is used through the Python API (`earthengine authenticate` once).
6. **Commits:** plain messages, **no co-author or AI attribution lines**.
7. Work on **one phase at a time** (section 6). Don't start the next phase until the current one is done.

### Extra rules for Claude Code
- Every new module gets a pytest test. Run `pytest ml` (and backend tests) before saying a task is done.
- Fixed random seeds. Evaluate with spatial / time splits only, never random splits.
- IMD temperature is 1° and rain is 0.25°: treat weather as coarse features.
- ML scripts write results to `ml/outputs/`; the app only reads them.

### Extra rules for Antigravity
- After every UI change: run the app, open it in the browser, attach a screenshot.
- Keep the existing look (colours in `frontend/src/styles/variables.css`, existing components).
- Show a loading state and a clear error message when data is missing.

## 5. One-time laptop setup
```bash
# Python side
pip install -r requirements.txt
pip install -r ml/requirements.txt
earthengine authenticate

# Frontend
npm install --prefix frontend
```
Run the app:
```bash
uvicorn backend.app.main:app --reload     # backend
npm run dev                               # frontend
pytest ml                                 # ML tests
```

## 6. Phases and tasks

> **Timeline compressed to one week (4–10 Dec 2026): follow `PLAN_1WEEK.md`.** The phase tasks below are the full scope it draws from.

### Phase 1 — Setup (week 1)
**Goal:** Western Ghats data in the app, mock data showing, water audit run.
- **Claude Code**
  - Replace California seed data in `backend/app/main.py` with Mudumalai / Sathyamangalam incidents.
  - Mock files + `ml/tests/test_contract.py` (done if `ml/outputs/mock_*.json` exist).
  - Add `--dry-run` to `ml/water_forecast/audit_week1.py`; add tests; give Windows run commands.
- **Antigravity**
  - Centre the map on Mudumalai; remove all California / Sierra Nevada text and coordinates.
  - Show `mock_alerts_verified.json` alerts as map pins coloured by `label`.
- **Team:** run the audit; count ponds that lose ≥ 50% water.
  **≥ 50 → water is the main paper; fewer → fire is the main paper.**
- **Done when:** the dashboard shows mock alerts on a Western Ghats map and the pond count is known.

### Phase 2 — Data (weeks 2–3)
**Goal:** real satellite data and labelled examples.
- **Claude Code**
  - `ml/datacube/export_gee.py`: 8-day composites (Sentinel-2, Sentinel-1, ERA5-Land, MODIS LST), 2017–2025, static layers once.
  - `ml/fire_verifier/load_firms.py`: FIRMS VIIRS alerts inside the 5 reserves.
  - Labelling helper: before/after Sentinel-2 burn check per alert.
- **Antigravity**
  - Toggleable water-stress layer: 1 km cells from `mock_water_grid.geojson`, green → red by `stress_0_1`.
  - Coloured badge on each alert (verified / uncertain / likely false).
- **Team:** run exports; label 300+ alerts and 100+ ponds on high-resolution imagery.
- **Done when:** data exported and 300+ alerts labelled.

### Phase 3 — Models (weeks 4–6)
**Goal:** fire and water models that beat baselines.
- **Claude Code**
  - `ml/fire_verifier/train.py`: LightGBM, spatial CV by reserve, 90% conformal intervals, top-3 SHAP reasons;
    report PR-AUC and false alerts per 100 vs `rule_evaluator.py`.
  - `ml/water_forecast/train.py`: days-to-dry per 1 km cell vs 3 baselines (climatology, persistence, water balance);
    report MAE (days), C-index, precision@10.
  - Replace `confidence_engine.py` logic with the model's conformal confidence (keep its function names).
- **Antigravity**
  - "Why" panel: click an alert → its `top_reasons` and a `ci_low`–`ci_high` bar.
  - "Water Tankers" page from `mock_tanker_list.json`; clicking a row highlights the cell on the map.
- **Team:** run training on laptops; check that models beat baselines.
- **Done when:** both models beat their baselines on unseen test data.

### Phase 4 — Connect (weeks 7–8)
**Goal:** the app uses real model output.
- **Claude Code**
  - FastAPI endpoints `/alerts/verified`, `/water/stress`, `/water/tankers` (read real files, fall back to mocks);
    loader in `ai/src/risk_scoring/loader.py`; a test per endpoint.
  - Turn verified alerts into Incidents; turn the tanker list into Patrol tasks.
- **Antigravity**
  - Replace mock file reads with API calls; loading and error states.
  - Click through the full demo and record it.
- **Team:** full demo run-through; show a range officer if possible.
- **Done when:** demo works end to end: alert → verify → water map → tanker list.

### Phase 5 — Results and paper (weeks 9–10)
**Goal:** paper draft, figures, demo video.
- **Claude Code**
  - `ml/evaluation/make_paper_results.py`: all tables (CSV/Markdown) and figures (PNG) in `ml/outputs/paper/`,
    including the 2024 hindcast; update README reproduction steps.
- **Antigravity**
  - Polish the UI (no console errors, readable on a laptop); screenshots of map, "Why" panel, water layer, tanker page;
    2–3 minute demo video.
- **Team:** write the IEEE paper and slides; decide on the provisional patent.
- **Done when:** paper draft, slides and demo video are ready.

## 7. Workflow each phase
1. Claude Code task → tests pass → merge `ml` into `main`.
2. Antigravity task → screenshot looks right → merge `ui` into `main`.
3. Tick the phase's "Done when", then move on.

If a tool goes off track: Claude Code → `/clear`; Antigravity → new task. Then paste the task again with
"Read INSTRUCTIONS.md first."
