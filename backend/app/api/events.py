"""Forest OS inbox: events, verdicts, geo units and source health (ml/CONTRACT.md, "Events")."""

from __future__ import annotations

import base64
import binascii
import hashlib
import re
from datetime import datetime, timezone
from typing import Literal, Optional, Union
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import or_
from sqlalchemy.orm import Session

from backend.app.core import auth
from backend.app.core.database import get_db
from backend.app.models import models
from backend.app.schemas import schemas
from backend.app.services import attachments
from backend.app.services.events import CLOSED, VERDICT_STATE, apply_verdict, utc_now

router = APIRouter(prefix="/api", tags=["events"])

OPEN_STATES = ("NEW", "ASSIGNED", "VERIFYING")
_COORDINATE = re.compile(r"\d{1,3}\.\d{3,}")  # same rule as field reports: no locations in water notes


# --- Area rules -------------------------------------------------------------------------------


def _area_filter(q, user: models.User):
    """SQL filter for the events a user may see (contract table "Who sees which events")."""
    E = models.Event
    if user.reserve is None:
        return q
    q = q.filter(E.reserve == user.reserve)
    if user.role == auth.RANGE_OFFICER:
        q = q.filter(or_(E.rangeName == user.rangeName, E.rangeName.is_(None)))
    elif user.role == auth.FIELD_STAFF:
        q = q.filter(or_(E.beatId == user.beatId, E.assigneeId == user.id))
    return q


def sees_event(user: models.User, ev: models.Event) -> bool:
    if user.reserve is None:
        return True
    if ev.reserve != user.reserve:
        return False
    if user.role == auth.RANGE_OFFICER:
        return ev.rangeName in (None, user.rangeName)
    if user.role == auth.FIELD_STAFF:
        return ev.beatId == user.beatId or ev.assigneeId == user.id
    return True


def _get_visible(db: Session, user: models.User, event_id: str) -> models.Event:
    ev = db.get(models.Event, event_id)
    if ev is None or not sees_event(user, ev):
        raise HTTPException(status_code=404, detail="No such event in your area")
    return ev


def _open(ev: models.Event) -> None:
    if ev.state in CLOSED:
        raise HTTPException(status_code=409, detail=f"Event is {ev.state}")


def _can_take(actor: models.User, ev: models.Event, who: models.User) -> bool:
    """Whether `actor` may assign `ev` to `who`: active field staff or an RFO in the event's area."""
    return (bool(who.active) and who.role in (auth.FIELD_STAFF, auth.RANGE_OFFICER)
            and who.reserve == ev.reserve and (ev.rangeName is None or who.rangeName == ev.rangeName)
            and (actor.role != auth.RANGE_OFFICER or who.rangeName == actor.rangeName))


# --- Serialisation ----------------------------------------------------------------------------


def _out(ev: models.Event, sources: list[str], names: dict[str, str]) -> dict:
    data = {c.name: getattr(ev, c.name) for c in models.Event.__table__.columns}
    data.pop("parentEventId", None)
    data["details"] = ev.details or {}
    data["mergedCount"] = ev.mergedCount or 0
    data["sources"] = sources or [ev.sourceId]
    data["assigneeName"] = names.get(ev.assigneeId) if ev.assigneeId else None
    return data


def _serialise(db: Session, events: list[models.Event]) -> list[dict]:
    ids = [e.id for e in events]
    by_event: dict[str, list[str]] = {}
    if ids:
        for row in db.query(models.EventSource.eventId, models.EventSource.sourceId).filter(
                models.EventSource.eventId.in_(ids)).all():
            lst = by_event.setdefault(row.eventId, [])
            if row.sourceId not in lst:
                lst.append(row.sourceId)
    assignees = {e.assigneeId for e in events if e.assigneeId}
    names = {u.id: u.displayName for u in db.query(models.User).filter(models.User.id.in_(assignees)).all()} if assignees else {}
    return [_out(e, by_event.get(e.id, []), names) for e in events]


