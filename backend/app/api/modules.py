"""Module manifest (ml/CONTRACT.md, "Dry-season stress (M6)"; docs/SYSTEM_DESIGN.md 3.6).

The frontend shows what is listed here; turning a module off is removing it from MODULES (or VD_MODULES_OFF).
"""

from __future__ import annotations

import os

from fastapi import APIRouter, Depends

from backend.app.core import auth
from backend.app.models import models

router = APIRouter(prefix="/api", tags=["modules"])
OPS = [auth.FIELD_DIRECTOR, auth.RANGE_OFFICER]

MODULES = [
    {"id": "fire", "name": "Fire alerts", "eventTypes": ["fire_hotspot"],
     "layers": [{"id": "fire-alerts", "kind": "points", "source": "/api/events?family=FIRE"}],
     "widgets": [{"id": "fire-inbox", "page": "inbox", "roles": [*OPS, auth.FIELD_STAFF, auth.ANALYST]}]},
    {"id": "water", "name": "Water dry-up", "eventTypes": ["water_dryup_risk"],
     "layers": [{"id": "water-stress", "kind": "choropleth", "source": "/api/water/stress"}],
     "widgets": [{"id": "tanker-list", "page": "reserve-today", "roles": OPS}]},
    {"id": "stress", "name": "Dry-season stress", "eventTypes": ["dry_season_stress"],
     "layers": [{"id": "dry-season-stress", "kind": "choropleth", "source": "/api/stress/grid"}],
     "widgets": [{"id": "stress-summary", "page": "reserve-today", "roles": [*OPS, auth.ANALYST, auth.VIEWER]},
                 {"id": "stress-beat", "page": "my-beat-today", "roles": [auth.FIELD_STAFF]}]},
    {"id": "clearing", "name": "Clearing alerts", "eventTypes": ["clearing_alert"],
     "layers": [{"id": "clearing-alerts", "kind": "points", "source": "/api/events?family=FOREST"}],
     "widgets": [{"id": "clearing-inbox", "page": "inbox", "roles": [*OPS, auth.FIELD_STAFF, auth.ANALYST]},
                 {"id": "hand-check", "page": "hand-check", "roles": [auth.ANALYST]}]},
]


@router.get("/modules")
def list_modules(user: models.User = Depends(auth.get_current_user)) -> list[dict]:
    off = {m.strip() for m in os.environ.get("VD_MODULES_OFF", "").split(",") if m.strip()}
    return [m for m in MODULES if m["id"] not in off]
