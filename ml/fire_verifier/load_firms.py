"""Load NASA FIRMS VIIRS active-fire alerts for the five reserves (dry seasons 2019–2025).

Two ways to get the raw data:
  1. FIRMS area API (needs a free MAP_KEY from https://firms.modaps.eosdis.nasa.gov/api/map_key/):
         set FIRMS_MAP_KEY=<key>     (PowerShell: $env:FIRMS_MAP_KEY = "<key>")
         python -m fire_verifier.load_firms
     Each API answer is cached in ml/data/raw/firms/, so re-runs and interrupted runs cost nothing.
  2. CSVs you already downloaded from the FIRMS archive page:
         python -m fire_verifier.load_firms --csv path\\to\\fire_archive_SV-C2_*.csv path\\to\\fire_archive_J1V-C2_*.csv

Output: ml/outputs/firms_alerts.csv, one row per alert inside the study bounding box, de-duplicated,
with a stable id FIRMS_<YYYYMMDD>_<NNNN>. Reserve membership is decided later in Earth Engine with
the bundled OSM reserve polygons (build_dataset.py). Alert locations are public FIRMS data (CONTRACT.md allows
exact alert lat/lng, rounded to 3 decimals).

  python -m fire_verifier.load_firms --dry-run    # synthetic alerts, no network
"""

from __future__ import annotations

import argparse
import csv
import io
import os
import random
import re
import sys
import time
import urllib.request
from dataclasses import dataclass
from datetime import date, timedelta
from pathlib import Path
from typing import Iterable, Iterator, Sequence

if __package__ in (None, ""):  # run by file path, e.g. python ml\fire_verifier\load_firms.py: make ml/ importable
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from common.reserves import STUDY_BBOX, in_study_bbox

ML_DIR = Path(__file__).resolve().parents[1]
RAW_DIR = ML_DIR / "data" / "raw" / "firms"
OUT_CSV = ML_DIR / "outputs" / "firms_alerts.csv"
DRY_RUN_CSV = ML_DIR / "outputs" / "firms_alerts_dryrun.csv"  # never mixed with real data

API = "https://firms.modaps.eosdis.nasa.gov/api/area/csv/{key}/{source}/{bbox}/{days}/{start}"
API_MAX_DAYS = 5  # FIRMS area API limit per request
# Standard-processing (science quality) VIIRS; NOAA-20 starts in 2018.
DEFAULT_SOURCES = ("VIIRS_SNPP_SP", "VIIRS_NOAA20_SP")
YEARS = tuple(range(2019, 2026))
SEASON = ((1, 1), (5, 31))  # Western Ghats fire season sits inside Jan–May
REQUEST_PAUSE_S = 1.0  # stay well under the API transaction limit

FIELDS = [
    "id", "lat", "lng", "date", "time", "source", "satellite",
    "frp", "bright_ti4", "bright_ti5", "scan", "track", "confidence", "daynight",
]
CONFIDENCE_CODES = {"l": "low", "n": "nominal", "h": "high", "low": "low", "nominal": "nominal", "high": "high"}


MAX_CONSECUTIVE_FAILURES = 5
MAP_KEY_RE = re.compile(r"^[0-9a-fA-F]{32}$")


def clean_map_key(raw: str | None) -> str:
    """Strip spaces/quotes around a FIRMS MAP_KEY and check its shape. Never echoes the key."""
    if not raw or not raw.strip().strip("'\"").strip():
        raise ValueError("set FIRMS_MAP_KEY (free key: https://firms.modaps.eosdis.nasa.gov/api/map_key/) or use --csv")
    key = raw.strip().strip("'\"").strip()
    if key.upper() in ("YOUR_KEY", "<KEY>", "PASTE_KEY_WITH_NO_SPACES"):
        raise ValueError("FIRMS_MAP_KEY is still the placeholder from the instructions: paste your real key")
    if not MAP_KEY_RE.match(key):
        raise ValueError(
            f"FIRMS_MAP_KEY does not look like a MAP_KEY (expected 32 letters/digits, got {len(key)} characters). "
            "Copy it again from the FIRMS e-mail, with nothing before or after it."
        )
    return key


def redact(text: str, key: str) -> str:
    """Remove the key from any message before printing it (error text can contain the URL)."""
    return text.replace(key, "<MAP_KEY>") if key else text


