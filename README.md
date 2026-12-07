# VanaDrishti
### Satellite AI for Forest Fire Verification and Water-Stress Forecasting

VanaDrishti ("forest vision") is an AI decision-support system for forest officers in five Western Ghats protected areas
(Mudumalai, Sathyamangalam, Anamalai, Bandipur, Nagarhole). It answers two daily questions:

1. **Is this fire alert real?** Satellite fire alerts (NASA FIRMS / FSI) are checked by a LightGBM model with a
   calibrated confidence range (conformal prediction) and three plain-language reasons (SHAP), so patrols are not sent
   to farm burns or false alarms.
2. **Where will animals run out of water?** Open water is mapped from Sentinel-2 and Sentinel-1, and a forecast model
   predicts how many days remain before each 1 km area dries up, producing a weekly tanker priority list.

## Repository layout
| Folder | What it holds |
|---|---|
| `ml/` | Research code: datacube export, fire verifier, water forecast, evaluation. Data shapes in `ml/CONTRACT.md` |
| `backend/` | FastAPI service: incidents, patrols, verified alerts and water-stress endpoints |
| `ai/` | Rule-based baseline, LLM explanations and the adapter that loads ML outputs |
| `frontend/` | React + Vite officer dashboard: map, alerts, water-stress layer, tanker list |
| `docs/` | Architecture, API and demo notes |

## Data
Sentinel-2 SR, Sentinel-1 GRD, NASA FIRMS (VIIRS), IMD gridded rain (0.25°) and temperature (1°), ERA5-Land,
MODIS LST, Copernicus DEM, JRC Global Surface Water, reserve boundaries from OpenStreetMap (WDPA no longer publishes India's parks). Processed in Google Earth Engine as
8-day composites, 2017–2025.

## Quick start
```bash
# ML (Python 3.11)
pip install -r ml/requirements.txt
earthengine authenticate
python -m water_forecast.audit_week1 --project <gcp-project-id>   # run from ml/
pytest ml

# App
pip install -r requirements.txt && uvicorn backend.app.main:app --reload
npm install --prefix frontend && npm run dev
```

## Ethics
Exact water-source locations are never published, because they show poachers where animals gather.
Public outputs are aggregated to a 1 km grid; exact locations are shared only with the forest department.

## Team
Gautham M A · Divya K · Harshadha M — Sri Eshwar College of Engineering (NIELIT AI/ML internship)

## License
MIT
