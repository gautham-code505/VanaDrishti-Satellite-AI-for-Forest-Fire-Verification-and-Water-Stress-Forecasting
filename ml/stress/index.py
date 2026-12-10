"""Dry-season stress index: four transparent component scores per 1 km cell and 16-day period.

Each component is an empirical percentile against the same cell and period in the *other* years (the year itself
never sets its own normal): 1 = more stressed than every other year. Index = mean of the available components.
See ml/CONTRACT.md, "Dry-season stress (M6)".
"""

from __future__ import annotations

import csv
import math
from collections import defaultdict
from pathlib import Path
from typing import Sequence

import numpy as np

COMPONENTS = ("ndmi", "rain", "lst", "water")
# raw column, and +1 if a higher value means more stress, -1 if a lower value does
RAW = {"ndmi": ("ndmi", -1), "rain": ("rain60_mm", -1), "lst": ("lst_c", +1), "water": ("water_frac", -1)}
MIN_OTHER_YEARS = 3
MIN_COMPONENTS = 2
MIN_REF_M2 = 2_000.0  # same as the water forecast: below 0.2 ha one pixel is >= 20% of the area
MIN_VALID = 0.5
REF_PERIODS = 3
LEVELS = ((0.8, "severe"), (0.6, "high"), (0.4, "moderate"), (0.0, "normal"))


def level(index: float | None) -> str | None:
    if index is None:
        return None
    return next(name for cut, name in LEVELS if index >= cut)


def _f(v) -> float | None:
    if v in ("", None):
        return None
    x = float(v)
    return None if math.isnan(x) else x


def load(features_csv: Path, water_csv: Path | None) -> list[dict]:
    """Feature rows with water_frac (open water now / the cell's January level) joined in."""
    rows = list(csv.DictReader(features_csv.open(encoding="utf-8")))
    water = {}
    if water_csv is not None and water_csv.exists():
        by_cy = defaultdict(dict)
        for r in csv.DictReader(water_csv.open(encoding="utf-8")):
            v = float(r["valid_frac"] or 0)
            by_cy[(r["cell_id"], int(r["year"]))][int(r["period"])] = float(r["water_m2"]) if v >= MIN_VALID else None
        for (cid, y), per in by_cy.items():
            ref_vals = [per[i] for i in range(REF_PERIODS) if per.get(i) is not None]
            if not ref_vals:
                continue
            ref = float(np.median(ref_vals))
            if ref < MIN_REF_M2:
                continue
            for i, w in per.items():
                if w is not None:
                    water[(cid, y, i)] = min(1.5, w / ref)
    out = []
    for r in rows:
        y, i = int(r["year"]), int(r["period"])
        out.append({"cell_id": r["cell_id"], "reserve": r["reserve"], "year": y, "period": i,
                    "period_start": r["period_start"], "ndmi": _f(r["ndmi"]), "lst_c": _f(r["lst_c"]),
                    "rain60_mm": _f(r["rain60_mm"]), "fires": int(r["fires"] or 0),
                    "water_frac": water.get((r["cell_id"], y, i))})
    return out


def percentile_scores(rows: Sequence[dict]) -> None:
    """Adds row["scores"] = {component: 0-1 or None} and row["index"], row["level"] in place."""
    groups: dict[tuple[str, int], list[dict]] = defaultdict(list)
    for r in rows:
        groups[(r["cell_id"], r["period"])].append(r)
    for grp in groups.values():
        for r in grp:
            r["scores"] = {}
        for comp in COMPONENTS:
            col, sign = RAW[comp]
            vals = [(r, r[col]) for r in grp if r[col] is not None]
            for r, v in vals:
                others = [w for q, w in vals if q is not r]
                if len(others) < MIN_OTHER_YEARS:
                    r["scores"][comp] = None
                    continue
                o = np.array(others)
                less = float(np.mean(o * sign < v * sign))  # other years less stressed than this one
                ties = float(np.mean(o == v))
                r["scores"][comp] = round(less + 0.5 * ties, 3)
            for r in grp:
                r["scores"].setdefault(comp, None)
    for r in rows:
        got = [s for s in r["scores"].values() if s is not None]
        r["index"] = round(float(np.mean(got)), 3) if len(got) >= MIN_COMPONENTS else None
        r["level"] = level(r["index"])
        clim = [r["scores"][c] for c in ("ndmi", "rain", "lst") if r["scores"][c] is not None]
        # without the water component: used where water is the thing being predicted (no circularity)
        r["index_climate"] = round(float(np.mean(clim)), 3) if len(clim) >= MIN_COMPONENTS else None


def with_next(rows: Sequence[dict]) -> list[tuple[dict, dict]]:
    """(row at t, same cell at t+1, same year) pairs."""
    at = {(r["cell_id"], r["year"], r["period"]): r for r in rows}
    return [(r, at[(r["cell_id"], r["year"], r["period"] + 1)]) for r in rows
            if (r["cell_id"], r["year"], r["period"] + 1) in at]


