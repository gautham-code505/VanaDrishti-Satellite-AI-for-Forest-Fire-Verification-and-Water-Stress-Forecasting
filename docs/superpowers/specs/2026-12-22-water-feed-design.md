# Scheduled water forecast job (design)

## Intent
Keep the water page (map, tanker list, alerts) current through the dry season without running scripts by hand.
Not a goal: changing the model, the app's code paths, or forecasting outside January to June.

## Approaches
| | How | Trade-off |
|---|---|---|
| **A. Commit and redeploy (chosen)** | The job commits the new water files to `main`; Vercel redeploys | Everything on the water page updates with no app change; one commit per new forecast |
| B. Send to the app | The job posts to `/api/ingest` | Only alerts update; map and tanker list stay old without a database change |
| C. Run by hand | Run the scripts and push | Not automatic |

## Design
1. **History file.** The 2019-2026 cell measurements go in the repo, gzipped (about 1.5 MB), with the cell grid
   (3 MB). The 2026 season is not built yet, so it is built once with Earth Engine and added.
2. **Job** (`.github/workflows/water.yml`): runs every Monday and on demand, signs in to Earth Engine the same way
   as the fire feed.
3. **Each run:**
   - Find the latest 16-day period of this year that ended at least 10 days ago (weather data arrives late).
   - If there is none from period 3 onward (before mid-March, or after the season), do nothing and succeed.
   - If the published forecast already covers that period, do nothing and succeed.
   - Otherwise fetch this year's completed periods only (unfinished periods would read as missing water),
     train on earlier years, and write `water_grid.geojson` and `tanker_list.json`.
4. **Publish.** Run the water and API tests, then commit those two files to `main` under the repo owner's name.
5. **Safety.** Stop without committing if Earth Engine fails for any reserve, the grid does not have the same cells
   as before, or no cell has a forecast. A failed run sends the usual GitHub email and the site keeps the old data.

## Left to the builder
Module layout, the exact day and hour, and test details.

## Known limits
- The first new forecast is expected in mid-March 2027; until then the April 2025 one stays.
- Alerts from earlier forecasts stay open until someone closes them, as today.
