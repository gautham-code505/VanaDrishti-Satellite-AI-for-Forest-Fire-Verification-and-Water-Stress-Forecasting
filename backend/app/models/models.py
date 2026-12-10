from sqlalchemy import Column, String, Integer, Float, ForeignKey, Text, JSON, Index, UniqueConstraint, LargeBinary
from sqlalchemy.orm import relationship
from backend.app.core.database import Base

class Incident(Base):
    """
    SQLAlchemy model representing a wildfire emergency incident,
    including meteorological indicators, spatial coordinates, and AI risk details.
    """
    __tablename__ = "incidents"

    id = Column(String, primary_key=True, index=True)
    codeName = Column(String, nullable=False)
    title = Column(String, nullable=False)
    severity = Column(String, nullable=False) # e.g. CRITICAL, WARNING, MODERATE
    status = Column(String, nullable=False) # e.g. ACTIVE, DISPATCHED, CONTAINED, RESOLVED
    timestamp = Column(String, nullable=False)
    
    # Location coordinates
    lat = Column(Float, nullable=False)
    lng = Column(Float, nullable=False)
    sector = Column(String, nullable=False)
    altitudeMeters = Column(Integer, nullable=False)
    
    # Weather telemetry
    tempCelsius = Column(Float, nullable=False)
    humidityPercent = Column(Float, nullable=False)
    windSpeedKmh = Column(Float, nullable=False)
    windDirection = Column(String, nullable=False)
    droughtIndex = Column(Integer, nullable=False)
    
    # Incident operational metrics
    affectedAreaHectares = Column(Float, nullable=False)
    dispatchedUnitsCount = Column(Integer, default=0)
    
    # AI Risk details (Decision Intelligence Output)
    riskScorePercent = Column(Integer, nullable=True)
    confidenceScore = Column(Float, nullable=True)
    primaryFactor = Column(String, nullable=True)
    spreadVector = Column(String, nullable=True)
    recommendedAction = Column(String, nullable=True)
    aiExplanation = Column(Text, nullable=True)

    # Relationships
    dispatched_units = relationship("DispatchUnit", back_populates="assigned_incident")


class DispatchUnit(Base):
    """
    SQLAlchemy model representing tactical response resources
    such as aerial tankers, hotshot crew teams, and patrol drones.
    """
    __tablename__ = "dispatch_units"

    id = Column(String, primary_key=True, index=True)
    name = Column(String, nullable=False)
    type = Column(String, nullable=False) # e.g. GROUND_CREW, AERIAL_TANKER, DRONE_PATROL, COMMAND_VEHICLE
    status = Column(String, nullable=False) # e.g. DEPLOYED, STANDBY, EN_ROUTE
    assignedIncidentId = Column(String, ForeignKey("incidents.id"), nullable=True)
    personnelCount = Column(Integer, default=0)
    etaMinutes = Column(Integer, default=0)

    # Relationships
    assigned_incident = relationship("Incident", back_populates="dispatched_units")


class AIReport(Base):
    """
    SQLAlchemy model representing post-incident logs compiling
    operational performance stats and AI-generated reviews.
    """
    __tablename__ = "ai_reports"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    incidentId = Column(String, nullable=False)
    codeName = Column(String, nullable=False)
    generatedAt = Column(String, nullable=False)
    affectedAreaHectares = Column(Float, nullable=False)
    outcome = Column(String, nullable=False)
    personnelEngaged = Column(Integer, default=0)
    averageEtaMinutes = Column(Float, default=0.0)
    
    # AI post-mortem analytical fields
    executiveSummary = Column(Text, nullable=False)
    dispatchEffectivenessRating = Column(String, nullable=False)
    tacticalAnalysis = Column(Text, nullable=False)
    lessonsLearned = Column(Text, nullable=False) # Stored as JSON serialized list of strings
    reforestationRiskLevel = Column(String, nullable=False)


class Beat(Base):
    __tablename__ = "beats"

    id = Column(String, primary_key=True, index=True)
    name = Column(String, nullable=False)
    sector = Column(String, nullable=False)
    description = Column(Text, default="")
    riskLevel = Column(String, default="MODERATE")
    active = Column(Integer, default=1)

    patrols = relationship("Patrol", back_populates="beat")
    assignments = relationship("PatrolAssignment", back_populates="beat")


class Patrol(Base):
    __tablename__ = "patrols"

    id = Column(String, primary_key=True, index=True)
    name = Column(String, nullable=False)
    officerName = Column(String, nullable=False)
    status = Column(String, nullable=False, default="SCHEDULED")
    scheduledFor = Column(String, nullable=False)
    notes = Column(Text, default="")
    beatId = Column(String, ForeignKey("beats.id"), nullable=True)
    createdAt = Column(String, nullable=False)
    updatedAt = Column(String, nullable=False)

    beat = relationship("Beat", back_populates="patrols")
    assignments = relationship("PatrolAssignment", back_populates="patrol", cascade="all, delete-orphan")


