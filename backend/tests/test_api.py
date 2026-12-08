import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from backend.app.main import app
from backend.app.core.database import Base, get_db
from backend.app.models import models
from backend.app.core.auth import get_current_user

import os

# Configure a separate SQLite database file for running API integration tests
SQLALCHEMY_DATABASE_URL = "sqlite:///./test_temp.db"

engine = create_engine(
    SQLALCHEMY_DATABASE_URL, connect_args={"check_same_thread": False}
)
TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

# Recreate tables
Base.metadata.create_all(bind=engine)

def override_get_db():
    db = TestingSessionLocal()
    try:
        yield db
    finally:
        db.close()

# Apply dependency override
app.dependency_overrides[get_db] = override_get_db

client = TestClient(app)


# These tests cover the endpoints themselves; roles and areas are tested in test_auth.py.
_TEST_DIRECTOR = models.User(id="USR-TEST", username="test.director", displayName="Test Director",
                             passwordHash="-", role="FIELD_DIRECTOR", reserve=None, rangeName=None,
                             beatId=None, active=1, createdAt="")


@pytest.fixture(autouse=True)
def _signed_in():
    app.dependency_overrides[get_current_user] = lambda: _TEST_DIRECTOR
    yield
    app.dependency_overrides.pop(get_current_user, None)

@pytest.fixture(autouse=True)
def setup_and_teardown_db():
    """
    Cleans up tables between tests and seeds test items.
    """
    Base.metadata.create_all(bind=engine)
    
    # Seed minimal data for testing routes
    db = TestingSessionLocal()
    try:
        # Seed an incident
        inc = models.Incident(
            id="INC-2026-TEST",
            codeName="TEST-FIRE",
            title="Integration Test Wildfire",
            severity="WARNING",
            status="ACTIVE",
            timestamp="2026-08-03T10:00:00Z",
            lat=37.5,
            lng=-119.5,
            sector="Sector 1A - Pine Valley",
            altitudeMeters=1200,
            tempCelsius=35.0,
            humidityPercent=15.0,
            windSpeedKmh=25.0,
            windDirection="SW",
            droughtIndex=650,
            affectedAreaHectares=15.0,
            dispatchedUnitsCount=0,
            riskScorePercent=50,
            confidenceScore=0.9,
            primaryFactor="Dry winds",
            spreadVector="North-East",
            recommendedAction="Audit lines",
            aiExplanation="Test baseline evaluation"
        )
        db.add(inc)
        
        # Seed a dispatch unit
        unit = models.DispatchUnit(
            id="UNIT-TEST-01",
            name="Test Crew 1",
            type="GROUND_CREW",
            status="STANDBY",
            personnelCount=10,
            etaMinutes=10
        )
        db.add(unit)
        db.commit()
    finally:
        db.close()
        
    yield
    
    # Teardown: drop tables and delete test file
    Base.metadata.drop_all(bind=engine)
    try:
        if os.path.exists("./test_temp.db"):
            os.remove("./test_temp.db")
    except Exception:
        pass


def test_health_endpoint():
    """
    Verifies that the core health check endpoint continues to function.
    """
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_list_incidents():
    """
    Verifies incident retrieval list endpoint.
    """
    response = client.get("/api/incidents")
    assert response.status_code == 200
    data = response.json()
    assert len(data) == 1
    assert data[0]["codeName"] == "TEST-FIRE"
    assert data[0]["aiRisk"]["riskScorePercent"] == 50


def test_get_incident_detail():
    """
    Verifies detailed lookup of a specific incident.
    """
    response = client.get("/api/incidents/INC-2026-TEST")
    assert response.status_code == 200
    assert response.json()["id"] == "INC-2026-TEST"
    
    # 404 Case
    response_404 = client.get("/api/incidents/INC-DOES-NOT-EXIST")
    assert response_404.status_code == 404


def test_create_incident_triggers_eval():
    """
    Verifies that creating an incident automatically triggers Rule Engine & Risk Scoring.
    """
    payload = {
        "codeName": "VALLEY-FLARE",
        "title": "Grass fire near Sector 1A",
        "severity": "MODERATE",
        "affectedAreaHectares": 5.2,
        "location": {
            "lat": 37.6,
            "lng": -119.6,
            "sector": "Sector 1A - Pine Valley",
            "altitudeMeters": 1600
        },
        "weather": {
            "tempCelsius": 39.0,      # High temp risk
            "humidityPercent": 10.0,   # High dry humidity risk
            "windSpeedKmh": 45.0,      # High wind speed risk
            "windDirection": "SW",
            "droughtIndex": 850        # Extreme KBDI risk
        }
    }
    
    response = client.post("/api/incidents", json=payload)
    assert response.status_code == 201
    data = response.json()
    assert data["codeName"] == "VALLEY-FLARE"
    assert data["status"] == "ACTIVE"
    assert data["aiRisk"] is not None
    # Verify Rule Engine risk calculations (39C + 10% hum + 45kmh + 850 KBDI + Pine altitude sector should trigger extreme score)
    assert data["aiRisk"]["riskScorePercent"] == 100 
    assert "North-East" in data["aiRisk"]["spreadVector"]


