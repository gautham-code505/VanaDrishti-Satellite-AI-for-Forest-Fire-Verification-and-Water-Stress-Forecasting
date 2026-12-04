# VanaDrishti — 1-week plan (Thu 4 Dec → Wed 10 Dec 2026)

This replaces the 10-week timeline in `INSTRUCTIONS.md` §6. All the rules in INSTRUCTIONS.md and CLAUDE.md still apply
(stay in your folders, follow `ml/CONTRACT.md`, 1 km cells only, no AI attribution in commits).

## What changes to fit one week
| 10-week plan | 1-week version | Why it still holds up in a paper |
|---|---|---|
| Full 8-day datacube, 2017–2025 | **Sample features at each alert / 1 km cell directly in Earth Engine** (no stored cube) | Same sources, same variables, just not materialised |
| Hand-label 300+ alerts | **Auto-label with Sentinel-2 dNBR**, team hand-checks **50** on Google Earth as an independent check | Reports label agreement (κ) |
| Hand-digitise 100+ ponds | **JRC Global Surface Water monthly history** as independent truth, team checks **30 cells** | JRC is independent of our S2/S1 water mask |
| Two full models + tuning | LightGBM with fixed defaults, leave-one-reserve-out CV, split conformal, SHAP | Spatial CV + calibrated intervals is the novelty, not tuning |
| Week-by-week phases | **UI built from mocks in parallel** (Antigravity, days 1–3); ML days 2–4; connect day 5 | Mocks follow the contract, so swapping in real files is trivial |

**Main-paper decision:** made on **Day 1** from the audit (≥ 50 ponds losing ≥ 50% water → water paper, else fire paper).
The other model still ships in the demo.

## Day by day
| Day | Claude Code (`ml/`, `backend/`, `ai/`) | Antigravity (`frontend/`) | Team (laptops) |
|---|---|---|---|
| **1 Thu 4** | Audit `--dry-run` / `--check` + tests ✅; commit | Map → Western Ghats; mock alerts as pins; badges | `earthengine authenticate`; run audit; **decide main paper** |
| **2 Fri 5** | `ml/fire_verifier/build_dataset.py`: FIRMS VIIRS 2019–2025 in 5 reserves + features + dNBR labels. `ml/water_forecast/build_cells.py`: 1 km cell × month water fraction (S2 MNDWI + S1) | "Why" panel + confidence bar; water-stress layer (1 km cells) | Run both exports (overnight if slow) |
| **3 Sat 6** | `ml/fire_verifier/train.py`: LightGBM, leave-one-reserve-out, 90% conformal, top-3 SHAP; vs `rule_evaluator.py` (PR-AUC, false alerts / 100) | Water Tankers page; row click highlights cell | Hand-check 50 alerts (burn scar yes/no) |
| **4 Sun 7** | `ml/water_forecast/train.py`: days-to-dry vs climatology / persistence / water-balance (MAE days, C-index, precision@10). Write real `alerts_verified.json`, `water_grid.geojson`, `tanker_list.json` | Loading/error states; polish | Hand-check 30 water cells vs JRC |
| **5 Mon 8** | API `/alerts/verified`, `/water/stress`, `/water/tankers` (real file → mock fallback) + tests; conformal `confidence_engine.py`; verified alerts → Incidents, tankers → Patrol tasks | Switch from mock files to API calls | Merge `ml` + `ui` into `main`; full click-through |
| **6 Tue 9** | `ml/evaluation/make_paper_results.py`: tables + figures in `ml/outputs/paper/`; README repro steps | Screenshots; 2–3 min demo video | Write paper: methods + results |
| **7 Wed 10** | Fix-ups from review; final test run | Final UI fixes | Intro, related work, abstract; slides; submit |

## Done-when checks (end of each day)
- Day 1: dashboard shows mock alerts on a Western Ghats map; audit CSV exists; main paper chosen.
- Day 2: two training tables exist in `ml/outputs/` (no water-source coordinates in either).
- Day 3: fire model beats `rule_evaluator.py` on held-out reserves.
- Day 4: water model beats all three baselines; the three real output files pass `test_contract.py`.
- Day 5: demo works end to end: alert → verify → why → water map → tanker list.
- Day 6: every number in the paper comes from `make_paper_results.py`.

## Risks and fallbacks
- **Earth Engine "computation timed out"** → run one reserve at a time (`--reserves Bandipur`); for big jobs export to Drive.
- **Too few FIRMS alerts in one reserve** → pool Bandipur + Nagarhole + Mudumalai as one CV fold.
- **S2 cloud gaps** → Sentinel-1 VV threshold fills the month for water.
- **Behind schedule on Day 4** → ship the fire model as the main result; water stays a 1 km stress layer in the demo.

## Antigravity prompt — Days 1–3 (paste as one task, branch `ui`)
```text
Read INSTRUCTIONS.md, AGENTS.md and ml/CONTRACT.md first and follow them. Edit only frontend/. Branch: ui.
We have one week, so build all the new UI now from the mock files; the real API comes on Day 5.

Data: read ml/outputs/mock_alerts_verified.json, ml/outputs/mock_water_grid.geojson and ml/outputs/mock_tanker_list.json
directly (do not copy or edit them). In frontend/vite.config.ts add an alias "@mocks" -> "../ml/outputs" and
server.fs.allow: [".."]; import the .geojson with "?raw" and JSON.parse it. Put all loading in one file,
frontend/src/services/mlData.ts, with TypeScript types that match CONTRACT.md exactly (never invent fields),
so on Day 5 we only swap these functions for fetch('/alerts/verified'), fetch('/water/stress'), fetch('/water/tankers').

1. Western Ghats map: replace the fake grid in components/maps/TacticalMap.tsx with a real Leaflet map
   (leaflet + react-leaflet@4, OpenStreetMap tiles), centred on Mudumalai 11.58 N, 76.55 E, zoom 10, keeping the
   existing glass-panel look and layer buttons. Remove every California / Sierra Nevada label and coordinate in
   TacticalMap.tsx (header + "GRID 37.7749 N..." footer), services/incidentService.ts (use the Mudumalai /
   Sathyamangalam incidents from backend/app/main.py), pages/Reports/ReportsPage.tsx and pages/NotFound/NotFoundPage.tsx.
2. Alert pins: one marker per alert, coloured by label (verified = red, uncertain = amber, likely_false = grey),
   plus a small badge with the label text in the alert list.
3. "Why" panel: clicking an alert opens a side panel with date, reserve, source, p_fire as %, a horizontal bar
   from ci_low to ci_high with a tick at p_fire, and the 3 top_reasons as bullets.
4. Water-stress layer: a toggle that draws the 1 km cell polygons from the geojson, filled green -> amber -> red by
   stress_0_1, tooltip with cell_id, days_to_dry (or "no open water") and ci_days. Never draw points for water.
5. Water Tankers page: new route + sidebar item "Water Tankers", a table from mock_tanker_list.json
   (rank, cell_id, reserve, days_to_dry, stress_0_1); clicking a row opens the map with that cell highlighted.
6. Loading state and a clear error message if a file fails to load.

After each step: npm run dev, open it in the browser, attach a screenshot. Keep existing pages, styles
(frontend/src/styles/variables.css) and components. Run npm run build before finishing. Plain commit messages,
no AI attribution.
```
