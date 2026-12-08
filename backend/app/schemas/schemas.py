from pydantic import BaseModel, Field
from typing import Optional, List, Dict, Any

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
    confidenceLabel: Optional[str] = None  # verified | rejected | uncertain, conformal only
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
