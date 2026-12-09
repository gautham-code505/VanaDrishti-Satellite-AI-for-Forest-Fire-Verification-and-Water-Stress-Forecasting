"""Forest OS inbox: seeding, routing, dedupe, area rules, assignment and verdicts (ml/CONTRACT.md, "Events")."""
import json

import pytest

from backend.app.models import models
from backend.app.services import events as ev_service
from test_auth import as_user, client  # noqa: F401  (client is a fixture)


def _events(client, who, **params):
    res = client.get("/api/events", headers=as_user(client, who), params=params)
    assert res.status_code == 200, res.text
    return res.json()


def _session(client):
    from backend.app.core.database import get_db
    gen = client.app.dependency_overrides[get_db]()
    return next(gen), gen


def test_seed_loads_fire_and_water_events_with_contract_fields(client, tmp_path):
    page = _events(client, "analyst", limit=500)
    alerts = json.loads((tmp_path / "mock_alerts_verified.json").read_text())
    grid = json.loads((tmp_path / "mock_water_grid.geojson").read_text())
    at_risk = [f for f in grid["features"] if (f["properties"]["days_to_dry"] or 0) and 0 < f["properties"]["days_to_dry"] <= 32]
    fire = [e for e in page["items"] if e["family"] == "FIRE"]
    water = [e for e in page["items"] if e["family"] == "WATER"]
    assert 0 < len(fire) <= len(alerts) and len(water) == len(at_risk) and page["total"] == len(fire) + len(water)
    scores = [e["priorityScore"] for e in page["items"]]
    assert scores == sorted(scores, reverse=True)
    f = fire[0]
    assert f["state"] == "NEW" and f["sourceId"] == "fire-verifier" and f["modelVersion"].startswith("fire-verifier@")
    assert f["confidenceLow"] <= f["confidence"] <= f["confidenceHigh"] and len(f["details"]["reasons"]) == 3
    for w in water:  # 1 km cells only
        assert w["cellId"] and w["details"]["cellId"] == w["cellId"]
        assert round(w["lat"], 4) == w["lat"] and round(w["lng"], 4) == w["lng"]
        assert w["observedAt"][4] == "-" and "W" not in w["observedAt"]


def test_seed_is_idempotent(client):
    db, gen = _session(client)
    before = db.query(models.Event).count()
    assert ev_service.seed_events(db) == {}  # files unchanged → skipped
    db.get(models.Source, "fire-verifier").dataKey = None  # force a reload
    runs = db.query(models.IngestRun).count()
    ev_service.seed_events(db)  # same file → same runId → the first run is returned, nothing written
    assert db.query(models.Event).count() == before and db.query(models.IngestRun).count() == runs
    gen.close()


def test_dedupe_routing_and_priority(client):
    db, gen = _session(client)
    rec = dict(type="fire_hotspot", observedAt="2026-02-10", confidence=0.9, label="verified", title="t")
    out = ev_service.upsert_events(db, "firms", [
        {**rec, "externalId": "A", "lat": 11.60, "lng": 76.55},
        {**rec, "externalId": "B", "lat": 11.604, "lng": 76.552},  # ~0.5 km, same day → merged
        {**rec, "externalId": "C", "lat": 11.63, "lng": 76.55},  # ~3 km → separate
        {**rec, "externalId": "A", "lat": 11.60, "lng": 76.55},  # re-sent → skipped
    ])
    assert out == {"created": 2, "merged": 1, "updated": 0, "skipped": 1}
    a = db.get(models.Event, ev_service.event_id("firms", "A"))
    assert a.mergedCount == 1 and a.priority == "P1" and a.reserve == ev_service.reserve_at(11.60, 76.55)
    assert ev_service.reserve_at(13.5, 75.0) is None
    assert ev_service.band(0.69) == "P2" and ev_service.band(0.19) == "P4"
    db.rollback()
    gen.close()


def test_area_rules(client):
    director = _events(client, "director.mudumalai", limit=500)["items"]
    assert director and {e["reserve"] for e in director} == {"Mudumalai"}
    rfo = _events(client, "rfo.bhavanisagar", limit=500)["items"]
    assert {e["reserve"] for e in rfo} <= {"Sathyamangalam"} and all(e["rangeName"] is None for e in rfo)
    assert _events(client, "guard.masinagudi")["total"] == 0  # nothing in their beat yet
    assert client.get("/api/events", headers=as_user(client, "director.mudumalai"),
                      params={"reserve": "Bandipur"}).status_code == 403
    other = next(e for e in _events(client, "analyst", limit=500)["items"] if e["reserve"] != "Mudumalai")
    assert client.get(f"/api/events/{other['id']}", headers=as_user(client, "director.mudumalai")).status_code == 404


