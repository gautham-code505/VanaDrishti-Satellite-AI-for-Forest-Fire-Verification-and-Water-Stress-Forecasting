"""Dry-season stress: index, its checks, a next-period forecast tested against climatology; writes the app files.

Input:  ml/outputs/stress_cells_periods.csv (stress.build_features), water_cells_periods.csv, water_cells_grid.geojson
Output: ml/outputs/stress_grid.geojson   (CONTRACT.md: every cell, one issue period)
        ml/outputs/stress_metrics.json   (index checks; forecast skill vs climatology and persistence, with intervals)

Forecast (step 2, so the index can be tested): for each cell and period t, LightGBM predicts
  water loss next period  = water_frac(t) - water_frac(t+1)   (cells with open water)
  fire next period        = any FIRMS detection in the cell in t+1
from the raw values, component scores and index at t. Evaluation is leave-one-year-out (no year is predicted by a
model that saw it). Baselines on the same rows: climatology (the cell's mean for that period in the training
years) and persistence (water: the last period's change; fire: a detection now). Skill = 1 - MSE/MSE_clim (Brier
for fire), with a 95% block-bootstrap interval over reserve-years. A forecast whose interval is not above zero is
reported and not shown in the app.

Usage (run from ml/):
  python -m stress.train --dry-run
  python -m stress.train --issue-date 2026-04-01
"""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
from collections import defaultdict
from datetime import date
from pathlib import Path
from typing import Sequence

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import numpy as np

from evaluation.metrics import block_bootstrap_ci, paired_gain_ci
from stress import index as ix
from water_forecast import build_cells as bc

OUT = bc.OUTPUTS
HERE = Path(__file__).resolve().parent
SEED = 42
FEATURES = ["ndmi", "lst_c", "rain60_mm", "water_frac", "fires", "period",
            "s_ndmi", "s_rain", "s_lst", "s_water", "index"]
TARGETS = {"water_loss": "mse", "fire_next": "brier"}
MIN_POSITIVES = 30


def paths(dry_run: bool) -> dict[str, Path]:
    s = "_dryrun" if dry_run else ""
    return {"features": OUT / f"stress_cells_periods{s}.csv", "water": OUT / f"water_cells_periods{s}.csv",
            "grid": OUT / f"water_cells_grid{s}.geojson", "out": OUT / f"stress_grid{s}.geojson",
            "metrics": OUT / f"stress_metrics{s}.json"}


def _x(r: dict) -> list[float]:
    s = r["scores"]
    vals = [r["ndmi"], r["lst_c"], r["rain60_mm"], r["water_frac"], r["fires"], r["period"],
            s.get("ndmi"), s.get("rain"), s.get("lst"), s.get("water"), r["index"]]
    return [np.nan if v is None else float(v) for v in vals]


def samples(rows: Sequence[dict]) -> list[dict]:
    """One sample per (cell, year, t) with targets from t+1 and the persistence inputs from t-1."""
    at = {(r["cell_id"], r["year"], r["period"]): r for r in rows}
    out = []
    for a, b in ix.with_next(rows):
        prev = at.get((a["cell_id"], a["year"], a["period"] - 1))
        wl = None if a["water_frac"] is None or b["water_frac"] is None else a["water_frac"] - b["water_frac"]
        last = None if prev is None or prev["water_frac"] is None or a["water_frac"] is None \
            else prev["water_frac"] - a["water_frac"]
        out.append({"row": a, "x": _x(a), "water_loss": wl,
                    "fire_next": None if b["fires"] is None else float(b["fires"] > 0),
                    "persist_water_loss": last, "persist_fire_next": None if a["fires"] is None else float(a["fires"] > 0)})
    return out


def _fit(X, y, binary: bool):
    import lightgbm as lgb

    params = dict(n_estimators=300, learning_rate=0.05, num_leaves=31, min_child_samples=40, subsample=0.8,
                  subsample_freq=1, colsample_bytree=0.8, random_state=SEED, verbose=-1,
                  n_jobs=1 if len(y) < 20_000 else -1)  # threads only pay off on big tables
    m = (lgb.LGBMClassifier if binary else lgb.LGBMRegressor)(**params)
    m.fit(X, y)
    return m


def _predict(m, X, binary: bool):
    return m.predict_proba(X)[:, 1] if binary else m.predict(X)


