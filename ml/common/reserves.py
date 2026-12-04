"""The five Western Ghats reserves and how to get their boundaries in Earth Engine.

One place for reserve names, WDPA name patterns and the study bounding box, so the
water audit, fire verifier and water forecast all use identical boundaries.
"""

from __future__ import annotations

from dataclasses import dataclass

WDPA = "WCMC/WDPA/current/polygons"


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


def reserve_geometry(spec: ReserveSpec, boundaries_asset: str | None = None):
    """Dissolved Earth Engine geometry for a reserve, plus the matched boundary names."""
    import ee  # lazy: everything else in this module works without Earth Engine

    if boundaries_asset:
        fc = ee.FeatureCollection(boundaries_asset).filter(ee.Filter.eq("reserve", spec.name))
        names = [spec.name]
    else:
        name_filter = ee.Filter.Or(*[ee.Filter.stringContains("NAME", p) for p in spec.wdpa_name_patterns])
        fc = (
            ee.FeatureCollection(WDPA)
            .filter(ee.Filter.eq("ISO3", "IND"))
            .filter(ee.Filter.eq("SUB_LOC", spec.state_code))
            .filter(name_filter)
        )
        names = sorted(set(fc.aggregate_array("NAME").getInfo()))
    if fc.size().getInfo() == 0:
        raise RuntimeError(
            f"No boundary polygons matched {spec.name!r}. Check the WDPA name patterns or pass --boundaries."
        )
    return fc.geometry().dissolve(maxError=10), names
