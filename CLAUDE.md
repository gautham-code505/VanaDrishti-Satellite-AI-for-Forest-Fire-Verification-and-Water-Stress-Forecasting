# VanaDrishti — rules for Claude Code

## Project
VanaDrishti is a forest decision-support system for 5 Western Ghats reserves
(Mudumalai, Sathyamangalam, Anamalai, Bandipur, Nagarhole). Research code lives in `ml/`:
1. **Fire alert verifier**: LightGBM on FIRMS/FSI alerts, labels from Sentinel-2 dNBR, spatial CV, conformal intervals, SHAP reasons.
2. **Water dry-up forecast**: open water from MNDWI/NDWI + Sentinel-1 threshold (no CNN); dry-up forecast vs baselines
   (climatology, persistence, water-balance); metrics: MAE days, C-index, precision@K; evaluated on independent truth.
3. **Datacube**: 8-day composites, 2017–2025, static layers stored once.

## Your area (Claude Code)
- Edit: `ml/`, `backend/`, `ai/`, `database/`, tests.
- **Do not edit `frontend/`**: Antigravity owns it.
- Branch: `ml`.

## Rules
- Follow `ml/CONTRACT.md` exactly for every output. Change the contract first if a shape must change.
- **Never write exact water-source coordinates** to outputs, logs, fixtures or commits: 1 km cells only.
- Keep `ai/src/rule_engine/rule_evaluator.py` unchanged: it is the baseline the ML must beat.
- ML runs offline (Colab / Earth Engine) and writes files to `ml/outputs/`; the app only reads them.
- Every new module gets a pytest test. Run `pytest ml` before saying a task is done.
- Fixed random seeds; spatial/temporal splits only (never random splits for evaluation).
- IMD temperature is 1° (rain 0.25°): treat weather as coarse covariates.
- Commits: plain messages, **no co-author or AI attribution lines**.

## First tasks
1. Replace the California seed data in `backend/app/main.py` with Mudumalai / Sathyamangalam incidents.
2. Write mock outputs in `ml/outputs/` matching the contract, with a pytest schema check.
