"""Week-1 water audit: how many small water bodies dry out in the dry season?

For each of five Nilgiri-landscape tiger reserves this script:

1. Builds monthly Feb–May composites of MNDWI = (B3 - B11) / (B3 + B11) from
   Sentinel-2 surface reflectance (COPERNICUS/S2_SR_HARMONIZED), cloud-masked
   with Cloud Score+ (cs_cdf >= CLOUD_SCORE_MIN), for every year 2018–2025.
2. Marks open water where the monthly median MNDWI > 0, on pixels with slope
   < 15° (Copernicus GLO-30 DEM). Steep pixels are dropped because terrain
   shadow is the main false-positive source for MNDWI in hilly forest.
3. Defines water bodies as 8-connected patches of the union of all monthly
   water masks ("ever wet in any Feb–May"), and keeps patches >= 0.1 ha.
4. For every body and year, compares water area in each of Mar/Apr/May with
   the February baseline. A body "loses >= 50%" in a year when any later month
   has <= half the February area. A month only counts when at least
   MIN_VALID_FRACTION of the body's footprint had a cloud-free observation,
   in both that month and February, so cloud gaps are not mistaken for drying.
5. Writes one CSV row per reserve. Only per-reserve aggregates leave Earth
   Engine: bodies come back as anonymous rows of areas, with geometry stripped
   server-side, and nothing location-bearing is written to disk.

Usage (run from ml/):
    python -m water_forecast.audit_week1 --dry-run                 # no Earth Engine: synthetic data, tests the pipeline
    earthengine authenticate                                       # once
    python -m water_forecast.audit_week1 --project <id> --check    # sign-in + boundary match only (fast)
    python -m water_forecast.audit_week1 --project <gcp-project-id>
    python -m water_forecast.audit_week1 --project <id> --reserves Bandipur Nagarhole

The last line printed is the paper decision: >= DECISION_THRESHOLD bodies losing
>= 50% in any dry season (all reserves together) -> water paper, else fire paper.

Reserve boundaries come from WDPA (WCMC/WDPA/current/polygons) by name match;
the matched WDPA names are printed so you can check them. Pass --boundaries
with your own FeatureCollection asset (property "reserve") to override.
"""

from __future__ import annotations

import argparse
import csv
import os
import random
import sys
from dataclasses import dataclass, field
from pathlib import Path
from typing import Iterable, Mapping, Sequence

# --- Parameters -------------------------------------------------------------

YEARS = list(range(2018, 2026))  # 2018–2025 inclusive
BASELINE_MONTH = 2  # February
LATER_MONTHS = (3, 4, 5)  # March–May
MONTHS = (BASELINE_MONTH, *LATER_MONTHS)

MNDWI_THRESHOLD = 0.0
MIN_BODY_AREA_M2 = 1_000.0  # 0.1 ha
MAX_SLOPE_DEG = 15.0
LOSS_THRESHOLD = 0.5  # ">= 50% area lost"
MIN_VALID_FRACTION = 0.8  # share of footprint that must be cloud-free
CLOUD_SCORE_MIN = 0.60  # Cloud Score+ cs_cdf; higher = clearer
SCALE_M = 20  # B11 native resolution
MAX_BODIES_PER_RESERVE = 5_000  # getInfo() feature limit guard
DECISION_THRESHOLD = 50  # bodies losing >= 50% -> water is the main paper
DRY_RUN_SEED = 42

S2_SR = "COPERNICUS/S2_SR_HARMONIZED"
CLOUD_SCORE_PLUS = "GOOGLE/CLOUD_SCORE_PLUS/V1/S2_HARMONIZED"
COPERNICUS_DEM = "COPERNICUS/DEM/GLO30"
WDPA = "WCMC/WDPA/current/polygons"


@dataclass(frozen=True)
class ReserveSpec:
    name: str
    wdpa_name_patterns: tuple[str, ...]
    state_code: str  # WDPA SUB_LOC, e.g. "IN-TN"


RESERVES: dict[str, ReserveSpec] = {
    "Mudumalai": ReserveSpec("Mudumalai", ("Mudumalai",), "IN-TN"),
    "Sathyamangalam": ReserveSpec("Sathyamangalam", ("Sathyamangalam",), "IN-TN"),
    # Anamalai Tiger Reserve = Indira Gandhi WLS / NP in WDPA naming.
    "Anamalai": ReserveSpec("Anamalai", ("Anamalai", "Annamalai", "Indira Gandhi"), "IN-TN"),
    "Bandipur": ReserveSpec("Bandipur", ("Bandipur",), "IN-KA"),
    # Nagarhole is gazetted as Rajiv Gandhi National Park.
    "Nagarhole": ReserveSpec("Nagarhole", ("Nagarhole", "Rajiv Gandhi"), "IN-KA"),
}

