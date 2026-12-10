"""Clearing alerts and the hand check (ml/CONTRACT.md, "Clearing verifier (M7)")."""
import json
import os
import shutil
from pathlib import Path

from backend.app import main
from backend.app.models import models
from backend.app.services import events as ev_service
from backend.app.services import handcheck
from test_auth import MOCKS, as_user, client  # noqa: F401  (client is a fixture)

JPEG = b"\xff\xd8\xff\xe0" + b"0" * 100 + b"\xff\xd9"


def _load_clearing():
    out = Path(os.environ["VANADRISHTI_ML_OUTPUTS"])
    shutil.copy(MOCKS / "mock_clearing_verified.json", out / "mock_clearing_verified.json")
    db = main.SessionLocal()
    try:
        res = ev_service.load_ml_events(db)
        db.commit()
        return res
    finally:
        db.close()


def _seed_items(n=3):
    folder = Path(os.environ["VANADRISHTI_ML_OUTPUTS"]) / "handcheck_clearing"
    (folder / "chips").mkdir(parents=True, exist_ok=True)
    items = []
    for i in range(n):
        iid = f"HC_DIST_2026-01-0{i + 1}_MUD_000{i}"
        items.append({"id": iid, "family": "CLEARING", "alertId": iid[3:], "reserve": "Mudumalai",
                      "alertDate": f"2026-01-0{i + 1}", "areaHa": 1.5, "lat": 11.58, "lng": 76.55,
                      "beforeDate": "2025-10-01", "afterDate": "2026-12-10", "stratum": "dry_small",
                      "stratumWeight": 0.2})
        for side in ("before", "after"):
            (folder / "chips" / f"{iid}_{side}.jpg").write_bytes(JPEG)
    (folder / "items.json").write_text(json.dumps(items))
    db = main.SessionLocal()
    try:
        added = handcheck.seed_items(db)
        db.commit()
        return added, items
    finally:
        db.close()


def test_clearing_alerts_become_capped_unverified_events(client):
    res = _load_clearing()
    alerts = json.loads((MOCKS / "mock_clearing_verified.json").read_text())
    assert res["clearing-verifier"]["rejected"] == 0 and res["clearing-verifier"]["created"] > 0
    assert res["clearing-verifier"]["created"] <= len(alerts)
    evs = client.get("/api/events", headers=as_user(client, "analyst"),
                     params={"family": "FOREST", "limit": 200}).json()["items"]
    assert evs and all(e["type"] == "clearing_alert" and e["family"] == "FOREST" for e in evs)
    assert all("Unverified satellite alert" in e["priorityReason"] for e in evs)
    assert all(e["priorityScore"] <= 0.6 for e in evs)
    recs = ev_service.clearing_records(alerts * 2, "v")  # duplicates: still capped per reserve
    per = {}
    for r in recs:
        per[r["externalId"][-8:-5]] = per.get(r["externalId"][-8:-5], 0) + 1
    assert max(per.values()) <= ev_service.CLEARING_MAX_PER_RESERVE


def test_forest_verdicts(client):
    _load_clearing()
    hdr = as_user(client, "analyst")
    ev = client.get("/api/events", headers=hdr, params={"family": "FOREST", "reserve": "Mudumalai",
                                                         "limit": 1}).json()["items"][0]
    bad = client.post(f"/api/events/{ev['id']}/verdicts", headers=as_user(client, "director.mudumalai"), json={"verdict": "FIRE"})
    assert bad.status_code in (403, 422)
    ok = client.post(f"/api/events/{ev['id']}/verdicts", headers=as_user(client, "director.mudumalai"),
                     json={"verdict": "NATURAL"})
    assert ok.status_code in (200, 201), ok.text
    assert client.get(f"/api/events/{ev['id']}", headers=hdr).json()["state"] == "FALSE_ALARM"


def test_handcheck_flow_two_checkers_blind(client):
    added, items = _seed_items()
    assert added == 3 and _seed_items()[0] == 0  # add-only
    a, b = as_user(client, "analyst"), as_user(client, "analyst2")
    first = client.get("/api/handcheck/next", headers=a).json()
    assert set(first) == {"id", "family", "alertId", "reserve", "alertDate", "areaHa", "lat", "lng", "beforeDate",
                          "afterDate", "labels"}  # nothing about the model or the proxy label
    chip = client.get(f"/api/handcheck/items/{first['id']}/chips/before", headers=a)
    assert chip.status_code == 200 and chip.headers["content-type"] == "image/jpeg"
    assert client.get(f"/api/handcheck/items/{first['id']}/chips/../../x", headers=a).status_code == 404
    assert client.get(f"/api/handcheck/items/{first['id']}/chips/middle", headers=a).status_code == 404
    url = f"/api/handcheck/items/{first['id']}/labels"
    assert client.post(url, headers=a, json={"label": "CLEARING"}).status_code == 201
    assert client.post(url, headers=a, json={"label": "BURN"}).status_code == 409  # one per user
    assert client.post(url, headers=a, json={"label": "TREES"}).status_code == 422
    # the second checker is offered the half-done item first
    assert client.get("/api/handcheck/next", headers=b).json()["id"] == first["id"]
    assert client.post(url, headers=b, json={"label": "CLEARING", "note": "fresh cut edges"}).status_code == 201
    assert client.post(url, headers=as_user(client, "analyst"), json={"label": "CLEARING"}).status_code == 409
    p = client.get("/api/handcheck/progress", headers=as_user(client, "director.mudumalai")).json()
    assert p == {"items": 3, "labelled1": 1, "labelled2": 1, "mine": 0, "agreement": 1.0}
    exp = client.get("/api/handcheck/export", headers=a).json()
    row = next(r for r in exp if r["alertId"] == first["alertId"])
    assert row["labels"] == [{"label": "CLEARING", "checker": "A"}, {"label": "CLEARING", "checker": "B"}]
    assert "analyst" not in json.dumps(exp)
    for _ in range(2):  # a finishes the other two items, then nothing is left for a
        nxt = client.get("/api/handcheck/next", headers=a).json()
        client.post(f"/api/handcheck/items/{nxt['id']}/labels", headers=a, json={"label": "SEASONAL"})
    assert client.get("/api/handcheck/next", headers=a).status_code == 204
    db = main.SessionLocal()
    try:
        assert db.query(models.AuditLog).filter(models.AuditLog.action == "HANDCHECK_LABEL").count() == 4
    finally:
        db.close()


def test_handcheck_roles(client):
    _seed_items(1)
    for user in ("viewer", "guard.masinagudi", "director.mudumalai"):
        assert client.get("/api/handcheck/next", headers=as_user(client, user)).status_code == 403
    assert client.get("/api/handcheck/progress", headers=as_user(client, "viewer")).status_code == 403
    assert client.get("/api/handcheck/export").status_code == 401
