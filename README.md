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

## Reproducing the paper results
Run from `ml/`, on a laptop (no Colab). Set `EE_PROJECT` to your Earth Engine project and
`FIRMS_MAP_KEY` to your NASA FIRMS map key. Every script accepts `--dry-run` (synthetic data, no network).

```bash
cd ml
# Water dry-up forecast
python -m water_forecast.audit_week1 --project $EE_PROJECT       # week-1 feasibility audit
python -m water_forecast.build_cells                             # 1 km cells, 16-day water + ERA5, JRC check
python -m water_forecast.train                                   # survival model vs 3 baselines, app outputs

# Fire alert verifier
python -m fire_verifier.load_firms                               # VIIRS alerts 2019-2025 (needs FIRMS_MAP_KEY)
python -m fire_verifier.build_dataset                            # Sentinel-2 dNBR labels + features (resumable)
python -m fire_verifier.train                                    # leave-one-reserve-out LightGBM + conformal

# Tables, figures and 95% bootstrap intervals -> ml/outputs/paper/
python -m evaluation.make_paper_results

# Team hand check (blind): 30 water cells, 50 fire alerts -> outputs/hand_check/ (not committed)
python -m evaluation.hand_check make
python -m evaluation.hand_check form        # optional: Google Forms version (images + create_forms.gs)
python -m evaluation.hand_check score outputs/hand_check/answers/*.csv
pytest .
```

`make_paper_results` resamples whole blocks (water: one 1 km cell across all years; fire: one
reserve-month), with seed 42 and 1,000 resamples. It reports each method and the paired gain of the model
over each baseline. Its outputs (`results.json`, `table_*.csv|tex`, `fig_*.png|pdf`) are committed.

## Ethics
Exact water-source locations are never published, because they show poachers where animals gather.
Public outputs are aggregated to a 1 km grid; exact locations are shared only with the forest department.

## Team
Gautham M A · Divya K · Harshadha M — Sri Eshwar College of Engineering (NIELIT AI/ML internship)

## License
MIT
