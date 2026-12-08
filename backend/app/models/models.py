from sqlalchemy import Column, String, Integer, Float, ForeignKey, Text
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
