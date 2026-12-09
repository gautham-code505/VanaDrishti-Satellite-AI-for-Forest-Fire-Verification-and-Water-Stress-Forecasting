# System Architecture

Two halves joined by files: the ML pipeline runs offline on a laptop and writes `ml/outputs/`; the app only
reads those files. The shapes are fixed by [`ml/CONTRACT.md`](../ml/CONTRACT.md).

```text
                OFFLINE (laptop + Google Earth Engine)                          ONLINE (app)
┌──────────────────────────────────────────────────────────┐
│ NASA FIRMS VIIRS ─► fire_verifier/load_firms             │
│ Sentinel-2, WorldCover, DEM, ERA5 ─► build_dataset       │      ┌───────────────────────────┐
│     (dNBR labels + features) ─► fire_verifier/train ─────┼─► alerts_verified.json ─┐       │
│                                                          │                          │       │
│ Sentinel-2 MNDWI + Sentinel-1 VV, ERA5, JRC              │                          ▼       │
│     ─► water_forecast/build_cells (1 km, 16-day)         │   FastAPI backend ─► React dashboard
│     ─► water_forecast/train ─────────────────────────────┼─► water_grid.geojson      ▲       │
│                                                     └────┼─► tanker_list.json ───────┘       │
│ evaluation/make_paper_results ─► ml/outputs/paper/       │      │                            │
└──────────────────────────────────────────────────────────┘      └─► Decision engine          │
                                                                       ├ rule engine (baseline)
                                                                       ├ confidence engine
                                                                       │   (conformal if an incident
                                                                       │    matches a verified alert)
                                                                       └ Groq / Gemini / deterministic text
```

## Components

| Part | Folder | Role |
| --- | --- | --- |
| Fire verifier | `ml/fire_verifier/` | LightGBM on FIRMS alerts, Sentinel-2 dNBR labels, leave-one-reserve-out CV, Venn-Abers + Mondrian conformal, SHAP reasons |
| Water forecast | `ml/water_forecast/` | 1 km cells, discrete-time survival model (LightGBM hazards), conformal intervals, 3 baselines |
| Paper results | `ml/evaluation/` | Block-bootstrap intervals, tables, figures; team hand-check sheets |
| Output adapter | `ai/src/evaluation/ml_outputs.py` | Finds real or mock files, caches them, matches incidents to alerts |
| ML API | `backend/app/api/ml.py` | `/api/alerts/verified`, `/api/water/stress`, `/api/water/tankers`, `/api/ml/status` |
| Operations API | `backend/app/api/` | Incidents, dispatch, patrols, reports (SQLite in development) |
| Dashboard | `frontend/` | Leaflet map, Why panel, water layer, tanker page |

## Data rules

- Water data leaves the pipeline only as 1 km cells (no waterhole coordinates: poaching risk).
- Evaluation uses spatial or temporal splits only, with fixed seeds.
- The rule engine (`ai/src/rule_engine/rule_evaluator.py`) is kept unchanged as the baseline.
- In development the Vite server proxies `/api` to `http://localhost:8000`. If an output file is absent the API
  serves its `mock_` version and the dashboard shows a "Demo data" banner.

The plan for growing this into a forest operating system (event inbox, connectors, plug-in modules) is in
[SYSTEM_DESIGN.md](SYSTEM_DESIGN.md).