def test_assign_verify_resolve_flow(client):
    rfo, guard = as_user(client, "rfo.masinagudi"), as_user(client, "guard.masinagudi")
    fire = _events(client, "rfo.masinagudi", family="FIRE")["items"][0]
    eid = fire["id"]
    assert client.patch(f"/api/events/{eid}", headers=as_user(client, "viewer"), json={"assigneeId": None}).status_code == 403
    res = client.patch(f"/api/events/{eid}", headers=rfo, json={"assigneeId": "USR-GUARD-MASINAGUDI"})
    assert res.status_code == 200 and res.json()["state"] == "ASSIGNED" and res.json()["assigneeName"].startswith("Forest Guard")
    assert [e["id"] for e in _events(client, "guard.masinagudi")["items"]] == [eid]
    assert client.patch(f"/api/events/{eid}", headers=guard, json={"priority": "P1", "priorityReason": "x"}).status_code == 403
    assert client.patch(f"/api/events/{eid}", headers=guard, json={"state": "VERIFYING"}).json()["state"] == "VERIFYING"
    assert client.post(f"/api/events/{eid}/verdicts", headers=guard, json={"verdict": "DRY"}).status_code == 422
    body = {"verdict": "FIRE", "note": "Ground fire, 2 ha", "clientId": "phone-123", "offlineCreatedAt": "2026-02-10T08:00:00+05:30"}
    first = client.post(f"/api/events/{eid}/verdicts", headers=guard, json=body)
    assert first.status_code == 201 and first.json()["confidenceAtTime"] == fire["confidence"]
    again = client.post(f"/api/events/{eid}/verdicts", headers=guard, json=body)  # offline retry
    assert again.status_code == 200 and again.json()["id"] == first.json()["id"]
    assert client.post(f"/api/events/{eid}/verdicts", headers=guard, json={"verdict": "NO_FIRE"}).status_code == 409
    detail = client.get(f"/api/events/{eid}", headers=rfo).json()
    assert detail["state"] == "RESOLVED" and len(detail["verdicts"]) == 1
    assert [h["action"] for h in detail["history"]] == ["EVENT_ASSIGN", "EVENT_STATE", "EVENT_VERDICT"]


def test_assignment_and_override_rules(client):
    rfo = as_user(client, "rfo.masinagudi")
    eid = _events(client, "rfo.masinagudi")["items"][0]["id"]
    bad = client.patch(f"/api/events/{eid}", headers=rfo, json={"assigneeId": "USR-RFO-BHAVANISAGAR"})
    assert bad.status_code == 422
    assert client.patch(f"/api/events/{eid}", headers=rfo, json={"priority": "P1"}).status_code == 422
    ok = client.patch(f"/api/events/{eid}", headers=rfo, json={"priority": "P1", "priorityReason": "Near village"})
    assert ok.json()["priority"] == "P1" and "Near village" in ok.json()["priorityReason"]
    assert client.patch(f"/api/events/{eid}", headers=rfo, json={"state": "RESOLVED"}).status_code == 422


def test_water_verdict_rejects_coordinates(client):
    director = as_user(client, "director.mudumalai")
    water = _events(client, "analyst", family="WATER")["items"]
    if not any(w["reserve"] == "Mudumalai" for w in water):
        pytest.skip("no Mudumalai water event in the mock grid")
    eid = next(w["id"] for w in water if w["reserve"] == "Mudumalai")
    assert client.post(f"/api/events/{eid}/verdicts", headers=director,
                       json={"verdict": "LOW", "note": "pond at 11.5834, 76.6612"}).status_code == 422
    res = client.post(f"/api/events/{eid}/verdicts", headers=director, json={"verdict": "OK"})
    assert res.status_code == 201
    assert client.get(f"/api/events/{eid}", headers=director).json()["state"] == "FALSE_ALARM"


def test_geo_units_and_sources(client):
    viewer = as_user(client, "viewer")
    units = client.get("/api/geo-units", headers=viewer).json()
    reserves = [u for u in units if u["kind"] == "RESERVE"]
    assert len(reserves) == 5 and all(u["geometry"] is None and len(u["bbox"]) == 4 for u in reserves)
    assert any(u["id"] == "BEAT-MASINAGUDI" and u["parentId"] == "RNG-MUDUMALAI-MASINAGUDI-RANGE" for u in units)
    with_geom = client.get("/api/geo-units", headers=viewer, params={"kind": "RESERVE", "geometry": True}).json()
    assert with_geom[0]["geometry"]["type"] in ("Polygon", "MultiPolygon")
    db, gen = _session(client)
    db.get(models.Source, "firms").expectedEveryMinutes = 180
    db.commit()
    gen.close()
    src = {s["id"]: s for s in client.get("/api/sources", headers=viewer).json()}
    assert src["firms"]["stale"] is True and src["fire-verifier"]["stale"] is False
    assert src["fire-verifier"]["lastSuccessAt"] and src["fire-verifier"]["lagMinutes"] >= 0


