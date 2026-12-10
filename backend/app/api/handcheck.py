"""Hand-check endpoints (ml/CONTRACT.md, "Clearing verifier (M7)", Hand check)."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Response, status
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from backend.app.core import auth
from backend.app.core.database import get_db
from backend.app.models import models
from backend.app.services import handcheck
from backend.app.services.events import utc_now

router = APIRouter(prefix="/api/handcheck", tags=["handcheck"])
CHECKERS = auth.require_roles(auth.ANALYST)
VIEWERS = auth.require_roles(auth.ANALYST, auth.FIELD_DIRECTOR)


class LabelBody(BaseModel):
    label: str = Field(..., pattern="^(" + "|".join(handcheck.LABELS) + ")$")
    note: str = Field("", max_length=300)

    model_config = {"extra": "forbid"}


def _family(family: str) -> str:
    if family not in handcheck.FAMILIES:
        raise HTTPException(status_code=422, detail=f"family must be one of {', '.join(handcheck.FAMILIES)}")
    return family


def _item(db: Session, item_id: str) -> models.HandCheckItem:
    it = db.get(models.HandCheckItem, item_id)
    if it is None:
        raise HTTPException(status_code=404, detail="Item not found")
    return it


@router.get("/next")
def next_item(family: str = "CLEARING", db: Session = Depends(get_db), user: models.User = Depends(CHECKERS)):
    item = handcheck.next_item(db, _family(family), user.id)
    if item is None:
        return Response(status_code=status.HTTP_204_NO_CONTENT)
    return item


@router.get("/items/{item_id}/chips/{side}")
def chip(item_id: str, side: str, db: Session = Depends(get_db), user: models.User = Depends(VIEWERS)):
    if side not in handcheck.SIDES:
        raise HTTPException(status_code=404, detail="Unknown chip")
    it = _item(db, item_id)  # the id comes from the database, never straight from the URL into a path
    path = handcheck.folder(it.family) / "chips" / f"{it.id}_{side}.jpg"
    if not path.exists():
        raise HTTPException(status_code=404, detail="Chip not available")
    return FileResponse(path, media_type="image/jpeg",
                        headers={"Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff"})


@router.post("/items/{item_id}/labels", status_code=201)
def add_label(item_id: str, body: LabelBody, db: Session = Depends(get_db), user: models.User = Depends(CHECKERS)):
    it = _item(db, item_id)
    refused = handcheck.add_label(db, it, user.id, body.label, body.note, utc_now())
    if refused:
        raise HTTPException(status_code=409, detail=refused)
    auth.audit(db, user, "HANDCHECK_LABEL", "handcheck_item", it.id, it.reserve, body.label)
    db.commit()
    return {"itemId": it.id, "label": body.label}


@router.get("/progress")
def progress(family: str = "CLEARING", db: Session = Depends(get_db), user: models.User = Depends(VIEWERS)):
    return handcheck.progress(db, _family(family), user.id)


@router.get("/export")
def export(family: str = "CLEARING", db: Session = Depends(get_db), user: models.User = Depends(VIEWERS)):
    return handcheck.export(db, _family(family))
