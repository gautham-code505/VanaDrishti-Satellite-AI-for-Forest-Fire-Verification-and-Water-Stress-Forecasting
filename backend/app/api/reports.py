"""Monthly report endpoint (ml/CONTRACT.md, "Monthly report (M9)")."""

from __future__ import annotations

from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy.orm import Session

from backend.app.core import auth
from backend.app.core.database import get_db
from backend.app.models import models
from backend.app.services import reports
from backend.app.services.events import utc_now

router = APIRouter(prefix="/api/reports", tags=["reports"])
READERS = auth.require_roles(auth.FIELD_DIRECTOR, auth.RANGE_OFFICER, auth.ANALYST)
RESERVES = ("Mudumalai", "Sathyamangalam", "Anamalai", "Bandipur", "Nagarhole")


@router.get("/monthly")
def monthly(reserve: str, month: str = Query(..., pattern=r"^\d{4}-(0[1-9]|1[0-2])$"),
            format: str = Query("json", pattern="^(json|csv)$"),
            db: Session = Depends(get_db), user: models.User = Depends(READERS)):
    if reserve not in RESERVES:
        raise HTTPException(status_code=422, detail=f"reserve must be one of {', '.join(RESERVES)}")
    if user.reserve is not None and user.reserve != reserve:
        raise HTTPException(status_code=403, detail="Outside your area")
    if month > date.today().strftime("%Y-%m"):
        raise HTTPException(status_code=422, detail="month is in the future")
    report, rows = reports.monthly(db, user, reserve, month, utc_now())
    auth.audit(db, user, "REPORT_MONTHLY", "report", f"{reserve}:{month}", reserve, format)
    db.commit()
    if format == "csv":
        return Response(reports.to_csv(rows), media_type="text/csv; charset=utf-8", headers={
            "Content-Disposition": f'attachment; filename="vanadrishti_{reserve}_{month}.csv"',
            "Cache-Control": "no-store"})
    return report