def test_events_need_sign_in(client):
    assert client.get("/api/events").status_code == 401
    assert client.get("/api/sources").status_code == 401


def test_mock_files_match_the_api_schemas():
    """ml/outputs/mock_event*.json are what the frontend builds against; regenerate with
    python -m backend.app.tools.make_event_mocks"""
    from pathlib import Path

    from backend.app.schemas import schemas

    out = Path(__file__).resolve().parents[2] / "ml" / "outputs"
    page = json.loads((out / "mock_events.json").read_text(encoding="utf-8"))
    schemas.EventPageSchema.model_validate(page)
    schemas.EventDetailSchema.model_validate(json.loads((out / "mock_event_detail.json").read_text(encoding="utf-8")))
    units = [schemas.GeoUnitSchema.model_validate(u) for u in json.loads((out / "mock_geo_units.json").read_text(encoding="utf-8"))]
    [schemas.SourceSchema.model_validate(s) for s in json.loads((out / "mock_sources.json").read_text(encoding="utf-8"))]
    assert sum(u.kind == "RESERVE" for u in units) == 5
    for e in page["items"]:
        if e["family"] == "WATER":
            assert e["cellId"] and round(e["lat"], 4) == e["lat"]


def test_simplified_outline_stays_closed_and_smaller():
    for name, bbox, geom in ev_service.reserve_outlines():
        simple = ev_service.simplify_geometry(geom)
        ring = ev_service._polys(simple)[0][0]
        assert ring[0] == ring[-1] and 4 <= len(ring) <= len(ev_service._polys(geom)[0][0])


def test_assignee_list_matches_what_patch_accepts(client):
    rfo = as_user(client, "rfo.masinagudi")
    eid = _events(client, "rfo.masinagudi")["items"][0]["id"]
    people = client.get(f"/api/events/{eid}/assignees", headers=rfo).json()
    assert {p["username"] for p in people} == {"guard.masinagudi", "rfo.masinagudi"}
    assert "passwordHash" not in people[0]
    for p in people:
        assert client.patch(f"/api/events/{eid}", headers=rfo, json={"assigneeId": p["id"]}).status_code == 200
    director = client.get(f"/api/events/{eid}/assignees", headers=as_user(client, "director.mudumalai")).json()
    assert {p["username"] for p in people} <= {p["username"] for p in director}
    for who in ("guard.masinagudi", "analyst"):
        assert client.get(f"/api/events/{eid}/assignees", headers=as_user(client, who)).status_code == 403


def test_open_state_filter(client):
    rfo = as_user(client, "rfo.masinagudi")
    eid = _events(client, "rfo.masinagudi", family="FIRE")["items"][0]["id"]
    before = _events(client, "rfo.masinagudi", state="open")["total"]
    res = client.post(f"/api/events/{eid}/verdicts", headers=rfo, json={"verdict": "NO_FIRE"})
    assert res.status_code == 201, res.text
    open_now = _events(client, "rfo.masinagudi", state="open")
    assert open_now["total"] == before - 1 and eid not in [e["id"] for e in open_now["items"]]
    assert {e["state"] for e in open_now["items"]} <= {"NEW", "ASSIGNED", "VERIFYING"}
    assert client.get("/api/events", headers=rfo, params={"state": "closed"}).status_code == 422


def test_label_counts_keep_every_merged_alerts_label(client, tmp_path):
    """Season 'verified' totals must match the alert file even when alerts are merged into one event."""
    alerts = json.loads((tmp_path / "mock_alerts_verified.json").read_text())
    season = max(a["date"][:4] for a in alerts)
    want = sum(a["label"] == "verified" for a in alerts if a["date"].startswith(season))
    items = _events(client, "analyst", family="FIRE", limit=500)["items"]
    got = sum(e["details"]["labelCounts"].get("verified", 0) for e in items)
    assert got == want
    assert all(sum(e["details"]["labelCounts"].values()) == 1 + e["mergedCount"] for e in items)
    db, gen = _session(client)
    ev = db.query(models.Event).filter(models.Event.family == "FIRE").first()
    ev.details = {k: v for k, v in ev.details.items() if k != "labelCounts"}  # as loaded before M2
    db.commit()
    assert ev_service.backfill_label_counts(db) == 1
    assert sum(db.get(models.Event, ev.id).details["labelCounts"].values()) == 1 + ev.mergedCount
    db.rollback()
    gen.close()
