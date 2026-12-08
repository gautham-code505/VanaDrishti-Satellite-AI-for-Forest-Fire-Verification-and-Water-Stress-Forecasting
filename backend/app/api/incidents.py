import json
import logging
from datetime import datetime, timezone
from threading import Lock
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from backend.app.core import auth
from backend.app.core.database import get_db
from backend.app.models import models
from backend.app.schemas import schemas
from ai.src.decision_engine.engine import DecisionIntelligenceEngine

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api")
ai_engine = DecisionIntelligenceEngine()
_daily_summary_cache: dict[tuple, str] = {}  # (day, reserve, range) -> recommendation
_daily_summary_cache_lock = Lock()

# Helpers to serialize/deserialize location, weather, and aiRisk fields from DB models
def map_incident_to_schema(db_inc: models.Incident) -> schemas.IncidentSchema:
    """
    Utility function mapping database Incident model to schemas.IncidentSchema.
    """
    ai_risk = None
    if db_inc.riskScorePercent is not None:
        ai_risk = schemas.AIRiskAnalysisSchema(
            riskScorePercent=db_inc.riskScorePercent,
            confidenceScore=db_inc.confidenceScore or 0.0,
            primaryFactor=db_inc.primaryFactor or "",
            spreadVector=db_inc.spreadVector or "",
            recommendedAction=db_inc.recommendedAction or "",
            aiExplanation=db_inc.aiExplanation or ""
        )
        
    return schemas.IncidentSchema(
        id=db_inc.id,
        codeName=db_inc.codeName,
        title=db_inc.title,
        severity=db_inc.severity,
        status=db_inc.status,
        timestamp=db_inc.timestamp,
        location=schemas.LocationCoordinatesSchema(
            lat=db_inc.lat,
            lng=db_inc.lng,
            sector=db_inc.sector,
            altitudeMeters=db_inc.altitudeMeters
        ),
        weather=schemas.WeatherTelemetrySchema(
            tempCelsius=db_inc.tempCelsius,
            humidityPercent=db_inc.humidityPercent,
            windSpeedKmh=db_inc.windSpeedKmh,
            windDirection=db_inc.windDirection,
            droughtIndex=db_inc.droughtIndex
        ),
        aiRisk=ai_risk,
        dispatchedUnitsCount=db_inc.dispatchedUnitsCount,
        affectedAreaHectares=db_inc.affectedAreaHectares
    )


def _risk_level(score: int) -> str:
    if score >= 80:
        return "CRITICAL"
    if score >= 60:
        return "HIGH"
    if score >= 35:
        return "ELEVATED"
    return "MODERATE"


@router.get("/daily-brief", response_model=schemas.DailyBriefSchema)
def get_daily_brief(db: Session = Depends(get_db), user: models.User = Depends(auth.get_current_user)):
    """Aggregate today's operational picture and cache its AI recommendation by day."""
    now = datetime.now(timezone.utc)
    date_key = now.date().isoformat()
    incidents = auth.visible(user, db.query(models.Incident).all())
    active_incidents = [incident for incident in incidents if incident.status not in {"CONTAINED", "RESOLVED"}]
    units = db.query(models.DispatchUnit).all()

    reference_incident = max(
        active_incidents or incidents,
        key=lambda incident: incident.riskScorePercent or 0,
        default=None,
    )
    if reference_incident:
        weather = {
            "temperatureCelsius": reference_incident.tempCelsius,
            "humidityPercent": reference_incident.humidityPercent,
            "windSpeedKmh": reference_incident.windSpeedKmh,
            "windDirection": reference_incident.windDirection,
            "sector": reference_incident.sector,
        }
    else:
        weather = {"temperatureCelsius": 0.0, "humidityPercent": 0.0, "windSpeedKmh": 0.0, "windDirection": "N/A", "sector": "No active sector"}

    risk_score = max((incident.riskScorePercent or 0 for incident in active_incidents), default=0)
    critical_count = sum(1 for incident in active_incidents if incident.severity == "CRITICAL")
    deployed_units = sum(1 for unit in units if unit.status in {"DEPLOYED", "EN_ROUTE"})
    standby_units = sum(1 for unit in units if unit.status == "STANDBY")
    forest_health_score = max(0, min(100, 100 - round(risk_score * 0.55) - min(len(active_incidents) * 5, 20)))
    wildlife_alert_summary = (
        f"Habitat protection watch active near {weather['sector']}; {critical_count} critical fire zone(s) require wildlife corridor review."
        if active_incidents else "No active wildfire zones are currently affecting monitored wildlife corridors."
    )
    pending_tasks = [
        f"Review {incident.codeName} in {incident.sector}" for incident in active_incidents[:3]
    ] or ["Maintain routine patrol telemetry review."]
    if standby_units:
        pending_tasks.append(f"Confirm readiness of {standby_units} standby patrol unit(s).")

    brief_context = {
        "active_incidents": len(active_incidents),
        "critical_incidents": critical_count,
        "fire_risk_level": _risk_level(risk_score),
        "weather": {**weather, "sector": weather["sector"]},
        "deployed_units": deployed_units,
        "pending_tasks": pending_tasks,
    }
    with _daily_summary_cache_lock:
        cache_key = (date_key, user.reserve, user.rangeName)
        recommendation = _daily_summary_cache.get(cache_key)
        summary_cached = recommendation is not None
        if recommendation is None:
            recommendation = ai_engine.generate_daily_brief_recommendation(brief_context)
            _daily_summary_cache[cache_key] = recommendation

    return schemas.DailyBriefSchema(
        date=date_key,
        greeting="Good Morning, Forest Officer",
        weather=weather,
        fireRiskLevel=_risk_level(risk_score),
        fireRiskScore=risk_score,
        wildlifeAlertSummary=wildlife_alert_summary,
        patrolSummary=f"{deployed_units} unit(s) deployed or en route; {standby_units} unit(s) on standby.",
        pendingTasks=pending_tasks,
        forestHealthScore=forest_health_score,
        aiRecommendation=recommendation,
        summaryCached=summary_cached,
        generatedAt=now.isoformat(),
    )

