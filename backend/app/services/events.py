"""Forest OS core: turn signals into events (ml/CONTRACT.md, "Events"; docs/SYSTEM_DESIGN.md, 3.3).

`upsert_events` is the single way events are written: it routes each record to its reserve, skips records
already received (same source + external id), folds nearby duplicates of the same fire into one event and
scores priority. The startup seed and the future /api/ingest both call it.
"""

from __future__ import annotations

import hashlib
import json
import math
import re
from uuid import uuid4
from datetime import date, datetime, timedelta, timezone
from functools import lru_cache
from pathlib import Path

from sqlalchemy.orm import Session

from ai.src.evaluation import ml_outputs
from backend.app.models import models

REPO_DIR = Path(__file__).resolve().parents[3]
BOUNDARIES = REPO_DIR / "ml" / "common" / "reserve_boundaries.geojson"

FAMILY = {"fire_hotspot": "FIRE", "water_dryup_risk": "WATER", "dry_season_stress": "WATER",
          "clearing_alert": "FOREST"}
CELL_TYPES = ("water_dryup_risk", "dry_season_stress")  # located by 1 km cell id only
STRESS_MAX_PER_RESERVE = 20
CLEARING_MAX_PER_RESERVE = 20  # newest-then-largest patches of the last CLEARING_RECENT_DAYS: no inbox flood
CLEARING_RECENT_DAYS = 120
CLOSED = ("RESOLVED", "FALSE_ALARM", "MERGED", "EXPIRED")
DEDUPE_KM = 1.0
DEDUPE_DAYS = 1
WATER_HORIZON_DAYS = 32  # same horizon as stress_0_1
WATER_URGENT_DAYS = 14

SOURCES = [
    # id, kind, name, expected minutes between runs (None = run by hand)
    ("fire-verifier", "MODEL", "Fire alert verifier (LightGBM + Venn-Abers)", None),
    ("water-dryup", "MODEL", "Water dry-up forecast (discrete-time hazard)", None),
    ("stress", "MODEL", "Dry-season stress index (MODIS NDMI, CHIRPS, MODIS LST, open water)", None),
    ("clearing-verifier", "MODEL", "Clearing alert verifier (DIST-ALERT patches, persistence labels, hand check)", None),
    ("firms", "CONNECTOR", "NASA FIRMS VIIRS active fire", None),
    ("field", "PERSON", "Field verdicts", None),
    ("manual", "PERSON", "Manual reports", None),
]


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def slug(text: str) -> str:
    return re.sub(r"[^A-Z0-9]+", "-", text.upper()).strip("-")


def event_id(source_id: str, external_id: str) -> str:
    return "EVT-" + hashlib.sha1(f"{source_id}:{external_id}".encode()).hexdigest()[:10]


# --- Geography --------------------------------------------------------------------------------


def _polys(geometry: dict) -> list:
    return [geometry["coordinates"]] if geometry["type"] == "Polygon" else geometry["coordinates"]


def _in_ring(lng: float, lat: float, ring) -> bool:
    inside = False
    for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
        if (y1 > lat) != (y2 > lat) and lng < x1 + (lat - y1) * (x2 - x1) / (y2 - y1):
            inside = not inside
    return inside


def _bbox(geometry: dict) -> list[float]:
    xs = [p[0] for poly in _polys(geometry) for p in poly[0]]
    ys = [p[1] for poly in _polys(geometry) for p in poly[0]]
    return [min(xs), min(ys), max(xs), max(ys)]


@lru_cache(maxsize=1)
def reserve_outlines() -> tuple[tuple[str, tuple, dict], ...]:
    if not BOUNDARIES.exists():
        return ()
    feats = json.loads(BOUNDARIES.read_text(encoding="utf-8"))["features"]
    return tuple((f["properties"]["reserve"], tuple(_bbox(f["geometry"])), f["geometry"]) for f in feats)


