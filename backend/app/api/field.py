"""Field reports: staff confirm fire alerts on the ground and report 1 km water cells (ml/CONTRACT.md).

These are ground-truth labels: /agreement compares them with the fire verifier's labels.
"""

from __future__ import annotations

import re
from typing import Literal, Optional
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from backend.app.core import auth
from backend.app.core.database import get_db
from backend.app.models import models
from backend.app.schemas import schemas
from backend.app.services import events as events_service, ml_data

router = APIRouter(prefix="/api/field-reports", tags=["field"])

FIRE_VERDICTS = {"FIRE", "NO_FIRE", "CANNOT_REACH"}
WATER_VERDICTS = {"OK", "LOW", "DRY"}
# Water notes must not carry a location: reject decimal-degree-like numbers ("11.583", "76.6612").
_COORDINATE = re.compile(r"\d{1,3}\.\d{3,}")


def _alert(alert_id: str) -> dict | None:
    try:
        return next((a for a in ml_data.alerts() if a["id"] == alert_id), None)
    except ml_data.MLDataMissing:
        return None


def _cell(cell_id: str) -> dict | None:
    try:
        feats = ml_data.water_grid()["features"]
    except ml_data.MLDataMissing:
        return None
    return next((f["properties"] for f in feats if f["properties"]["cell_id"] == cell_id), None)


@router.post("", response_model=schemas.FieldReportSchema, status_code=status.HTTP_201_CREATED)
def create_report(payload: schemas.FieldReportCreateSchema,
                  user: models.User = Depends(auth.require_roles(*auth.REPORTERS)),
                  db: Session = Depends(get_db)):
    if payload.kind == "FIRE":
        if payload.verdict not in FIRE_VERDICTS:
            raise HTTPException(422, f"A fire check verdict is one of {sorted(FIRE_VERDICTS)}")
        if payload.cellId or bool(payload.alertId) == bool(payload.incidentId):
            raise HTTPException(422, "A fire check names exactly one of alertId or incidentId")
        if payload.alertId:
            alert = _alert(payload.alertId)
            if alert is None:
                raise HTTPException(404, "Alert not found")
            reserve = alert["reserve"]
            if not auth.sees_reserve(user, reserve):
                raise HTTPException(403, "Outside your assigned area")
        else:
            incident = db.get(models.Incident, payload.incidentId)
            if incident is None:
                raise HTTPException(404, "Incident not found")
            auth.require_sector(user, incident.sector)
            reserve = auth.parse_sector(incident.sector)[0]
    else:
        if payload.verdict not in WATER_VERDICTS:
            raise HTTPException(422, f"A water check verdict is one of {sorted(WATER_VERDICTS)}")
        if not payload.cellId or payload.alertId or payload.incidentId:
            raise HTTPException(422, "A water check names a 1 km cellId only")
        if _COORDINATE.search(payload.note):
            raise HTTPException(422, "Do not put coordinates in a water note: 1 km cells only")
        cell = _cell(payload.cellId)
        if cell is None:
            raise HTTPException(404, "Water cell not found")
        reserve = cell["reserve"]
        if not auth.sees_reserve(user, reserve):
            raise HTTPException(403, "Outside your assigned area")

    report = models.FieldReport(
        id=f"FR-{uuid4().hex[:10].upper()}", kind=payload.kind, alertId=payload.alertId,
        incidentId=payload.incidentId, cellId=payload.cellId, verdict=payload.verdict,
        note=payload.note.strip(), reserve=reserve, userId=user.id, username=user.username,
        createdAt=auth.utc_now(),
    )
    db.add(report)
    target = payload.alertId or payload.incidentId or payload.cellId
    auth.audit(db, user, "FIELD_REPORT", payload.kind.lower(), target, reserve, payload.verdict)
    # The same check is a verdict on the event it is about (ml/CONTRACT.md, "Field reports become event verdicts").
    event = events_service.event_for_field_report(db, payload.alertId, payload.cellId)
    if event is not None and payload.verdict in events_service.VERDICT_STATE[event.family]:
        events_service.apply_verdict(db, user, event, payload.verdict, payload.note, client_id=f"field-report:{report.id}")
    db.commit()
    db.refresh(report)
    return _with_event(db, [report])[0]


def _with_event(db: Session, reports: list[models.FieldReport]) -> list[dict]:
    """Reports plus the event each one became a verdict on (null when none)."""
    ids = [f"field-report:{r.id}" for r in reports]
    links = {v.clientId: v.eventId for v in db.query(models.Verdict).filter(models.Verdict.clientId.in_(ids)).all()} if ids else {}
    out = []
    for r in reports:
        data = schemas.FieldReportSchema.model_validate(r).model_dump()
        data["eventId"] = links.get(f"field-report:{r.id}")
        out.append(data)
    return out


def _scoped(db: Session, user: models.User, kind: Optional[str], reserve: Optional[str]):
    reserve = auth.ml_reserve(user, reserve)
    query = db.query(models.FieldReport)
    if kind:
        query = query.filter(models.FieldReport.kind == kind)
    if reserve:
        query = query.filter(models.FieldReport.reserve == reserve)
    return query


@router.get("", response_model=list[schemas.FieldReportSchema])
def list_reports(kind: Optional[Literal["FIRE", "WATER"]] = None, reserve: Optional[str] = None,
                 user: models.User = Depends(auth.get_current_user), db: Session = Depends(get_db)):
    return _with_event(db, _scoped(db, user, kind, reserve).order_by(models.FieldReport.createdAt.desc()).all())


@router.get("/agreement")
def agreement(reserve: Optional[str] = None,
              user: models.User = Depends(auth.get_current_user), db: Session = Depends(get_db)) -> dict:
    """Fire verifier label vs staff verdict, over fire checks of alerts."""
    try:
        labels = {a["id"]: a["label"] for a in ml_data.alerts()}
    except ml_data.MLDataMissing:
        labels = {}
    matrix = {label: {"FIRE": 0, "NO_FIRE": 0} for label in ("verified", "uncertain", "likely_false")}
    for r in _scoped(db, user, "FIRE", reserve).filter(models.FieldReport.alertId.isnot(None)).all():
        label = labels.get(r.alertId)
        if label in matrix and r.verdict in ("FIRE", "NO_FIRE"):
            matrix[label][r.verdict] += 1
    agree = matrix["verified"]["FIRE"] + matrix["likely_false"]["NO_FIRE"]
    n = agree + matrix["verified"]["NO_FIRE"] + matrix["likely_false"]["FIRE"]
    return {"n": n, "agree": agree, "agreement": round(agree / n, 3) if n else None, "matrix": matrix}
