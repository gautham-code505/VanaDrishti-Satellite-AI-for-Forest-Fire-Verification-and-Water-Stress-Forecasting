"""ML endpoints from ml/CONTRACT.md: verified fire alerts, 1 km water stress, tanker priority list.

Mounted at the contract paths (/alerts/verified, ...) and under /api (/api/alerts/verified, ...)
like the other routers. Responses are the contract shapes unchanged; water data is 1 km cells only.
"""

from __future__ import annotations

from datetime import date
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query

from backend.app.core import auth
from backend.app.models import models
from backend.app.services import ml_data

Reserve = Literal["Mudumalai", "Sathyamangalam", "Anamalai", "Bandipur", "Nagarhole"]
AlertLabel = Literal["verified", "uncertain", "likely_false"]
WEEK_PATTERN = r"^\d{4}-W\d{2}$"

router = APIRouter(tags=["ml"])


def _missing(err: Exception) -> HTTPException:
    return HTTPException(status_code=503, detail=str(err))


def _check_week(week: Optional[str]) -> None:
    if week is None:
        return
    available = ml_data.grid_week()
    if week != available:
        raise HTTPException(status_code=404, detail=f"No water forecast for {week}; available week: {available}")


@router.get("/alerts/verified")
def verified_alerts(
    reserve: Optional[Reserve] = None,
    start: Optional[date] = Query(None, alias="from", description="first date, YYYY-MM-DD"),
    end: Optional[date] = Query(None, alias="to", description="last date, YYYY-MM-DD"),
    label: Optional[AlertLabel] = None,
    user: models.User = Depends(auth.get_current_user),
) -> list[dict]:
    reserve = auth.ml_reserve(user, reserve)
    if start and end and start > end:
        raise HTTPException(status_code=422, detail="'from' must not be after 'to'")
    try:
        return ml_data.alerts(reserve, start, end, label)
    except ml_data.MLDataMissing as err:
        raise _missing(err)


@router.get("/water/stress")
def water_stress(reserve: Optional[Reserve] = None, week: Optional[str] = Query(None, pattern=WEEK_PATTERN),
                 user: models.User = Depends(auth.get_current_user)) -> dict:
    reserve = auth.ml_reserve(user, reserve)
    try:
        _check_week(week)
        return ml_data.water_grid(reserve)
    except ml_data.MLDataMissing as err:
        raise _missing(err)


@router.get("/water/tankers")
def water_tankers(reserve: Optional[Reserve] = None, week: Optional[str] = Query(None, pattern=WEEK_PATTERN),
                  user: models.User = Depends(auth.get_current_user)) -> list[dict]:
    reserve = auth.ml_reserve(user, reserve)
    try:
        _check_week(week)
        return ml_data.tankers(reserve)
    except ml_data.MLDataMissing as err:
        raise _missing(err)


@router.get("/stress/grid")
def stress_grid(reserve: Optional[Reserve] = None, user: models.User = Depends(auth.get_current_user)) -> dict:
    try:
        return ml_data.stress_grid(auth.ml_reserve(user, reserve))
    except ml_data.MLDataMissing as err:
        raise _missing(err)


@router.get("/stress/summary")
def stress_summary(reserve: Optional[Reserve] = None, user: models.User = Depends(auth.get_current_user)) -> list[dict]:
    try:
        return ml_data.stress_summary(auth.ml_reserve(user, reserve))
    except ml_data.MLDataMissing as err:
        raise _missing(err)


@router.get("/ml/status")
def ml_status(user: models.User = Depends(auth.get_current_user)) -> dict:
    """Whether each file is the real model output or a mock, and the water forecast week."""
    return ml_data.status()