# --- Events -----------------------------------------------------------------------------------


@router.get("/events", response_model=schemas.EventPageSchema)
def list_events(
    type: Optional[str] = None,
    family: Optional[str] = None,
    state: Optional[Union[schemas.EventState, Literal["open"]]] = None,
    priority: Optional[schemas.Priority] = None,
    reserve: Optional[str] = None,
    since: Optional[str] = Query(None, pattern=r"^\d{4}-\d{2}-\d{2}$"),
    bbox: Optional[str] = Query(None, description="w,s,e,n"),
    limit: int = Query(50, ge=1, le=500),
    offset: int = Query(0, ge=0),
    user: models.User = Depends(auth.get_current_user),
    db: Session = Depends(get_db),
):
    E = models.Event
    q = _area_filter(db.query(E), user)
    if reserve:
        if user.reserve not in (None, reserve):
            raise HTTPException(status_code=403, detail="Outside your assigned area")
        q = q.filter(E.reserve == reserve)
    if state == "open":
        q = q.filter(E.state.in_(OPEN_STATES))
    elif state:
        q = q.filter(E.state == state)
    else:
        q = q.filter(E.state != "MERGED")
    if type:
        q = q.filter(E.type == type)
    if family:
        q = q.filter(E.family == family)
    if priority:
        q = q.filter(E.priority == priority)
    if since:
        q = q.filter(E.observedAt >= since)
    if bbox:
        try:
            w, s, e, n = (float(v) for v in bbox.split(","))
        except ValueError:
            raise HTTPException(status_code=422, detail="bbox must be w,s,e,n")
        q = q.filter(E.lng.between(w, e), E.lat.between(s, n))
    total = q.count()
    rows = q.order_by(E.priorityScore.desc(), E.observedAt.desc(), E.id).offset(offset).limit(limit).all()
    return {"items": _serialise(db, rows), "total": total}


@router.get("/events/{event_id}", response_model=schemas.EventDetailSchema)
def get_event(event_id: str, user: models.User = Depends(auth.get_current_user), db: Session = Depends(get_db)):
    ev = _get_visible(db, user, event_id)
    data = _serialise(db, [ev])[0]
    data["verdicts"] = db.query(models.Verdict).filter(models.Verdict.eventId == ev.id).order_by(models.Verdict.at).all()
    data["attachments"] = [_attachment_out(a) for a in db.query(models.Attachment).filter(
        models.Attachment.eventId == ev.id).order_by(models.Attachment.at).all()]
    data["history"] = [
        {"at": a.at, "username": a.username, "action": a.action, "detail": a.detail or ""}
        for a in db.query(models.AuditLog).filter(models.AuditLog.targetType == "event",
                                                  models.AuditLog.targetId == ev.id).order_by(models.AuditLog.at).all()
    ]
    return data


@router.get("/events/{event_id}/assignees", response_model=list[schemas.AssigneeSchema])
def assignees(event_id: str, user: models.User = Depends(auth.require_roles(*auth.OPS)),
              db: Session = Depends(get_db)):
    ev = _get_visible(db, user, event_id)
    people = db.query(models.User).filter(models.User.reserve == ev.reserve).order_by(models.User.role, models.User.displayName).all()
    return [p for p in people if _can_take(user, ev, p)]