def _spearman(x, y) -> float | None:
    from scipy.stats import spearmanr

    if len(x) < 10:
        return None
    v = spearmanr(x, y).statistic
    return None if v is None or math.isnan(v) else round(float(v), 3)


def evaluate_index(rows: Sequence[dict], events: Sequence[dict]) -> dict:
    pairs = [(a, b) for a, b in with_next(rows) if a["index"] is not None]
    wl = [(a, b) for a, b in pairs if a["water_frac"] is not None and b["water_frac"] is not None]
    out = {"n_cell_periods": len(rows), "n_with_index": sum(r["index"] is not None for r in rows),
           "spearman_next_water_loss": {}, "spearman_next_fires": {}}
    keys = ["index", "index_climate", *COMPONENTS]
    for k in keys:
        def val(a):
            return a[k] if k.startswith("index") else a["scores"].get(k)
        sel = [(val(a), a["water_frac"] - b["water_frac"]) for a, b in wl if val(a) is not None]
        out["spearman_next_water_loss"][k] = _spearman(*zip(*sel)) if sel else None
        self_ = [(val(a), b["fires"]) for a, b in pairs if val(a) is not None and b["fires"] is not None]
        out["spearman_next_fires"][k] = _spearman(*zip(*self_)) if self_ else None
    out["n_pairs_water"] = len(wl)
    out["n_pairs_fire"] = sum(b["fires"] is not None for _, b in pairs)
    out["known_events"] = [check_event(rows, e) for e in events]
    out["drying_cells"] = drying_check(rows)
    return out


def reserve_means(rows: Sequence[dict]) -> dict[tuple[str, int, int], float]:
    acc = defaultdict(list)
    for r in rows:
        if r["index"] is not None:
            acc[(r["reserve"], r["year"], r["period"])].append(r["index"])
    return {k: float(np.mean(v)) for k, v in acc.items()}


def check_event(rows: Sequence[dict], ev: dict) -> dict:
    """Was the reserve-mean index in the top 10% of that reserve's history at the event, and how many days early?"""
    from datetime import date

    means = reserve_means(rows)
    d = date.fromisoformat(ev["date"])
    res_out = []
    for res in ev["reserves"]:
        hist = [v for (r, _, _), v in means.items() if r == res]
        if not hist:
            res_out.append({"reserve": res, "caught": None, "reason": "no data"})
            continue
        cut = float(np.quantile(hist, 0.9))
        season = sorted((p, v) for (r, y, p), v in means.items() if r == res and y == d.year)
        starts = {p: s for p, s in _period_starts(d.year)}
        at_event = [v for p, v in season if starts.get(p) and starts[p] <= d][-1:] or [None]
        first = next((p for p, v in season if v >= cut and starts.get(p) and starts[p] <= d), None)
        res_out.append({"reserve": res, "indexAtEvent": None if at_event[0] is None else round(at_event[0], 3),
                        "top10Cut": round(cut, 3), "caught": at_event[0] is not None and at_event[0] >= cut,
                        "daysEarly": None if first is None else (d - starts[first]).days})
    return {"id": ev["id"], "name": ev["name"], "date": ev["date"], "confirmed": ev.get("confirmed", False),
            "reserves": res_out}


def _period_starts(year: int):
    from water_forecast import build_cells as bc

    return [(i, s) for i, s, _ in bc.periods(year)]


def drying_check(rows: Sequence[dict]) -> dict:
    """Cells whose open water fell below half its January level (and stayed there): was the cell's climate index
    (no water component, so not circular) in the top 10% of all cell-periods in the period before it dried?
    Chance level is 0.10."""
    vals = [r["index_climate"] for r in rows if r["index_climate"] is not None]
    if not vals:
        return {"n_dried": 0}
    cut = float(np.quantile(vals, 0.9))
    by_cy = defaultdict(dict)
    for r in rows:
        by_cy[(r["cell_id"], r["year"])][r["period"]] = r
    hits, n = 0, 0
    for per in by_cy.values():
        for p in sorted(per):
            a, b = per.get(p), per.get(p + 1)
            prev = per.get(p - 1)
            if p < REF_PERIODS or a is None or b is None or prev is None:
                continue
            if a["water_frac"] is not None and b["water_frac"] is not None and a["water_frac"] < 0.5 \
                    and b["water_frac"] < 0.5:
                if prev["index_climate"] is not None:
                    n += 1
                    hits += prev["index_climate"] >= cut
                break
            if a["water_frac"] is not None and a["water_frac"] < 0.5:
                break
    return {"n_dried": n, "share_flagged_before": round(hits / n, 3) if n else None, "chance": 0.1,
            "top10Cut": round(cut, 3)}
