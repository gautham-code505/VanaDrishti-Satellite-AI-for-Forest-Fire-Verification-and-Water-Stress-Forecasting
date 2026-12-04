"""Patrol Management API: beats, patrol CRUD, assignments, and recommendation."""

from datetime import datetime, timezone
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from ai.src.decision_engine.engine import DecisionIntelligenceEngine
from backend.app.core.database import get_db
from backend.app.models import models
from backend.app.schemas import schemas

router = APIRouter(prefix="/api/patrols", tags=["patrols"])
ai_engine = DecisionIntelligenceEngine()
VALID_STATUSES = {"SCHEDULED", "ACTIVE", "COMPLETED", "CANCELLED"}


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def patrol_schema(patrol: models.Patrol) -> schemas.PatrolSchema:
    beat = None
    if patrol.beat:
        beat = schemas.BeatSchema(
            id=patrol.beat.id, name=patrol.beat.name, sector=patrol.beat.sector,
            description=patrol.beat.description or "", riskLevel=patrol.beat.riskLevel,
            active=bool(patrol.beat.active),
        )
    return schemas.PatrolSchema(
        id=patrol.id, name=patrol.name, officerName=patrol.officerName,
        status=patrol.status, scheduledFor=patrol.scheduledFor, beatId=patrol.beatId,
        notes=patrol.notes or "", createdAt=patrol.createdAt, updatedAt=patrol.updatedAt, beat=beat,
    )


@router.get("/beats", response_model=list[schemas.BeatSchema])
def list_beats(db: Session = Depends(get_db)):
    return [schemas.BeatSchema(id=b.id, name=b.name, sector=b.sector, description=b.description or "", riskLevel=b.riskLevel, active=bool(b.active)) for b in db.query(models.Beat).all()]


@router.post("/beats", response_model=schemas.BeatSchema, status_code=status.HTTP_201_CREATED)
def create_beat(payload: schemas.BeatCreateSchema, db: Session = Depends(get_db)):
    beat = models.Beat(id=f"BEAT-{uuid4().hex[:8].upper()}", **payload.model_dump())
    db.add(beat)
    db.commit()
    db.refresh(beat)
    return schemas.BeatSchema(id=beat.id, name=beat.name, sector=beat.sector, description=beat.description or "", riskLevel=beat.riskLevel, active=bool(beat.active))


@router.patch("/beats/{beat_id}", response_model=schemas.BeatSchema)
def update_beat(beat_id: str, payload: schemas.BeatUpdateSchema, db: Session = Depends(get_db)):
    beat = db.get(models.Beat, beat_id)
    if not beat:
        raise HTTPException(404, "Beat not found")
    for key, value in payload.model_dump(exclude_unset=True).items():
        setattr(beat, key, int(value) if key == "active" else value)
    db.commit()
    db.refresh(beat)
    return schemas.BeatSchema(id=beat.id, name=beat.name, sector=beat.sector, description=beat.description or "", riskLevel=beat.riskLevel, active=bool(beat.active))


