"""Bundled OSM reserve outlines: present for all five reserves, sane areas, inside the study box, no extra data."""
import json
import math

import pytest

from common.reserves import BOUNDARIES_FILE, RESERVES, STUDY_BBOX, local_boundary
from tools.fetch_reserve_boundaries import simplify, simplify_geometry

# Published areas (km2) are 320-1,480 depending on core vs. full tiger reserve; OSM outlines must land in this range.
AREA_RANGE_KM2 = (250.0, 1_500.0)


def _rings(geometry):
    polys = [geometry["coordinates"]] if geometry["type"] == "Polygon" else geometry["coordinates"]
    return polys


def _ring_area_km2(ring):
    lat0 = sum(p[1] for p in ring) / len(ring)
    kx, ky = 111.32 * math.cos(math.radians(lat0)), 110.57
    return abs(sum(
        (ring[i][0] * kx) * (ring[i + 1][1] * ky) - (ring[i + 1][0] * kx) * (ring[i][1] * ky)
        for i in range(len(ring) - 1)
    )) / 2


def _area_km2(geometry):
    return sum(_ring_area_km2(p[0]) - sum(_ring_area_km2(h) for h in p[1:]) for p in _rings(geometry))


def test_file_has_exactly_the_five_reserves():
    fc = json.loads(BOUNDARIES_FILE.read_text(encoding="utf-8"))
    assert sorted(f["properties"]["reserve"] for f in fc["features"]) == sorted(RESERVES)
    assert "OpenStreetMap" in fc["source"]


@pytest.mark.parametrize("name", list(RESERVES))
def test_outline_is_closed_inside_bbox_with_plausible_area(name):
    feature = local_boundary(name)
    assert feature is not None
    assert feature["geometry"]["type"] in ("Polygon", "MultiPolygon")
    west, south, east, north = STUDY_BBOX
    for poly in _rings(feature["geometry"]):
        for ring in poly:
            assert ring[0] == ring[-1] and len(ring) >= 4
            assert all(west <= x <= east and south <= y <= north for x, y in ring)
    lo, hi = AREA_RANGE_KM2
    assert lo <= _area_km2(feature["geometry"]) <= hi


def test_only_expected_properties_are_stored():
    fc = json.loads(BOUNDARIES_FILE.read_text(encoding="utf-8"))
    for f in fc["features"]:
        assert set(f["properties"]) == {"reserve", "osm_id", "osm_name"}


def test_unknown_reserve_or_missing_file_returns_none(tmp_path):
    assert local_boundary("Kaziranga") is None
    assert local_boundary("Mudumalai", tmp_path / "missing.geojson") is None


def test_simplify_drops_collinear_points_and_keeps_corners():
    line = [[0, 0], [1, 0.00001], [2, 0], [2, 2]]
    assert simplify(line, 0.001) == [[0, 0], [2, 0], [2, 2]]


def test_simplify_geometry_keeps_square_closed():
    square = {"type": "Polygon", "coordinates": [[[0, 0], [0.5, 0], [1, 0], [1, 1], [0, 1], [0, 0]]]}
    out = simplify_geometry(square, 0.001)
    assert out["coordinates"][0] == [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]


# ---------- local point-in-reserve lookup ----------

from common.reserves import local_reserve_lookup  # noqa: E402


INSIDE = {  # (lat, lng) points well inside each OSM outline
    "Mudumalai": (11.58, 76.58), "Bandipur": (11.70, 76.55), "Nagarhole": (12.05, 76.12),
    "Anamalai": (10.31, 77.03), "Sathyamangalam": (11.53, 77.06),
}


def test_lookup_finds_point_inside_each_reserve_and_rejects_outside():
    lookup = local_reserve_lookup()
    assert set(INSIDE) == set(RESERVES)
    for name, (lat, lng) in INSIDE.items():
        assert lookup(lat, lng) == name
    assert lookup(13.0, 80.27) is None  # Chennai
    assert lookup(11.0, 76.95) is None  # Coimbatore city, between reserves


def test_lookup_respects_holes(tmp_path):
    square = [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]
    hole = [[4, 4], [6, 4], [6, 6], [4, 6], [4, 4]]
    fc = {"features": [{"properties": {"reserve": "X"}, "geometry": {"type": "Polygon", "coordinates": [square, hole]}}]}
    path = tmp_path / "b.geojson"
    path.write_text(json.dumps(fc))
    lookup = local_reserve_lookup(path)
    assert lookup(2, 2) == "X" and lookup(5, 5) is None and lookup(20, 20) is None
    assert local_reserve_lookup(tmp_path / "missing.geojson") is None