@router.get("/incidents", response_model=List[schemas.IncidentSchema])
def get_incidents(db: Session = Depends(get_db), user: models.User = Depends(auth.get_current_user)):
    """
    Fetches all incidents from database.
    """
    db_incidents = auth.visible(user, db.query(models.Incident).all())
    return [map_incident_to_schema(inc) for inc in db_incidents]

@router.get("/incidents/{incident_id}", response_model=schemas.IncidentSchema)
def get_incident(incident_id: str, db: Session = Depends(get_db), user: models.User = Depends(auth.get_current_user)):
    """
    Fetches detailed metadata of a specific incident.
    """
    inc = db.query(models.Incident).filter(models.Incident.id == incident_id).first()
    if not inc:
        raise HTTPException(status_code=404, detail="Incident not found")
    auth.require_sector(user, inc.sector)
    return map_incident_to_schema(inc)

@router.post("/incidents", response_model=schemas.IncidentSchema, status_code=201)
def create_incident(payload: schemas.IncidentCreateSchema, db: Session = Depends(get_db),
                    user: models.User = Depends(auth.require_roles(*auth.REPORTERS))):
    """
    Creates a new incident, runs Rule Engine and AI Risk Scoring immediately on context inputs,
    and persists the records.
    """
    auth.require_sector(user, payload.location.sector)
    # Generate unique ID
    timestamp_str = datetime.now(timezone.utc).strftime("%Y%m%d%H%M%S")
    inc_id = f"INC-2026-{timestamp_str[:4]}{timestamp_str[-4:]}"
    
    # 1. Prepare raw incident context dict for evaluation
    incident_dict = {
        "id": inc_id,
        "codeName": payload.codeName,
        "title": payload.title,
        "severity": payload.severity,
        "status": "ACTIVE",
        "affectedAreaHectares": payload.affectedAreaHectares,
        "location": payload.location.model_dump(),
        "weather": payload.weather.model_dump(),
    }
    
    # 2. Run FDIE Pipeline (Context -> Rule Engine -> Confidence -> Gemini)
    try:
        eval_result = ai_engine.evaluate_incident(incident_dict)
        ai_risk = eval_result["aiRisk"]
    except Exception as e:
        logger.error(f"Failed to run intelligence evaluation for new incident: {e}")
        # Default safety fallback if evaluation fails
        ai_risk = {
            "riskScorePercent": 50,
            "confidenceScore": 0.5,
            "primaryFactor": "Failed to calculate primary factor",
            "spreadVector": "Pending analysis",
            "recommendedAction": "Monitor status manually.",
            "aiExplanation": "AI risk calculation error. Please audit telemetry manually."
        }

    # Create DB model
    db_inc = models.Incident(
        id=inc_id,
        codeName=payload.codeName,
        title=payload.title,
        severity=payload.severity,
        status="ACTIVE",
        timestamp=datetime.now(timezone.utc).isoformat() + "Z",
        lat=payload.location.lat,
        lng=payload.location.lng,
        sector=payload.location.sector,
        altitudeMeters=payload.location.altitudeMeters,
        tempCelsius=payload.weather.tempCelsius,
        humidityPercent=payload.weather.humidityPercent,
        windSpeedKmh=payload.weather.windSpeedKmh,
        windDirection=payload.weather.windDirection,
        droughtIndex=payload.weather.droughtIndex,
        affectedAreaHectares=payload.affectedAreaHectares,
        dispatchedUnitsCount=0,
        
        # Populate AI evaluations
        riskScorePercent=ai_risk["riskScorePercent"],
        confidenceScore=ai_risk["confidenceScore"],
        primaryFactor=ai_risk["primaryFactor"],
        spreadVector=ai_risk["spreadVector"],
        recommendedAction=ai_risk["recommendedAction"],
        aiExplanation=ai_risk["aiExplanation"]
    )
    
    db.add(db_inc)
    auth.audit(db, user, "INCIDENT_CREATE", "incident", inc_id, auth.parse_sector(db_inc.sector)[0], db_inc.codeName)
    db.commit()
    db.refresh(db_inc)

    return map_incident_to_schema(db_inc)

