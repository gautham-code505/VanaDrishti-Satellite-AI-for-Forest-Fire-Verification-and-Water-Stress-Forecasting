import logging
from datetime import datetime, timezone

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from backend.app.core.database import Base, engine, SessionLocal
from backend.app.models import models
import os
import secrets

from backend.app.api import auth as auth_api, events, field, incidents, ingest, ml, patrols
from backend.app.api import models as models_api
from backend.app.api import modules as modules_api
from backend.app.api import handcheck as handcheck_api
from backend.app.api import reports as reports_api
from backend.app.services import events as events_service
from backend.app.services import learning as learning_service
from backend.app.core.security import hash_password, verify_password

# Configure logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

# Build database tables
logger.info("Initializing database tables...")
try:
    Base.metadata.create_all(bind=engine)
    logger.info("Database tables built successfully.")
except Exception as e:
    logger.error(f"Error creating database tables: {e}")

from contextlib import asynccontextmanager

# Role accounts for the sign-in screen (ml/CONTRACT.md). Always created. In demo mode they share the demo
# password (1234, or DEMO_PASSWORD); with ROLE_PICKER=0 and no DEMO_PASSWORD it is random, so 1234 stops working.
DEMO_USERS = [
    ("director.mudumalai", "Field Director, Mudumalai", "FIELD_DIRECTOR", "Mudumalai", None, None),
    ("rfo.masinagudi", "RFO, Masinagudi Range", "RANGE_OFFICER", "Mudumalai", "Masinagudi Range", None),
    ("guard.masinagudi", "Forest Guard, Masinagudi Beat", "FIELD_STAFF", "Mudumalai", "Masinagudi Range", "BEAT-MASINAGUDI"),
    ("rfo.bhavanisagar", "RFO, Bhavanisagar Range", "RANGE_OFFICER", "Sathyamangalam", "Bhavanisagar Range", None),
    ("analyst", "Research Analyst", "ANALYST", None, None, None),
    ("analyst2", "Research Analyst (second checker)", "ANALYST", None, None, None),
    ("viewer", "Guest Viewer", "VIEWER", None, None, None),
]


DEFAULT_DEMO_PASSWORD = "1234"


def demo_password() -> str | None:
    """The shared password of the six role accounts, or None when demo mode is off."""
    if os.environ.get("DEMO_PASSWORD"):
        return os.environ["DEMO_PASSWORD"]
    return DEFAULT_DEMO_PASSWORD if os.environ.get("ROLE_PICKER", "1") != "0" else None


def seed_demo_users(db) -> int:
    """Create missing role accounts and keep all six on the current demo password; returns how many were added."""
    password = demo_password()
    users = {u.username: u for u in db.query(models.User).all()}
    now = datetime.now(timezone.utc).isoformat()
    added = 0
    for username, name, role, reserve, range_name, beat_id in DEMO_USERS:
        user = users.get(username)
        if user is None:
            db.add(models.User(
                id=f"USR-{username.upper().replace('.', '-')}", username=username, displayName=name,
                passwordHash=hash_password(password or secrets.token_urlsafe(32)), role=role, reserve=reserve,
                rangeName=range_name, beatId=beat_id, active=1, createdAt=now,
            ))
            added += 1
        elif password is not None and not verify_password(password, user.passwordHash):
            user.passwordHash = hash_password(password)
        elif password is None and verify_password(DEFAULT_DEMO_PASSWORD, user.passwordHash):
            user.passwordHash = hash_password(secrets.token_urlsafe(32))
    db.commit()
    return added