def climatology(train: Sequence[dict], target: str):
    by_cp, by_rp = defaultdict(list), defaultdict(list)
    allv = []
    for s in train:
        v = s[target]
        if v is None:
            continue
        r = s["row"]
        by_cp[(r["cell_id"], r["period"])].append(v)
        by_rp[(r["reserve"], r["period"])].append(v)
        allv.append(v)
    g = float(np.mean(allv)) if allv else 0.0
    cp = {k: float(np.mean(v)) for k, v in by_cp.items()}
    rp = {k: float(np.mean(v)) for k, v in by_rp.items()}
    return lambda r: cp.get((r["cell_id"], r["period"]), rp.get((r["reserve"], r["period"]), g))


def evaluate_forecast(smp: Sequence[dict]) -> dict:
    years = sorted({s["row"]["year"] for s in smp})
    out = {"split": "leave-one-year-out", "years": years}
    for target, metric in TARGETS.items():
        binary = target == "fire_next"
        rows = [s for s in smp if s[target] is not None]
        y_all, p_m, p_c, p_p, blocks = [], [], [], [], []
        for yr in years:
            tr = [s for s in rows if s["row"]["year"] != yr]
            te = [s for s in rows if s["row"]["year"] == yr]
            if not te or len(tr) < 100 or (binary and len({s[target] for s in tr}) < 2):
                continue
            m = _fit(np.array([s["x"] for s in tr]), np.array([s[target] for s in tr]), binary)
            clim = climatology(tr, target)
            y_all += [s[target] for s in te]
            p_m += list(_predict(m, np.array([s["x"] for s in te]), binary))
            p_c += [clim(s["row"]) for s in te]
            p_p += [s[f"persist_{target}"] if s[f"persist_{target}"] is not None else clim(s["row"]) for s in te]
            blocks += [f"{s['row']['reserve']}-{yr}" for s in te]
        if not y_all:
            out[target] = {"n": 0}
            continue
        y, pm, pc, pp = (np.array(v, float) for v in (y_all, p_m, p_c, p_p))

        def mse(yy, pr):
            return float(np.mean((pr - yy) ** 2))

        mm, mc, mp = mse(y, pm), mse(y, pc), mse(y, pp)

        def skill_fn(yy, a_, b_):
            ref = mse(yy, b_)
            return float("nan") if ref == 0 else 1 - mse(yy, a_) / ref

        _, lo, hi = block_bootstrap_ci(skill_fn, [y, pm, pc], np.array(blocks), n_boot=1000, seed=SEED)
        gp, lop, hip = paired_gain_ci(mse, pm, pp, [y], np.array(blocks), higher_is_better=False, n_boot=1000,
                                      seed=SEED)
        skill = 1 - mm / mc if mc else None
        out[target] = {
            "n": int(len(y)), "metric": metric, "model": round(mm, 5), "climatology": round(mc, 5),
            "persistence": round(mp, 5),
            "skillVsClimatology": None if skill is None else round(skill, 4),
            "skillLow": round(lo, 4), "skillHigh": round(hi, 4),
            "skillVsPersistence": round(1 - mm / mp, 4) if mp else None,
            "gainVsPersistenceLow": round(lop, 6), "gainVsPersistenceHigh": round(hip, 6),
            "beatsClimatology": bool(lo > 0),
        }
        if binary:
            out[target]["baseRate"] = round(float(y.mean()), 4)
            out[target]["positives"] = int(y.sum())
            if y.sum() < MIN_POSITIVES:
                out[target]["beatsClimatology"] = False
                out[target]["note"] = f"Only {int(y.sum())} periods with a fire: too few to judge (need {MIN_POSITIVES})"
    return out


def issue_period(d: date) -> int | None:
    return next((i for i, s, e in bc.periods(d.year) if s <= d < e), None)


