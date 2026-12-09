"""Login, current user, user management (Field Director) and the audit log."""

from __future__ import annotations

import os
from datetime import datetime, timezone
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from backend.app.core import auth
from backend.app.core.database import get_db
from backend.app.core.security import AuthConfigError, create_token, hash_password, verify_password
from backend.app.models import models
from backend.app.schemas import schemas

router = APIRouter(prefix="/api", tags=["auth"])

# Verified against a throwaway hash when the username is unknown, so both cases take as long.
_DUMMY_HASH = hash_password(uuid4().hex)


def user_schema(user: models.User) -> schemas.UserSchema:
    return schemas.UserSchema(
        id=user.id, username=user.username, displayName=user.displayName, role=user.role,
        reserve=user.reserve, rangeName=user.rangeName, beatId=user.beatId, active=bool(user.active),
    )


@router.post("/auth/login", response_model=schemas.TokenSchema)
def login(payload: schemas.LoginSchema, db: Session = Depends(get_db)):
    user = db.query(models.User).filter(models.User.username == payload.username.strip().lower()).first()
    ok = verify_password(payload.password, user.passwordHash if user else _DUMMY_HASH)
    if not user or not ok or not user.active:
        raise HTTPException(status_code=401, detail="Wrong username or password")
    return _issue(db, user, "LOGIN")


def role_picker_enabled() -> bool:
    """Demo mode: the sign-in screen lists the role accounts. ROLE_PICKER=0 turns it off."""
    return os.environ.get("ROLE_PICKER", "1") != "0"


def passwordless_enabled() -> bool:
    """Sign in as a role account with no password; off unless PASSWORDLESS_LOGIN=1."""
    return role_picker_enabled() and os.environ.get("PASSWORDLESS_LOGIN") == "1"


def _picker_accounts(db: Session) -> list[models.User]:
    from backend.app.main import DEMO_USERS  # the role accounts, in display order

    order = [row[0] for row in DEMO_USERS]
    users = {u.username: u for u in db.query(models.User).filter(models.User.username.in_(order)).all()}
    return [users[name] for name in order if name in users and users[name].active]


def _issue(db: Session, user: models.User, action: str) -> schemas.TokenSchema:
    try:
        token, exp = create_token(user.id, user.role)
    except AuthConfigError as err:
        raise HTTPException(status_code=503, detail=str(err))
    auth.audit(db, user, action, "user", user.id)
    db.commit()
    return schemas.TokenSchema(
        accessToken=token,
        expiresAt=datetime.fromtimestamp(exp, timezone.utc).isoformat(),
        user=user_schema(user),
    )


@router.get("/auth/accounts", response_model=list[schemas.UserSchema])
def picker_accounts(db: Session = Depends(get_db)):
    """The role accounts shown on the sign-in screen (empty when the picker is off)."""
    return [user_schema(u) for u in _picker_accounts(db)] if role_picker_enabled() else []


@router.post("/auth/select", response_model=schemas.TokenSchema)
def select_account(payload: schemas.SelectAccountSchema, db: Session = Depends(get_db)):
    """Sign in as a role account with no password (only with PASSWORDLESS_LOGIN=1)."""
    if not passwordless_enabled():
        raise HTTPException(status_code=403, detail="Sign-in without a password is turned off; use a password")
    user = next((u for u in _picker_accounts(db) if u.username == payload.username), None)
    if user is None:
        raise HTTPException(status_code=404, detail="No such role account")
    return _issue(db, user, "LOGIN_ROLE")


@router.get("/auth/me", response_model=schemas.UserSchema)
def me(user: models.User = Depends(auth.get_current_user)):
    return user_schema(user)


@router.get("/users", response_model=list[schemas.UserSchema])
def list_users(user: models.User = Depends(auth.require_roles(auth.FIELD_DIRECTOR)), db: Session = Depends(get_db)):
    rows = db.query(models.User).order_by(models.User.username).all()
    return [user_schema(u) for u in rows if u.reserve == user.reserve]


@router.post("/users", response_model=schemas.UserSchema, status_code=status.HTTP_201_CREATED)
def create_user(payload: schemas.UserCreateSchema,
                user: models.User = Depends(auth.require_roles(auth.FIELD_DIRECTOR)),
                db: Session = Depends(get_db)):
    if db.query(models.User).filter(models.User.username == payload.username).first():
        raise HTTPException(status_code=409, detail="Username already taken")
    if payload.role in (auth.RANGE_OFFICER, auth.FIELD_STAFF) and not payload.rangeName:
        raise HTTPException(status_code=422, detail="rangeName is required for range officers and field staff")
    if payload.role == auth.FIELD_STAFF:
        beat = db.get(models.Beat, payload.beatId) if payload.beatId else None
        if beat is None:
            raise HTTPException(status_code=422, detail="beatId must name an existing beat for field staff")
        if auth.parse_sector(beat.sector) != (user.reserve, payload.rangeName):
            raise HTTPException(status_code=422, detail="The beat is not in that range")
    new = models.User(
        id=f"USR-{uuid4().hex[:8].upper()}", username=payload.username, displayName=payload.displayName,
        passwordHash=hash_password(payload.password), role=payload.role, reserve=user.reserve,
        rangeName=payload.rangeName if payload.role != auth.VIEWER else None,
        beatId=payload.beatId if payload.role == auth.FIELD_STAFF else None,
        active=1, createdAt=auth.utc_now(),
    )
    db.add(new)
    auth.audit(db, user, "USER_CREATE", "user", new.id, detail=f"{new.username} as {new.role}")
    db.commit()
    db.refresh(new)
    return user_schema(new)


@router.patch("/users/{user_id}", response_model=schemas.UserSchema)
def update_user(user_id: str, payload: schemas.UserUpdateSchema,
                user: models.User = Depends(auth.require_roles(auth.FIELD_DIRECTOR)),
                db: Session = Depends(get_db)):
    target = db.get(models.User, user_id)
    if target is None or target.reserve != user.reserve:
        raise HTTPException(status_code=404, detail="User not found")
    if target.id == user.id and payload.active is False:
        raise HTTPException(status_code=422, detail="You cannot deactivate your own account")
    changes = payload.model_dump(exclude_unset=True)
    if "active" in changes:
        target.active = int(changes["active"])
    if "displayName" in changes:
        target.displayName = changes["displayName"]
    auth.audit(db, user, "USER_UPDATE", "user", target.id, detail=", ".join(f"{k}={v}" for k, v in changes.items()))
    db.commit()
    db.refresh(target)
    return user_schema(target)


@router.get("/audit", response_model=list[schemas.AuditEntrySchema])
def audit_log(limit: int = Query(100, ge=1, le=500),
              user: models.User = Depends(auth.require_roles(auth.FIELD_DIRECTOR, auth.ANALYST)),
              db: Session = Depends(get_db)):
    query = db.query(models.AuditLog)
    if user.reserve is not None:
        query = query.filter(models.AuditLog.reserve == user.reserve)
    return query.order_by(models.AuditLog.id.desc()).limit(limit).all()
