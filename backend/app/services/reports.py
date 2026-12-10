"""Monthly report per reserve (ml/CONTRACT.md, "Monthly report (M9)"): JSON for the PDF and an event-level CSV."""

from __future__ import annotations

import csv
import io
import statistics
from datetime import date, datetime, timedelta

from sqlalchemy.orm import Session

from backend.app.core import auth
from backend.app.models import models

CSV_FIELDS = ["event_id", "type", "family", "title", "observed_at", "state", "priority", "priority_score", "range",
              "beat", "cell_id", "lat", "lng", "model_label", "confidence", "first_verdict", "first_verdict_at",
              "response_hours", "verdicts", "photos", "voice_notes"]
GAP_DAYS = 2
AGREE = {"verified": "FIRE", "likely_false": "NO_FIRE"}


def month_bounds(month: str) -> tuple[str, str]:
    y, m = map(int, month.split("-"))
    start = date(y, m, 1)
    end = date(y + (m == 12), m % 12 + 1, 1)
    return start.isoformat(), end.isoformat()


def _ts(s: str) -> datetime:
    return datetime.fromisoformat(s.replace("Z", "+00:00"))


def _median(v: list[float]) -> float | None:
    return round(statistics.median(v), 1) if v else None


def _events(db: Session, user: models.User, reserve: str, month: str) -> list[models.Event]:
    lo, hi = month_bounds(month)
    E = models.Event
    q = db.query(E).filter(E.reserve == reserve, E.observedAt >= lo, E.observedAt < hi, E.state != "MERGED")
    if user.role == auth.RANGE_OFFICER:
        q = q.filter((E.rangeName == user.rangeName) | (E.rangeName.is_(None)))
    return q.order_by(E.observedAt, E.id).all()


def _rows(db: Session, events: list[models.Event]) -> list[dict]:
    ids = [e.id for e in events]
    verdicts: dict[str, list[models.Verdict]] = {}
    files: dict[str, dict[str, int]] = {}
    if ids:
        for v in db.query(models.Verdict).filter(models.Verdict.eventId.in_(ids)).order_by(models.Verdict.at).all():
            verdicts.setdefault(v.eventId, []).append(v)
        for a in db.query(models.Attachment.eventId, models.Attachment.kind).filter(
                models.Attachment.eventId.in_(ids)).all():
            files.setdefault(a.eventId, {}).setdefault(a.kind, 0)
            files[a.eventId][a.kind] += 1
    rows = []
    for e in events:
        vs = verdicts.get(e.id, [])
        first = vs[0] if vs else None
        hours = None
        if first:
            hours = round(max(0.0, (_ts(first.at) - _ts(e.createdAt)).total_seconds() / 3600), 2)
        water = e.family == "WATER"
        rows.append({
            "event_id": e.id, "type": e.type, "family": e.family, "title": e.title, "observed_at": e.observedAt,
            "state": e.state, "priority": e.priority, "priority_score": round(e.priorityScore, 4),
            "range": e.rangeName or "", "beat": e.beatId or "", "cell_id": e.cellId or "",
            "lat": "" if water else round(e.lat, 3), "lng": "" if water else round(e.lng, 3),
            "model_label": e.label or "", "confidence": "" if e.confidence is None else round(e.confidence, 3),
            "first_verdict": first.verdict if first else "", "first_verdict_at": first.at if first else "",
            "response_hours": "" if hours is None else hours, "verdicts": len(vs),
            "photos": files.get(e.id, {}).get("PHOTO", 0), "voice_notes": files.get(e.id, {}).get("VOICE", 0),
            "_verdicts": [v.verdict for v in vs], "_details": e.details or {},
        })
    return rows


def _group(rows: list[dict]) -> dict:
    hours = [r["response_hours"] for r in rows if r["response_hours"] != ""]
    return {"events": len(rows), "open": sum(r["state"] not in ("RESOLVED", "FALSE_ALARM", "EXPIRED") for r in rows),
            "resolved": sum(r["state"] == "RESOLVED" for r in rows),
            "falseAlarm": sum(r["state"] == "FALSE_ALARM" for r in rows),
            "verdicts": sum(r["verdicts"] for r in rows), "medianResponseHours": _median(hours)}


def _fire(rows: list[dict]) -> dict:
    fire = [r for r in rows if r["family"] == "FIRE"]
    labels: dict[str, int] = {}
    for r in fire:
        if r["model_label"]:
            labels[r["model_label"]] = labels.get(r["model_label"], 0) + 1
    checked = [r for r in fire if r["first_verdict"] in ("FIRE", "NO_FIRE")]
    agree = sum(AGREE.get(r["model_label"]) == r["first_verdict"] for r in checked)
    return {"alerts": len(fire), "modelLabels": labels, "fieldChecked": len(checked),
            "fieldFire": sum(r["first_verdict"] == "FIRE" for r in checked),
            "fieldNoFire": sum(r["first_verdict"] == "NO_FIRE" for r in checked),
            "modelAgreement": round(agree / len(checked), 3) if checked else None}


def _water(rows: list[dict]) -> dict:
    w = [r for r in rows if r["type"] == "water_dryup_risk"]
    first = [r["first_verdict"] for r in w if r["first_verdict"]]
    return {"cellsAtRisk": len({r["cell_id"] for r in w}), "cellsChecked": len(first),
            "dry": first.count("DRY"), "low": first.count("LOW"), "ok": first.count("OK")}


