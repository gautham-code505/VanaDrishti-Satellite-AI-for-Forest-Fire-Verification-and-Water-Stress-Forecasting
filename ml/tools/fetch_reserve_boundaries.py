"""Fetch the five reserve outlines from OpenStreetMap and save them as ml/common/reserve_boundaries.geojson.

Why OSM: since ~2021 the public WDPA (WCMC/WDPA/current/polygons) no longer carries India's national
parks, wildlife sanctuaries or tiger reserves - only reserve forests and eco-sensitive-zone rings - so
none of our five reserves can be matched there. OSM maps all five as protected areas.

Run from the repo root (needs internet, 5 small requests to Nominatim, ~10 s):
    python ml/tools/fetch_reserve_boundaries.py

Cite as: (c) OpenStreetMap contributors, ODbL 1.0. Outlines are simplified to ~30 m (Douglas-Peucker)
to keep the file small; that is far below the 1 km cell size used everywhere downstream.
Reserve outlines are public; this file holds no water-source locations.
"""
from __future__ import annotations

import json
import math
import sys
import time
import urllib.parse
import urllib.request
from datetime import date
from pathlib import Path

OUT = Path(__file__).resolve().parents[1] / "common" / "reserve_boundaries.geojson"
NOMINATIM = "https://nominatim.openstreetmap.org/lookup"
USER_AGENT = "vanadrishti-research/0.1 (reserve boundary fetch)"
TOLERANCE_DEG = 0.0003  # ~30 m

# Fixed OSM object ids so the file is reproducible. W = way, R = relation.
OSM_IDS = {
    "Mudumalai": "W159049306",  # Mudumalai National Park (protect_class 2)
    "Sathyamangalam": "R4192204",  # Sathyamangalam WLS/Tiger Reserve
    "Anamalai": "R11278141",  # Anamalai Tiger Reserve
    "Bandipur": "W159049291",  # Bandipur National Park
    "Nagarhole": "R12154449",  # Nagarahole National Park
}


def _perp_dist(p, a, b) -> float:
    (x, y), (x1, y1), (x2, y2) = p, a, b
    dx, dy = x2 - x1, y2 - y1
    if dx == dy == 0:
        return math.hypot(x - x1, y - y1)
    t = max(0.0, min(1.0, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy)))
    return math.hypot(x - (x1 + t * dx), y - (y1 + t * dy))


def simplify(points: list, tol: float) -> list:
    """Douglas-Peucker on an open polyline (iterative, no recursion limit)."""
    if len(points) < 3:
        return points
    keep = [False] * len(points)
    keep[0] = keep[-1] = True
    stack = [(0, len(points) - 1)]
    while stack:
        i, j = stack.pop()
        best, idx = 0.0, None
        for k in range(i + 1, j):
            d = _perp_dist(points[k], points[i], points[j])
            if d > best:
                best, idx = d, k
        if idx is not None and best > tol:
            keep[idx] = True
            stack += [(i, idx), (idx, j)]
    return [p for p, k in zip(points, keep) if k]


def simplify_ring(ring: list, tol: float) -> list | None:
    out = simplify(ring, tol)
    if out[0] != out[-1]:
        out.append(out[0])
    return [[round(x, 6), round(y, 6)] for x, y in out] if len(out) >= 4 else None


def simplify_geometry(geom: dict, tol: float) -> dict:
    polys = [geom["coordinates"]] if geom["type"] == "Polygon" else geom["coordinates"]
    out = []
    for poly in polys:
        rings = [r for r in (simplify_ring(r, tol) for r in poly) if r]
        if rings:
            out.append(rings)
    return {"type": "Polygon", "coordinates": out[0]} if len(out) == 1 else {"type": "MultiPolygon", "coordinates": out}


def fetch(osm_id: str) -> dict:
    query = urllib.parse.urlencode({"osm_ids": osm_id, "format": "geojson", "polygon_geojson": 1})
    req = urllib.request.Request(f"{NOMINATIM}?{query}", headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=60) as resp:
        features = json.load(resp)["features"]
    if not features or features[0]["geometry"]["type"] not in ("Polygon", "MultiPolygon"):
        raise RuntimeError(f"OSM {osm_id}: no polygon returned")
    return features[0]


def main() -> int:
    features = []
    for reserve, osm_id in OSM_IDS.items():
        src = fetch(osm_id)
        features.append(
            {
                "type": "Feature",
                "properties": {"reserve": reserve, "osm_id": osm_id, "osm_name": src["properties"].get("name")},
                "geometry": simplify_geometry(src["geometry"], TOLERANCE_DEG),
            }
        )
        print(f"{reserve}: {osm_id} {src['properties'].get('name')}", file=sys.stderr)
        time.sleep(1.1)  # Nominatim usage policy: max 1 request / second
    fc = {
        "type": "FeatureCollection",
        "source": "(c) OpenStreetMap contributors, ODbL 1.0, via Nominatim",
        "accessed": date.today().isoformat(),
        "simplify_tolerance_deg": TOLERANCE_DEG,
        "features": features,
    }
    OUT.write_text(json.dumps(fc, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"Wrote {OUT}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