CSV_FIELDS = [
    "reserve",
    "status",
    "reserve_area_km2",
    "n_water_bodies",
    "water_area_ha",
    "n_bodies_assessable",
    "n_bodies_lost_50pct_any_year",
    "pct_assessable_lost_50pct",
    "years_with_data",
    *[f"n_lost_50pct_{y}" for y in YEARS],
]


# --- Pure analysis (no Earth Engine; unit-testable) --------------------------


def band(kind: str, year: int, month: int) -> str:
    """Property name for water ('w') or valid ('v') area of a body in a month."""
    return f"{kind}_{year}_{month:02d}"


def year_loss(body: Mapping[str, float], year: int) -> bool | None:
    """Did this body lose >= LOSS_THRESHOLD of its February area in `year`?

    Returns None when the year cannot be assessed (cloudy/missing February,
    no water in February, or no usable later month).
    """
    footprint = float(body["footprint_m2"])
    if footprint <= 0:
        return None

    def usable(month: int) -> bool:
        return float(body.get(band("v", year, month)) or 0.0) >= MIN_VALID_FRACTION * footprint

    if not usable(BASELINE_MONTH):
        return None
    baseline = float(body.get(band("w", year, BASELINE_MONTH)) or 0.0)
    if baseline <= 0:
        return None

    assessed = False
    for month in LATER_MONTHS:
        if not usable(month):
            continue
        assessed = True
        remaining = float(body.get(band("w", year, month)) or 0.0)
        if 1.0 - remaining / baseline >= LOSS_THRESHOLD:
            return True
    return False if assessed else None


@dataclass
class ReserveSummary:
    reserve: str
    reserve_area_km2: float
    status: str = "ok"
    n_water_bodies: int = 0
    water_area_ha: float = 0.0
    n_bodies_assessable: int = 0
    n_bodies_lost_50pct_any_year: int = 0
    years_with_data: list[int] = field(default_factory=list)
    lost_by_year: dict[int, int] = field(default_factory=dict)

    def as_row(self) -> dict[str, object]:
        pct = (
            round(100.0 * self.n_bodies_lost_50pct_any_year / self.n_bodies_assessable, 1)
            if self.n_bodies_assessable
            else ""
        )
        row: dict[str, object] = {
            "reserve": self.reserve,
            "status": self.status,
            "reserve_area_km2": round(self.reserve_area_km2, 1),
            "n_water_bodies": self.n_water_bodies,
            "water_area_ha": round(self.water_area_ha, 2),
            "n_bodies_assessable": self.n_bodies_assessable,
            "n_bodies_lost_50pct_any_year": self.n_bodies_lost_50pct_any_year,
            "pct_assessable_lost_50pct": pct,
            "years_with_data": ";".join(str(y) for y in self.years_with_data),
        }
        for y in YEARS:
            row[f"n_lost_50pct_{y}"] = self.lost_by_year.get(y, "")
        return row


def summarise_reserve(
    reserve: str,
    reserve_area_km2: float,
    bodies: Iterable[Mapping[str, float]],
) -> ReserveSummary:
    """Aggregate per-body area records into one reserve summary."""
    summary = ReserveSummary(reserve=reserve, reserve_area_km2=reserve_area_km2)
    years_seen: set[int] = set()
    lost_by_year = {y: 0 for y in YEARS}

    for body in bodies:
        summary.n_water_bodies += 1
        summary.water_area_ha += float(body["footprint_m2"]) / 10_000.0
        results = {y: year_loss(body, y) for y in YEARS}
        assessed = {y: r for y, r in results.items() if r is not None}
        if not assessed:
            continue
        summary.n_bodies_assessable += 1
        years_seen.update(assessed)
        for y, lost in assessed.items():
            if lost:
                lost_by_year[y] += 1
        if any(assessed.values()):
            summary.n_bodies_lost_50pct_any_year += 1

    summary.years_with_data = sorted(years_seen)
    summary.lost_by_year = {y: lost_by_year[y] for y in summary.years_with_data}
    return summary