@router.post("/incidents/{incident_id}/evaluate", response_model=schemas.IncidentSchema)
def evaluate_incident(incident_id: str, db: Session = Depends(get_db), user: models.User = Depends(auth.require_roles(*auth.OPS))):
    """
    Triggers/re-runs the AI risk scoring and explanation pipeline for an existing incident.
    """
    db_inc = db.query(models.Incident).filter(models.Incident.id == incident_id).first()
    if not db_inc:
        raise HTTPException(status_code=404, detail="Incident not found")
    auth.require_sector(user, db_inc.sector)
        
    incident_dict = {
        "id": db_inc.id,
        "codeName": db_inc.codeName,
        "title": db_inc.title,
        "severity": db_inc.severity,
        "status": db_inc.status,
        "timestamp": db_inc.timestamp,  # lets the confidence engine match alerts by date
        "affectedAreaHectares": db_inc.affectedAreaHectares,
        "location": {
            "lat": db_inc.lat,
            "lng": db_inc.lng,
            "sector": db_inc.sector,
            "altitudeMeters": db_inc.altitudeMeters
        },
        "weather": {
            "tempCelsius": db_inc.tempCelsius,
            "humidityPercent": db_inc.humidityPercent,
            "windSpeedKmh": db_inc.windSpeedKmh,
            "windDirection": db_inc.windDirection,
            "droughtIndex": db_inc.droughtIndex
        }
    }
    
    # Run FDIE pipeline
    try:
        eval_result = ai_engine.evaluate_incident(incident_dict)
        ai_risk = eval_result["aiRisk"]
        
        # Update incident record
        db_inc.riskScorePercent = ai_risk["riskScorePercent"]
        db_inc.confidenceScore = ai_risk["confidenceScore"]
        db_inc.primaryFactor = ai_risk["primaryFactor"]
        db_inc.spreadVector = ai_risk["spreadVector"]
        # Without an LLM the explainer returns generic text: keep the incident's own
        # explanation and action then, and refresh only the scores.
        explained = (eval_result.get("fullExplainability") or {}).get("source") != "fallback"
        if explained or not db_inc.aiExplanation:
            db_inc.recommendedAction = ai_risk["recommendedAction"]
            db_inc.aiExplanation = ai_risk["aiExplanation"]
        auth.audit(db, user, "INCIDENT_EVALUATE", "incident", db_inc.id, auth.parse_sector(db_inc.sector)[0],
                   f"risk {db_inc.riskScorePercent}, confidence {db_inc.confidenceScore}")

        db.commit()
        db.refresh(db_inc)
    except Exception as e:
        logger.error(f"Force evaluation failed: {e}")
        raise HTTPException(status_code=500, detail=f"AI Engine evaluation failed: {str(e)}")

    result = map_incident_to_schema(db_inc)
    details = eval_result.get("confidenceDetails") or {}
    if result.aiRisk is not None:
        result.aiRisk.confidenceMethod = details.get("method")
        result.aiRisk.confidenceInterval = details.get("interval")
        result.aiRisk.confidenceLabel = details.get("label")
        result.aiRisk.matchedAlertId = details.get("alert_id")
    return result

