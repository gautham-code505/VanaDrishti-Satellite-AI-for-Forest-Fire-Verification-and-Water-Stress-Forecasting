# Scheduled Water Forecast Implementation Plan

> Executed natively with superpowers:executing-plans.

**Goal:** Refresh the water forecast files weekly during the dry season.
**Spec:** docs/superpowers/specs/2026-12-22-water-feed-design.md

## Global Constraints
- Only 1 km cell geometry is ever written. No model changes. Commits carry no AI attribution.
- A period is usable when its last day is at least 10 days old; forecasts start at period 3.
- Stop without writing if any reserve fails, cell ids differ from the published grid, or no cell has a forecast.

## Review Focus
- Run outside the season (December, July): nothing to do, exit 0.
- Unfinished periods: never sampled.
- Imagery missing for the newest period (mean valid_frac < 0.5): stop, do not publish "everything is dry".
- Same week already published: nothing to do.
- Rehearsal with a past date: never committed.

## Task 1: `ml/water_forecast/update.py`
- `latest_period(today: date) -> int | None`
- `check(rows: list[dict], cell_ids: set[str], t: int) -> None` (raises `SystemExit`)
- `main(argv) -> int` with `--as-of`, `--project`; history in `ml/water_forecast/history/{periods.csv.gz,grid.geojson}`
- `build_cells.sample_periods` / `period_rows` take `n_periods: int | None`
- Tests first: `ml/tests/test_water_update.py`

## Task 2: history
Add 2019-2025 rows, fetch 2026 with Earth Engine, gzip into `history/`.

## Task 3: `.github/workflows/water.yml`
Mondays and on demand (`as_of` input = rehearsal, no commit); tests, then commit the two files as the owner.

## Task 4: verify
`pytest backend ml ai`, push, rehearsal run in Actions.
