"""Who is calling, what their role may do, and which area (reserve / range / beat) they may see.

Roles and rules: ml/CONTRACT.md, "Auth, roles and field reports". Checks run on the server for every
request; the frontend hiding a button is never the protection.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Iterable

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from backend.app.core.database import get_db
from backend.app.core.security import AuthConfigError, decode_token
from backend.app.models import models

FIELD_DIRECTOR = "FIELD_DIRECTOR"
RANGE_OFFICER = "RANGE_OFFICER"
FIELD_STAFF = "FIELD_STAFF"
ANALYST = "ANALYST"
VIEWER = "VIEWER"
ROLES = (FIELD_DIRECTOR, RANGE_OFFICER, FIELD_STAFF, ANALYST, VIEWER)

OPS = (FIELD_DIRECTOR, RANGE_OFFICER)  # may change operational data
REPORTERS = (FIELD_DIRECTOR, RANGE_OFFICER, FIELD_STAFF)  # may file reports / new incidents

_bearer = HTTPBearer(auto_error=False)


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def get_current_user(
    creds: HTTPAuthorizationCredentials | None = Depends(_bearer),
    db: Session = Depends(get_db),
) -> models.User:
    unauthorized = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Sign in required",
        headers={"WWW-Authenticate": "Bearer"},
    )
    if creds is None or creds.scheme.lower() != "bearer":
        raise unauthorized
    try:
        claims = decode_token(creds.credentials)
    except AuthConfigError as err:
        raise HTTPException(status_code=503, detail=str(err))
    if not claims:
        raise unauthorized
    user = db.get(models.User, claims.get("sub"))
    if user is None or not user.active:
        raise unauthorized
    return user


def require_roles(*roles: str):
    """Dependency: the caller must have one of `roles`."""

    def check(user: models.User = Depends(get_current_user)) -> models.User:
        if user.role not in roles:
            raise HTTPException(status_code=403, detail=f"Your role ({user.role}) cannot do this")
        return user

    return check


def parse_sector(sector: str | None) -> tuple[str | None, str | None]:
    """("Mudumalai", "Masinagudi Range") from "Mudumalai TR - Masinagudi Range - ..."; (None, None) if unknown."""
    parts = [p.strip() for p in (sector or "").split(" - ")]
    if not parts or not parts[0].endswith(" TR"):
        return None, None
    reserve = parts[0][: -len(" TR")].strip()
    return reserve, (parts[1] if len(parts) > 1 and parts[1] else None)


def sees_reserve(user: models.User, reserve: str | None) -> bool:
    return user.reserve is None or reserve == user.reserve


def sees_sector(user: models.User, sector: str | None) -> bool:
    """A sector is visible when it lies in the user's reserve and, if they have one, their range."""
    if user.reserve is None:
        return True
    reserve, range_name = parse_sector(sector)
    if reserve != user.reserve:
        return False
    return user.rangeName is None or range_name == user.rangeName


def require_sector(user: models.User, sector: str | None) -> None:
    if not sees_sector(user, sector):
        raise HTTPException(status_code=403, detail="Outside your assigned area")


def visible(user: models.User, rows: Iterable, sector_of=lambda row: row.sector) -> list:
    return [row for row in rows if sees_sector(user, sector_of(row))]


def ml_reserve(user: models.User, requested: str | None) -> str | None:
    """Reserve filter for ML endpoints: a reserve-limited user only gets their own reserve."""
    if user.reserve is None:
        return requested
    if requested not in (None, user.reserve):
        raise HTTPException(status_code=403, detail="Outside your assigned area")
    return user.reserve


def audit(db: Session, user: models.User, action: str, target_type: str | None = None,
          target_id: str | None = None, reserve: str | None = None, detail: str = "") -> None:
    """Add an audit row to the session; the caller's commit saves it with the change itself."""
    db.add(models.AuditLog(
        at=utc_now(), userId=user.id, username=user.username, role=user.role, action=action,
        targetType=target_type, targetId=target_id, reserve=reserve or user.reserve, detail=detail[:500],
    ))