@dataclass(frozen=True)
class Alert:
    lat: float
    lng: float
    date: str  # YYYY-MM-DD
    time: str  # HHMM UTC
    source: str
    satellite: str
    frp: float
    bright_ti4: float
    bright_ti5: float
    scan: float
    track: float
    confidence: str  # low / nominal / high
    daynight: str  # D / N

    @property
    def key(self) -> tuple:
        # Same pixel, same overpass, same satellite = same detection (API windows can overlap).
        return (self.lat, self.lng, self.date, self.time, self.satellite)


# --- Pure helpers (tested) ----------------------------------------------------


def date_windows(years: Iterable[int] = YEARS, season=SEASON, max_days: int = API_MAX_DAYS) -> Iterator[tuple[date, int]]:
    """(start_date, n_days) windows covering each season with no gaps or overlaps."""
    (m0, d0), (m1, d1) = season
    for year in years:
        day, last = date(year, m0, d0), date(year, m1, d1)
        while day <= last:
            n = min(max_days, (last - day).days + 1)
            yield day, n
            day += timedelta(days=n)


def parse_rows(text: str, source: str) -> list[Alert]:
    """Parse a FIRMS VIIRS CSV (API or archive format) into alerts inside the study bbox."""
    alerts = []
    reader = csv.DictReader(io.StringIO(text))
    # API errors ("Invalid MAP_KEY.", rate limits) come back as plain text with no CSV header.
    if not reader.fieldnames or "latitude" not in reader.fieldnames:
        raise ValueError(f"Unexpected FIRMS response for {source}: {text[:200]!r}")
    for row in reader:
        lat, lng = round(float(row["latitude"]), 3), round(float(row["longitude"]), 3)
        if not in_study_bbox(lat, lng):
            continue
        conf = CONFIDENCE_CODES.get(str(row.get("confidence", "")).strip().lower())
        if conf is None:
            continue  # MODIS-style numeric confidence: not a VIIRS row
        alerts.append(
            Alert(
                lat=lat,
                lng=lng,
                date=row["acq_date"],
                time=str(row["acq_time"]).zfill(4),
                source=source,
                satellite=row.get("satellite", ""),
                frp=float(row.get("frp") or 0.0),
                bright_ti4=float(row.get("bright_ti4") or 0.0),
                bright_ti5=float(row.get("bright_ti5") or 0.0),
                scan=float(row.get("scan") or 0.0),
                track=float(row.get("track") or 0.0),
                confidence=conf,
                daynight=row.get("daynight", ""),
            )
        )
    return alerts


def dedupe_and_number(alerts: Iterable[Alert]) -> list[dict]:
    """Drop duplicate detections, sort, and assign ids FIRMS_<YYYYMMDD>_<NNNN> (counter per day)."""
    unique = {a.key: a for a in alerts}
    ordered = sorted(unique.values(), key=lambda a: (a.date, a.time, a.lat, a.lng, a.satellite))
    rows, per_day = [], {}
    for a in ordered:
        per_day[a.date] = per_day.get(a.date, 0) + 1
        rows.append({
            "id": f"FIRMS_{a.date.replace('-', '')}_{per_day[a.date]:04d}",
            "lat": a.lat, "lng": a.lng, "date": a.date, "time": a.time, "source": a.source,
            "satellite": a.satellite, "frp": a.frp, "bright_ti4": a.bright_ti4, "bright_ti5": a.bright_ti5,
            "scan": a.scan, "track": a.track, "confidence": a.confidence, "daynight": a.daynight,
        })
    return rows


def write_alerts(rows: Sequence[dict], path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="", encoding="utf-8") as fh:
        writer = csv.DictWriter(fh, fieldnames=FIELDS)
        writer.writeheader()
        writer.writerows(rows)


def read_alerts(path: Path) -> list[dict]:
    with path.open(encoding="utf-8") as fh:
        rows = list(csv.DictReader(fh))
    for r in rows:
        for k in ("lat", "lng", "frp", "bright_ti4", "bright_ti5", "scan", "track"):
            r[k] = float(r[k])
    return rows


