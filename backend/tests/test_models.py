"""Learning loop: labels export, model registry, shadow vs live comparison, promotion gate (ml/CONTRACT.md, M5)."""
from datetime import date, timedelta

from backend.app import main
from backend.app.models import models
from backend.app.services import learning
from test_auth import as_user, client  # noqa: F401  (client is a fixture)

KEY = "test-ingest-key-123"
H = {"X-Ingest-Key": KEY}
FEATS = {"frp": 3.0, "bright_ti4": 330.0, "wind_dir": "NE"}


def _ingest(client, n, shadow=None, live_p=0.5, shadow_p=lambda i: 0.5, start=0, run="m"):
    recs = []
    for i in range(start, start + n):
        d = {"features": FEATS}
        if shadow:
            d["shadow"] = {"version": shadow, "pFire": shadow_p(i), "label": "uncertain"}
        recs.append({"externalId": f"M{i}", "type": "fire_hotspot",
                     "observedAt": (date(2026, 1, 1) + timedelta(days=3 * i)).isoformat(),
                     "lat": 11.60, "lng": 76.55, "confidence": live_p, "title": "VIIRS hotspot",
                     "modelVersion": "fire-verifier@live", "details": d})
    res = client.post("/api/ingest", headers=H, json={"sourceId": "firms", "runId": f"{run}-{start}", "records": recs})
    assert res.status_code == 200 and res.json()["created"] == n, res.text
    db = main.SessionLocal()
    try:
        return {i: db.query(models.EventSource).filter(models.EventSource.externalId == f"M{i}").first().eventId
                for i in range(start, start + n)}
    finally:
        db.close()


def _verdict(client, eid, v, who="director.mudumalai"):
    res = client.post(f"/api/events/{eid}/verdicts", headers=as_user(client, who), json={"verdict": v})
    assert res.status_code in (200, 201), res.text


def _register(client, version, delta=0.0):
    return client.post("/api/models", headers=H, json={"version": version, "metrics": {"cvAucDelta": delta},
                                                       "card": "# card"})


def test_live_model_seeded_and_active(client, monkeypatch):
    monkeypatch.setenv("VD_INGEST_KEY_FIRMS", KEY)
    assert client.get("/api/models/active").status_code == 401
    act = client.get("/api/models/active", headers=H).json()
    assert act["live"].startswith("fire-verifier@") and act["shadow"] is None
    body = client.get("/api/models", headers=as_user(client, "viewer")).json()
    assert [m["status"] for m in body["items"]] == ["live"] and body["comparison"] is None


def test_labels_export_rules_and_privacy(client, monkeypatch):
    monkeypatch.setenv("VD_INGEST_KEY_FIRMS", KEY)
    ids = _ingest(client, 4)
    _verdict(client, ids[0], "FIRE")
    _verdict(client, ids[1], "NO_FIRE")
    _verdict(client, ids[2], "CANNOT_REACH")
    _verdict(client, ids[3], "FIRE")
    db = main.SessionLocal()  # a second person's opposite verdict (e.g. a late field report) → conflict
    db.add(models.Verdict(id="VRD-CONFLICT", eventId=ids[3], verdict="NO_FIRE", userId="USR-OTHER", username="other",
                          role="FIELD_STAFF", at="2099-01-01T00:00:00+00:00"))
    db.commit()
    db.close()
    assert client.get("/api/labels/export", headers=as_user(client, "rfo.masinagudi")).status_code == 403
    assert client.get("/api/labels/export").status_code == 401
    body = client.get("/api/labels/export", headers=as_user(client, "analyst")).json()
    mine = {r["eventId"]: r for r in body["items"] if r["eventId"] in ids.values()}
    assert {mine[ids[0]]["label"], mine[ids[1]]["label"]} == {1, 0} and set(mine) == {ids[0], ids[1]}
    row = mine[ids[0]]
    assert row["features"] == FEATS and row["liveP"] == 0.5 and row["externalId"] == "M0"
    assert body["counts"]["dropped"]["conflict"] >= 1 and body["counts"]["dropped"]["cannotReach"] >= 1
    text = str(body)
    assert "director" not in text and "USR-" not in text  # no usernames or user ids
    assert client.get("/api/labels/export", headers=H).status_code == 200  # retrain script


