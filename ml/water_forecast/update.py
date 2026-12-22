"""Scheduled water forecast (.github/workflows/water.yml): refresh the app files when a new period is complete.

Trains on the committed history (water_forecast/history/), fetches this year's completed 16-day periods from
Earth Engine, and rewrites ml/outputs/water_grid.geojson and tanker_list.json. Outside the season, or when the
published forecast already covers the newest period, it does nothing. If the fetched data is incomplete it
stops with an error and leaves the published files alone.

Usage (run from ml/):
  python -m water_forecast.update --project <id>
  python -m water_forecast.update --project <id> --as-of 2026-05-01   # rehearsal with a past date
"""

from __future__ import annotations

import argparse
import gzip
import json
import os
import sys
import tempfile
from datetime import date, timedelta
from pathlib import Path
from typing import Sequence

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from water_forecast import build_cells as bc
from water_forecast import train as tr

HISTORY = Path(__file__).resolve().parent / "history"
GRID_OUT = tr.OUT / "water_grid.geojson"
TANKERS_OUT = tr.OUT / "tanker_list.json"
LAG_DAYS = 10  # weather and imagery arrive late
MIN_VALID = 0.5  # mean observed share of the cells in the newest period


def latest_period(today: date) -> int | None:
    """Newest issue period of today's season whose last day is at least LAG_DAYS old; None if there is none."""
    if today > date(today.year, *bc.SEASON_END):
        return None
    done = [i for i, _, end in bc.periods(today.year) if end - timedelta(days=1) + timedelta(days=LAG_DAYS) <= today]
    if not done or done[-1] < tr.ISSUE_FIRST:
        return None
    return min(done[-1], tr.N_PERIODS - 2)


def check(rows: list[dict], cell_ids: set[str], t: int) -> None:
    """Refuse to forecast from a partial or unobserved fetch (missing water would read as dry)."""
    want = {(c, i) for c in cell_ids for i in range(t + 1)}
    got = {(r["cell_id"], int(r["period"])) for r in rows}
    if got != want:
        raise SystemExit(f"Fetched data is incomplete: {len(want - got)} cell-periods missing, {len(got - want)} unknown")
    newest = [float(r["valid_frac"]) for r in rows if int(r["period"]) == t]
    if sum(newest) / len(newest) < MIN_VALID:
        raise SystemExit(f"Too little of the newest period was observed ({sum(newest) / len(newest):.0%})")


def fetch(project: str, year: int, n_periods: int, cells_by_reserve: dict[str, list[dict]]) -> list[dict]:
    """This year's first n_periods for every cell. Any reserve failing raises."""
    bc.init_ee(project)
    rows = []
    for reserve, cells in cells_by_reserve.items():
        rows += bc.sample_periods(reserve, year, cells, None, n_periods)
        print(f"Fetched {reserve} {year}", file=sys.stderr)
    return rows


def main(argv: Sequence[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Refresh the water forecast if a new period is complete.")
    ap.add_argument("--project", default=os.environ.get("EE_PROJECT"))
    ap.add_argument("--as-of", type=date.fromisoformat, default=date.today(), help="pretend today is this date")
    a = ap.parse_args(argv)

    t = latest_period(a.as_of)
    if t is None:
        print(f"Nothing to do: no completed forecast period on {a.as_of}")
        return 0
    issue = bc.periods(a.as_of.year)[t][1]
    week = tr.iso_week(issue)
    published = json.loads(GRID_OUT.read_text(encoding="utf-8"))["features"]
    have = published[0]["properties"]["week"]
    if have >= week:
        print(f"Nothing to do: the published forecast ({have}) already covers {week}")
        return 0

    grid = tr.load_grid(HISTORY / "grid.geojson")
    if set(grid) != {f["properties"]["cell_id"] for f in published}:
        raise SystemExit("The history grid and the published grid have different cells")
    by_reserve: dict[str, list[dict]] = {}
    for f in bc.read_grid(HISTORY / "grid.geojson"):
        by_reserve.setdefault(f["properties"]["reserve"], []).append(f)
    rows = fetch(a.project, a.as_of.year, t + 1, by_reserve)
    check(rows, set(grid), t)

    with tempfile.TemporaryDirectory() as tmp:
        table = Path(tmp) / "periods.csv"
        table.write_bytes(gzip.decompress((HISTORY / "periods.csv.gz").read_bytes()))
        bc.append_rows(rows, table, bc.PERIOD_FIELDS)
        series = tr.load_series(table)
    grid_out, tankers = tr.app_outputs(series, grid, tr.build_samples(series, grid), issue)
    if not any(f["properties"]["days_to_dry"] is not None for f in grid_out["features"]):
        raise SystemExit("No cell got a forecast")
    GRID_OUT.write_text(json.dumps(grid_out) + "\n", encoding="utf-8")
    TANKERS_OUT.write_text(json.dumps(tankers, indent=1) + "\n", encoding="utf-8")
    print(f"Wrote the forecast for {week}: {len(grid_out['features'])} cells, {len(tankers)} tanker stops")
    return 0


if __name__ == "__main__":
    sys.exit(main())