class PatrolAssignment(Base):
    __tablename__ = "patrol_assignments"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    patrolId = Column(String, ForeignKey("patrols.id"), nullable=False)
    beatId = Column(String, ForeignKey("beats.id"), nullable=False)
    assignedAt = Column(String, nullable=False)
    notes = Column(Text, default="")

    patrol = relationship("Patrol", back_populates="assignments")
    beat = relationship("Beat", back_populates="assignments")


class User(Base):
    """An officer account. Role and area (reserve / range / beat) decide what it may see and do."""
    __tablename__ = "users"

    id = Column(String, primary_key=True, index=True)
    username = Column(String, unique=True, nullable=False, index=True)
    displayName = Column(String, nullable=False)
    passwordHash = Column(String, nullable=False)
    role = Column(String, nullable=False)  # FIELD_DIRECTOR | RANGE_OFFICER | FIELD_STAFF | ANALYST | VIEWER
    reserve = Column(String, nullable=True)  # None = all reserves
    rangeName = Column(String, nullable=True)  # None = whole reserve
    beatId = Column(String, nullable=True)
    active = Column(Integer, default=1)
    createdAt = Column(String, nullable=False)


class AuditLog(Base):
    """Who did what, when: dispatches, resolutions, patrol and user changes, logins."""
    __tablename__ = "audit_log"

    id = Column(Integer, primary_key=True, index=True, autoincrement=True)
    at = Column(String, nullable=False)
    userId = Column(String, nullable=True)
    username = Column(String, nullable=False)
    role = Column(String, nullable=False)
    action = Column(String, nullable=False)
    targetType = Column(String, nullable=True)
    targetId = Column(String, nullable=True)
    reserve = Column(String, nullable=True)
    detail = Column(Text, default="")


class FieldReport(Base):
    """Ground truth from field staff: a fire alert checked on the ground, or a 1 km water cell's state."""
    __tablename__ = "field_reports"

    id = Column(String, primary_key=True, index=True)
    kind = Column(String, nullable=False)  # FIRE | WATER
    alertId = Column(String, nullable=True)
    incidentId = Column(String, nullable=True)
    cellId = Column(String, nullable=True)  # 1 km cell id only, never a water-source location
    verdict = Column(String, nullable=False)
    note = Column(Text, default="")
    reserve = Column(String, nullable=True)
    userId = Column(String, nullable=False)
    username = Column(String, nullable=False)
    createdAt = Column(String, nullable=False)


# --- Forest OS core (ml/CONTRACT.md, "Events") -------------------------------------------------


class GeoUnit(Base):
    """Reserve / range / beat. Reserves have an outline; ranges and beats get one when boundaries arrive."""
    __tablename__ = "geo_units"

    id = Column(String, primary_key=True)  # RES-MUDUMALAI, RNG-MUDUMALAI-MASINAGUDI-RANGE, BEAT-MASINAGUDI
    kind = Column(String, nullable=False)  # RESERVE | RANGE | BEAT
    name = Column(String, nullable=False)
    parentId = Column(String, nullable=True)
    reserve = Column(String, nullable=False)
    rangeName = Column(String, nullable=True)
    bbox = Column(JSON, nullable=True)  # [w, s, e, n]
    geometry = Column(JSON, nullable=True)  # GeoJSON geometry, WGS84
    source = Column(String, default="")


class Source(Base):
    """Anything that creates events: a connector, a model, or people."""
    __tablename__ = "sources"

    id = Column(String, primary_key=True)  # firms | fire-verifier | water-dryup | field | manual
    kind = Column(String, nullable=False)  # CONNECTOR | MODEL | PERSON
    name = Column(String, nullable=False)
    version = Column(String, nullable=True)
    lastSuccessAt = Column(String, nullable=True)
    lastError = Column(Text, nullable=True)
    expectedEveryMinutes = Column(Integer, nullable=True)  # None = run by hand
    dataKey = Column(String, nullable=True)  # fingerprint of the last loaded file, to skip reloading it


class Event(Base):
    """One signal in the inbox: an alert, a forecast or a report. Water events are 1 km cells only."""
    __tablename__ = "events"
    __table_args__ = (Index("ix_events_inbox", "reserve", "state", "priorityScore"),)

    id = Column(String, primary_key=True)
    type = Column(String, nullable=False, index=True)
    family = Column(String, nullable=False)
    title = Column(String, nullable=False)
    state = Column(String, nullable=False, default="NEW")
    priority = Column(String, nullable=False)
    priorityScore = Column(Float, nullable=False)
    priorityReason = Column(String, default="")
    observedAt = Column(String, nullable=False)
    createdAt = Column(String, nullable=False)
    updatedAt = Column(String, nullable=False)
    lat = Column(Float, nullable=False)
    lng = Column(Float, nullable=False)
    cellId = Column(String, nullable=True)
    reserve = Column(String, nullable=True, index=True)
    rangeName = Column(String, nullable=True)
    beatId = Column(String, nullable=True)
    confidence = Column(Float, nullable=True)
    confidenceLow = Column(Float, nullable=True)
    confidenceHigh = Column(Float, nullable=True)
    confidenceMethod = Column(String, nullable=True)
    label = Column(String, nullable=True)
    sourceId = Column(String, nullable=False)
    modelVersion = Column(String, nullable=True)
    assigneeId = Column(String, nullable=True)
    parentEventId = Column(String, nullable=True)
    mergedCount = Column(Integer, default=0)
    details = Column(JSON, default=dict)


