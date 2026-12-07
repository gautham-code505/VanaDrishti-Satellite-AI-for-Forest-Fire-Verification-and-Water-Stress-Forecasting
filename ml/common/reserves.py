"""The five Western Ghats reserves and how to get their boundaries in Earth Engine.

One place for reserve names, WDPA name patterns and the study bounding box, so the
water audit, fire verifier and water forecast all use identical boundaries.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path

WDPA = "WCMC/WDPA/current/polygons"
# Default boundaries: OpenStreetMap outlines (ODbL), made by ml/tools/fetch_reserve_boundaries.py.
# The public WDPA no longer holds India's national parks / sanctuaries / tiger reserves.
BOUNDARIES_FILE = Path(__file__).resolve().parent / "reserve_boundaries.geojson"


@dataclass(frozen=True)
class ReserveSpec:
    name: str
    code: str  # 3-letter prefix used in cell ids, e.g. MUD_0412
    wdpa_name_patterns: tuple[str, ...]
    state_code: str  # WDPA SUB_LOC, e.g. "IN-TN"


RESERVES: dict[str, ReserveSpec] = {
    "Mudumalai": ReserveSpec("Mudumalai", "MUD", ("Mudumalai",), "IN-TN"),
    "Sathyamangalam": ReserveSpec("Sathyamangalam", "SAT", ("Sathyamangalam",), "IN-TN"),
    # Anamalai Tiger Reserve = Indira Gandhi WLS / NP in WDPA naming.
    "Anamalai": ReserveSpec("Anamalai", "ANA", ("Anamalai", "Annamalai", "Indira Gandhi"), "IN-TN"),
    "Bandipur": ReserveSpec("Bandipur", "BAN", ("Bandipur",), "IN-KA"),
    # Nagarhole is gazetted as Rajiv Gandhi National Park.
    "Nagarhole": ReserveSpec("Nagarhole", "NAG", ("Nagarhole", "Rajiv Gandhi"), "IN-KA"),
}

# (west, south, east, north) in degrees, covering all five reserves with a small margin.
STUDY_BBOX = (75.85, 10.15, 77.55, 12.35)


def in_study_bbox(lat: float, lng: float) -> bool:
    west, south, east, north = STUDY_BBOX
    return south <= lat <= north and west <= lng <= east


def local_boundary(name: str, path: Path = BOUNDARIES_FILE) -> dict | None:
    """GeoJSON feature for a reserve from the bundled OSM boundary file, or None if absent."""
    if not path.exists():
        return None
    for feature in json.loads(path.read_text(encoding="utf-8"))["features"]:
        if feature["properties"]["reserve"] == name:
            return feature
    return None


def _in_ring(lng: float, lat: float, ring) -> bool:
    """Ray casting; edges are straight in lat/lng, matching ee.Geometry(..., geodesic=False)."""
    inside = False
    for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
        if (y1 > lat) != (y2 > lat) and lng < x1 + (lat - y1) * (x2 - x1) / (y2 - y1):
            inside = not inside
    return inside


def _in_geometry(lng: float, lat: float, geometry: dict) -> bool:
    polys = [geometry["coordinates"]] if geometry["type"] == "Polygon" else geometry["coordinates"]
    return any(_in_ring(lng, lat, poly[0]) and not any(_in_ring(lng, lat, hole) for hole in poly[1:]) for poly in polys)


def local_reserve_lookup(path: Path = BOUNDARIES_FILE):
    """Return a function (lat, lng) -> reserve name or None, using the bundled outlines, no Earth Engine.

    None when the bundled file is missing (callers then fall back to Earth Engine).
    """
    if not path.exists():
        return None
    features = json.loads(path.read_text(encoding="utf-8"))["features"]
    boxes = []
    for f in features:
        polys = [f["geometry"]["coordinates"]] if f["geometry"]["type"] == "Polygon" else f["geometry"]["coordinates"]
        xs = [pt[0] for poly in polys for pt in poly[0]]
        ys = [pt[1] for poly in polys for pt in poly[0]]
        boxes.append((min(xs), min(ys), max(xs), max(ys), f["properties"]["reserve"], f["geometry"]))

    def lookup(lat: float, lng: float) -> str | None:
        for west, south, east, north, name, geometry in boxes:
            if west <= lng <= east and south <= lat <= north and _in_geometry(lng, lat, geometry):
                return name
        return None

    return lookup


def reserve_geometry(spec: ReserveSpec, boundaries_asset: str | None = None):
    """Earth Engine geometry for a reserve, plus a description of where it came from.

    Order: --boundaries asset (property "reserve") > bundled OSM file > WDPA name match (fallback).
    """
    import ee  # lazy: everything else in this module works without Earth Engine

    if boundaries_asset:
        fc = ee.FeatureCollection(boundaries_asset).filter(ee.Filter.eq("reserve", spec.name))
        names = [spec.name]
    elif (feature := local_boundary(spec.name)) is not None:
        props = feature["properties"]
        geometry = ee.Geometry(feature["geometry"], "EPSG:4326", False)  # geodesic=False: planar lat/lng edges
        return geometry, [f"OSM {props['osm_id']} {props.get('osm_name') or ''}".strip()]
    else:
        # WDPA's SUB_LOC is empty for these areas, so match by name inside the study box instead.
        name_filter = ee.Filter.Or(*[ee.Filter.stringContains("NAME", p) for p in spec.wdpa_name_patterns])
        fc = (
            ee.FeatureCollection(WDPA)
            .filterBounds(ee.Geometry.Rectangle(list(STUDY_BBOX)))
            .filter(ee.Filter.eq("ISO3", "IND"))
            .filter(name_filter)
        )
        names = sorted(set(fc.aggregate_array("NAME").getInfo()))
    if fc.size().getInfo() == 0:
        raise RuntimeError(
            f"No boundary polygons matched {spec.name!r}. Run ml/tools/fetch_reserve_boundaries.py or pass --boundaries."
        )
    return fc.geometry().dissolve(maxError=10), names