def synthetic_alerts(seed: int = 42, n: int = 400) -> list[Alert]:
    """Plausible fake alerts for --dry-run (no network)."""
    rng = random.Random(seed)
    west, south, east, north = STUDY_BBOX
    out = []
    for _ in range(n):
        d = date(rng.choice(YEARS), rng.randint(1, 5), rng.randint(1, 28))
        out.append(Alert(
            lat=round(rng.uniform(south, north), 3), lng=round(rng.uniform(west, east), 3),
            date=d.isoformat(), time=rng.choice(["0748", "0812", "2006", "2024"]),
            source=rng.choice(DEFAULT_SOURCES), satellite=rng.choice(["N", "N20"]),
            frp=round(rng.lognormvariate(1.5, 0.9), 2), bright_ti4=round(rng.uniform(300, 367), 2),
            bright_ti5=round(rng.uniform(285, 310), 2), scan=0.4, track=0.4,
            confidence=rng.choice(["low", "nominal", "nominal", "high"]), daynight=rng.choice("DN"),
        ))
    return out


# --- Network --------------------------------------------------------------------


def fetch_window(key: str, source: str, start: date, days: int, cache_dir: Path = RAW_DIR) -> str:
    """One FIRMS API call, cached on disk. The cache file name never contains the key."""
    cache = cache_dir / source / f"{start.isoformat()}_{days}d.csv"
    if cache.exists():
        return cache.read_text(encoding="utf-8")
    bbox = ",".join(str(v) for v in STUDY_BBOX)
    url = API.format(key=key, source=source, bbox=bbox, days=days, start=start.isoformat())
    with urllib.request.urlopen(url, timeout=60) as resp:  # noqa: S310 (fixed https host)
        text = resp.read().decode("utf-8")
    parse_rows(text, source)  # raises on an error message, so bad answers are never cached
    cache.parent.mkdir(parents=True, exist_ok=True)
    cache.write_text(text, encoding="utf-8")
    time.sleep(REQUEST_PAUSE_S)
    return text


def source_from_filename(path: Path) -> str:
    name = path.name.upper()
    if "J1V" in name or "NOAA20" in name:
        return "VIIRS_NOAA20_SP"
    if "J2V" in name or "NOAA21" in name:
        return "VIIRS_NOAA21_NRT"
    return "VIIRS_SNPP_SP"


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Load FIRMS VIIRS alerts for the five reserves.")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--csv", nargs="+", type=Path, help="FIRMS archive CSVs instead of the API")
    mode.add_argument("--dry-run", action="store_true", help="synthetic alerts, no network")
    parser.add_argument("--sources", nargs="+", default=list(DEFAULT_SOURCES))
    parser.add_argument("--years", nargs="+", type=int, default=list(YEARS))
    parser.add_argument("--out", type=Path, help="default ml/outputs/firms_alerts[_dryrun].csv")
    args = parser.parse_args(argv)
    args.out = args.out or (DRY_RUN_CSV if args.dry_run else OUT_CSV)

    alerts: list[Alert] = []
    if args.dry_run:
        alerts = synthetic_alerts()
    elif args.csv:
        for path in args.csv:
            alerts += parse_rows(path.read_text(encoding="utf-8"), source_from_filename(path))
    else:
        try:
            key = clean_map_key(os.environ.get("FIRMS_MAP_KEY"))
        except ValueError as err:
            parser.error(str(err))
        windows = list(date_windows(args.years))
        streak = 0
        for source in args.sources:
            for i, (start, days) in enumerate(windows, 1):
                try:
                    alerts += parse_rows(fetch_window(key, source, start, days), source)
                    streak = 0
                except Exception as err:  # keep going; the cache makes a re-run resume here
                    streak += 1
                    print(f"[{source} {start}] failed: {redact(str(err), key)[:160]}", file=sys.stderr)
                    if streak >= MAX_CONSECUTIVE_FAILURES:
                        print(
                            f"Stopped: {streak} requests failed in a row, so something is wrong with the key, the network "
                            "or the FIRMS service (see the message above). Fix it and re-run; finished windows are cached. "
                            f"{args.out} was not changed.",
                            file=sys.stderr,
                        )
                        return 1
                if i % 20 == 0:
                    print(f"[{source}] {i}/{len(windows)} windows, {len(alerts)} alerts so far", file=sys.stderr)

    rows = dedupe_and_number(alerts)
    write_alerts(rows, args.out)
    print(f"Wrote {len(rows)} alerts to {args.out}", file=sys.stderr)
    return 0 if rows else 1


if __name__ == "__main__":
    raise SystemExit(main())