def test_register_retires_previous_shadow(client, monkeypatch):
    monkeypatch.setenv("VD_INGEST_KEY_FIRMS", KEY)
    assert _register(client, "fire-verifier@aaa").status_code == 201
    assert _register(client, "fire-verifier@aaa").status_code == 200  # retry: unchanged
    assert _register(client, "fire-verifier@bbb").status_code == 201
    st = {m["version"]: m["status"] for m in client.get("/api/models", headers=as_user(client, "viewer")).json()["items"]}
    assert st["fire-verifier@aaa"] == "retired" and st["fire-verifier@bbb"] == "shadow"
    assert client.get("/api/models/active", headers=H).json()["shadow"] == "fire-verifier@bbb"
    assert client.post("/api/models", json={"version": "x@1"}).status_code == 401


def test_gate_refuses_with_too_few_labels(client, monkeypatch):
    monkeypatch.setenv("VD_INGEST_KEY_FIRMS", KEY)
    _register(client, "fire-verifier@few")
    ids = _ingest(client, 6, shadow="fire-verifier@few", shadow_p=lambda i: 0.9 if i % 2 else 0.1)
    for i, eid in ids.items():
        _verdict(client, eid, "FIRE" if i % 2 else "NO_FIRE")
    cmp = client.get("/api/models", headers=as_user(client, "viewer")).json()["comparison"]
    assert cmp["n"] == 6 and cmp["brierGain"] > 0 and not cmp["gate"]["passed"]
    assert any("need 30" in r for r in cmp["gate"]["reasons"])
    res = client.post("/api/models/fire-verifier@few/promote", headers=as_user(client, "director.mudumalai"),
                      json={"reason": "Field results look better"})
    assert res.status_code == 409 and res.json()["detail"]["reasons"]


def test_gate_passes_on_clear_gain_and_promotes_with_audit(client, monkeypatch):
    monkeypatch.setenv("VD_INGEST_KEY_FIRMS", KEY)
    old_live = client.get("/api/models/active", headers=H).json()["live"]
    _register(client, "fire-verifier@good")
    ids = _ingest(client, 40, shadow="fire-verifier@good", shadow_p=lambda i: 0.9 if i % 2 else 0.1)
    for i, eid in ids.items():
        _verdict(client, eid, "FIRE" if i % 2 else "NO_FIRE")
    cmp = client.get("/api/models", headers=as_user(client, "viewer")).json()["comparison"]
    assert (cmp["n"], cmp["nFire"], cmp["nNoFire"]) == (40, 20, 20)
    assert cmp["brierGainLow"] > 0 and cmp["agreeShadow"] == 1.0 and cmp["gate"] == {"passed": True, "reasons": []}
    assert cmp["byRange"] and sum(r["n"] for r in cmp["byRange"]) == 40
    url = "/api/models/fire-verifier@good/promote"
    assert client.post(url, headers=as_user(client, "rfo.masinagudi"), json={"reason": "x" * 12}).status_code == 403
    assert client.post(url, headers=as_user(client, "analyst"), json={"reason": "short"}).status_code == 422
    res = client.post(url, headers=as_user(client, "analyst"), json={"reason": "Clear Brier gain on 40 field labels"})
    assert res.status_code == 200 and res.json()["status"] == "live"
    st = {m["version"]: m["status"] for m in client.get("/api/models", headers=as_user(client, "viewer")).json()["items"]}
    assert st[old_live] == "retired" and sum(v == "live" for v in st.values()) == 1
    assert client.post(url, headers=as_user(client, "analyst"), json={"reason": "again please ok"}).status_code == 409
    db = main.SessionLocal()
    try:
        row = db.query(models.AuditLog).filter(models.AuditLog.action == "MODEL_PROMOTE").one()
        assert row.targetId == "fire-verifier@good" and "40 labels" in row.detail
    finally:
        db.close()


def test_gate_blocks_satellite_drop_and_no_gain():
    base = {"n": 40, "nFire": 20, "nNoFire": 20, "minLabels": 30, "minPerClass": 8,
            "brierGain": 0.05, "brierGainLow": 0.01, "cvAucDelta": -0.05}
    assert any("satellite" in r for r in learning.gate(base)["reasons"])
    assert any("interval" in r for r in learning.gate({**base, "brierGainLow": -0.01, "cvAucDelta": 0})["reasons"])
    assert any("not more accurate" in r for r in learning.gate({**base, "brierGain": -0.01, "cvAucDelta": 0})["reasons"])
    assert learning.gate({**base, "cvAucDelta": -0.01})["passed"]