def synthetic_bodies(rng: random.Random, n: int) -> list[dict[str, float]]:
    """Fake per-body area records shaped exactly like the Earth Engine output.

    Used by --dry-run to exercise the summary and CSV code without Earth Engine.
    Mixes stable, drying and cloudy bodies so every branch of year_loss runs.
    """
    bodies = []
    for _ in range(n):
        footprint = rng.choice([400.0, 1_200.0, 4_000.0, 25_000.0])  # 0.04–2.5 ha
        if footprint < MIN_BODY_AREA_M2:
            continue  # same size filter as the real run
        body: dict[str, float] = {"footprint_m2": footprint}
        drying = rng.random() < 0.3
        for year in YEARS:
            observed = year >= 2019  # S2 L2A over India is sparse before 2019
            february = footprint * rng.uniform(0.6, 1.0)
            for i, month in enumerate(MONTHS):
                clear = observed and rng.random() > 0.15
                shrink = rng.uniform(0.15, 0.35) if drying else rng.uniform(0.0, 0.08)
                water = max(0.0, february * (1.0 - shrink * i))
                body[band("v", year, month)] = footprint if clear else footprint * rng.uniform(0.0, 0.5)
                body[band("w", year, month)] = water if clear else water * 0.4
        bodies.append(body)
    return bodies


def dry_run_summary(spec: ReserveSpec, rng: random.Random) -> ReserveSummary:
    summary = summarise_reserve(spec.name, rng.uniform(300.0, 1_400.0), synthetic_bodies(rng, rng.randint(40, 120)))
    summary.status = "dry-run"
    return summary


def paper_decision(summaries: Sequence[ReserveSummary]) -> str:
    total = sum(s.n_bodies_lost_50pct_any_year for s in summaries if s.status in ("ok", "dry-run"))
    paper = "WATER" if total >= DECISION_THRESHOLD else "FIRE"
    return f"Decision: {total} water bodies lost >= 50% in a dry season (threshold {DECISION_THRESHOLD}) -> {paper} is the main paper"


def write_csv(summaries: Sequence[ReserveSummary], path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="", encoding="utf-8") as fh:
        writer = csv.DictWriter(fh, fieldnames=CSV_FIELDS)
        writer.writeheader()
        for s in summaries:
            writer.writerow(s.as_row())


# --- Earth Engine ------------------------------------------------------------


def _ee():
    import ee  # imported lazily so the pure functions above test without it

    return ee


def reserve_geometry(spec: ReserveSpec, boundaries_asset: str | None):
    """Dissolved boundary geometry for a reserve, plus the matched names."""
    ee = _ee()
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
            f"No boundary polygons matched {spec.name!r}. "
            "Check the WDPA name patterns or pass --boundaries."
        )
    return fc.geometry().dissolve(maxError=10), names


def _monthly_water(region, year: int, month: int):
    """Two bands: water area and cloud-free area (m², per pixel) for one month."""
    ee = _ee()
    start = ee.Date.fromYMD(year, month, 1)
    end = start.advance(1, "month")
    cs = ee.ImageCollection(CLOUD_SCORE_PLUS).filterBounds(region).filterDate(start, end)
    s2 = (
        ee.ImageCollection(S2_SR)
        .filterBounds(region)
        .filterDate(start, end)
        .linkCollection(cs, ["cs_cdf"])
        .map(
            lambda img: img.normalizedDifference(["B3", "B11"])
            .rename("mndwi")
            .updateMask(img.select("cs_cdf").gte(CLOUD_SCORE_MIN))
        )
    )
    empty = ee.Image.constant(0).rename("mndwi").updateMask(ee.Image.constant(0))
    mndwi = ee.Image(ee.Algorithms.If(s2.size().gt(0), s2.median(), empty)).rename("mndwi")
    area = ee.Image.pixelArea()
    valid = mndwi.mask().gt(0)
    water = mndwi.gt(MNDWI_THRESHOLD).And(valid)
    return water, area.updateMask(water).rename(band("w", year, month)).unmask(0), area.updateMask(
        valid
    ).rename(band("v", year, month)).unmask(0)