@router.delete("/beats/{beat_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_beat(beat_id: str, db: Session = Depends(get_db)):
    beat = db.get(models.Beat, beat_id)
    if not beat:
        raise HTTPException(404, "Beat not found")
    if beat.patrols or beat.assignments:
        raise HTTPException(409, "Beat has patrol assignments and cannot be deleted")
    db.delete(beat)
    db.commit()


@router.get("", response_model=list[schemas.PatrolSchema])
def list_patrols(db: Session = Depends(get_db)):
    return [patrol_schema(patrol) for patrol in db.query(models.Patrol).order_by(models.Patrol.scheduledFor.desc()).all()]


@router.post("", response_model=schemas.PatrolSchema, status_code=status.HTTP_201_CREATED)
def create_patrol(payload: schemas.PatrolCreateSchema, db: Session = Depends(get_db)):
    if payload.beatId and not db.get(models.Beat, payload.beatId):
        raise HTTPException(404, "Beat not found")
    now = utc_now()
    patrol = models.Patrol(id=f"PATROL-{uuid4().hex[:8].upper()}", status="SCHEDULED", createdAt=now, updatedAt=now, **payload.model_dump())
    db.add(patrol)
    db.commit()
    db.refresh(patrol)
    return patrol_schema(patrol)


@router.patch("/{patrol_id}", response_model=schemas.PatrolSchema)
def update_patrol(patrol_id: str, payload: schemas.PatrolUpdateSchema, db: Session = Depends(get_db)):
    patrol = db.get(models.Patrol, patrol_id)
    if not patrol:
        raise HTTPException(404, "Patrol not found")
    changes = payload.model_dump(exclude_unset=True)
    if "status" in changes and changes["status"] not in VALID_STATUSES:
        raise HTTPException(422, "Invalid patrol status")
    if "beatId" in changes and changes["beatId"] and not db.get(models.Beat, changes["beatId"]):
        raise HTTPException(404, "Beat not found")
    for key, value in changes.items():
        setattr(patrol, key, value)
    patrol.updatedAt = utc_now()
    db.commit()
    db.refresh(patrol)
    return patrol_schema(patrol)


@router.delete("/{patrol_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_patrol(patrol_id: str, db: Session = Depends(get_db)):
    patrol = db.get(models.Patrol, patrol_id)
    if not patrol:
        raise HTTPException(404, "Patrol not found")
    db.delete(patrol)
    db.commit()


@router.get("/history", response_model=list[schemas.PatrolSchema])
def patrol_history(db: Session = Depends(get_db)):
    return [patrol_schema(patrol) for patrol in db.query(models.Patrol).filter(models.Patrol.status == "COMPLETED").order_by(models.Patrol.updatedAt.desc()).all()]


@router.get("/assignments", response_model=list[schemas.PatrolAssignmentSchema])
def list_assignments(db: Session = Depends(get_db)):
    return db.query(models.PatrolAssignment).all()


@router.post("/assignments", response_model=schemas.PatrolAssignmentSchema, status_code=status.HTTP_201_CREATED)
def assign_beat(payload: schemas.PatrolAssignmentCreateSchema, db: Session = Depends(get_db)):
    patrol = db.get(models.Patrol, payload.patrolId)
    if not patrol or not db.get(models.Beat, payload.beatId):
        raise HTTPException(404, "Patrol or beat not found")
    assignment = models.PatrolAssignment(patrolId=payload.patrolId, beatId=payload.beatId, notes=payload.notes, assignedAt=utc_now())
    patrol.beatId = payload.beatId
    patrol.updatedAt = utc_now()
    db.add(assignment)
    db.commit()
    db.refresh(assignment)
    return assignment


@router.patch("/assignments/{assignment_id}", response_model=schemas.PatrolAssignmentSchema)
def update_assignment(assignment_id: int, payload: schemas.PatrolAssignmentUpdateSchema, db: Session = Depends(get_db)):
    assignment = db.get(models.PatrolAssignment, assignment_id)
    if not assignment:
        raise HTTPException(404, "Assignment not found")
    changes = payload.model_dump(exclude_unset=True)
    if changes.get("beatId") and not db.get(models.Beat, changes["beatId"]):
        raise HTTPException(404, "Beat not found")
    for key, value in changes.items():
        setattr(assignment, key, value)
    if assignment.patrol and changes.get("beatId"):
        assignment.patrol.beatId = changes["beatId"]
        assignment.patrol.updatedAt = utc_now()
    db.commit()
    db.refresh(assignment)
    return assignment


@router.delete("/assignments/{assignment_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_assignment(assignment_id: int, db: Session = Depends(get_db)):
    assignment = db.get(models.PatrolAssignment, assignment_id)
    if not assignment:
        raise HTTPException(404, "Assignment not found")
    db.delete(assignment)
    db.commit()


@router.get("/recommendation", response_model=schemas.PatrolRecommendationSchema)
def patrol_recommendation(db: Session = Depends(get_db)):
    beats = db.query(models.Beat).filter(models.Beat.active == 1).all()
    incidents = db.query(models.Incident).filter(models.Incident.status.notin_(["CONTAINED", "RESOLVED"])).all()
    priority = max(beats, key=lambda beat: {"CRITICAL": 4, "HIGH": 3, "ELEVATED": 2}.get(beat.riskLevel, 1), default=None)
    context = {"priority_beat": priority.name if priority else "No active beat", "active_incidents": len(incidents), "risk_levels": [beat.riskLevel for beat in beats]}
    recommendation = ai_engine.generate_daily_brief_recommendation({"weather": {"sector": priority.sector if priority else "all sectors"}, **context})
    return schemas.PatrolRecommendationSchema(recommendation=recommendation, priorityBeatId=priority.id if priority else None, generatedAt=utc_now())