def seed_database():
    """
    Seeds mock incidents and dispatch units if tables are empty,
    guaranteeing seamless initialization and backward-compatibility.
    """
    db = SessionLocal()
    try:
        # 1. Seed Incidents
        incident_count = db.query(models.Incident).count()
        if incident_count == 0:
            logger.info("Database empty. Seeding mock incidents...")
            # Western Ghats dry-season demo incidents (Nilgiri Biosphere Reserve).
            # Coordinates are rounded to 0.01° (~1 km). The water-stress incident is
            # placed at its 1 km cell, never at the water source (see CLAUDE.md).
            # Risk scores equal the rule-engine baseline for the telemetry given.
            mock_incidents = [
                models.Incident(
                    id="INC-2026-0891",
                    codeName="MUD-MASINAGUDI-FIRE",
                    title="Masinagudi Buffer Ground Fire in Lantana Scrub",
                    severity="CRITICAL",
                    status="ACTIVE",
                    timestamp="2026-03-18T08:45:00Z",
                    lat=11.56,
                    lng=76.66,
                    sector="Mudumalai TR - Masinagudi Range - Dry Thorn Scrub & Lantana",
                    altitudeMeters=880,
                    tempCelsius=36.8,
                    humidityPercent=14.0,
                    windSpeedKmh=32.0,
                    windDirection="ENE",
                    droughtIndex=780,
                    affectedAreaHectares=62.0,
                    dispatchedUnitsCount=2,

                    riskScorePercent=68,
                    confidenceScore=0.92,
                    primaryFactor="Coinciding extreme heat, critically low fuel moisture, high winds, drought stress",
                    spreadVector="South-Westward spread potential along local wind corridor (ENE direction)",
                    recommendedAction="Cut a 5 m fire line along the Masinagudi–Moyar road edge and post a watcher crew on the downwind slope.",
                    aiExplanation="VIIRS detected two adjacent hotspots in dense lantana thickets. Late-March pre-monsoon heat, 14% humidity and gusting easterly winds favour fast surface spread toward the elephant corridor on the Sigur plateau."
                ),
                models.Incident(
                    id="INC-2026-0892",
                    codeName="MUD-KARGUDI-SMOULDER",
                    title="Kargudi Range Leaf-Litter Fire in Dry Deciduous Forest",
                    severity="WARNING",
                    status="DISPATCHED",
                    timestamp="2026-03-18T07:20:00Z",
                    lat=11.58,
                    lng=76.55,
                    sector="Mudumalai TR - Kargudi Range - Dry Deciduous Teak with Bamboo Brush",
                    altitudeMeters=960,
                    tempCelsius=33.8,
                    humidityPercent=24.0,
                    windSpeedKmh=18.0,
                    windDirection="NE",
                    droughtIndex=610,
                    affectedAreaHectares=12.0,
                    dispatchedUnitsCount=1,

                    riskScorePercent=53,
                    confidenceScore=0.88,
                    primaryFactor="Coinciding extreme heat, drought stress",
                    spreadVector="South-Westward spread potential",
                    recommendedAction="Dispatch the Kargudi anti-poaching watcher team with leaf blowers and beaters to contain the litter fire.",
                    aiExplanation="A low-intensity surface fire is creeping through dry teak leaf litter and dead bamboo. Moderate winds limit spread, but drying bamboo brush could carry it into the crown if it reaches the stream-side clumps."
                ),
                models.Incident(
                    id="INC-2026-0893",
                    codeName="SATHY-DHIMBAM-WATER",
                    title="Dhimbam Cell Water Stress and Elephant Movement Toward Ghat Road",
                    severity="MODERATE",
                    status="ACTIVE",
                    timestamp="2026-03-18T09:05:00Z",
                    lat=11.60,
                    lng=77.20,
                    sector="Sathyamangalam TR - Sathyamangalam Range - Dry Deciduous / Dhimbam Ghat",
                    altitudeMeters=720,
                    tempCelsius=35.6,
                    humidityPercent=22.0,
                    windSpeedKmh=14.0,
                    windDirection="E",
                    droughtIndex=690,
                    affectedAreaHectares=100.0,
                    dispatchedUnitsCount=1,

                    riskScorePercent=40,
                    confidenceScore=0.81,
                    primaryFactor="Coinciding extreme heat, drought stress",
                    spreadVector="North-Westward spread potential",
                    recommendedAction="Schedule a tanker refill for the cell's artificial waterhole within 7 days and alert ghat-road traffic staff about elephant crossings.",
                    aiExplanation="Sentinel-2 MNDWI shows open water in this 1 km cell down by about 60% since February, with no rain forecast before the pre-monsoon showers. Elephant herds are moving toward the ghat road in search of water, raising conflict risk."
                ),
                # Anchored on a real verified alert (FIRMS_20250220_0084 in
                # ml/outputs/alerts_verified.json), so Evaluate returns the
                # conformal confidence instead of the data-completeness fallback.
                models.Incident(
                    id="INC-2025-0220",
                    codeName="SATHY-BHAVANISAGAR-FIRE",
                    title="Bhavanisagar Range Grass Fire Confirmed by Burn Scar",
                    severity="WARNING",
                    status="ACTIVE",
                    timestamp="2025-02-20T07:30:00Z",
                    lat=11.58,
                    lng=77.05,
                    sector="Sathyamangalam TR - Bhavanisagar Range - Dry Deciduous with Bamboo",
                    altitudeMeters=740,
                    tempCelsius=35.2,
                    humidityPercent=18.0,
                    windSpeedKmh=22.0,
                    windDirection="NE",
                    droughtIndex=720,
                    affectedAreaHectares=18.0,
                    dispatchedUnitsCount=0,

                    riskScorePercent=56,
                    confidenceScore=0.97,
                    primaryFactor="Coinciding extreme heat, critically low fuel moisture, drought stress",
                    spreadVector="South-Westward spread potential",
                    recommendedAction="Send the standby fire watcher crew to cut a trace line on the downslope edge; no unit is assigned yet.",
                    aiExplanation="A VIIRS hotspot here was verified by the fire model (p = 0.97): Sentinel-2 shows burnable grassland before the alert and a fresh burn scar after it. Dry bamboo brush and 18% humidity favour surface spread."
                ),
            ]
            for inc in mock_incidents:
                db.add(inc)
            db.commit()
            logger.info("Successfully seeded mock incidents.")

        # 2. Seed Dispatch Units
        unit_count = db.query(models.DispatchUnit).count()
        if unit_count == 0:
            logger.info("Seeding mock dispatch units...")
            # Each incident's dispatchedUnitsCount equals the units assigned here.
            mock_units = [
                models.DispatchUnit(id="UNIT-TANKER-04", name="Mi-17 Bambi Bucket Sortie (IAF Sulur)", type="AERIAL_TANKER",
                                    status="DEPLOYED", assignedIncidentId="INC-2026-0891", personnelCount=4, etaMinutes=25),
                models.DispatchUnit(id="UNIT-GROUND-M1", name="Masinagudi Fire Watcher Crew", type="GROUND_CREW",
                                    status="DEPLOYED", assignedIncidentId="INC-2026-0891", personnelCount=12, etaMinutes=15),
                models.DispatchUnit(id="UNIT-GROUND-A3", name="Kargudi Anti-Poaching Watchers", type="GROUND_CREW",
                                    status="DEPLOYED", assignedIncidentId="INC-2026-0892", personnelCount=8, etaMinutes=12),
                models.DispatchUnit(id="UNIT-DRONE-PATROL9", name="Sathyamangalam Thermal Drone 9", type="DRONE_PATROL",
                                    status="DEPLOYED", assignedIncidentId="INC-2026-0893", personnelCount=0, etaMinutes=5),
                models.DispatchUnit(id="UNIT-GROUND-T2", name="Topslip Fire Watcher Crew", type="GROUND_CREW",
                                    status="STANDBY", personnelCount=10, etaMinutes=20),
                models.DispatchUnit(id="UNIT-COMMAND-01", name="Theppakadu Range Command Jeep", type="COMMAND_VEHICLE",
                                    status="STANDBY", personnelCount=4, etaMinutes=0),
            ]
            for unit in mock_units:
                db.add(unit)
            db.commit()
            logger.info("Successfully seeded mock dispatch units.")

        # 3. Seed patrol beats and a demo patrol for the operations workspace.
        if db.query(models.Beat).count() == 0:
            beats = [
                models.Beat(id="BEAT-MASINAGUDI", name="Masinagudi Fire Line", sector="Mudumalai TR - Masinagudi Range", description="Fire-line and elephant-corridor patrol along the Moyar road edge.", riskLevel="CRITICAL"),
                models.Beat(id="BEAT-KARGUDI", name="Kargudi-Theppakadu Corridor", sector="Mudumalai TR - Kargudi Range", description="Teak and bamboo litter watch along the Theppakadu road.", riskLevel="HIGH"),
                models.Beat(id="BEAT-DHIMBAM", name="Dhimbam Ghat Water Beat", sector="Sathyamangalam TR - Dhimbam Ghat", description="Waterhole and ghat-road elephant-crossing checks (1 km cells only).", riskLevel="MODERATE"),
                models.Beat(id="BEAT-TOPSLIP", name="Topslip Watchtower Loop", sector="Anamalai TR - Ulandy Range", description="Watchtower and burn-scar inspection route.", riskLevel="HIGH"),
            ]
            db.add_all(beats)
            db.commit()
        if db.query(models.Patrol).count() == 0:
            now = datetime.now(timezone.utc).isoformat()
            db.add(models.Patrol(id="PATROL-ALPHA-01", name="Masinagudi Morning Sweep", officerName="Officer Meera", status="ACTIVE", scheduledFor=now, beatId="BEAT-MASINAGUDI", notes="Check the elephant corridor before the bambi-bucket sortie.", createdAt=now, updatedAt=now))
            db.commit()

        added = seed_demo_users(db)
        if added:
            logger.info(f"Created {added} demo accounts.")

        if learning_service.seed_live_model(db):
            logger.info("Live fire model registered.")
        from backend.app.services import handcheck as handcheck_service
        if handcheck_service.seed_items(db):
            db.commit()
        loaded = events_service.seed_events(db)
        if loaded:
            logger.info(f"Loaded ML outputs as events: {loaded}")

    except Exception as se_err:
        logger.error(f"Failed to seed database: {se_err}")
        db.rollback()
    finally:
        db.close()

@asynccontextmanager
async def lifespan(app: FastAPI):
    # Seed database on startup
    seed_database()
    yield

app = FastAPI(title="VanaDrishti AI API", version="0.1.0", lifespan=lifespan)

# Enable CORS for frontend connection
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_api.router)
app.include_router(field.router)
app.include_router(events.router)
app.include_router(ingest.router)
app.include_router(models_api.router)
app.include_router(modules_api.router)
app.include_router(handcheck_api.router)
app.include_router(reports_api.router)
app.include_router(incidents.router)
app.include_router(patrols.router)
app.include_router(ml.router)  # contract paths: /alerts/verified, /water/stress, /water/tankers
app.include_router(ml.router, prefix="/api")

@app.get("/health")
def health_check() -> dict[str, str]:
    return {"status": "ok"}

