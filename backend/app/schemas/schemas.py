from pydantic import BaseModel, Field
from typing import Optional, List, Dict, Any, Literal

# 1. Coordinate / Location telemetry schemas
class LocationCoordinatesSchema(BaseModel):
    lat: float
    lng: float
    sector: str
    altitudeMeters: int

    model_config = {"from_attributes": True}

# 2. Weather telemetry schemas
class WeatherTelemetrySchema(BaseModel):
    tempCelsius: float
    humidityPercent: float
    windSpeedKmh: float
    windDirection: str
    droughtIndex: int

    model_config = {"from_attributes": True}

# 3. AI Risk analysis schemas
class AIRiskAnalysisSchema(BaseModel):
    riskScorePercent: int
    confidenceScore: float
    primaryFactor: str
    spreadVector: str
    recommendedAction: str
    aiExplanation: str
    # Filled only by POST /api/incidents/{id}/evaluate (not stored in the database).
    confidenceMethod: Optional[str] = None  # "conformal" | "data_completeness"
    confidenceInterval: Optional[List[float]] = None  # [ci_low, ci_high], conformal only
    confidenceLabel: Optional[str] = None  # verified | uncertain | likely_false, conformal only
    matchedAlertId: Optional[str] = None  # verified FIRMS alert id, conformal only

    model_config = {"from_attributes": True}

# 4. Incident details response schema
class IncidentSchema(BaseModel):
    id: str
    codeName: str
    title: str
    severity: str
    status: str
    timestamp: str
    location: LocationCoordinatesSchema
    weather: WeatherTelemetrySchema
    aiRisk: Optional[AIRiskAnalysisSchema] = None
    dispatchedUnitsCount: int
    affectedAreaHectares: float

    model_config = {"from_attributes": True}

# 5. Incident create request schema
class IncidentCreateSchema(BaseModel):
    codeName: str
    title: str
    severity: str = "MODERATE"
    location: LocationCoordinatesSchema
    weather: WeatherTelemetrySchema
    affectedAreaHectares: float

# 6. Dispatch unit response schema
class DispatchUnitSchema(BaseModel):
    id: str
    name: str
    type: str
    status: str
    assignedIncidentId: Optional[str] = None
    personnelCount: int
    etaMinutes: int

    model_config = {"from_attributes": True}

# 7. Dispatch confirmation request schema
class DispatchConfirmSchema(BaseModel):
    unitId: str
    notes: Optional[str] = ""

# 8. Post-incident report response schema
class AIReportSchema(BaseModel):
    id: Optional[int] = None
    incidentId: str
    codeName: str
    generatedAt: str
    affectedAreaHectares: float
    outcome: str
    personnelEngaged: int
    averageEtaMinutes: float
    executiveSummary: str
    dispatchEffectivenessRating: str
    tacticalAnalysis: str
    lessonsLearned: List[str]
    reforestationRiskLevel: str

    model_config = {"from_attributes": True}


class DailyBriefWeatherSchema(BaseModel):
    temperatureCelsius: float
    humidityPercent: float
    windSpeedKmh: float
    windDirection: str
    sector: str


class DailyBriefSchema(BaseModel):
    date: str
    greeting: str
    weather: DailyBriefWeatherSchema
    fireRiskLevel: str
    fireRiskScore: int
    wildlifeAlertSummary: str
    patrolSummary: str
    pendingTasks: List[str]
    forestHealthScore: int
    aiRecommendation: str
    summaryCached: bool
    generatedAt: str


class BeatCreateSchema(BaseModel):
    name: str
    sector: str
    description: str = ""
    riskLevel: str = "MODERATE"


class BeatSchema(BeatCreateSchema):
    id: str
    active: bool
    model_config = {"from_attributes": True}


class BeatUpdateSchema(BaseModel):
    name: Optional[str] = None
    sector: Optional[str] = None
    description: Optional[str] = None
    riskLevel: Optional[str] = None
    active: Optional[bool] = None


class PatrolCreateSchema(BaseModel):
    name: str
    officerName: str
    scheduledFor: str
    beatId: Optional[str] = None
    notes: str = ""


class PatrolUpdateSchema(BaseModel):
    name: Optional[str] = None
    officerName: Optional[str] = None
    scheduledFor: Optional[str] = None
    beatId: Optional[str] = None
    notes: Optional[str] = None
    status: Optional[str] = None


class PatrolSchema(PatrolCreateSchema):
    id: str
    status: str
    createdAt: str
    updatedAt: str
    beat: Optional[BeatSchema] = None
    model_config = {"from_attributes": True}


