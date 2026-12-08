# Demo Script (3 minutes)

For the demo video and the live presentation. Every number below comes from `ml/outputs/` and
`ml/outputs/paper/results.json`.

## Before you start

```powershell
# Terminal 1, repository root: backend reading the real ML outputs
$env:VANADRISHTI_ML_OUTPUTS = "<path to vanadrishti-ml>\ml\outputs"
uvicorn backend.app.main:app --port 8000
```

```powershell
# Terminal 2
npm --prefix frontend run dev
```

Open `http://localhost:3000`, use a 1440x900 window, and check that no "Demo data" banner is showing
(that banner means the backend is serving mock files).

## Script

| Time | Screen | Do | Say |
| --- | --- | --- | --- |
| 0:00 | Command Overview | Show the dashboard | "Forest officers in five Western Ghats tiger reserves get thousands of satellite fire alerts a season and have no warning before waterholes dry. VanaDrishti answers two questions: is this alert a real forest fire, and which water sources will dry first?" |
| 0:20 | Tactical GIS Map | Open the map. Season 2025, fire layer on | "These are 2025 NASA FIRMS alerts, clustered. Each one has been checked by our verifier." |
| 0:35 | Tactical GIS Map | Zoom into Anamalai, click a red (verified) alert | "The Why panel: probability of a real fire 97%, with a calibrated interval, and the three reasons the model gave, from SHAP. The officer sees why, not just a score." |
| 0:55 | Tactical GIS Map | Switch the label filter to Likely false | "Alerts the model flags as likely false, for example crop-residue burning or hot rock. Officers can skip these. Across 2,436 labelled alerts, held out one reserve at a time, the verifier reaches ROC-AUC 0.68, against 0.51 for the old rule engine and 0.52 for FIRMS' own confidence." |
| 1:20 | Tactical GIS Map | Turn on Water Stress, zoom in, point at the legend | "Water stress on a 1 km grid, forecast for week 2025-W14. We never show exact waterholes: poachers could use them. Red cells are likely to lose half their water within 32 days." |
| 1:45 | Water Tankers | Open the page, pick Anamalai | "The weekly tanker list. ANA_0355 is first: 15 days to dry. The forecast comes from a survival model on Sentinel-1 and Sentinel-2 water maps, 2019 to 2025. It ranks which cells dry first better than climatology: C-index 0.74 against 0.71, and 54% against 41% of the top-10 cells really dried within a month." |
| 2:15 | Water Tankers | Click Highlight Cell | "One click takes the officer to the cell on the map to plan the route." |
| 2:25 | Active Incidents | Open SATHY-BHAVANISAGAR-FIRE, click Re-evaluate | "This incident sits on an alert the verifier confirmed. Its confidence, 97%, comes from the verifier's conformal interval instead of a data-completeness guess." |
| 2:40 | Active Incidents | Show the dispatch recommendation, confirm it | "AI recommends; the officer decides. Every dispatch needs human approval." |
| 2:50 | Any | Close | "VanaDrishti: satellite alerts the officer can trust, and water warnings before the waterhole is gone." |

## If something goes wrong

- **"Demo data" banner:** the backend is not reading `ml/outputs`; check `VANADRISHTI_ML_OUTPUTS` and restart it.
- **"ML output missing" banner:** a file is missing; run `python -m water_forecast.train` and
  `python -m fire_verifier.train` from `ml/`.
- **Map is blank:** check the internet connection (map tiles come from OpenStreetMap).
- **Backend down:** say so and continue with screenshots in `docs/screenshots/`.

## Screenshots to capture for the paper and slides

1. Map with clustered 2025 alerts (whole study area).
2. Why panel open on a verified alert.
3. Water-stress layer zoomed into one reserve, legend visible.
4. Water Tankers page filtered to Anamalai.
5. Incident evaluated with conformal confidence.