def test_force_evaluate_incident():
    """
    Verifies that calling the force evaluate endpoint re-evaluates the incident.
    """
    response = client.post("/api/incidents/INC-2026-TEST/evaluate")
    assert response.status_code == 200
    data = response.json()
    assert data["aiRisk"] is not None
    # Re-evaluating Temp=35, Hum=15, Wind=25, KBDI=650, altitude=1200
    # Temp(+18) + Hum(+20) + Wind(+15) + KBDI(+10) = 63 risk score
    assert data["aiRisk"]["riskScorePercent"] == 63


def test_unit_dispatch_workflow():
    """
    Verifies human officer confirmation of dispatch.
    """
    # Verify unit is STANDBY first
    units_res = client.get("/api/units")
    assert units_res.status_code == 200
    assert units_res.json()[0]["status"] == "STANDBY"
    
    dispatch_payload = {
        "unitId": "UNIT-TEST-01",
        "notes": "Deploying hotshots for firebreak support."
    }
    
    response = client.post("/api/incidents/INC-2026-TEST/dispatch", json=dispatch_payload)
    assert response.status_code == 200
    assert response.json()["status"] == "DISPATCHED"
    assert response.json()["dispatchedUnitsCount"] == 1
    
    # Verify unit is DEPLOYED now
    units_res_after = client.get("/api/units")
    assert units_res_after.json()[0]["status"] == "DEPLOYED"
    assert units_res_after.json()[0]["assignedIncidentId"] == "INC-2026-TEST"


def test_incident_resolution_creates_ai_report():
    """
    Verifies that resolving/containing an incident releases units and compiles post-mortem logs.
    """
    # 1. Dispatch a unit first
    client.post("/api/incidents/INC-2026-TEST/dispatch", json={"unitId": "UNIT-TEST-01"})
    
    # 2. Call resolve endpoint
    response = client.post("/api/incidents/INC-2026-TEST/resolve?outcome=CONTAINED")
    assert response.status_code == 200
    data = response.json()
    
    # Verify AI Report details
    assert data["incidentId"] == "INC-2026-TEST"
    assert data["outcome"] == "CONTAINED"
    assert data["personnelEngaged"] == 10
    assert data["averageEtaMinutes"] == 10.0
    assert "executiveSummary" in data
    assert "lessonsLearned" in data
    
    # Verify incident status is CONTAINED in db and unit is released
    inc_res = client.get("/api/incidents/INC-2026-TEST")
    assert inc_res.json()["status"] == "CONTAINED"
    assert inc_res.json()["dispatchedUnitsCount"] == 0
    
    units_res = client.get("/api/units")
    assert units_res.json()[0]["status"] == "STANDBY"
    assert units_res.json()[0]["assignedIncidentId"] is None
    
    # Verify report is listed under general report endpoints
    reports_res = client.get("/api/reports")
    assert len(reports_res.json()) == 1
    assert reports_res.json()[0]["incidentId"] == "INC-2026-TEST"


def test_daily_brief_aggregates_operational_data_and_caches_summary():
    first = client.get("/api/daily-brief")
    assert first.status_code == 200
    data = first.json()
    assert data["greeting"].startswith("Good Morning")
    assert data["fireRiskLevel"] == "ELEVATED"
    assert data["weather"]["sector"] == "Sector 1A - Pine Valley"
    assert data["pendingTasks"]
    assert data["aiRecommendation"]

    second = client.get("/api/daily-brief")
    assert second.status_code == 200
    assert second.json()["summaryCached"] is True
    assert second.json()["aiRecommendation"] == data["aiRecommendation"]


def test_patrol_management_crud_assignment_history_and_recommendation():
    beat = client.post("/api/patrols/beats", json={"name": "Test Beat", "sector": "Sector T", "riskLevel": "HIGH"})
    assert beat.status_code == 201
    beat_id = beat.json()["id"]

    created = client.post("/api/patrols", json={"name": "Test Patrol", "officerName": "Officer Test", "scheduledFor": "2026-08-05T08:00:00Z", "beatId": beat_id})
    assert created.status_code == 201
    patrol_id = created.json()["id"]
    assert created.json()["status"] == "SCHEDULED"

    assignment = client.post("/api/patrols/assignments", json={"patrolId": patrol_id, "beatId": beat_id, "notes": "Daylight check"})
    assert assignment.status_code == 201
    assert assignment.json()["beatId"] == beat_id

    updated = client.patch(f"/api/patrols/{patrol_id}", json={"status": "COMPLETED"})
    assert updated.status_code == 200
    assert updated.json()["status"] == "COMPLETED"

    history = client.get("/api/patrols/history")
    assert history.status_code == 200
    assert any(item["id"] == patrol_id for item in history.json())

    recommendation = client.get("/api/patrols/recommendation")
    assert recommendation.status_code == 200
    assert recommendation.json()["recommendation"]

    deleted = client.delete(f"/api/patrols/{patrol_id}")
    assert deleted.status_code == 204