def reserve_at(lat: float, lng: float) -> str | None:
    for name, (w, s, e, n), geom in reserve_outlines():
        if w <= lng <= e and s <= lat <= n and any(
            _in_ring(lng, lat, poly[0]) and not any(_in_ring(lng, lat, h) for h in poly[1:]) for poly in _polys(geom)
        ):
            return name
    return None


SIMPLIFY_DEG = 0.001  # ~100 m: outlines sent to the map, not used for routing


def _simplify_ring(ring: list, tol: float = SIMPLIFY_DEG) -> list:
    """Douglas-Peucker on one closed ring (keeps at least 4 points)."""
    def rdp(pts):
        if len(pts) < 3:
            return pts
        (x1, y1), (x2, y2) = pts[0], pts[-1]
        dx, dy = x2 - x1, y2 - y1
        norm = math.hypot(dx, dy) or 1e-12
        dists = [abs(dy * x - dx * y + x2 * y1 - y2 * x1) / norm for x, y in pts[1:-1]]
        i = max(range(len(dists)), key=dists.__getitem__)
        if dists[i] <= tol:
            return [pts[0], pts[-1]]
        return rdp(pts[: i + 2])[:-1] + rdp(pts[i + 1:])

    half = len(ring) // 2
    out = rdp(ring[: half + 1])[:-1] + rdp(ring[half:])
    return out if len(out) >= 4 else ring


def simplify_geometry(geometry: dict, tol: float = SIMPLIFY_DEG) -> dict:
    polys = [[[[round(x, 5), round(y, 5)] for x, y in _simplify_ring(r, tol)] for r in poly] for poly in _polys(geometry)]
    return {"type": geometry["type"], "coordinates": polys[0] if geometry["type"] == "Polygon" else polys}