@router.patch("/events/{event_id}", response_model=schemas.EventSchema)
def update_event(event_id: str, payload: schemas.EventUpdateSchema,
                 user: models.User = Depends(auth.require_roles(*auth.REPORTERS)), db: Session = Depends(get_db)):
    ev = _get_visible(db, user, event_id)
    _open(ev)
    fields = payload.model_fields_set
    if not fields:
        raise HTTPException(status_code=422, detail="Nothing to change")
    if fields & {"assigneeId", "priority", "priorityReason"} and user.role == auth.FIELD_STAFF:
        raise HTTPException(status_code=403, detail="Field staff can only mark an event as VERIFYING")
    now = utc_now()

    if "assigneeId" in fields:
        if payload.assigneeId is None:
            ev.assigneeId, ev.state = None, "NEW"
            auth.audit(db, user, "EVENT_ASSIGN", "event", ev.id, ev.reserve, "unassigned")
        else:
            who = db.get(models.User, payload.assigneeId)
            if who is None or not _can_take(user, ev, who):
                raise HTTPException(status_code=422, detail="Assignee must be active field staff or an RFO in this area")
            ev.assigneeId, ev.state = who.id, "ASSIGNED"
            auth.audit(db, user, "EVENT_ASSIGN", "event", ev.id, ev.reserve, f"to {who.username}")

    if "priority" in fields or "priorityReason" in fields:
        reason = (payload.priorityReason or "").strip()
        if payload.priority is None or not reason:
            raise HTTPException(status_code=422, detail="A priority override needs both priority and priorityReason")
        ev.priority, ev.priorityReason = payload.priority, f"Set by {user.displayName}: {reason}"
        auth.audit(db, user, "EVENT_PRIORITY", "event", ev.id, ev.reserve, f"{payload.priority}: {reason}")

    if "state" in fields and payload.state == "VERIFYING":
        ev.state = "VERIFYING"
        auth.audit(db, user, "EVENT_STATE", "event", ev.id, ev.reserve, "VERIFYING")

    ev.updatedAt = now
    db.commit()
    db.refresh(ev)
    return _serialise(db, [ev])[0]


@router.post("/events/{event_id}/verdicts", response_model=schemas.VerdictSchema, status_code=status.HTTP_201_CREATED)
def add_verdict(event_id: str, payload: schemas.VerdictCreateSchema, response: Response,
                user: models.User = Depends(auth.require_roles(*auth.REPORTERS)), db: Session = Depends(get_db)):
    if payload.clientId:
        prior = db.query(models.Verdict).filter(models.Verdict.clientId == payload.clientId).first()
        if prior is not None:
            if prior.eventId != event_id or prior.userId != user.id:
                raise HTTPException(status_code=409, detail="clientId already used")
            response.status_code = status.HTTP_200_OK
            return prior
    ev = _get_visible(db, user, event_id)
    _open(ev)
    allowed = VERDICT_STATE.get(ev.family, {})
    if payload.verdict not in allowed:
        raise HTTPException(status_code=422, detail=f"Verdict for a {ev.family} event must be one of {sorted(allowed)}")
    if ev.family == "WATER" and _COORDINATE.search(payload.note):
        raise HTTPException(status_code=422, detail="Notes on water must not contain coordinates (1 km cells only)")
    verdict = apply_verdict(db, user, ev, payload.verdict, payload.note, payload.clientId, payload.offlineCreatedAt)
    db.commit()
    db.refresh(verdict)
    return verdict


# --- Attachments ------------------------------------------------------------------------------


def _attachment_out(a: models.Attachment) -> dict:
    return {"id": a.id, "eventId": a.eventId, "verdictId": a.verdictId, "kind": a.kind, "mime": a.mime,
            "sizeBytes": a.sizeBytes, "durationSeconds": a.durationSeconds, "username": a.username, "at": a.at,
            "offlineCreatedAt": a.offlineCreatedAt, "url": f"/api/attachments/{a.id}"}


@router.post("/events/{event_id}/attachments", response_model=schemas.AttachmentSchema,
             status_code=status.HTTP_201_CREATED)
