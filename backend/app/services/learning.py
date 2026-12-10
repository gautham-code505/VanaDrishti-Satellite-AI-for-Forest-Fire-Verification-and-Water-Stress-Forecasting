"""Learning loop: field verdicts as labels, model registry, shadow vs live comparison, promotion gate.

See ml/CONTRACT.md, "Learning loop (M5)". The server never runs a model: shadow scores arrive with the events
(details.shadow), so the comparison here is prospective: verdicts filed after the shadow was registered.
"""

from __future__ import annotations

import json
from collections import defaultdict
from typing import Optional

import numpy as np
from sqlalchemy.orm import Session

from backend.app.core.auth import utc_now
from backend.app.models import models
from backend.app.services.events import REPO_DIR

MIN_LABELS = 30
MIN_PER_CLASS = 8
MAX_AUC_DROP = 0.02
N_BOOT = 2000
SEED = 42
LABEL_OF = {"FIRE": 1, "NO_FIRE": 0}
SEED_META = REPO_DIR / "ml" / "models" / "fire_verifier" / "meta.json"


# --- Labels -----------------------------------------------------------------------------------


def labels(db: Session, family: str = "FIRE", since: Optional[str] = None) -> tuple[list[dict], dict]:
    """One label per event from FIRE / NO_FIRE verdicts (latest wins; FIRE and NO_FIRE together = conflict)."""
    E, V = models.Event, models.Verdict
    rows = (db.query(V, E).join(E, E.id == V.eventId).filter(E.family == family)
            .order_by(V.at).all())
    by_event: dict[str, list] = defaultdict(list)
    events = {}
    cannot = 0
    for v, e in rows:
        if v.verdict == "CANNOT_REACH":
            cannot += 1
            continue
        if v.verdict in LABEL_OF:
            by_event[e.id].append(v)
            events[e.id] = e
    items, conflict = [], 0
    for eid, vs in by_event.items():
        if len({v.verdict for v in vs}) > 1 and len({v.userId for v in vs}) > 1:
            conflict += 1
            continue
        v, e = vs[-1], events[eid]
        if since and v.at[:10] < since:
            continue
        d = e.details or {}
        shadow = d.get("shadow") or {}
        src = (db.query(models.EventSource.externalId).filter(models.EventSource.eventId == e.id)
               .order_by(models.EventSource.externalId).first())
        items.append({
            "eventId": e.id, "externalId": src[0] if src else None, "observedAt": e.observedAt, "reserve": e.reserve,
            "rangeName": e.rangeName, "lat": e.lat, "lng": e.lng, "label": LABEL_OF[v.verdict], "verdictAt": v.at,
            "liveVersion": v.modelVersion or e.modelVersion,
            "liveP": v.confidenceAtTime if v.confidenceAtTime is not None else e.confidence,
            "shadowVersion": shadow.get("version"), "shadowP": shadow.get("pFire"),
            "features": d.get("features"),
        })
    items.sort(key=lambda r: (r["verdictAt"], r["eventId"]))
    counts = {"total": len(items), "fire": sum(r["label"] == 1 for r in items),
              "noFire": sum(r["label"] == 0 for r in items),
              "withFeatures": sum(r["features"] is not None for r in items),
              "dropped": {"cannotReach": cannot, "conflict": conflict}}
    return items, counts


# --- Registry ---------------------------------------------------------------------------------


def seed_live_model(db: Session) -> Optional[str]:
    """Register the committed bundle as the live FIRE model if no live model exists yet."""
    M = models.ModelVersion
    if db.query(M).filter(M.family == "FIRE", M.status == "live").first() or not SEED_META.exists():
        return None
    meta = json.loads(SEED_META.read_text(encoding="utf-8"))
    if db.get(M, meta["version"]) is None:
        db.add(M(version=meta["version"], family="FIRE", status="live", createdAt=meta.get("trained_at") or utc_now(),
                 promotedAt=meta.get("trained_at"), promotedBy="initial", promoteReason="First packaged model",
                 metrics={"meta": {k: meta[k] for k in ("n_fit", "n_cal", "training_data_sha256") if k in meta}},
                 card=""))
        db.commit()
    return meta["version"]


def active(db: Session, family: str = "FIRE") -> dict:
    M = models.ModelVersion
    live = db.query(M).filter(M.family == family, M.status == "live").first()
    shadow = db.query(M).filter(M.family == family, M.status == "shadow").first()
    return {"live": live.version if live else None, "shadow": shadow.version if shadow else None}


def register(db: Session, version: str, family: str, metrics: dict, card: str) -> tuple[models.ModelVersion, bool]:
    M = models.ModelVersion
    prior = db.get(M, version)
    if prior is not None:
        return prior, False
    for old in db.query(M).filter(M.family == family, M.status == "shadow").all():
        old.status = "retired"
    row = M(version=version, family=family, status="shadow", createdAt=utc_now(), metrics=metrics or {}, card=card or "")
    db.add(row)
    return row, True