@router.post("/incidents/{incident_id}/dispatch", response_model=schemas.IncidentSchema)
def dispatch_unit(incident_id: str, payload: schemas.DispatchConfirmSchema, db: Session = Depends(get_db),
                  user: models.User = Depends(auth.require_roles(*auth.OPS))):
    """
    Executes unit dispatching. Officer reviews AI recommendation and clicks confirm.
    Sets incident status to DISPATCHED.
    """
    db_inc = db.query(models.Incident).filter(models.Incident.id == incident_id).first()
    if not db_inc:
        raise HTTPException(status_code=404, detail="Incident not found")
    auth.require_sector(user, db_inc.sector)
        
    db_unit = db.query(models.DispatchUnit).filter(models.DispatchUnit.id == payload.unitId).first()
    if not db_unit:
        raise HTTPException(status_code=404, detail="Dispatch unit not found")
    if db_unit.type == "AERIAL_TANKER" and user.role != auth.FIELD_DIRECTOR:
        raise HTTPException(status_code=403, detail="Aerial dispatch needs the Field Director")
        
    previous_id = db_unit.assignedIncidentId
    if db_unit.status in {"DEPLOYED", "EN_ROUTE"} and previous_id and previous_id != incident_id:
        raise HTTPException(
            status_code=409,
            detail=f"{db_unit.id} is already deployed to {previous_id}; resolve that incident first.",
        )
    if db_inc.status in {"CONTAINED", "RESOLVED"}:
        raise HTTPException(status_code=409, detail=f"Incident {incident_id} is already {db_inc.status.lower()}.")

    db_unit.status = "DEPLOYED"
    db_unit.assignedIncidentId = incident_id
    db_inc.status = "DISPATCHED"

    # Recount units on this incident (and on the one the unit left, if any).
    db.flush()
    for inc in {db_inc, db.get(models.Incident, previous_id) if previous_id else None} - {None}:
        inc.dispatchedUnitsCount = db.query(models.DispatchUnit).filter(models.DispatchUnit.assignedIncidentId == inc.id).count()
    auth.audit(db, user, "DISPATCH", "incident", incident_id, auth.parse_sector(db_inc.sector)[0],
               f"{db_unit.id} ({db_unit.type})" + (f"; note: {payload.notes}" if payload.notes else ""))

    db.commit()
    db.refresh(db_inc)
    
    return map_incident_to_schema(db_inc)