def write_grid(rows, smp, grid, metrics, issue: date, out_path: Path) -> dict:
    p = issue_period(issue)
    if p is None:
        raise SystemExit(f"{issue} is outside the dry season (1 Jan - 10 Jun)")
    now = {r["cell_id"]: r for r in rows if r["year"] == issue.year and r["period"] == p}
    if not now:
        raise SystemExit(f"No stress data for {issue.year} period {p}: run stress.build_features for that year")
    fc = metrics["forecast"]
    show = {t: fc.get(t, {}).get("beatsClimatology", False) for t in TARGETS}
    preds = {}
    if any(show.values()):
        for t in TARGETS:
            if not show[t]:
                continue
            tr = [s for s in smp if s[t] is not None]
            m = _fit(np.array([s["x"] for s in tr]), np.array([s[t] for s in tr]), t == "fire_next")
            ids = list(now)
            X = np.array([_x(now[c]) for c in ids])
            for c, v in zip(ids, _predict(m, X, t == "fire_next")):
                preds.setdefault(c, {})[t] = round(float(v), 3)
    version = "stress@" + hashlib.sha256(json.dumps(metrics, sort_keys=True).encode()).hexdigest()[:8]
    feats = []
    for f in grid:
        cid = f["properties"]["cell_id"]
        r = now.get(cid)
        if r is None:
            continue
        pr = preds.get(cid, {})
        forecast = None
        if pr:
            forecast = {"waterLossNext": pr.get("water_loss") if r["water_frac"] is not None else None,
                        "fireProbNext": pr.get("fire_next"),
                        "skillVsClimatology": fc["water_loss"].get("skillVsClimatology") if show["water_loss"]
                        else fc["fire_next"].get("skillVsClimatology")}
        feats.append({"type": "Feature", "geometry": f["geometry"], "properties": {
            "cell_id": cid, "reserve": r["reserve"], "index": r["index"], "level": r["level"],
            "components": dict(r["scores"]), "forecast": forecast}})
    fcoll = {"type": "FeatureCollection", "issueDate": issue.isoformat(), "period": f"{issue.year}-P{p:02d}",
             "modelVersion": version, "features": feats}
    out_path.write_text(json.dumps(fcoll, separators=(",", ":")) + "\n", encoding="utf-8")
    return {"version": version, "cells": len(feats), "period": fcoll["period"], "shown": show}


def main(argv: Sequence[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--issue-date", type=date.fromisoformat, default=date(2026, 4, 1))
    a = ap.parse_args(argv)
    p = paths(a.dry_run)
    if not p["features"].exists():
        raise SystemExit(f"Missing {p['features']}: run python -m stress.build_features first.")
    rows = ix.load(p["features"], p["water"])
    fire_years = {r["year"] for r in rows if r["fires"]}
    for r in rows:  # no FIRMS data that year (e.g. the archive not downloaded yet): unknown, not zero
        if r["year"] not in fire_years:
            r["fires"] = None
    if set(r["year"] for r in rows) - fire_years:
        print(f"No fire data for {sorted(set(r['year'] for r in rows) - fire_years)}: fires unknown there",
              file=sys.stderr)
    ix.percentile_scores(rows)
    events = json.loads((HERE / "known_events.json").read_text(encoding="utf-8"))["events"]
    smp = samples(rows)
    metrics = {"index": ix.evaluate_index(rows, events), "forecast": evaluate_forecast(smp),
               "dryRun": a.dry_run, "seed": SEED}
    info = write_grid(rows, smp, bc.read_grid(p["grid"]), metrics, a.issue_date, p["out"])
    metrics["app"] = info
    p["metrics"].write_text(json.dumps(metrics, indent=1) + "\n", encoding="utf-8")
    im, fc = metrics["index"], metrics["forecast"]
    print(f"Index vs next-period water loss: Spearman {im['spearman_next_water_loss']['index']} "
          f"(climate only {im['spearman_next_water_loss']['index_climate']}); vs next fires "
          f"{im['spearman_next_fires']['index']}", file=sys.stderr)
    print(f"Drying cells flagged the period before: {im['drying_cells'].get('share_flagged_before')} (chance 0.10, "
          f"n={im['drying_cells']['n_dried']})", file=sys.stderr)
    for e in im["known_events"]:
        print(f"  {e['id']}: " + ", ".join(f"{r['reserve']} caught={r.get('caught')} daysEarly={r.get('daysEarly')}"
                                          for r in e["reserves"]), file=sys.stderr)
    for t in TARGETS:
        f = fc.get(t, {})
        print(f"Forecast {t}: skill vs climatology {f.get('skillVsClimatology')} "
              f"[{f.get('skillLow')}, {f.get('skillHigh')}], vs persistence {f.get('skillVsPersistence')}, "
              f"shown={info['shown'][t]}", file=sys.stderr)
    print(f"Wrote {p['out'].name} ({info['cells']} cells, {info['period']}, {info['version']}), {p['metrics'].name}",
          file=sys.stderr)
    if a.dry_run:
        print("Dry run only: synthetic data, not for the paper.", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