class EventSource(Base):
    """Each outside record behind an event; (sourceId, externalId) is unique, so re-sending never duplicates."""
    __tablename__ = "event_sources"
    __table_args__ = (UniqueConstraint("sourceId", "externalId", name="uq_event_source_external"),)

    id = Column(Integer, primary_key=True, autoincrement=True)
    eventId = Column(String, nullable=False, index=True)
    sourceId = Column(String, nullable=False)
    externalId = Column(String, nullable=False)
    receivedAt = Column(String, nullable=False)


class Verdict(Base):
    """A person's check of an event on the ground; kept as a training label."""
    __tablename__ = "verdicts"

    id = Column(String, primary_key=True)
    eventId = Column(String, nullable=False, index=True)
    verdict = Column(String, nullable=False)
    note = Column(Text, default="")
    userId = Column(String, nullable=False)
    username = Column(String, nullable=False)
    role = Column(String, nullable=False)
    at = Column(String, nullable=False)
    offlineCreatedAt = Column(String, nullable=True)
    clientId = Column(String, nullable=True, unique=True)
    modelVersion = Column(String, nullable=True)
    confidenceAtTime = Column(Float, nullable=True)


class IngestRun(Base):
    """One call of /api/ingest (or one startup load of an ML file): what came in and what happened to it."""
    __tablename__ = "ingest_runs"

    id = Column(String, primary_key=True)
    sourceId = Column(String, nullable=False, index=True)
    runId = Column(String, nullable=False, unique=True)  # sender's id; a retry with the same runId is not re-applied
    status = Column(String, nullable=False)  # ok | partial | failed
    startedAt = Column(String, nullable=False)
    finishedAt = Column(String, nullable=False)
    received = Column(Integer, default=0)
    created = Column(Integer, default=0)
    merged = Column(Integer, default=0)
    updated = Column(Integer, default=0)
    skipped = Column(Integer, default=0)
    rejected = Column(Integer, default=0)
    errors = Column(JSON, default=list)


class Attachment(Base):
    """A photo (metadata removed, so no GPS) or voice note from the field, attached to an event."""
    __tablename__ = "attachments"

    id = Column(String, primary_key=True)
    eventId = Column(String, nullable=False, index=True)
    verdictId = Column(String, nullable=True)
    kind = Column(String, nullable=False)  # PHOTO | VOICE
    mime = Column(String, nullable=False)
    sizeBytes = Column(Integer, nullable=False)
    durationSeconds = Column(Float, nullable=True)
    data = Column(LargeBinary, nullable=False)
    sha256 = Column(String, nullable=False)
    userId = Column(String, nullable=False)
    username = Column(String, nullable=False)
    at = Column(String, nullable=False)
    offlineCreatedAt = Column(String, nullable=True)
    clientId = Column(String, nullable=True, unique=True)


class ModelVersion(Base):
    """A packaged model: one live and at most one shadow per family (ml/CONTRACT.md, "Learning loop")."""
    __tablename__ = "model_versions"

    version = Column(String, primary_key=True)
    family = Column(String, nullable=False, index=True)
    status = Column(String, nullable=False)  # live | shadow | retired
    createdAt = Column(String, nullable=False)
    promotedAt = Column(String, nullable=True)
    promotedBy = Column(String, nullable=True)
    promoteReason = Column(Text, nullable=True)
    metrics = Column(JSON, default=dict)
    card = Column(Text, default="")


class HandCheckItem(Base):
    """One alert to be labelled by people from before/after image chips (ml/CONTRACT.md, "Hand check")."""
    __tablename__ = "handcheck_items"

    id = Column(String, primary_key=True)
    family = Column(String, nullable=False, index=True)
    alertId = Column(String, nullable=False)
    reserve = Column(String, nullable=False)
    alertDate = Column(String, nullable=False)
    areaHa = Column(Float, nullable=False)
    lat = Column(Float, nullable=False)
    lng = Column(Float, nullable=False)
    beforeDate = Column(String, nullable=False)
    afterDate = Column(String, nullable=False)
    stratum = Column(String, nullable=False)
    stratumWeight = Column(Float, nullable=False)
    position = Column(Integer, nullable=False)  # order checkers see items in


class HandCheckLabel(Base):
    """One checker's label on one item; one per user per item."""
    __tablename__ = "handcheck_labels"
    __table_args__ = (UniqueConstraint("itemId", "userId", name="uq_handcheck_item_user"),)

    id = Column(String, primary_key=True)
    itemId = Column(String, ForeignKey("handcheck_items.id"), nullable=False, index=True)
    userId = Column(String, ForeignKey("users.id"), nullable=False)
    label = Column(String, nullable=False)
    note = Column(Text, default="")
    at = Column(String, nullable=False)