def add_attachment(event_id: str, payload: schemas.AttachmentCreateSchema, response: Response,
                   user: models.User = Depends(auth.require_roles(*auth.REPORTERS)), db: Session = Depends(get_db)):
    A = models.Attachment
    if payload.clientId:
        prior = db.query(A).filter(A.clientId == payload.clientId).first()
        if prior is not None:
            if prior.eventId != event_id or prior.userId != user.id:
                raise HTTPException(status_code=409, detail="clientId already used")
            response.status_code = status.HTTP_200_OK
            return _attachment_out(prior)
    ev = _get_visible(db, user, event_id)
    if db.query(A).filter(A.eventId == ev.id).count() >= attachments.MAX_PER_EVENT:
        raise HTTPException(status_code=409, detail="This event already has 10 attachments")
    try:
        raw = base64.b64decode(payload.dataBase64, validate=True)
    except (binascii.Error, ValueError):
        raise HTTPException(status_code=422, detail="dataBase64 is not valid base64")
    try:
        data = attachments.check(payload.kind, payload.mime, raw, payload.durationSeconds)
    except attachments.AttachmentError as err:
        raise HTTPException(status_code=err.status, detail=str(err))
    verdict_id = None
    if payload.verdictClientId:
        v = db.query(models.Verdict).filter(models.Verdict.clientId == payload.verdictClientId,
                                            models.Verdict.eventId == ev.id).first()
        verdict_id = v.id if v else None
    row = A(id=f"ATT-{uuid4().hex[:10].upper()}", eventId=ev.id, verdictId=verdict_id, kind=payload.kind,
            mime=payload.mime, sizeBytes=len(data),
            durationSeconds=payload.durationSeconds if payload.kind == "VOICE" else None, data=data,
            sha256=hashlib.sha256(data).hexdigest(), userId=user.id, username=user.username, at=utc_now(),
            offlineCreatedAt=payload.offlineCreatedAt, clientId=payload.clientId)
    db.add(row)
    auth.audit(db, user, "EVENT_ATTACHMENT", "event", ev.id, ev.reserve, f"{payload.kind} {len(data)} bytes")
    db.commit()
    return _attachment_out(row)


@router.get("/attachments/{attachment_id}")
def get_attachment(attachment_id: str, user: models.User = Depends(auth.get_current_user),
                   db: Session = Depends(get_db)):
    att = db.get(models.Attachment, attachment_id)
    if att is None:
        raise HTTPException(status_code=404, detail="No such attachment")
    _get_visible(db, user, att.eventId)  # 404 outside the user's area
    return Response(content=att.data, media_type=att.mime,
                    headers={"Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff"})


# --- Geo units and sources --------------------------------------------------------------------


@router.get("/geo-units", response_model=list[schemas.GeoUnitSchema])
def geo_units(kind: Optional[str] = Query(None, pattern="^(RESERVE|RANGE|BEAT)$"), geometry: bool = False,
              user: models.User = Depends(auth.get_current_user), db: Session = Depends(get_db)):
    q = db.query(models.GeoUnit)
    if kind:
        q = q.filter(models.GeoUnit.kind == kind)
    order = {"RESERVE": 0, "RANGE": 1, "BEAT": 2}
    rows = sorted(q.all(), key=lambda u: (order[u.kind], u.reserve, u.name))
    return [{"id": u.id, "kind": u.kind, "name": u.name, "parentId": u.parentId, "reserve": u.reserve,
             "bbox": u.bbox, "geometry": u.geometry if geometry else None} for u in rows]


def _minutes_since(iso: str | None, now: datetime) -> int | None:
    if not iso:
        return None
    return int((now - datetime.fromisoformat(iso)).total_seconds() // 60)


@router.get("/sources", response_model=list[schemas.SourceSchema])
def sources(user: models.User = Depends(auth.get_current_user), db: Session = Depends(get_db)):
    now = datetime.now(timezone.utc)
    out = []
    for s in db.query(models.Source).order_by(models.Source.kind, models.Source.id).all():
        lag = _minutes_since(s.lastSuccessAt, now)
        stale = bool(s.expectedEveryMinutes) and (lag is None or lag > s.expectedEveryMinutes)
        out.append({"id": s.id, "kind": s.kind, "name": s.name, "version": s.version,
                    "lastSuccessAt": s.lastSuccessAt, "expectedEveryMinutes": s.expectedEveryMinutes,
                    "stale": stale, "lagMinutes": lag})
    return out
