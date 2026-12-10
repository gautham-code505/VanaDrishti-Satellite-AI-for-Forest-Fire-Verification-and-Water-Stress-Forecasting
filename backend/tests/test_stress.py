"""Dry-season stress: layer, summary, events from severe cells, module manifest (ml/CONTRACT.md, M6)."""
import json
import os
import shutil
from pathlib import Path

from backend.app import main
from backend.app.models import models
from backend.app.services import events as ev_service
from test_auth import MOCKS, as_user, client  # noqa: F401  (client is a fixture)


def _with_stress():
    out = Path(os.environ["VANADRISHTI_ML_OUTPUTS"])
    shutil.copy(MOCKS / "mock_stress_grid.geojson", out / "mock_stress_grid.geojson")
    db = main.SessionLocal()
    try:
        res = ev_service.load_ml_events(db)
        db.commit()
        return res
    finally:
        db.close()


def test_grid_summary_and_area_rules(client):
    assert client.get("/api/stress/grid", headers=as_user(client, "viewer")).status_code == 503  # no file yet
    _with_stress()
    g = client.get("/api/stress/grid", headers=as_user(client, "viewer")).json()
    assert g["period"] == "2026-P05" and g["features"]
    p = g["features"][0]["properties"]
    assert set(p) == {"cell_id", "reserve", "index", "level", "components", "forecast"}
    assert all(f["geometry"]["type"] == "Polygon" for f in g["features"])  # 1 km cells only
    mud = client.get("/api/stress/grid", headers=as_user(client, "director.mudumalai")).json()
    assert {f["properties"]["reserve"] for f in mud["features"]} == {"Mudumalai"}
    s = client.get("/api/stress/summary", headers=as_user(client, "analyst")).json()
    assert s and {"reserve", "rangeName", "cells", "index", "severe", "high", "topComponent"} <= set(s[0])
    assert client.get("/api/stress/grid").status_code == 401


def test_severe_cells_become_capped_events(client):
    res = _with_stress()
    grid = json.loads((MOCKS / "mock_stress_grid.geojson").read_text())
    severe = {}
    for f in grid["features"]:
        if f["properties"]["level"] == "severe":
            severe.setdefault(f["properties"]["reserve"], []).append(f)
    expected = sum(min(len(v), ev_service.STRESS_MAX_PER_RESERVE) for v in severe.values())
    assert res["stress"]["created"] == expected and res["stress"]["rejected"] == 0
    evs = client.get("/api/events", headers=as_user(client, "analyst"),
                     params={"type": "dry_season_stress", "limit": 200}).json()["items"]
    assert len(evs) == expected and all(e["family"] == "WATER" and e["cellId"] for e in evs)
    cells = ev_service.water_cells()
    for e in evs:  # location is the cell centre, never anything finer
        assert (e["lat"], e["lng"]) == cells[e["cellId"]][:2]
    assert "mostly" in evs[0]["priorityReason"] or "stress" in evs[0]["priorityReason"].lower()
    assert _with_stress() == {}  # unchanged file: not loaded again


def test_modules_manifest(client, monkeypatch):
    mods = client.get("/api/modules", headers=as_user(client, "viewer")).json()
    assert [m["id"] for m in mods] == ["fire", "water", "stress", "clearing"]
    stress = mods[2]
    assert stress["eventTypes"] == ["dry_season_stress"] and stress["layers"][0]["source"] == "/api/stress/grid"
    monkeypatch.setenv("VD_MODULES_OFF", "stress")
    assert [m["id"] for m in client.get("/api/modules", headers=as_user(client, "viewer")).json()] == ["fire", "water", "clearing"]
    assert client.get("/api/modules").status_code == 401
