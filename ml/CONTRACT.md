# VanaDrishti ML Data Contract

The only link between the ML side (`ml/`, Claude Code) and the app side (`frontend/`, Antigravity).
**Change this file first** whenever a data shape changes, then update both sides.

## Files written by ml (in `ml/outputs/`)

### alerts_verified.json — fire alerts after ML verification
```json
[
  {
    "id": "FIRMS_20250312_0042",
    "lat": 11.58,
    "lng": 76.55,
    "date": "2025-03-12",
    "reserve": "Mudumalai",
    "source": "VIIRS",
    "p_fire": 0.87,
    "ci_low": 0.74,
    "ci_high": 0.95,
    "label": "verified",
    "top_reasons": ["High FRP", "Dry fuel (low NDMI)", "No crop/industry nearby"]
  }
]
```
- `p_fire`: model probability of a real forest fire (0–1), calibrated with inductive Venn–Abers on a spatially held-out calibration set
- `ci_low` / `ci_high`: Venn–Abers probability interval (p0, p1); always `ci_low <= p_fire <= ci_high`
- `label`: `"verified"` | `"uncertain"` | `"likely_false"`, from a 90% Mondrian (class-conditional) conformal
  prediction set: {fire} → verified, {no fire} → likely_false, both or neither → uncertain
- `top_reasons`: exactly 3 short SHAP-based reasons, plain English
- Alert lat/lng is public FIRMS data, so it may be exact (rounded to 3 decimals).

### water_grid.geojson — water stress on a 1 km grid
GeoJSON FeatureCollection; each Feature is a 1 km square Polygon with properties:
```json
{
  "cell_id": "MUD_0412",
  "reserve": "Mudumalai",
  "week": "2025-W14",
  "stress_0_1": 0.72,
  "days_to_dry": 11,
  "ci_days": [6, 17],
  "n_sources": 3
}
```
- `stress_0_1`: 0 = plenty of water, 1 = dry
  - forecast cells (>= 0.2 ha of January water): probability the cell's water halves within the next 32 days;
    1.0 if it has already halved
  - all other cells: distance to the nearest cell with >= 0.1 ha of open water this week, / 5 km, capped at 1
- `days_to_dry`: predicted days until the cell's open water drops below 50% of its January level
  (null if the cell has too little water to forecast; 0 if already below 50%; capped at the season end, 10 June)
- `ci_days`: 90% interval on `days_to_dry` (survival quantiles widened by split-conformal calibration)
- The real file is `ml/outputs/water_grid.geojson` from `python -m water_forecast.train` (issue week set by `--issue-date`)
- `n_sources`: count of water bodies in the cell (count only)

### tanker_list.json — weekly priority list for water tankers
```json
[{ "rank": 1, "cell_id": "MUD_0412", "reserve": "Mudumalai", "days_to_dry": 11, "stress_0_1": 0.72 }]
```

## Hard rules
1. **No exact water-source coordinates in any output.** Water data is 1 km cells only (poaching risk).
2. Dates are ISO `YYYY-MM-DD`; weeks are ISO `YYYY-Www`.
3. Coordinates are WGS84 (EPSG:4326).
4. Reserves: `Mudumalai`, `Sathyamangalam`, `Anamalai`, `Bandipur`, `Nagarhole`.
5. Until real outputs exist, `ml/outputs/mock_*.json` follows this exact schema; the app reads mocks first, then switches to the real files.

## API (backend/app/api/ml.py; also mounted under /api)
- `GET /alerts/verified?reserve=&from=&to=&label=` → alerts_verified.json rows, newest first
- `GET /water/stress?reserve=&week=` → water_grid.geojson (404 if `week` is not the forecast week)
- `GET /water/tankers?reserve=&week=` → tanker_list.json (re-ranked within `reserve` when given)
- `GET /ml/status` → `source` (`real` | `mock` | `missing`) per file, and `water_week`
- Full reference: `docs/API_DOCUMENTATION.md`