class PatrolAssignmentCreateSchema(BaseModel):
    patrolId: str
    beatId: str
    notes: str = ""


class PatrolAssignmentSchema(PatrolAssignmentCreateSchema):
    id: int
    assignedAt: str
    model_config = {"from_attributes": True}


class PatrolAssignmentUpdateSchema(BaseModel):
    beatId: Optional[str] = None
    notes: Optional[str] = None


class PatrolRecommendationSchema(BaseModel):
    recommendation: str
    priorityBeatId: Optional[str] = None
    generatedAt: str


# Auth, users, field reports, audit (ml/CONTRACT.md, "Auth, roles and field reports")
Role = Literal["FIELD_DIRECTOR", "RANGE_OFFICER", "FIELD_STAFF", "ANALYST", "VIEWER"]


class UserSchema(BaseModel):
    id: str
    username: str
    displayName: str
    role: str
    reserve: Optional[str] = None
    rangeName: Optional[str] = None
    beatId: Optional[str] = None
    active: bool

    model_config = {"from_attributes": True}


class LoginSchema(BaseModel):
    username: str = Field(min_length=1, max_length=64)
    password: str = Field(min_length=1, max_length=256)


class SelectAccountSchema(BaseModel):
    username: str = Field(min_length=1, max_length=64)


class TokenSchema(BaseModel):
    accessToken: str
    tokenType: str = "bearer"
    expiresAt: str
    user: UserSchema


class UserCreateSchema(BaseModel):
    username: str = Field(min_length=3, max_length=64, pattern=r"^[a-z0-9._-]+$")
    displayName: str = Field(min_length=1, max_length=100)
    password: str = Field(min_length=10, max_length=256)
    role: Literal["RANGE_OFFICER", "FIELD_STAFF", "VIEWER"]
    rangeName: Optional[str] = Field(None, max_length=100)
    beatId: Optional[str] = Field(None, max_length=64)


class UserUpdateSchema(BaseModel):
    active: Optional[bool] = None
    displayName: Optional[str] = Field(None, min_length=1, max_length=100)


class FieldReportCreateSchema(BaseModel):
    kind: Literal["FIRE", "WATER"]
    alertId: Optional[str] = Field(None, max_length=64)
    incidentId: Optional[str] = Field(None, max_length=64)
    cellId: Optional[str] = Field(None, max_length=32)
    verdict: Literal["FIRE", "NO_FIRE", "CANNOT_REACH", "OK", "LOW", "DRY", "CLEARED", "NATURAL"]
    note: str = Field("", max_length=500)


class FieldReportSchema(BaseModel):
    id: str
    kind: str
    alertId: Optional[str] = None
    incidentId: Optional[str] = None
    cellId: Optional[str] = None
    verdict: str
    note: str = ""
    reserve: Optional[str] = None
    username: str
    createdAt: str
    eventId: Optional[str] = None

    model_config = {"from_attributes": True}


class AuditEntrySchema(BaseModel):
    id: int
    at: str
    username: str
    role: str
    action: str
    targetType: Optional[str] = None
    targetId: Optional[str] = None
    reserve: Optional[str] = None
    detail: str = ""

    model_config = {"from_attributes": True}


# --- Forest OS events (ml/CONTRACT.md, "Events") -----------------------------------------------

EventState = Literal["NEW", "ASSIGNED", "VERIFYING", "RESOLVED", "FALSE_ALARM", "MERGED", "EXPIRED"]
Priority = Literal["P1", "P2", "P3", "P4"]


class EventSchema(BaseModel):
    id: str
    type: str
    family: str
    title: str
    state: EventState
    priority: Priority
    priorityScore: float
    priorityReason: str = ""
    observedAt: str
    createdAt: str
    updatedAt: str
    lat: float
    lng: float
    cellId: Optional[str] = None
    reserve: Optional[str] = None
    rangeName: Optional[str] = None
    beatId: Optional[str] = None
    confidence: Optional[float] = None
    confidenceLow: Optional[float] = None
    confidenceHigh: Optional[float] = None
    confidenceMethod: Optional[str] = None
    label: Optional[str] = None
    sourceId: str
    sources: List[str] = []
    modelVersion: Optional[str] = None
    assigneeId: Optional[str] = None
    assigneeName: Optional[str] = None
    mergedCount: int = 0
    details: Dict[str, Any] = {}


class EventPageSchema(BaseModel):
    items: List[EventSchema]
    total: int


class VerdictSchema(BaseModel):
    id: str
    eventId: str
    verdict: str
    note: str = ""
    username: str
    role: str
    at: str
    offlineCreatedAt: Optional[str] = None
    modelVersion: Optional[str] = None
    confidenceAtTime: Optional[float] = None

    model_config = {"from_attributes": True}