def _add_incident(inc_id, status="ACTIVE"):
    db = TestingSessionLocal()
    try:
        db.add(models.Incident(
            id=inc_id, codeName=inc_id, title="Second test fire", severity="WARNING", status=status,
            timestamp="2026-08-03T11:00:00Z", lat=37.6, lng=-119.6, sector="Sector 1B",
            altitudeMeters=900, tempCelsius=30.0, humidityPercent=30.0, windSpeedKmh=10.0,
            windDirection="N", droughtIndex=300, affectedAreaHectares=2.0, dispatchedUnitsCount=0,
        ))
        db.commit()
    finally:
        db.close()


def test_dispatch_refuses_unit_deployed_elsewhere():
    _add_incident("INC-2026-TEST2")
    assert client.post("/api/incidents/INC-2026-TEST/dispatch", json={"unitId": "UNIT-TEST-01"}).status_code == 200
    response = client.post("/api/incidents/INC-2026-TEST2/dispatch", json={"unitId": "UNIT-TEST-01"})
    assert response.status_code == 409
    assert client.get("/api/incidents/INC-2026-TEST2").json()["dispatchedUnitsCount"] == 0
    assert client.get("/api/incidents/INC-2026-TEST").json()["dispatchedUnitsCount"] == 1
    # Dispatching the same unit to the same incident again is harmless.
    again = client.post("/api/incidents/INC-2026-TEST/dispatch", json={"unitId": "UNIT-TEST-01"})
    assert again.status_code == 200 and again.json()["dispatchedUnitsCount"] == 1


def test_dispatch_refuses_closed_incident():
    _add_incident("INC-2026-DONE", status="CONTAINED")
    response = client.post("/api/incidents/INC-2026-DONE/dispatch", json={"unitId": "UNIT-TEST-01"})
    assert response.status_code == 409


def test_evaluate_reports_data_completeness_without_alert_match(tmp_path, monkeypatch):
    (tmp_path / "alerts_verified.json").write_text("[]", encoding="utf-8")
    monkeypatch.setenv("VANADRISHTI_ML_OUTPUTS", str(tmp_path))
    risk = client.post("/api/incidents/INC-2026-TEST/evaluate").json()["aiRisk"]
    assert risk["confidenceMethod"] == "data_completeness"
    assert risk["confidenceInterval"] is None and risk["matchedAlertId"] is None


def test_evaluate_uses_conformal_confidence_for_matching_alert(tmp_path, monkeypatch):
    import json as _json
    alert = {"id": "FIRMS_TEST_1", "lat": 37.502, "lng": -119.501, "date": "2026-08-03", "reserve": "Test",
             "source": "VIIRS_SNPP_NRT", "p_fire": 0.91, "ci_low": 0.85, "ci_high": 0.96,
             "label": "verified", "top_reasons": ["a", "b", "c"]}
    other_day = {**alert, "id": "FIRMS_TEST_OLD", "date": "2024-08-03"}
    (tmp_path / "alerts_verified.json").write_text(_json.dumps([other_day, alert]), encoding="utf-8")
    monkeypatch.setenv("VANADRISHTI_ML_OUTPUTS", str(tmp_path))
    risk = client.post("/api/incidents/INC-2026-TEST/evaluate").json()["aiRisk"]
    assert risk["confidenceMethod"] == "conformal"
    assert risk["matchedAlertId"] == "FIRMS_TEST_1"  # date is passed, so the 2024 alert is skipped
    assert risk["confidenceInterval"] == [0.85, 0.96] and risk["confidenceLabel"] == "verified"
    assert risk["confidenceScore"] == 0.91


def test_evaluate_keeps_written_explanation_when_llm_unavailable(monkeypatch):
    from backend.app.api import incidents as api

    real = api.ai_engine.evaluate_incident

    def no_llm(incident):
        out = real(incident)
        out["fullExplainability"]["source"] = "fallback"
        out["aiRisk"]["aiExplanation"] = "generic fallback"
        return out

    monkeypatch.setattr(api.ai_engine, "evaluate_incident", no_llm)
    risk = client.post("/api/incidents/INC-2026-TEST/evaluate").json()["aiRisk"]
    assert risk["aiExplanation"] == "Test baseline evaluation"
    assert risk["recommendedAction"] == "Audit lines"
    assert risk["riskScorePercent"] == 63  # scores still refresh