def _clearing(rows: list[dict]) -> dict:
    c = [r for r in rows if r["family"] == "FOREST"]
    return {"alerts": len(c), "areaHa": round(sum(float(r["_details"].get("areaHa") or 0) for r in c), 2),
            "cleared": sum(r["first_verdict"] == "CLEARED" for r in c),
            "natural": sum(r["first_verdict"] == "NATURAL" for r in c),
            "unverified": sum(not r["model_label"] for r in c)}


def _sources(db: Session, month: str) -> tuple[list[dict], list[str]]:
    lo, hi = month_bounds(month)
    names = {s.id: s.name for s in db.query(models.Source).all()}
    runs = (db.query(models.IngestRun).filter(models.IngestRun.startedAt >= lo, models.IngestRun.startedAt < hi)
            .order_by(models.IngestRun.startedAt).all())
    by: dict[str, list[models.IngestRun]] = {}
    for r in runs:
        by.setdefault(r.sourceId, []).append(r)
    out, notes = [], []
    today = date.today()
    end = min(date.fromisoformat(hi), today + timedelta(days=1))
    for sid in sorted(by):
        rs = by[sid]
        out.append({"id": sid, "name": names.get(sid, sid), "runs": len(rs),
                    "ok": sum(r.status == "ok" for r in rs), "failed": sum(r.status == "failed" for r in rs),
                    "lastRunAt": rs[-1].finishedAt})
        if sid == "firms":  # the only scheduled feed: report days without a successful run
            ok_days = {r.startedAt[:10] for r in rs if r.status in ("ok", "partial")}
            gap: list[str] = []
            d = date.fromisoformat(lo)
            while d < end:
                if d.isoformat() not in ok_days:
                    gap.append(d.isoformat())
                elif gap:
                    notes += _gap_note(names.get(sid, sid), gap)
                    gap = []
                d += timedelta(days=1)
            notes += _gap_note(names.get(sid, sid), gap)
    return out, notes


def _gap_note(name: str, gap: list[str]) -> list[str]:
    if len(gap) < GAP_DAYS:
        return []
    return [f"No {name} data for {len(gap)} days ({gap[0]} to {gap[-1]})."]


def _model_changes(db: Session, month: str) -> list[dict]:
    lo, hi = month_bounds(month)
    A = models.AuditLog
    rows = db.query(A).filter(A.action == "MODEL_PROMOTE", A.at >= lo, A.at < hi).order_by(A.at).all()
    return [{"at": r.at, "action": r.action, "detail": r.detail} for r in rows]


def monthly(db: Session, user: models.User, reserve: str, month: str, now: str) -> tuple[dict, list[dict]]:
    """(report JSON, CSV rows). Caller has checked the role, area and month."""
    from backend.app.services import ml_data

    rows = _rows(db, _events(db, user, reserve, month))
    sources, notes = _sources(db, month)
    by_type: dict[str, list[dict]] = {}
    by_range: dict[str, list[dict]] = {}
    for r in rows:
        by_type.setdefault(r["type"], []).append(r)
        by_range.setdefault(r["range"] or "(no range)", []).append(r)
    total = _group(rows)
    photos = sum(r["photos"] for r in rows)
    voice = sum(r["voice_notes"] for r in rows)
    if rows and not total["verdicts"]:
        notes.append("No field verdicts were filed on this month's events.")
    try:
        stress = next((s for s in ml_data.stress_summary(reserve) if s["reserve"] == reserve), None)
        issue = {k: v for k, v in ml_data.stress_grid(reserve).items() if k in ("issueDate", "period", "modelVersion")}
    except Exception:  # no stress file deployed
        stress, issue = None, {}
    report = {
        "reserve": reserve, "rangeName": user.rangeName if user.role == auth.RANGE_OFFICER else None,
        "month": month, "generatedAt": now, "generatedBy": user.displayName,
        "totals": {**{k: total[k] for k in ("events", "open", "resolved", "falseAlarm", "verdicts",
                                            "medianResponseHours")},
                   "verified": sum(r["verdicts"] > 0 for r in rows), "photos": photos, "voiceNotes": voice},
        "byType": [{"type": t, "family": rs[0]["family"], **{k: v for k, v in _group(rs).items()}}
                   for t, rs in sorted(by_type.items())],
        "byRange": [{"rangeName": n, **{k: _group(rs)[k] for k in ("events", "open", "verdicts",
                                                                   "medianResponseHours")}}
                    for n, rs in sorted(by_range.items())],
        "fire": _fire(rows), "water": _water(rows), "clearing": _clearing(rows),
        "stress": None if stress is None else {  # the latest issue, not necessarily this month's
            **{k: stress.get(k) for k in ("cells", "index", "severe", "high", "topComponent")},
            "issueDate": issue.get("issueDate"), "period": issue.get("period"),
            "modelVersion": issue.get("modelVersion")},
        "sources": sources, "modelChanges": _model_changes(db, month), "notes": notes,
    }
    return report, rows


def to_csv(rows: list[dict]) -> str:
    buf = io.StringIO()
    w = csv.DictWriter(buf, fieldnames=CSV_FIELDS, extrasaction="ignore", lineterminator="\n")
    w.writeheader()
    for r in rows:
        w.writerow(r)
    return buf.getvalue()