class EventHistorySchema(BaseModel):
    at: str
    username: str
    action: str
    detail: str = ""


class EventDetailSchema(EventSchema):
    verdicts: List[VerdictSchema] = []
    history: List[EventHistorySchema] = []
    attachments: List[Dict[str, Any]] = []


class EventUpdateSchema(BaseModel):
    assigneeId: Optional[str] = None
    priority: Optional[Priority] = None
    priorityReason: Optional[str] = Field(None, max_length=200)
    state: Optional[Literal["VERIFYING"]] = None

    model_config = {"extra": "forbid"}


class VerdictCreateSchema(BaseModel):
    verdict: Literal["FIRE", "NO_FIRE", "CANNOT_REACH", "OK", "LOW", "DRY", "CLEARED", "NATURAL"]
    note: str = Field("", max_length=500)
    clientId: Optional[str] = Field(None, max_length=64)
    offlineCreatedAt: Optional[str] = None


class AssigneeSchema(BaseModel):
    id: str
    username: str
    displayName: str
    role: str
    rangeName: Optional[str] = None
    beatId: Optional[str] = None

    model_config = {"from_attributes": True}


class GeoUnitSchema(BaseModel):
    id: str
    kind: Literal["RESERVE", "RANGE", "BEAT"]
    name: str
    parentId: Optional[str] = None
    reserve: str
    bbox: Optional[List[float]] = None
    geometry: Optional[Dict[str, Any]] = None


class SourceSchema(BaseModel):
    id: str
    kind: str
    name: str
    version: Optional[str] = None
    lastSuccessAt: Optional[str] = None
    expectedEveryMinutes: Optional[int] = None
    stale: bool = False
    lagMinutes: Optional[int] = None


# --- Ingest (ml/CONTRACT.md, "Ingest") ---------------------------------------------------------


class IngestRecordSchema(BaseModel):
    externalId: str = Field(..., min_length=1, max_length=128)
    type: Literal["fire_hotspot", "water_dryup_risk", "dry_season_stress", "clearing_alert"]
    observedAt: str = Field(..., pattern=r"^\d{4}-\d{2}-\d{2}$")
    lat: float = Field(..., ge=-90, le=90)
    lng: float = Field(..., ge=-180, le=180)
    title: Optional[str] = Field(None, max_length=200)
    confidence: Optional[float] = Field(None, ge=0, le=1)
    confidenceLow: Optional[float] = Field(None, ge=0, le=1)
    confidenceHigh: Optional[float] = Field(None, ge=0, le=1)
    confidenceMethod: Optional[str] = Field(None, max_length=40)
    label: Optional[Literal["verified", "uncertain", "likely_false"]] = None
    modelVersion: Optional[str] = Field(None, max_length=80)
    cellId: Optional[str] = Field(None, max_length=40)
    details: Dict[str, Any] = {}

    model_config = {"extra": "forbid"}


class IngestRequestSchema(BaseModel):
    sourceId: str = Field(..., max_length=40)
    runId: str = Field(..., min_length=1, max_length=120)
    version: Optional[str] = Field(None, max_length=80)
    records: List[Any] = Field(..., max_length=1000)  # validated one by one, so one bad record is not fatal


class IngestRunSchema(BaseModel):
    id: str
    sourceId: str
    runId: str
    status: Literal["ok", "partial", "failed"]
    startedAt: str
    finishedAt: str
    received: int = 0
    created: int = 0
    merged: int = 0
    updated: int = 0
    skipped: int = 0
    rejected: int = 0
    errors: List[Dict[str, Any]] = []

    model_config = {"from_attributes": True}


# --- Attachments (ml/CONTRACT.md, "Photos and voice notes") ------------------------------------


class AttachmentCreateSchema(BaseModel):
    kind: Literal["PHOTO", "VOICE"]
    mime: str = Field(..., max_length=40)
    dataBase64: str = Field(..., max_length=720_000)  # 512 KB of bytes is ~700 KB of base64
    clientId: Optional[str] = Field(None, max_length=64)
    durationSeconds: Optional[float] = None
    offlineCreatedAt: Optional[str] = Field(None, max_length=40)
    verdictClientId: Optional[str] = Field(None, max_length=64)

    model_config = {"extra": "forbid"}


class AttachmentSchema(BaseModel):
    id: str
    eventId: str
    verdictId: Optional[str] = None
    kind: str
    mime: str
    sizeBytes: int
    durationSeconds: Optional[float] = None
    username: str
    at: str
    offlineCreatedAt: Optional[str] = None
    url: str