# --- Comparison and gate ----------------------------------------------------------------------


def _brier(y: np.ndarray, p: np.ndarray) -> float:
    return float(np.mean((p - y) ** 2))


def _gain_ci(y: np.ndarray, p_live: np.ndarray, p_shadow: np.ndarray) -> tuple[float, float]:
    """95% paired bootstrap interval of Brier(live) − Brier(shadow)."""
    rng = np.random.default_rng(SEED)
    idx = rng.integers(0, len(y), (N_BOOT, len(y)))
    gains = np.mean((p_live[idx] - y[idx]) ** 2, axis=1) - np.mean((p_shadow[idx] - y[idx]) ** 2, axis=1)
    lo, hi = np.quantile(gains, [0.025, 0.975])
    return float(lo), float(hi)


def _r(x: Optional[float], n: int = 4) -> Optional[float]:
    return None if x is None else round(x, n)


def comparison(db: Session, family: str = "FIRE") -> Optional[dict]:
    M = models.ModelVersion
    shadow = db.query(M).filter(M.family == family, M.status == "shadow").first()
    live = db.query(M).filter(M.family == family, M.status == "live").first()
    if shadow is None or live is None:
        return None
    items, _ = labels(db, family)
    held = [r for r in items if r["shadowVersion"] == shadow.version and r["shadowP"] is not None
            and r["liveP"] is not None and r["verdictAt"] >= shadow.createdAt]
    y = np.array([r["label"] for r in held], dtype=float)
    pl = np.array([r["liveP"] for r in held], dtype=float)
    ps = np.array([r["shadowP"] for r in held], dtype=float)
    n, n_fire = len(held), int(y.sum()) if len(held) else 0
    out = {"shadowVersion": shadow.version, "liveVersion": live.version, "n": n, "nFire": n_fire,
           "nNoFire": n - n_fire, "minLabels": MIN_LABELS, "minPerClass": MIN_PER_CLASS,
           "brierLive": None, "brierShadow": None, "brierGain": None, "brierGainLow": None, "brierGainHigh": None,
           "agreeLive": None, "agreeShadow": None, "byRange": [],
           "cvAucDelta": (shadow.metrics or {}).get("cvAucDelta")}
    if n:
        out.update(brierLive=_r(_brier(y, pl)), brierShadow=_r(_brier(y, ps)),
                   brierGain=_r(_brier(y, pl) - _brier(y, ps)),
                   agreeLive=_r(float(np.mean((pl >= 0.5) == (y == 1))), 3),
                   agreeShadow=_r(float(np.mean((ps >= 0.5) == (y == 1))), 3))
        if n >= 2:
            lo, hi = _gain_ci(y, pl, ps)
            out.update(brierGainLow=_r(lo), brierGainHigh=_r(hi))
        groups = defaultdict(list)
        for i, r in enumerate(held):
            groups[r["rangeName"] or "Unrouted"].append(i)
        out["byRange"] = [{"rangeName": k, "n": len(ix),
                           "agreeLive": _r(float(np.mean((pl[ix] >= 0.5) == (y[ix] == 1))), 3),
                           "agreeShadow": _r(float(np.mean((ps[ix] >= 0.5) == (y[ix] == 1))), 3)}
                          for k, ix in sorted(groups.items())]
    out["gate"] = gate(out)
    return out


def gate(c: dict) -> dict:
    reasons = []
    if c["n"] < c["minLabels"]:
        reasons.append(f"Only {c['n']} field labels the shadow never trained on (need {c['minLabels']})")
    if min(c["nFire"], c["nNoFire"]) < c["minPerClass"]:
        reasons.append(f"Need at least {c['minPerClass']} fire and {c['minPerClass']} no-fire labels "
                       f"(have {c['nFire']} and {c['nNoFire']})")
    if c["brierGain"] is None or c["brierGain"] <= 0:
        reasons.append("Shadow is not more accurate than live on field labels (Brier score)")
    elif c["brierGainLow"] is None or c["brierGainLow"] <= 0:
        reasons.append("Shadow's gain is not clear yet: its 95% interval includes no gain")
    if c["cvAucDelta"] is None:
        reasons.append("Shadow has no cross-validation result")
    elif c["cvAucDelta"] < -MAX_AUC_DROP:
        reasons.append(f"Shadow is worse on satellite labels (ROC-AUC {c['cvAucDelta']:+.3f})")
    return {"passed": not reasons, "reasons": reasons}


def promote(db: Session, version: str, user: models.User, reason: str) -> models.ModelVersion:
    M = models.ModelVersion
    row = db.get(M, version)
    for old in db.query(M).filter(M.family == row.family, M.status == "live").all():
        old.status = "retired"
    row.status, row.promotedAt, row.promotedBy, row.promoteReason = "live", utc_now(), user.username, reason
    return row
