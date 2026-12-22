"""Machine ingest: connectors and model jobs send records here (ml/CONTRACT.md, "Ingest").

Each source has its own key in the server secret VD_INGEST_KEY_<SOURCE>; with no secret set, that source cannot
ingest. People never call this: they use /api/events.
"""

from __future__ import annotations

import hmac
import os
import re
from typing import Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from sqlalchemy.orm import Session

from backend.app.core import auth
from backend.app.core.database import get_db
from backend.app.models import models
from backend.app.schemas import schemas
from backend.app.services import events as ev_service
from backend.app.services import notify

router = APIRouter(prefix="/api", tags=["ingest"])


def key_env(source_id: str) -> str:
    return "VD_INGEST_KEY_" + re.sub(r"[^A-Z0-9]", "_", source_id.upper())


def _check_key(source_id: str, given: Optional[str]) -> None:
    expected = os.environ.get(key_env(source_id), "")
    if not expected or not given or not hmac.compare_digest(expected.encode(), given.encode()):
        raise HTTPException(status_code=401, detail="Missing or wrong ingest key for this source")


@router.post("/ingest", response_model=schemas.IngestRunSchema)
def ingest(payload: schemas.IngestRequestSchema, x_ingest_key: Optional[str] = Header(None),
           db: Session = Depends(get_db)):
    _check_key(payload.sourceId, x_ingest_key)
    if db.get(models.Source, payload.sourceId) is None:
        raise HTTPException(status_code=404, detail="Unknown source")
    retry = db.query(models.IngestRun).filter(models.IngestRun.runId == payload.runId).first() is not None
    run = ev_service.ingest(db, payload.sourceId, payload.runId, payload.records, payload.version)
    if run.sourceId != payload.sourceId:
        raise HTTPException(status_code=409, detail="runId already used by another source")
    db.commit()
    db.refresh(run)
    if not retry:
        notify.fire_alerts(db, run)
    return run


@router.get("/ingest-runs", response_model=list[schemas.IngestRunSchema])
def ingest_runs(sourceId: Optional[str] = None, limit: int = Query(50, ge=1, le=200),
                user: models.User = Depends(auth.require_roles(auth.FIELD_DIRECTOR, auth.ANALYST)),
                db: Session = Depends(get_db)):
    q = db.query(models.IngestRun)
    if sourceId:
        q = q.filter(models.IngestRun.sourceId == sourceId)
    return q.order_by(models.IngestRun.startedAt.desc()).limit(limit).all()
