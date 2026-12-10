"""Learning loop endpoints (ml/CONTRACT.md, "Learning loop (M5)")."""

from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Response, status
from fastapi.security import HTTPAuthorizationCredentials
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from backend.app.api.ingest import _check_key
from backend.app.core import auth
from backend.app.core.database import get_db
from backend.app.models import models
from backend.app.services import learning

router = APIRouter(prefix="/api", tags=["learning"])
FAMILIES = ("FIRE",)


class ModelCreate(BaseModel):
    version: str = Field(..., min_length=3, max_length=80)
    family: str = "FIRE"
    metrics: dict = {}
    card: str = Field("", max_length=50_000)

    model_config = {"extra": "forbid"}


class PromoteBody(BaseModel):
    reason: str = Field(..., min_length=10, max_length=500)

    model_config = {"extra": "forbid"}


def _family(family: str) -> str:
    if family not in FAMILIES:
        raise HTTPException(status_code=422, detail=f"family must be one of {', '.join(FAMILIES)}")
    return family


def _out(m: models.ModelVersion) -> dict:
    return {"version": m.version, "family": m.family, "status": m.status, "createdAt": m.createdAt,
            "promotedAt": m.promotedAt, "promotedBy": m.promotedBy, "promoteReason": m.promoteReason,
            "metrics": m.metrics or {}, "card": m.card or ""}


@router.get("/labels/export")
def labels_export(family: str = "FIRE", since: Optional[str] = Query(None, pattern=r"^\d{4}-\d{2}-\d{2}$"),
                  x_ingest_key: Optional[str] = Header(None),
                  creds: Optional[HTTPAuthorizationCredentials] = Depends(auth._bearer),
                  db: Session = Depends(get_db)):
    """FIELD_DIRECTOR / ANALYST, or the retrain script with the firms ingest key."""
    if x_ingest_key is not None:
        _check_key("firms", x_ingest_key)
    else:
        auth.require_roles(auth.FIELD_DIRECTOR, auth.ANALYST)(auth.get_current_user(creds, db))
    items, counts = learning.labels(db, _family(family), since)
    return {"items": items, "counts": counts}


@router.get("/models")
def list_models(family: str = "FIRE", user: models.User = Depends(auth.get_current_user),
                db: Session = Depends(get_db)):
    M = models.ModelVersion
    rows = db.query(M).filter(M.family == _family(family)).order_by(M.createdAt.desc()).all()
    order = {"live": 0, "shadow": 1, "retired": 2}
    rows.sort(key=lambda m: order.get(m.status, 3))
    return {"items": [_out(m) for m in rows], "comparison": learning.comparison(db, family)}


@router.get("/models/active")
def active_models(family: str = "FIRE", x_ingest_key: Optional[str] = Header(None), db: Session = Depends(get_db)):
    _check_key("firms", x_ingest_key)
    return learning.active(db, _family(family))


@router.post("/models", status_code=status.HTTP_201_CREATED)
def register_model(payload: ModelCreate, response: Response, x_ingest_key: Optional[str] = Header(None),
                   db: Session = Depends(get_db)):
    _check_key("firms", x_ingest_key)
    row, created = learning.register(db, payload.version, _family(payload.family), payload.metrics, payload.card)
    if not created:
        response.status_code = status.HTTP_200_OK
    db.commit()
    return _out(row)


@router.post("/models/{version}/promote")
def promote_model(version: str, payload: PromoteBody,
                  user: models.User = Depends(auth.require_roles(auth.FIELD_DIRECTOR, auth.ANALYST)),
                  db: Session = Depends(get_db)):
    row = db.get(models.ModelVersion, version)
    if row is None:
        raise HTTPException(status_code=404, detail="No such model version")
    if row.status != "shadow":
        raise HTTPException(status_code=409, detail=f"Only the shadow model can be promoted (this one is {row.status})")
    cmp = learning.comparison(db, row.family)
    if cmp is None or not cmp["gate"]["passed"]:
        reasons = cmp["gate"]["reasons"] if cmp else ["No live model to compare against"]
        raise HTTPException(status_code=409, detail={"message": "Promotion gate not passed", "reasons": reasons})
    learning.promote(db, version, user, payload.reason.strip())
    auth.audit(db, user, "MODEL_PROMOTE", "model", version, None,
               f"Brier gain {cmp['brierGain']} [{cmp['brierGainLow']}, {cmp['brierGainHigh']}] on {cmp['n']} labels: "
               f"{payload.reason.strip()}")
    db.commit()
    return _out(row)