def km_between(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    return ml_outputs.km_between(lat1, lng1, lat2, lng2)


ROUTE_BUFFER_KM = 5.0


def _km_to_ring(lat: float, lng: float, ring: list) -> float:
    """Shortest distance (km) from a point to a ring's edges, on a local flat projection (fine at 5 km)."""
    kx, ky = 111.32 * math.cos(math.radians(lat)), 110.57
    best = float("inf")
    for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
        ax, ay = (x1 - lng) * kx, (y1 - lat) * ky
        bx, by = (x2 - lng) * kx, (y2 - lat) * ky
        dx, dy = bx - ax, by - ay
        t = 0.0 if dx == dy == 0 else max(0.0, min(1.0, -(ax * dx + ay * dy) / (dx * dx + dy * dy)))
        best = min(best, math.hypot(ax + t * dx, ay + t * dy))
    return best


def route(lat: float, lng: float, buffer_km: float = ROUTE_BUFFER_KM) -> tuple[str | None, float]:
    """(reserve, km outside it): inside → (name, 0); within buffer_km of an outline → nearest; else (None, km)."""
    inside = reserve_at(lat, lng)
    if inside:
        return inside, 0.0
    pad_lat, pad_lng = buffer_km / 110.57, buffer_km / (111.32 * math.cos(math.radians(lat)))
    best: tuple[str | None, float] = (None, float("inf"))
    for name, (w, s_, e, n), geom in reserve_outlines():
        if not (w - pad_lng <= lng <= e + pad_lng and s_ - pad_lat <= lat <= n + pad_lat):
            continue
        for poly in _polys(simplify_geometry(geom)):
            d = _km_to_ring(lat, lng, poly[0])
            if d < best[1]:
                best = (name, d)
    return best if best[1] <= buffer_km else (None, best[1])


def water_cells() -> dict[str, tuple[float, float, str]]:
    """cell_id → (lat, lng of the cell centre, reserve), from the water grid file."""
    grid = ml_outputs.load("water_grid.geojson") or {}
    out = {}
    for f in grid.get("features", []):
        ring = f["geometry"]["coordinates"][0][:-1]
        out[f["properties"]["cell_id"]] = (round(sum(p[1] for p in ring) / len(ring), 4),
                                           round(sum(p[0] for p in ring) / len(ring), 4), f["properties"]["reserve"])
    return out


# --- Priority ---------------------------------------------------------------------------------


def band(score: float) -> str:
    return "P1" if score >= 0.7 else "P2" if score >= 0.4 else "P3" if score >= 0.2 else "P4"


def score_record(rec: dict) -> tuple[float, str]:
    """Priority score 0-1 and the reason in words. Weights are deliberately simple and shown to users."""
    conf = float(rec.get("confidence") or 0.0)
    if rec["type"] == "fire_hotspot":
        label = rec.get("label")
        factor = {"verified": 1.0, "uncertain": 0.6, "likely_false": 0.2}.get(label, 0.5)
        words = {"verified": "Verified fire", "uncertain": "Uncertain fire alert",
                 "likely_false": "Likely false fire alert"}.get(label, "Fire alert")
        return round(conf * factor, 4), f"{words}, probability {conf:.2f}"
    if rec["type"] == "water_dryup_risk":
        days = (rec.get("details") or {}).get("daysToDry")
        urgency = 1.0 if days is not None and days <= WATER_URGENT_DAYS else 0.75
        return round(0.85 * conf * urgency, 4), f"Water may halve in {days} days (stress {conf:.2f})"
    if rec["type"] == "dry_season_stress":
        top = (rec.get("details") or {}).get("topComponent")
        words = {"ndmi": "dry vegetation", "rain": "rain shortfall", "lst": "heat", "water": "water loss"}.get(top)
        return round(0.6 * conf, 4), f"Dry-season stress {conf:.2f}" + (f", mostly {words}" if words else "")
    if rec["type"] == "clearing_alert":
        d = rec.get("details") or {}
        area = float(d.get("areaHa") or 0)
        if rec.get("label") is None:  # unverified: size and a second satellite system agreeing, nothing more
            score = 0.3 + (0.1 if d.get("gladAgrees") else 0) + min(area, 10) / 50
            return round(score, 4), f"Unverified satellite alert, {area:.1f} ha" + (
                ", Landsat GLAD agrees" if d.get("gladAgrees") else "")
        factor = {"verified": 1.0, "uncertain": 0.6, "likely_false": 0.2}[rec["label"]]
        words = {"verified": "Likely clearing", "uncertain": "Uncertain clearing alert",
                 "likely_false": "Likely natural change"}[rec["label"]]
        return round(conf * factor, 4), f"{words}, {area:.1f} ha, probability {conf:.2f}"
    return round(conf * 0.5, 4), "Reported"


# --- Upsert -----------------------------------------------------------------------------------


def _day(iso: str) -> date:
    return date.fromisoformat(iso[:10])


def _open_fire_events(db: Session, records: list[dict]) -> list[models.Event]:
    """Open fire events dated within a day of the batch: the only possible duplicates (one query per batch)."""
    days = [_day(r["observedAt"]) for r in records if FAMILY[r["type"]] == "FIRE"]
    if not days:
        return []
    lo = (min(days) - timedelta(days=DEDUPE_DAYS)).isoformat()
    hi = (max(days) + timedelta(days=DEDUPE_DAYS)).isoformat() + "~"
    return db.query(models.Event).filter(models.Event.family == "FIRE", models.Event.state.notin_(CLOSED),
                                         models.Event.observedAt >= lo, models.Event.observedAt <= hi).all()


def _find_duplicate(candidates: list[models.Event], rec: dict, family: str) -> models.Event | None:
    """An open event of the same family within 1 km and 1 day (fire only; water cells are distinct places)."""
    if family != "FIRE":
        return None
    day = _day(rec["observedAt"])
    for ev in candidates:
        if abs((_day(ev.observedAt) - day).days) <= DEDUPE_DAYS and km_between(ev.lat, ev.lng, rec["lat"], rec["lng"]) <= DEDUPE_KM:
            return ev
    return None


def _count_label(ev: models.Event, label: str | None) -> None:
    """details.labelCounts: how many of the event's alerts had each label (merged events keep every alert's label)."""
    if ev.family != "FIRE" or not label:
        return
    counts = dict((ev.details or {}).get("labelCounts") or {})
    counts[label] = counts.get(label, 0) + 1
    ev.details = {**(ev.details or {}), "labelCounts": counts}  # new dict so the JSON column is saved


def upsert_events(db: Session, source_id: str, records: list[dict], now: str | None = None) -> dict:
    """Write records as events. Each record: externalId, type, observedAt, lat, lng and optional cellId,
    reserve, rangeName, beatId, title, confidence, confidenceLow, confidenceHigh, confidenceMethod, label,
    modelVersion, details. Returns counts {created, merged, updated, skipped}. Caller commits."""
    now = now or utc_now()
    counts = {"created": 0, "merged": 0, "updated": 0, "skipped": 0}
    known = {row.externalId: row.eventId for row in
             db.query(models.EventSource).filter(models.EventSource.sourceId == source_id).all()}
    candidates = _open_fire_events(db, records)
    batch: dict[str, models.Event] = {}  # events created in this call (not flushed yet)
    for rec in records:
        family = FAMILY[rec["type"]]
        score, reason = score_record(rec)
        ext = str(rec["externalId"])
        if ext in known:
            ev = batch.get(known[ext]) or db.get(models.Event, known[ext])
            if ev is not None and ev.state == "NEW" and (ev.confidence, ev.label) != (rec.get("confidence"), rec.get("label")):
                ev.confidence, ev.label = rec.get("confidence"), rec.get("label")
                ev.confidenceLow, ev.confidenceHigh = rec.get("confidenceLow"), rec.get("confidenceHigh")
                ev.priorityScore, ev.priority, ev.priorityReason = score, band(score), reason
                ev.modelVersion, ev.updatedAt = rec.get("modelVersion"), now
                ev.confidenceMethod = rec.get("confidenceMethod") or ev.confidenceMethod
                ev.title = rec.get("title") or ev.title
                old = ev.details or {}
                new = dict(rec.get("details") or old)
                if "labelCounts" in old:
                    new["labelCounts"] = old["labelCounts"]
                ev.details = new
                if not ev.mergedCount:  # a single alert: its label count is just the new label
                    ev.details = {k: v for k, v in ev.details.items() if k != "labelCounts"}
                    _count_label(ev, rec.get("label"))
                counts["updated"] += 1
            else:
                counts["skipped"] += 1
            continue
        reserve = rec.get("reserve") or reserve_at(rec["lat"], rec["lng"])
        dup = _find_duplicate(candidates, rec, family)
        if dup is not None:
            dup.mergedCount = (dup.mergedCount or 0) + 1
            _count_label(dup, rec.get("label"))
            if score > dup.priorityScore:
                dup.priorityScore, dup.priority, dup.priorityReason = score, band(score), reason
                dup.confidence, dup.label = rec.get("confidence"), rec.get("label")
                dup.confidenceLow, dup.confidenceHigh = rec.get("confidenceLow"), rec.get("confidenceHigh")
                dup.title = rec.get("title") or dup.title
            dup.updatedAt = now
            db.add(models.EventSource(eventId=dup.id, sourceId=source_id, externalId=ext, receivedAt=now))
            known[ext] = dup.id
            counts["merged"] += 1
            continue
        ev = models.Event(
            id=event_id(source_id, ext), type=rec["type"], family=family,
            title=rec.get("title") or rec["type"], state="NEW", priority=band(score), priorityScore=score,
            priorityReason=reason, observedAt=rec["observedAt"], createdAt=now, updatedAt=now,
            lat=rec["lat"], lng=rec["lng"], cellId=rec.get("cellId"), reserve=reserve,
            rangeName=rec.get("rangeName"), beatId=rec.get("beatId"), confidence=rec.get("confidence"),
            confidenceLow=rec.get("confidenceLow"), confidenceHigh=rec.get("confidenceHigh"),
            confidenceMethod=rec.get("confidenceMethod"), label=rec.get("label"), sourceId=source_id,
            modelVersion=rec.get("modelVersion"), mergedCount=0, details=rec.get("details") or {},
        )
        _count_label(ev, rec.get("label"))
        db.add(ev)
        db.add(models.EventSource(eventId=ev.id, sourceId=source_id, externalId=ext, receivedAt=now))
        if family == "FIRE":
            candidates.append(ev)  # later records in this batch can merge into it
        known[ext] = ev.id
        batch[ev.id] = ev
        counts["created"] += 1
    db.flush()  # one round trip for the whole batch
    return counts


# --- Ingest (ml/CONTRACT.md, "Ingest") -------------------------------------------------------

MAX_DETAILS_BYTES = 4096
MAX_ERRORS = 50


def _validate(raw: dict, cells: dict | None) -> dict:
    """One incoming record → a clean record for upsert_events; raises ValueError with a short reason."""
    from pydantic import ValidationError

    from backend.app.schemas.schemas import IngestRecordSchema

    try:
        rec = IngestRecordSchema.model_validate(raw).model_dump()
    except ValidationError as err:
        first = err.errors()[0]
        raise ValueError(f"{'.'.join(str(x) for x in first['loc'])}: {first['msg']}") from None
    try:
        date.fromisoformat(rec["observedAt"])
    except ValueError:
        raise ValueError("observedAt: not a real date") from None
    if len(json.dumps(rec["details"])) > MAX_DETAILS_BYTES:
        raise ValueError("details: larger than 4 KB")
    if rec["type"] in CELL_TYPES:
        if cells is None:
            cells = {}
        cell = cells.get(rec["cellId"] or "")
        if cell is None:
            raise ValueError("cellId: water and stress records need a 1 km cell id from the water grid")
        rec["lat"], rec["lng"], rec["reserve"] = cell  # cell centre, never the sent point
        return rec
    reserve, outside = route(rec["lat"], rec["lng"])
    if reserve is None:
        raise ValueError("outside all reserves")
    rec["reserve"] = reserve
    if outside > 0:
        rec["details"] = {**rec["details"], "outsideKm": round(outside, 2)}
    return rec


def ingest(db: Session, source_id: str, run_id: str, records: list, version: str | None = None) -> models.IngestRun:
    """Validate, route and upsert one batch; record it as an IngestRun. A repeated runId returns the first run."""
    prior = db.query(models.IngestRun).filter(models.IngestRun.runId == run_id).first()
    if prior is not None:
        return prior
    started = utc_now()
    clean, errors = [], []
    cells = water_cells() if any(isinstance(r, dict) and r.get("type") in CELL_TYPES for r in records) else None
    for i, raw in enumerate(records):
        try:
            if not isinstance(raw, dict):
                raise ValueError("record must be an object")
            rec = _validate(raw, cells)
            if version and not rec.get("modelVersion"):
                rec["modelVersion"] = version
            clean.append(rec)
        except ValueError as err:
            errors.append({"index": i, "externalId": raw.get("externalId") if isinstance(raw, dict) else None,
                           "reason": str(err)[:200]})
    src = db.get(models.Source, source_id)
    try:
        counts = upsert_events(db, source_id, clean, now=started)
        status = "ok" if not errors else ("partial" if clean else "failed")
        if src is not None:
            if status != "failed":
                src.lastSuccessAt, src.lastError = utc_now(), None
                src.version = version or src.version
            else:
                src.lastError = "; ".join(e["reason"] for e in errors[:3])
    except Exception as err:  # a database error: keep the run, report it
        db.rollback()
        counts = {"created": 0, "merged": 0, "updated": 0, "skipped": 0}
        status = "failed"
        errors = [{"index": None, "externalId": None, "reason": f"server error: {type(err).__name__}"}] + errors
        src = db.get(models.Source, source_id)
        if src is not None:
            src.lastError = errors[0]["reason"]
    run = models.IngestRun(
        id=f"RUN-{uuid4().hex[:10].upper()}", sourceId=source_id, runId=run_id, status=status, startedAt=started,
        finishedAt=utc_now(), received=len(records), rejected=len([e for e in errors if e["index"] is not None]),
        errors=errors[:MAX_ERRORS], **counts,
    )
    db.add(run)
    db.flush()
    return run


# --- Verdicts (shared by /api/events/{id}/verdicts and /api/field-reports) -----------------------

VERDICT_STATE = {
    "FIRE": {"FIRE": "RESOLVED", "NO_FIRE": "FALSE_ALARM", "CANNOT_REACH": "VERIFYING"},
    "WATER": {"DRY": "RESOLVED", "LOW": "RESOLVED", "OK": "FALSE_ALARM"},
    "FOREST": {"CLEARED": "RESOLVED", "NATURAL": "FALSE_ALARM", "CANNOT_REACH": "VERIFYING"},
}


def apply_verdict(db: Session, user: models.User, ev: models.Event, verdict: str, note: str = "",
                  client_id: str | None = None, offline_created_at: str | None = None) -> models.Verdict:
    """Record a person's verdict on an open event and move its state. Caller checks area and openness."""
    from backend.app.core import auth

    row = models.Verdict(
        id=f"VRD-{uuid4().hex[:10].upper()}", eventId=ev.id, verdict=verdict, note=(note or "").strip(),
        userId=user.id, username=user.username, role=user.role, at=utc_now(),
        offlineCreatedAt=offline_created_at, clientId=client_id,
        modelVersion=ev.modelVersion, confidenceAtTime=ev.confidence,
    )
    db.add(row)
    ev.state, ev.updatedAt = VERDICT_STATE[ev.family][verdict], row.at
    auth.audit(db, user, "EVENT_VERDICT", "event", ev.id, ev.reserve, f"{verdict} → {ev.state}")
    return row


def event_for_field_report(db: Session, alert_id: str | None, cell_id: str | None) -> models.Event | None:
    """The open event a field report is about: the event holding that alert, or the open water event of that cell."""
    E = models.Event
    if alert_id:
        link = db.query(models.EventSource).filter(models.EventSource.externalId == alert_id).first()
        ev = db.get(E, link.eventId) if link else None
    elif cell_id:
        ev = (db.query(E).filter(E.family == "WATER", E.cellId == cell_id, E.state.notin_(CLOSED))
              .order_by(E.observedAt.desc()).first())
    else:
        ev = None
    return ev if ev is not None and ev.state not in CLOSED else None


# --- Records from the ML output files ---------------------------------------------------------


def _file_key(name: str) -> tuple[str, str] | None:
    path, kind = ml_outputs.resolve(name)
    if path is None:
        return None
    return hashlib.sha256(path.read_bytes()).hexdigest()[:12], kind


def fire_records(alerts: list[dict], version: str) -> list[dict]:
    """The latest fire season's verified-alert file rows as fire_hotspot records."""
    if not alerts:
        return []
    season = max(a["date"][:4] for a in alerts)
    out = []
    for a in alerts:
        if not a["date"].startswith(season):
            continue
        words = {"verified": "verified", "uncertain": "uncertain", "likely_false": "likely false"}[a["label"]]
        out.append({
            "externalId": a["id"], "type": "fire_hotspot", "observedAt": a["date"],
            "lat": a["lat"], "lng": a["lng"],
            "title": f"Fire alert, {words} ({round(a['p_fire'] * 100)}%)",
            "confidence": a["p_fire"], "confidenceLow": a["ci_low"], "confidenceHigh": a["ci_high"],
            "confidenceMethod": "venn_abers", "label": a["label"], "modelVersion": version,
            "details": {"alertId": a["id"], "satellite": a.get("source"), "reasons": a.get("top_reasons", [])},
        })
    return out


def water_records(grid: dict, version: str) -> list[dict]:
    """1 km cells whose water may halve within the 32-day horizon. Location = cell centre, never a source."""
    out = []
    for f in grid.get("features", []):
        p = f["properties"]
        days = p.get("days_to_dry")
        if days is None or not 0 < days <= WATER_HORIZON_DAYS:
            continue
        ring = f["geometry"]["coordinates"][0][:-1]
        lat = round(sum(pt[1] for pt in ring) / len(ring), 4)
        lng = round(sum(pt[0] for pt in ring) / len(ring), 4)
        out.append({
            "externalId": f"{p['cell_id']}:{p['week']}", "type": "water_dryup_risk", "observedAt": _week_start(p["week"]),
            "lat": lat, "lng": lng, "cellId": p["cell_id"],
            "title": f"Water may halve in {days} days ({p['cell_id']})",
            "confidence": p["stress_0_1"], "confidenceMethod": "split_conformal", "modelVersion": version,
            "details": {"cellId": p["cell_id"], "daysToDry": days, "ciDays": p.get("ci_days"),
                        "stress": p["stress_0_1"], "week": p["week"]},
        })
    return out


def stress_records(grid: dict, version: str) -> list[dict]:
    """Severe cells (the most stressed STRESS_MAX_PER_RESERVE per reserve) as dry_season_stress events."""
    by_res: dict[str, list] = {}
    for f in grid.get("features", []):
        p = f["properties"]
        if p.get("level") == "severe" and p.get("index") is not None:
            by_res.setdefault(p["reserve"], []).append(f)
    out = []
    for feats in by_res.values():
        for f in sorted(feats, key=lambda f: (-f["properties"]["index"], f["properties"]["cell_id"]))[
                :STRESS_MAX_PER_RESERVE]:
            p = f["properties"]
            comps = {k: v for k, v in (p.get("components") or {}).items() if v is not None}
            top = max(comps, key=comps.get) if comps else None
            out.append({
                "externalId": f"{p['cell_id']}:{grid.get('period')}", "type": "dry_season_stress",
                "observedAt": grid["issueDate"], "lat": 0.0, "lng": 0.0, "cellId": p["cell_id"],
                "title": f"Severe dry-season stress ({p['cell_id']})", "confidence": p["index"],
                "confidenceMethod": "empirical_percentile", "modelVersion": grid.get("modelVersion") or version,
                "details": {"cellId": p["cell_id"], "period": grid.get("period"), "components": p.get("components"),
                            "forecast": p.get("forecast"), "topComponent": top},
            })
    return out


def clearing_records(alerts: list[dict], version: str) -> list[dict]:
    """Recent clearing alerts as clearing_alert events (CLEARING_MAX_PER_RESERVE per reserve, newest then largest)."""
    if not alerts:
        return []
    latest = max(date.fromisoformat(a["date"]) for a in alerts)
    cutoff = (latest - timedelta(days=CLEARING_RECENT_DAYS)).isoformat()
    by_res: dict[str, list[dict]] = {}
    for a in alerts:
        if a["date"] >= cutoff:
            by_res.setdefault(a["reserve"], []).append(a)
    label_map = {"likely_clearing": "verified", "uncertain": "uncertain", "likely_natural": "likely_false"}
    out = []
    for items in by_res.values():
        for a in sorted(items, key=lambda a: (a["date"], a["area_ha"], a["id"]), reverse=True)[:CLEARING_MAX_PER_RESERVE]:
            lab = label_map.get(a["label"])
            what = {"verified": "likely clearing", "uncertain": "uncertain", "likely_false": "likely natural"}.get(
                lab, "unverified")
            out.append({
                "externalId": a["id"], "type": "clearing_alert", "observedAt": a["date"], "lat": a["lat"],
                "lng": a["lng"], "title": f"Vegetation loss {a['area_ha']:.1f} ha, {what}",
                "confidence": a.get("p_clearing"), "confidenceLow": a.get("ci_low"),
                "confidenceHigh": a.get("ci_high"),
                "confidenceMethod": "venn_abers" if lab else None, "label": lab, "modelVersion": version,
                "details": {"alertId": a["id"], "areaHa": a["area_ha"], "gladAgrees": bool(a.get("glad_agrees")),
                            "reasons": a.get("top_reasons", []), "label": a["label"]},
            })
    return out


def _week_start(week: str) -> str:
    y, w = week.split("-W")
    return date.fromisocalendar(int(y), int(w), 1).isoformat()


def seed_sources(db: Session) -> None:
    have = {s.id for s in db.query(models.Source).all()}
    for sid, kind, name, every in SOURCES:
        if sid not in have:
            db.add(models.Source(id=sid, kind=kind, name=name, expectedEveryMinutes=every))
    db.flush()


def seed_geo_units(db: Session) -> None:
    """Reserves with outlines; ranges and beats (no outline yet) from the beats table and role accounts."""
    from backend.app.core.auth import parse_sector
    from backend.app.main import DEMO_USERS

    have = {u.id for u in db.query(models.GeoUnit.id).all()}

    def add(**kw):
        if kw["id"] not in have:
            db.add(models.GeoUnit(**kw))
            have.add(kw["id"])

    for name, bbox, geom in reserve_outlines():
        add(id=f"RES-{slug(name)}", kind="RESERVE", name=name, parentId=None, reserve=name, bbox=list(bbox),
            geometry=simplify_geometry(geom), source="OpenStreetMap (ODbL), simplified to ~100 m")
    ranges = {(r[3], r[4]) for r in DEMO_USERS if r[3] and r[4]}
    beats = []
    for b in db.query(models.Beat).all():
        reserve, range_name = parse_sector(b.sector)
        if reserve and range_name:
            ranges.add((reserve, range_name))
            beats.append((b, reserve, range_name))
    for reserve, range_name in sorted(ranges):
        add(id=f"RNG-{slug(reserve)}-{slug(range_name)}", kind="RANGE", name=range_name,
            parentId=f"RES-{slug(reserve)}", reserve=reserve, rangeName=range_name, source="sector names")
    for b, reserve, range_name in beats:
        add(id=b.id, kind="BEAT", name=b.name, parentId=f"RNG-{slug(reserve)}-{slug(range_name)}",
            reserve=reserve, rangeName=range_name, source="beats table")
    db.flush()


def load_ml_events(db: Session) -> dict:
    """Load the fire and water output files as events; skipped when the file hasn't changed since last time."""
    seed_sources(db)
    result = {}
    jobs = [
        ("fire-verifier", "alerts_verified.json", lambda data, v: fire_records(data, v)),
        ("water-dryup", "water_grid.geojson", lambda data, v: water_records(data, v)),
        ("stress", "stress_grid.geojson", lambda data, v: stress_records(data, v)),
        ("clearing-verifier", "clearing_verified.json", lambda data, v: clearing_records(data, v)),
    ]
    for source_id, name, to_records in jobs:
        key = _file_key(name)
        src = db.get(models.Source, source_id)
        if key is None or src.dataKey == key[0]:
            continue
        version = f"{source_id}@{key[0][:8]}" + ("-mock" if key[1] == "mock" else "")
        run = ingest(db, source_id, f"{source_id}:file:{key[0]}", to_records(ml_outputs.load(name), version), version)
        result[source_id] = {k: getattr(run, k) for k in ("created", "merged", "updated", "skipped", "rejected")}
        src.dataKey = key[0]
    db.flush()
    return result


def backfill_label_counts(db: Session) -> int:
    """Fire events loaded before labelCounts existed: rebuild it from their alerts' labels. Returns events fixed."""
    todo = [e for e in db.query(models.Event).filter(models.Event.family == "FIRE").all()
            if "labelCounts" not in (e.details or {})]
    if not todo:
        return 0
    labels = {a["id"]: a["label"] for a in (ml_outputs.load("alerts_verified.json") or [])}
    links: dict[str, list[str]] = {}
    for row in db.query(models.EventSource).filter(models.EventSource.eventId.in_([e.id for e in todo])).all():
        links.setdefault(row.eventId, []).append(row.externalId)
    for ev in todo:
        for ext in links.get(ev.id, []):
            _count_label(ev, labels.get(ext))
        if "labelCounts" not in (ev.details or {}):
            ev.details = {**(ev.details or {}), "labelCounts": {}}
    db.flush()
    return len(todo)


def seed_events(db: Session) -> dict:
    seed_geo_units(db)
    result = load_ml_events(db)
    backfill_label_counts(db)
    db.commit()
    return result
