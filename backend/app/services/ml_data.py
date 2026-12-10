"""Query the ML outputs for the API: filtering only, no modelling (the models run offline in ml/)."""

from __future__ import annotations

from datetime import date

from ai.src.evaluation import ml_outputs

TANKER_LIMIT = 10


class MLDataMissing(LookupError):
    """Neither the real file nor its mock exists."""


def _load(name: str):
    data = ml_outputs.load(name)
    if data is None:
        raise MLDataMissing(f"{name} not found in {ml_outputs.outputs_dir()} (run the ML pipeline or make_mocks.py)")
    return data


def alerts(reserve: str | None = None, start: date | None = None, end: date | None = None,
           label: str | None = None) -> list[dict]:
    out = []
    for a in _load("alerts_verified.json"):
        d = date.fromisoformat(a["date"])
        if reserve and a["reserve"] != reserve:
            continue
        if (start and d < start) or (end and d > end):
            continue
        if label and a["label"] != label:
            continue
        out.append(a)
    return sorted(out, key=lambda a: (a["date"], a["id"]), reverse=True)


def grid_week() -> str | None:
    feats = _load("water_grid.geojson")["features"]
    return feats[0]["properties"]["week"] if feats else None


def water_grid(reserve: str | None = None) -> dict:
    grid = _load("water_grid.geojson")
    feats = [f for f in grid["features"] if not reserve or f["properties"]["reserve"] == reserve]
    return {"type": "FeatureCollection", "features": feats}


def tankers(reserve: str | None = None, limit: int = TANKER_LIMIT) -> list[dict]:
    """The file's list for all reserves; for one reserve, re-ranked from the grid with the same rule
    as ml/water_forecast/train.py (fewest days to dry first, then higher stress, then cell id)."""
    if not reserve:
        return _load("tanker_list.json")[:limit]
    cells = [f["properties"] for f in water_grid(reserve)["features"]
             if f["properties"]["days_to_dry"] is not None and f["properties"]["days_to_dry"] > 0]
    top = sorted(cells, key=lambda p: (p["days_to_dry"], -p["stress_0_1"], p["cell_id"]))[:limit]
    return [{"rank": i + 1, "cell_id": p["cell_id"], "reserve": p["reserve"], "days_to_dry": p["days_to_dry"],
             "stress_0_1": p["stress_0_1"]} for i, p in enumerate(top)]


def status() -> dict:
    """Which files the API is serving (real or mock), for the UI and for debugging."""
    out = {}
    for name in ml_outputs.FILES:
        path, kind = ml_outputs.resolve(name)
        out[name] = {"source": kind, "file": path.name if path else None}
    try:
        out["water_week"] = grid_week()
    except MLDataMissing:
        out["water_week"] = None
    return out


# --- Dry-season stress (ml/CONTRACT.md, "Dry-season stress (M6)") -------------------------------


def stress_grid(reserve: str | None = None) -> dict:
    grid = _load("stress_grid.geojson")
    feats = [f for f in grid["features"] if not reserve or f["properties"]["reserve"] == reserve]
    return {**{k: v for k, v in grid.items() if k != "features"}, "features": feats}


def stress_summary(reserve: str | None = None) -> list[dict]:
    """One row per reserve (per range once range outlines exist): mean index, severe/high counts, main driver."""
    acc: dict[str, list[dict]] = {}
    for f in stress_grid(reserve)["features"]:
        p = f["properties"]
        if p.get("index") is not None:
            acc.setdefault(p["reserve"], []).append(p)
    out = []
    for res, ps in sorted(acc.items()):
        comp_means = {}
        for c in ("ndmi", "rain", "lst", "water"):
            vals = [p["components"][c] for p in ps if (p.get("components") or {}).get(c) is not None]
            if vals:
                comp_means[c] = sum(vals) / len(vals)
        out.append({"reserve": res, "rangeName": None, "cells": len(ps),
                    "index": round(sum(p["index"] for p in ps) / len(ps), 3),
                    "severe": sum(p["level"] == "severe" for p in ps), "high": sum(p["level"] == "high" for p in ps),
                    "topComponent": max(comp_means, key=comp_means.get) if comp_means else None})
    return out