@router.post("/incidents/{incident_id}/resolve", response_model=schemas.AIReportSchema)
def resolve_incident(incident_id: str, outcome: Optional[str] = "CONTAINED", db: Session = Depends(get_db),
                     user: models.User = Depends(auth.require_roles(*auth.OPS))):
    """
    Resolves/contains an active incident, releasing dispatched units,
    and triggers the AI Report Generator module to compile the post-mortem logs.
    """
    db_inc = db.query(models.Incident).filter(models.Incident.id == incident_id).first()
    if not db_inc:
        raise HTTPException(status_code=404, detail="Incident not found")
    auth.require_sector(user, db_inc.sector)
    if outcome not in {"CONTAINED", "RESOLVED"}:
        raise HTTPException(status_code=422, detail="outcome must be CONTAINED or RESOLVED")
        
    # Query dispatched units to log details before release
    units = db.query(models.DispatchUnit).filter(models.DispatchUnit.assignedIncidentId == incident_id).all()
    dispatch_list = [
        {
            "id": u.id,
            "name": u.name,
            "type": u.type,
            "personnelCount": u.personnelCount,
            "etaMinutes": u.etaMinutes
        } for u in units
    ]
    
    # Release units
    for u in units:
        u.status = "STANDBY"
        u.assignedIncidentId = None
        
    # Update incident status
    db_inc.status = outcome # e.g. CONTAINED or RESOLVED
    db_inc.dispatchedUnitsCount = 0
    
    # Compile incident data for report
    inc_data = {
        "id": db_inc.id,
        "codeName": db_inc.codeName,
        "title": db_inc.title,
        "severity": db_inc.severity,
        "affectedAreaHectares": db_inc.affectedAreaHectares,
        "weather": {
            "tempCelsius": db_inc.tempCelsius,
            "humidityPercent": db_inc.humidityPercent,
            "windSpeedKmh": db_inc.windSpeedKmh,
            "windDirection": db_inc.windDirection,
            "droughtIndex": db_inc.droughtIndex
        },
        "location": {
            "sector": db_inc.sector,
            "altitudeMeters": db_inc.altitudeMeters,
            "lat": db_inc.lat,
            "lng": db_inc.lng
        },
        "aiRisk": {
            "spreadVector": db_inc.spreadVector
        }
    }
    
    # Generate post-incident AI Report
    try:
        report_res = ai_engine.generate_post_incident_report(
            incident=inc_data,
            dispatch_units=dispatch_list,
            outcome=outcome
        )
    except Exception as e:
        logger.error(f"Error compiling AI post-mortem report: {e}")
        # Standard safety report compilation fallback
        report_res = {
            "incidentId": incident_id,
            "codeName": db_inc.codeName,
            "generatedAt": datetime.now(timezone.utc).isoformat(),
            "affectedAreaHectares": db_inc.affectedAreaHectares,
            "outcome": outcome,
            "personnelEngaged": sum(d["personnelCount"] for d in dispatch_list),
            "averageEtaMinutes": 8.0,
            "executiveSummary": f"Containment established on incident {db_inc.codeName}.",
            "dispatchEffectivenessRating": "MODERATE",
            "tacticalAnalysis": "Manual review triggered.",
            "lessonsLearned": ["Fallback report compiled due to engine communication failure."],
            "reforestationRiskLevel": "MODERATE"
        }

    # Save AIReport model
    db_report = models.AIReport(
        incidentId=report_res["incidentId"],
        codeName=report_res["codeName"],
        generatedAt=report_res["generatedAt"],
        affectedAreaHectares=report_res["affectedAreaHectares"],
        outcome=report_res["outcome"],
        personnelEngaged=report_res["personnelEngaged"],
        averageEtaMinutes=report_res["averageEtaMinutes"],
        executiveSummary=report_res["executiveSummary"],
        dispatchEffectivenessRating=report_res["dispatchEffectivenessRating"],
        tacticalAnalysis=report_res["tacticalAnalysis"],
        lessonsLearned=json.dumps(report_res["lessonsLearned"]),
        reforestationRiskLevel=report_res["reforestationRiskLevel"]
    )
    
    db.add(db_report)
    auth.audit(db, user, "RESOLVE", "incident", incident_id, auth.parse_sector(db_inc.sector)[0], outcome)
    db.commit()
    db.refresh(db_report)
    
    return schemas.AIReportSchema(
        id=db_report.id,
        incidentId=db_report.incidentId,
        codeName=db_report.codeName,
        generatedAt=db_report.generatedAt,
        affectedAreaHectares=db_report.affectedAreaHectares,
        outcome=db_report.outcome,
        personnelEngaged=db_report.personnelEngaged,
        averageEtaMinutes=db_report.averageEtaMinutes,
        executiveSummary=db_report.executiveSummary,
        dispatchEffectivenessRating=db_report.dispatchEffectivenessRating,
        tacticalAnalysis=db_report.tacticalAnalysis,
        lessonsLearned=json.loads(db_report.lessonsLearned),
        reforestationRiskLevel=db_report.reforestationRiskLevel
    )

@router.get("/units", response_model=List[schemas.DispatchUnitSchema])
def get_units(db: Session = Depends(get_db), user: models.User = Depends(auth.get_current_user)):
    """
    Lists all resource units.
    """
    return db.query(models.DispatchUnit).all()

@router.get("/reports", response_model=List[schemas.AIReportSchema])
def get_reports(db: Session = Depends(get_db), user: models.User = Depends(auth.get_current_user)):
    """
    Lists all post-incident summaries.
    """
    sectors = {i.id: i.sector for i in db.query(models.Incident).all()}
    reports = [r for r in db.query(models.AIReport).all() if auth.sees_sector(user, sectors.get(r.incidentId))]
    results = []
    for r in reports:
        try:
            lessons = json.loads(r.lessonsLearned)
        except Exception:
            lessons = []
        results.append(schemas.AIReportSchema(
            id=r.id,
            incidentId=r.incidentId,
            codeName=r.codeName,
            generatedAt=r.generatedAt,
            affectedAreaHectares=r.affectedAreaHectares,
            outcome=r.outcome,
            personnelEngaged=r.personnelEngaged,
            averageEtaMinutes=r.averageEtaMinutes,
            executiveSummary=r.executiveSummary,
            dispatchEffectivenessRating=r.dispatchEffectivenessRating,
            tacticalAnalysis=r.tacticalAnalysis,
            lessonsLearned=lessons,
            reforestationRiskLevel=r.reforestationRiskLevel
        ))
    return results
