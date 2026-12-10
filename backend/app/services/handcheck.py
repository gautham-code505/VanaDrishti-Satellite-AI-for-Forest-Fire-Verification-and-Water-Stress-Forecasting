"""Hand check: people label alerts from before/after image chips (ml/CONTRACT.md, "Clearing verifier (M7)").

Items come from ml/outputs/handcheck_<family>/items.json (made by ml clearing.handcheck); chips are served from disk.
Each item gets at most two labels from two different checkers; checkers never see the model or proxy verdict.
"""

from __future__ import annotations

from pathlib import Path
from uuid import uuid4

from sqlalchemy import func
from sqlalchemy.orm import Session

from ai.src.evaluation import ml_outputs
from backend.app.models import models

FAMILIES = {"CLEARING": "handcheck_clearing"}
LABELS = ("CLEARING", "BURN", "SEASONAL", "OTHER", "CANT_TELL")
SIDES = ("before", "after")
PER_ITEM = 2


def folder(family: str) -> Path:
    return ml_outputs.outputs_dir() / FAMILIES[family]


def seed_items(db: Session) -> int:
    """Add items from the committed items.json files that aren't in the database yet (add-only)."""
    import json

    added = 0
    have = {i for (i,) in db.query(models.HandCheckItem.id).all()}
    for family in FAMILIES:
        path = folder(family) / "items.json"
        if not path.exists():
            continue
        for pos, it in enumerate(json.loads(path.read_text(encoding="utf-8"))):
            if it["id"] in have:
                continue
            db.add(models.HandCheckItem(
                id=it["id"], family=family, alertId=it["alertId"], reserve=it["reserve"], alertDate=it["alertDate"],
                areaHa=float(it["areaHa"]), lat=round(float(it["lat"]), 3), lng=round(float(it["lng"]), 3),
                beforeDate=it["beforeDate"], afterDate=it["afterDate"], stratum=it["stratum"],
                stratumWeight=float(it["stratumWeight"]), position=pos))
            added += 1
    db.flush()
    return added


def _counts(db: Session, family: str) -> dict[str, int]:
    rows = (db.query(models.HandCheckLabel.itemId, func.count(models.HandCheckLabel.id))
            .join(models.HandCheckItem, models.HandCheckItem.id == models.HandCheckLabel.itemId)
            .filter(models.HandCheckItem.family == family).group_by(models.HandCheckLabel.itemId).all())
    return dict(rows)


def item_out(it: models.HandCheckItem, n: int) -> dict:
    return {"id": it.id, "family": it.family, "alertId": it.alertId, "reserve": it.reserve, "alertDate": it.alertDate,
            "areaHa": it.areaHa, "lat": it.lat, "lng": it.lng, "beforeDate": it.beforeDate, "afterDate": it.afterDate,
            "labels": n}


def next_item(db: Session, family: str, user_id: str) -> dict | None:
    counts = _counts(db, family)
    mine = {i for (i,) in db.query(models.HandCheckLabel.itemId).filter(models.HandCheckLabel.userId == user_id)}
    items = (db.query(models.HandCheckItem).filter(models.HandCheckItem.family == family)
             .order_by(models.HandCheckItem.position).all())
    # finish half-done items first, so pairs (for agreement) build up early
    todo = [i for i in items if i.id not in mine and counts.get(i.id, 0) < PER_ITEM]
    todo.sort(key=lambda i: (-counts.get(i.id, 0), i.position))
    return item_out(todo[0], counts.get(todo[0].id, 0)) if todo else None


def add_label(db: Session, item: models.HandCheckItem, user_id: str, label: str, note: str, at: str) -> str | None:
    """None when saved; otherwise the reason it was refused."""
    labels = db.query(models.HandCheckLabel).filter(models.HandCheckLabel.itemId == item.id).all()
    if any(lb.userId == user_id for lb in labels):
        return "You have already labelled this item"
    if len(labels) >= PER_ITEM:
        return "This item already has two labels"
    db.add(models.HandCheckLabel(id=f"HCL-{uuid4().hex[:10].upper()}", itemId=item.id, userId=user_id, label=label,
                                 note=(note or "").strip(), at=at))
    db.flush()
    return None


def _pairs(db: Session, family: str) -> dict[str, list[models.HandCheckLabel]]:
    rows = (db.query(models.HandCheckLabel)
            .join(models.HandCheckItem, models.HandCheckItem.id == models.HandCheckLabel.itemId)
            .filter(models.HandCheckItem.family == family).order_by(models.HandCheckLabel.at).all())
    by: dict[str, list[models.HandCheckLabel]] = {}
    for r in rows:
        by.setdefault(r.itemId, []).append(r)
    return by


def progress(db: Session, family: str, user_id: str) -> dict:
    by = _pairs(db, family)
    total = db.query(models.HandCheckItem).filter(models.HandCheckItem.family == family).count()
    both = [v for v in by.values() if len(v) >= 2 and "CANT_TELL" not in (v[0].label, v[1].label)]
    agree = sum(v[0].label == v[1].label for v in both)
    return {"items": total, "labelled1": sum(len(v) >= 1 for v in by.values()),
            "labelled2": sum(len(v) >= 2 for v in by.values()),
            "mine": sum(any(lb.userId == user_id for lb in v) for v in by.values()),
            "agreement": round(agree / len(both), 3) if both else None}


def export(db: Session, family: str) -> list[dict]:
    """Labels per item, checkers anonymised as A (first) and B (second)."""
    by = _pairs(db, family)
    items = (db.query(models.HandCheckItem).filter(models.HandCheckItem.family == family)
             .order_by(models.HandCheckItem.position).all())
    return [{"alertId": it.alertId, "stratum": it.stratum, "stratumWeight": it.stratumWeight,
             "labels": [{"label": lb.label, "checker": "AB"[k]} for k, lb in enumerate(by.get(it.id, [])[:PER_ITEM])]}
            for it in items]
