"""Read the ML output files (ml/outputs/, see ml/CONTRACT.md) for the API and the confidence engine.

Each file is read from its real version when it exists (e.g. alerts_verified.json, written by
`python -m fire_verifier.train`) and otherwise from its mock (mock_alerts_verified.json), so the
app works before and after the models run. Files are re-read only when they change on disk.
"""

from __future__ import annotations

import json
import math
import os
from datetime import date
from pathlib import Path
from threading import Lock

REPO_DIR = Path(__file__).resolve().parents[3]
DEFAULT_OUTPUTS = REPO_DIR / "ml" / "outputs"
FILES = ("alerts_verified.json", "water_grid.geojson", "tanker_list.json")

_cache: dict[Path, tuple[float, object]] = {}
_lock = Lock()


def outputs_dir() -> Path:
    """ML outputs folder; VANADRISHTI_ML_OUTPUTS overrides it (tests, deployments)."""
    return Path(os.environ.get("VANADRISHTI_ML_OUTPUTS", DEFAULT_OUTPUTS))


def resolve(name: str) -> tuple[Path | None, str]:
    """(path, "real" | "mock" | "missing") for one contract file."""
    base = outputs_dir()
    real, mock = base / name, base / f"mock_{name}"
    if real.exists():
        return real, "real"
    if mock.exists():
        return mock, "mock"
    return None, "missing"


def load(name: str):
    """Parsed JSON of a contract file (real, else mock); None if neither exists."""
    path, _ = resolve(name)
    if path is None:
        return None
    mtime = path.stat().st_mtime
    with _lock:
        hit = _cache.get(path)
        if hit and hit[0] == mtime:
            return hit[1]
    data = json.loads(path.read_text(encoding="utf-8"))
    with _lock:
        _cache[path] = (mtime, data)
    return data


def km_between(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    a = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lng2 - lng1) / 2) ** 2
    return 2 * 6371.0 * math.asin(math.sqrt(a))


def match_alert(lat: float, lng: float, when: date | None, alerts: list[dict] | None,
                max_km: float = 1.0, max_days: int = 1) -> dict | None:
    """Nearest verified alert within max_km (and max_days of `when`, if given)."""
    best, best_km = None, max_km
    for a in alerts or []:
        if when is not None:
            try:
                if abs((date.fromisoformat(a["date"]) - when).days) > max_days:
                    continue
            except (KeyError, ValueError):
                continue
        d = km_between(lat, lng, a["lat"], a["lng"])
        if d <= best_km:
            best, best_km = a, d
    return best