def audit_reserve(spec: ReserveSpec, boundaries_asset: str | None) -> ReserveSummary:
    ee = _ee()
    region, names = reserve_geometry(spec, boundaries_asset)
    print(f"[{spec.name}] boundary from: {', '.join(names)}", file=sys.stderr)

    dem_tiles = ee.ImageCollection(COPERNICUS_DEM).filterBounds(region).select("DEM")
    # mosaic() drops the native projection; restore it so slope uses real metres.
    dem = dem_tiles.mosaic().setDefaultProjection(dem_tiles.first().projection())
    flat = ee.Terrain.slope(dem).lt(MAX_SLOPE_DEG)

    ever_water = ee.Image.constant(0)
    area_bands = []
    for year in YEARS:
        for month in MONTHS:
            water, w_area, v_area = _monthly_water(region, year, month)
            ever_water = ever_water.Or(water.unmask(0))
            area_bands.extend([w_area, v_area])

    footprint = ever_water.And(flat).selfMask().clip(region)
    body_polygons = footprint.addBands(ee.Image.pixelArea()).reduceToVectors(
        geometry=region,
        scale=SCALE_M,
        crs="EPSG:32643",  # UTM 43N covers all five reserves
        geometryType="polygon",
        eightConnected=True,
        reducer=ee.Reducer.sum(),
        maxPixels=1e10,
    )
    bodies = body_polygons.map(lambda f: f.set("footprint_m2", f.get("sum"))).filter(
        ee.Filter.gte("footprint_m2", MIN_BODY_AREA_M2)
    )

    n_bodies = bodies.size().getInfo()
    if n_bodies > MAX_BODIES_PER_RESERVE:
        raise RuntimeError(
            f"{spec.name}: {n_bodies} bodies exceed the getInfo guard "
            f"({MAX_BODIES_PER_RESERVE}); raise it or export instead."
        )

    # Only count water on flat pixels inside the body footprint.
    stack = ee.Image.cat(area_bands).updateMask(footprint)
    measured = stack.reduceRegions(
        collection=bodies, reducer=ee.Reducer.sum(), scale=SCALE_M, crs="EPSG:32643"
    )
    keep = ["footprint_m2", *[band(k, y, m) for y in YEARS for m in MONTHS for k in ("w", "v")]]
    # Strip geometry server-side: no coordinates ever reach this machine.
    anonymous = measured.map(lambda f: ee.Feature(None, f.toDictionary(keep)))
    rows = [feat["properties"] for feat in anonymous.getInfo()["features"]] if n_bodies else []

    area_km2 = region.area(maxError=10).divide(1e6).getInfo()
    return summarise_reserve(spec.name, area_km2, rows)


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--project", default=os.environ.get("EE_PROJECT"), help="GCP project for Earth Engine (or EE_PROJECT)")
    parser.add_argument("--reserves", nargs="+", choices=sorted(RESERVES), default=list(RESERVES))
    parser.add_argument("--boundaries", help="FeatureCollection asset with a 'reserve' property (overrides WDPA)")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--dry-run", action="store_true", help="no Earth Engine: run the pipeline on synthetic data")
    mode.add_argument("--check", action="store_true", help="only test Earth Engine sign-in and reserve boundary matching")
    parser.add_argument("--out", type=Path, help="CSV path (default ml/outputs/water_audit_week1[_dryrun].csv)")
    args = parser.parse_args(argv)

    outputs = Path(__file__).resolve().parents[1] / "outputs"
    out = args.out or outputs / ("water_audit_week1_dryrun.csv" if args.dry_run else "water_audit_week1.csv")

    if args.dry_run:
        rng = random.Random(DRY_RUN_SEED)
        summaries = [dry_run_summary(RESERVES[name], rng) for name in args.reserves]
    else:
        ee = _ee()
        ee.Initialize(project=args.project) if args.project else ee.Initialize()
        if args.check:
            for name in args.reserves:
                _, names = reserve_geometry(RESERVES[name], args.boundaries)
                print(f"[{name}] OK: {len(names)} boundary polygon name(s): {', '.join(names)}", file=sys.stderr)
            print("Check passed: Earth Engine sign-in works and every reserve boundary matched.", file=sys.stderr)
            return 0
        summaries = []
        for name in args.reserves:
            try:
                summaries.append(audit_reserve(RESERVES[name], args.boundaries))
            except Exception as err:  # keep going: one slow reserve must not lose the others
                message = str(err).splitlines()[0][:200]
                print(f"[{name}] FAILED: {message}", file=sys.stderr)
                summaries.append(ReserveSummary(reserve=name, reserve_area_km2=0.0, status=f"error: {message}"))

    for s in summaries:
        print(
            f"[{s.reserve}] {s.status}: {s.n_water_bodies} bodies, "
            f"{s.n_bodies_lost_50pct_any_year}/{s.n_bodies_assessable} assessable lost >=50%",
            file=sys.stderr,
        )
    write_csv(summaries, out)
    print(f"Wrote {out}", file=sys.stderr)
    if args.dry_run:
        print("Dry run only: numbers are synthetic, do not use them for the paper decision.", file=sys.stderr)
    else:
        print(paper_decision(summaries), file=sys.stderr)
    return 0 if all(s.status in ("ok", "dry-run") for s in summaries) else 1


if __name__ == "__main__":
    raise SystemExit(main())
