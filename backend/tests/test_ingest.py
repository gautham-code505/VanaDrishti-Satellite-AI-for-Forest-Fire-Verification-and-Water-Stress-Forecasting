"""Machine ingest and the field-report → verdict link (ml/CONTRACT.md, "Ingest", "Field reports become event verdicts")."""
import json

from backend.app.models import models
from backend.app.services import events as ev_service
from test_auth import as_user, client  # noqa: F401  (client is a fixture)

KEY = "test-ingest-key-123"


def _post(client, body, key=KEY):
    return client.post("/api/ingest", json=body, headers={"X-Ingest-Key": key} if key else {})


def _fire(ext, lat=11.60, lng=76.55, day="2026-02-10", **kw):
    return {"externalId": ext, "type": "fire_hotspot", "observedAt": day, "lat": lat, "lng": lng,
            "confidence": 0.8, "title": "VIIRS hotspot", **kw}


def test_ingest_needs_the_source_key(client, monkeypatch):
    body = {"sourceId": "firms", "runId": "r0", "records": [_fire("A")]}
    assert _post(client, body).status_code == 401  # no secret set → nobody can ingest
    monkeypatch.setenv("VD_INGEST_KEY_FIRMS", KEY)
    assert _post(client, body, key=None).status_code == 401
    assert _post(client, body, key="wrong").status_code == 401
    monkeypatch.setenv("VD_INGEST_KEY_NOPE", KEY)
    assert _post(client, {**body, "sourceId": "nope"}).status_code == 404


def test_ingest_validates_routes_dedupes_and_is_retry_safe(client, monkeypatch):
    monkeypatch.setenv("VD_INGEST_KEY_FIRMS", KEY)
    records = [
        _fire("A"),
        _fire("B", lat=11.604, lng=76.552),  # 0.5 km from A, same day → merged
        _fire("C", lat=13.9, lng=74.2),  # far from every reserve → rejected
        _fire("D", day="2026-02-31"),  # not a real date → rejected
        {"externalId": "E", "type": "fire_hotspot"},  # missing fields → rejected
        _fire("F", extra=1),  # unknown field → rejected
        "not an object",
    ]
    res = _post(client, {"sourceId": "firms", "runId": "firms-1", "version": "firms-connector@1", "records": records})
    run = res.json()
    assert res.status_code == 200, res.text
    assert (run["status"], run["received"], run["created"], run["merged"], run["rejected"]) == ("partial", 7, 1, 1, 5)
    reasons = {e["externalId"]: e["reason"] for e in run["errors"]}
    assert reasons["C"] == "outside all reserves" and "date" in reasons["D"] and "extra" in reasons["F"]
    again = _post(client, {"sourceId": "firms", "runId": "firms-1", "records": [_fire("Z")]}).json()
    assert again["id"] == run["id"] and again["created"] == 1  # same runId → first result, nothing written
    resend = _post(client, {"sourceId": "firms", "runId": "firms-2", "records": [_fire("A"), _fire("B")]}).json()
    assert (resend["status"], resend["skipped"], resend["created"]) == ("ok", 2, 0)
    src = {s["id"]: s for s in client.get("/api/sources", headers=as_user(client, "viewer")).json()}
    assert src["firms"]["version"] == "firms-connector@1" and src["firms"]["lastSuccessAt"]


def test_ingest_routes_points_just_outside_a_reserve(client, monkeypatch):
    monkeypatch.setenv("VD_INGEST_KEY_FIRMS", KEY)
    name, (w, s, e, n), _ = next(r for r in ev_service.reserve_outlines() if r[0] == "Mudumalai")
    lat = (s + n) / 2
    lng = w - 0.02  # ~2 km west of the bounding box
    reserve, km = ev_service.route(lat, lng)
    assert reserve == "Mudumalai" and 0 < km <= 5  # ~3.6 km outside the outline
    run = _post(client, {"sourceId": "firms", "runId": "edge-1", "records": [_fire("EDGE", lat=lat, lng=lng)]}).json()
    assert run["created"] == 1
    ev = client.get("/api/events", headers=as_user(client, "analyst"), params={"limit": 500}).json()["items"]
    edge = next(x for x in ev if x["id"] == ev_service.event_id("firms", "EDGE"))
    assert edge["reserve"] == reserve and 0 < edge["details"]["outsideKm"] <= 5


