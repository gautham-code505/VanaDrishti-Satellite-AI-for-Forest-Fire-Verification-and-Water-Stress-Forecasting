"""The startup seed must describe Western Ghats reserves, not the old California demo."""
import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from ai.src.rule_engine.rule_evaluator import evaluate_rules
from backend.app import main
from backend.app.core.database import Base
from backend.app.models import models

# Generous bounding boxes (lat_min, lat_max, lng_min, lng_max) around each reserve.
RESERVE_BOUNDS = {
    "Mudumalai": (11.45, 11.75, 76.35, 76.80),
    "Sathyamangalam": (11.40, 12.00, 76.80, 77.50),
    "Anamalai": (10.20, 10.60, 76.80, 77.30),
}


@pytest.fixture()
def seeded_session(tmp_path, monkeypatch):
    engine = create_engine(f"sqlite:///{tmp_path / 'seed.db'}", connect_args={"check_same_thread": False})
    Base.metadata.create_all(bind=engine)
    Session = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    monkeypatch.setattr(main, "SessionLocal", Session)
    main.seed_database()
    db = Session()
    yield db
    db.close()
    engine.dispose()


def _reserve_of(incident):
    return next((name for name in RESERVE_BOUNDS if name in incident.sector), None)


def test_seed_incidents_are_inside_western_ghats_reserves(seeded_session):
    incidents = seeded_session.query(models.Incident).all()
    assert len(incidents) == 4
    reserves = set()
    for inc in incidents:
        reserve = _reserve_of(inc)
        assert reserve, f"{inc.id} sector does not name a reserve: {inc.sector}"
        lat_min, lat_max, lng_min, lng_max = RESERVE_BOUNDS[reserve]
        assert lat_min <= inc.lat <= lat_max and lng_min <= inc.lng <= lng_max, inc.id
        # Rounded to ~1 km: no exact locations in seed data.
        assert round(inc.lat, 2) == inc.lat and round(inc.lng, 2) == inc.lng, inc.id
        reserves.add(reserve)
    assert reserves == {"Mudumalai", "Sathyamangalam"}


def test_seed_has_no_california_leftovers(seeded_session):
    for inc in seeded_session.query(models.Incident).all():
        text = " ".join([inc.codeName, inc.title, inc.sector, inc.aiExplanation, inc.recommendedAction])
        for word in ("Sierra", "California", "Pine", "Conifer"):
            assert word.lower() not in text.lower(), f"{inc.id} mentions {word}"


def test_seed_risk_scores_match_rule_engine_baseline(seeded_session):
    for inc in seeded_session.query(models.Incident).all():
        result = evaluate_rules(
            {
                "tempCelsius": inc.tempCelsius,
                "humidityPercent": inc.humidityPercent,
                "windSpeedKmh": inc.windSpeedKmh,
                "windDirection": inc.windDirection,
                "droughtIndex": inc.droughtIndex,
            },
            {"sector": inc.sector, "altitudeMeters": inc.altitudeMeters, "lat": inc.lat, "lng": inc.lng},
        )
        assert inc.riskScorePercent == result["risk_score"], inc.id
        assert inc.spreadVector == result["spread_vector"], inc.id


def test_seed_links_units_and_patrol(seeded_session):
    incident_ids = {i.id for i in seeded_session.query(models.Incident).all()}
    for unit in seeded_session.query(models.DispatchUnit).all():
        assert unit.assignedIncidentId is None or unit.assignedIncidentId in incident_ids
    # Patrol seeding used to fail silently on a missing datetime import.
    assert seeded_session.query(models.Patrol).count() == 1


def test_seed_unit_counts_match_assigned_units(seeded_session):
    units = seeded_session.query(models.DispatchUnit).all()
    for inc in seeded_session.query(models.Incident).all():
        assigned = [u for u in units if u.assignedIncidentId == inc.id]
        assert inc.dispatchedUnitsCount == len(assigned), inc.id
        assert all(u.status == "DEPLOYED" for u in assigned), inc.id
    assert any(u.status == "STANDBY" for u in units)


def test_seed_beats_are_western_ghats(seeded_session):
    for beat in seeded_session.query(models.Beat).all():
        assert any(r in beat.sector for r in RESERVE_BOUNDS), beat.id
    patrol = seeded_session.query(models.Patrol).one()
    assert seeded_session.get(models.Beat, patrol.beatId) is not None


def test_seed_has_incident_matching_a_verified_alert(seeded_session):
    from datetime import date

    from ai.src.evaluation import ml_outputs

    path, kind = ml_outputs.resolve("alerts_verified.json")
    if kind != "real":
        pytest.skip("real alerts_verified.json not present")
    inc = seeded_session.get(models.Incident, "INC-2025-0220")
    hit = ml_outputs.match_alert(inc.lat, inc.lng, date.fromisoformat(inc.timestamp[:10]), ml_outputs.load("alerts_verified.json"))
    assert hit is not None and hit["label"] == "verified" and hit["id"] == "FIRMS_20250220_0084"
