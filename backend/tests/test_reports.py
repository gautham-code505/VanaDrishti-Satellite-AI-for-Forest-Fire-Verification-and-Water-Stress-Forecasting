"""Monthly report (ml/CONTRACT.md, "Monthly report (M9)")."""
import csv
import io

from backend.app import main
from backend.app.models import models
from test_auth import as_user, client  # noqa: F401  (client is a fixture)


def _a_fire_month(client):
    evs = client.get("/api/events", headers=as_user(client, "director.mudumalai"),
                     params={"family": "FIRE", "limit": 500}).json()["items"]
    ev = evs[0]
    return ev, ev["observedAt"][:7]


def test_report_counts_match_the_events_and_verdicts(client):
    ev, month = _a_fire_month(client)
    fd = as_user(client, "director.mudumalai")
    assert client.post(f"/api/events/{ev['id']}/verdicts", headers=fd, json={"verdict": "FIRE"}).status_code in (200, 201)
    r = client.get("/api/reports/monthly", headers=fd, params={"reserve": "Mudumalai", "month": month})
    assert r.status_code == 200, r.text
    rep = r.json()
    db = main.SessionLocal()
    try:
        E = models.Event
        expected = db.query(E).filter(E.reserve == "Mudumalai", E.observedAt >= month + "-01",
                                      E.observedAt < month + "-32", E.state != "MERGED").count()
    finally:
        db.close()
    assert rep["reserve"] == "Mudumalai" and rep["month"] == month and rep["generatedBy"].startswith("Field Director")
    assert rep["totals"]["events"] >= 1 and rep["totals"]["verified"] >= 1 and rep["totals"]["verdicts"] >= 1
    assert rep["totals"]["resolved"] >= 1 and rep["totals"]["medianResponseHours"] is not None
    assert sum(t["events"] for t in rep["byType"]) == rep["totals"]["events"]
    assert sum(g["events"] for g in rep["byRange"]) == rep["totals"]["events"]
    assert rep["fire"]["fieldChecked"] >= 1 and rep["fire"]["fieldFire"] >= 1
    assert set(rep) >= {"water", "clearing", "stress", "sources", "modelChanges", "notes"}
    assert rep["totals"]["events"] == expected

    c = client.get("/api/reports/monthly", headers=fd, params={"reserve": "Mudumalai", "month": month, "format": "csv"})
    assert c.status_code == 200 and c.headers["content-type"].startswith("text/csv")
    assert f"vanadrishti_Mudumalai_{month}.csv" in c.headers["content-disposition"]
    rows = list(csv.DictReader(io.StringIO(c.text)))
    assert len(rows) == rep["totals"]["events"]
    row = next(x for x in rows if x["event_id"] == ev["id"])
    assert row["first_verdict"] == "FIRE" and row["verdicts"] == "1" and row["response_hours"] != ""
    assert "director" not in c.text  # no usernames
    for x in rows:
        if x["family"] == "WATER":
            assert x["lat"] == "" and x["lng"] == "" and x["cell_id"]


def test_area_roles_month_and_audit(client):
    _, month = _a_fire_month(client)
    q = {"reserve": "Bandipur", "month": month}
    assert client.get("/api/reports/monthly", headers=as_user(client, "director.mudumalai"), params=q).status_code == 403
    assert client.get("/api/reports/monthly", headers=as_user(client, "analyst"), params=q).status_code == 200
    for user in ("viewer", "guard.masinagudi"):
        assert client.get("/api/reports/monthly", headers=as_user(client, user), params=q).status_code == 403
    assert client.get("/api/reports/monthly", params=q).status_code == 401
    a = as_user(client, "analyst")
    assert client.get("/api/reports/monthly", headers=a, params={"reserve": "Bandipur", "month": "2999-01"}).status_code == 422
    assert client.get("/api/reports/monthly", headers=a, params={"reserve": "Bandipur", "month": "2026-13"}).status_code == 422
    assert client.get("/api/reports/monthly", headers=a, params={"reserve": "Nowhere", "month": month}).status_code == 422
    rfo = client.get("/api/reports/monthly", headers=as_user(client, "rfo.masinagudi"),
                     params={"reserve": "Mudumalai", "month": month}).json()
    assert rfo["rangeName"] == "Masinagudi Range"
    assert all(g["rangeName"] in ("Masinagudi Range", "(no range)") for g in rfo["byRange"])
    db = main.SessionLocal()
    try:
        assert db.query(models.AuditLog).filter(models.AuditLog.action == "REPORT_MONTHLY").count() >= 2
    finally:
        db.close()


def test_empty_month_and_gap_note(client):
    rep = client.get("/api/reports/monthly", headers=as_user(client, "analyst"),
                     params={"reserve": "Nagarhole", "month": "2020-02"}).json()
    assert rep["totals"]["events"] == 0 and rep["totals"]["medianResponseHours"] is None
    assert rep["fire"]["modelAgreement"] is None and rep["byType"] == []


def test_stress_says_which_issue(client):
    import os
    import shutil
    from pathlib import Path

    from test_auth import MOCKS

    shutil.copy(MOCKS / "mock_stress_grid.geojson", Path(os.environ["VANADRISHTI_ML_OUTPUTS"]) / "mock_stress_grid.geojson")
    rep = client.get("/api/reports/monthly", headers=as_user(client, "analyst"),
                     params={"reserve": "Mudumalai", "month": "2025-02"}).json()
    assert rep["stress"]["issueDate"] == "2026-04-01" and rep["stress"]["period"] == "2026-P05"
    assert rep["stress"]["modelVersion"] and rep["stress"]["cells"] > 0


def test_firms_gap_is_reported(client):
    db = main.SessionLocal()
    try:
        for day in [d for d in range(1, 31) if d not in (10, 11, 12)]:
            ts = f"2026-09-{day:02d}T03:15:00+00:00"
            db.add(models.IngestRun(id=f"RUN-T{day}", sourceId="firms", runId=f"t-{day}", status="ok",
                                    startedAt=ts, finishedAt=ts))
        db.commit()
    finally:
        db.close()
    rep = client.get("/api/reports/monthly", headers=as_user(client, "analyst"),
                     params={"reserve": "Mudumalai", "month": "2026-09"}).json()
    firms = next(s for s in rep["sources"] if s["id"] == "firms")
    assert firms["runs"] == 27 and firms["ok"] == 27
    assert any("3 days (2026-09-10 to 2026-09-12)" in n for n in rep["notes"])
