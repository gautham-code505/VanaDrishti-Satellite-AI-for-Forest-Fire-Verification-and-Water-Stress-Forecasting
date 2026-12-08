# Changelog

## Unreleased (December 2026)

### Machine learning
- Reserve outlines for all five reserves from OpenStreetMap (WDPA has no Indian parks), bundled in the repo.
- Week-1 audit: 230 water bodies that lose at least half their area (142 under the strict rule). Water is the
  main paper.
- 1 km water cells with 16-day Sentinel-2/Sentinel-1 water area, ERA5 weather and a JRC check, 2019-2025.
- Water dry-up forecast: survival model with conformal intervals, against climatology, trend persistence and
  water balance.
- Fire verifier: Sentinel-2 dNBR labels for 2,696 FIRMS alerts, LightGBM with leave-one-reserve-out CV,
  Venn-Abers calibration, conformal labels and SHAP reasons.
- Paper results: block-bootstrap intervals, LaTeX tables and figures in `ml/outputs/paper/`.
- Blind team hand-check sheets for 30 water cells and 50 fire alerts.

### App
- ML API: `/api/alerts/verified`, `/api/water/stress`, `/api/water/tankers`, `/api/ml/status`.
- Incident confidence uses the verifier's conformal output when an incident matches a verified alert.
- Dashboard: clustered alert map, Why panel, 1 km water-stress layer with legend, tanker list by reserve,
  demo-data and missing-output banners.

### Earlier
- VanaDrishti imported from the FIOS app with Western Ghats seed data.