def test_water_ingest_snaps_to_the_cell_centre(client, monkeypatch, tmp_path):
    monkeypatch.setenv("VD_INGEST_KEY_WATER_DRYUP", KEY)
    grid = json.loads((tmp_path / "mock_water_grid.geojson").read_text())
    cell = grid["features"][0]["properties"]["cell_id"]
    exact = {"externalId": "W1", "type": "water_dryup_risk", "observedAt": "2026-03-02", "lat": 11.583412,
             "lng": 76.661234, "cellId": cell, "confidence": 0.7}
    no_cell = {**exact, "externalId": "W2", "cellId": None}
    run = _post(client, {"sourceId": "water-dryup", "runId": "w-1", "records": [exact, no_cell]}).json()
    assert (run["created"], run["rejected"]) == (1, 1) and "cellId" in run["errors"][0]["reason"]
    centre = ev_service.water_cells()[cell]
    ev = client.get(f"/api/events/{ev_service.event_id('water-dryup', 'W1')}", headers=as_user(client, "analyst")).json()
    assert (ev["lat"], ev["lng"], ev["reserve"]) == centre and ev["lat"] != exact["lat"]


def test_ingest_runs_list_is_for_director_and_analyst(client):
    runs = client.get("/api/ingest-runs", headers=as_user(client, "analyst")).json()
    assert {r["sourceId"] for r in runs} >= {"fire-verifier", "water-dryup"}  # the startup load is a run too
    assert client.get("/api/ingest-runs", headers=as_user(client, "director.mudumalai")).status_code == 200
    for who in ("rfo.masinagudi", "guard.masinagudi", "viewer"):
        assert client.get("/api/ingest-runs", headers=as_user(client, who)).status_code == 403


def test_field_report_becomes_an_event_verdict(client):
    director = as_user(client, "director.mudumalai")
    fire = client.get("/api/events", headers=director, params={"family": "FIRE"}).json()["items"][0]
    alert_id = fire["details"]["alertId"]
    res = client.post("/api/field-reports", headers=director,
                      json={"kind": "FIRE", "alertId": alert_id, "verdict": "NO_FIRE", "note": "Burning stubble"})
    assert res.status_code == 201 and res.json()["eventId"] == fire["id"]
    detail = client.get(f"/api/events/{fire['id']}", headers=director).json()
    assert detail["state"] == "FALSE_ALARM" and detail["verdicts"][0]["verdict"] == "NO_FIRE"
    listed = client.get("/api/field-reports", headers=director).json()
    assert listed[0]["eventId"] == fire["id"]
    # a second check of the same alert still saves the report, but the closed event is not changed
    res2 = client.post("/api/field-reports", headers=director,
                       json={"kind": "FIRE", "alertId": alert_id, "verdict": "FIRE"})
    assert res2.status_code == 201 and res2.json()["eventId"] is None
    assert client.get(f"/api/events/{fire['id']}", headers=director).json()["state"] == "FALSE_ALARM"


def test_live_fire_job_records_are_accepted_and_scoring_later_updates_them(client, monkeypatch):
    """Records exactly as ml/fire_verifier/live.py builds them: first unscored, then scored on the next run."""
    import sys
    from pathlib import Path

    sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "ml"))
    from fire_verifier import live

    monkeypatch.setenv("VD_INGEST_KEY_FIRMS", KEY)
    det = {"id": "VIIRS_NOAA20_NRT_2026-02-10_0745_N_11.600_76.550", "date": "2026-02-10", "time": "0745",
           "lat": 11.6, "lng": 76.55, "source": "VIIRS_NOAA20_NRT", "frp": 8.5, "confidence": "nominal"}
    unscored = live.to_record(det, None, None, None)
    run = _post(client, {"sourceId": "firms", "runId": "live-1", "records": [unscored]}).json()
    assert (run["status"], run["created"]) == ("ok", 1)
    scored = live.to_record(det, {"p_fire": 0.91, "ci_low": 0.88, "ci_high": 0.93, "label": "verified",
                                  "reasons": ["Hot thermal signal", "Forest at the point", "Dry week"]}, "fire-verifier@abc", 3)
    run2 = _post(client, {"sourceId": "firms", "runId": "live-2", "version": "fire-verifier@abc", "records": [scored]}).json()
    assert (run2["status"], run2["updated"], run2["created"]) == ("ok", 1, 0)
    ev = client.get(f"/api/events/{ev_service.event_id('firms', det['id'])}", headers=as_user(client, "analyst")).json()
    assert ev["label"] == "verified" and ev["priority"] == "P1" and ev["title"].startswith("Fire alert, verified")
    assert ev["details"]["scored"] is True and ev["details"]["weatherLagDays"] == 3
    assert ev["details"]["labelCounts"] == {"verified": 1} and ev["confidenceMethod"] == "venn_abers"


def test_empty_batch_is_a_heartbeat(client, monkeypatch):
    monkeypatch.setenv("VD_INGEST_KEY_FIRMS", KEY)
    run = _post(client, {"sourceId": "firms", "runId": "quiet-1", "version": "fire-verifier@abc", "records": []}).json()
    assert (run["status"], run["received"], run["created"]) == ("ok", 0, 0)
    src = {s["id"]: s for s in client.get("/api/sources", headers=as_user(client, "viewer")).json()}
    assert src["firms"]["lastSuccessAt"] and src["firms"]["version"] == "fire-verifier@abc"
