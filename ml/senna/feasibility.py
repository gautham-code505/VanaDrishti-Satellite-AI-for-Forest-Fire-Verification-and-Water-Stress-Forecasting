"""M8 feasibility: can public sightings + Sentinel-2 dry-season greenness map Senna spectabilis in the reserves?

Result (Dec 2026): no. Written to ml/outputs/paper/senna_feasibility.json for the paper; see docs/WORK_PLAN.md (M8).

Steps
  1. iNaturalist observations of Senna spectabilis (taxon 138578) in 9.5-13 N, 75-78 E. Usable: located to <= 250 m,
     observed 2018 or later, not obscured, not "casual". Bengaluru (north of 12.6 N) removed: city plantings.
  2. How many fall inside the five reserves (bundled OSM outlines).
  3. Sentinel-2 (Cloud Score+ masked) NDVI: dry season = median of 1 Feb - 15 Apr medians 2024-2026; the
     neighbourhood = mean dry NDVI within 500 m; anomaly = dry - neighbourhood (Senna is said to stay green while the
     deciduous forest around it browns). Values at the sightings vs 3,000 random 20 m pixels in Mudumalai.
  4. Mann-Whitney AUC of each signal (sightings vs background) and the share above anomaly 0.15.
Only summary numbers are written (no sighting coordinates); the raw download stays in ml/data/senna/ (not committed).

Usage (run from ml/):  python -m senna.feasibility --project <id>
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.request
from pathlib import Path
from typing import Sequence

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

ML_DIR = Path(__file__).resolve().parents[1]
RAW = ML_DIR / "data" / "senna" / "inat_raw.json"
OUT = ML_DIR / "outputs" / "paper" / "senna_feasibility.json"
BBOX = {"swlat": 9.5, "swlng": 75.0, "nelat": 13.0, "nelng": 78.0}
TAXON = 138578
MAX_ACCURACY_M, FIRST_YEAR, CITY_LAT = 250, "2018", 12.6
ANOMALY = 0.15


def usable(obs: Sequence[dict]) -> list[dict]:
    out = []
    for o in obs:
        if not o.get("location") or o.get("obscured") or o.get("quality_grade") == "casual":
            continue
        if (o.get("positional_accuracy") or 10**9) > MAX_ACCURACY_M or (o.get("observed_on") or "0") < FIRST_YEAR:
            continue
        lat, lng = map(float, o["location"].split(","))
        if lat > CITY_LAT:
            continue
        out.append({"id": o["id"], "lat": lat, "lng": lng, "grade": o["quality_grade"]})
    return out


def _inside(x: float, y: float, ring: Sequence[Sequence[float]]) -> bool:
    c = False
    for i in range(len(ring)):
        (x1, y1), (x2, y2) = ring[i][:2], ring[(i + 1) % len(ring)][:2]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            c = not c
    return c


def reserve_of(lat: float, lng: float, outlines: dict[str, dict]) -> str | None:
    for name, geom in outlines.items():
        polys = [geom["coordinates"]] if geom["type"] == "Polygon" else geom["coordinates"]
        if any(_inside(lng, lat, p[0]) for p in polys):
            return name
    return None


def auc(pos: Sequence[float], neg: Sequence[float]) -> float | None:
    """Mann-Whitney AUC: chance a sighting scores above a background pixel (ties count half)."""
    if not pos or not neg:
        return None
    neg_sorted = sorted(neg)
    import bisect

    s = 0.0
    for p in pos:
        lo, hi = bisect.bisect_left(neg_sorted, p), bisect.bisect_right(neg_sorted, p)
        s += lo + 0.5 * (hi - lo)
    return round(s / (len(pos) * len(neg)), 4)


def fetch() -> list[dict]:
    obs, page = [], 1
    q = "&".join(f"{k}={v}" for k, v in BBOX.items())
    while True:
        url = f"https://api.inaturalist.org/v1/observations?taxon_id={TAXON}&{q}&per_page=200&page={page}"
        req = urllib.request.Request(url, headers={"User-Agent": "research-script"})
        r = json.load(urllib.request.urlopen(req, timeout=60))
        obs += r["results"]
        if len(obs) >= r["total_results"] or not r["results"]:
            return obs
        page += 1


def summarise(n_region: int, pts: Sequence[dict], inside: dict, sig: dict[str, list[float]],
              bg: dict[str, list[float]]) -> dict:
    a = sig.get("anom", [])
    return {
        "inat_records_region": n_region, "usable_forest_region": len(pts), "inside_reserves": inside,
        "signals": {k: {"sightings_median": _median(sig[k]), "background_median": _median(bg[k]),
                        "auc": auc(sig[k], bg[k])} for k in sig},
        "share_anomaly_ge_0_15": {"sightings": round(sum(v >= ANOMALY for v in a) / len(a), 3) if a else None,
                                  "background": round(sum(v >= ANOMALY for v in bg.get("anom", [])) /
                                                      max(1, len(bg.get("anom", []))), 3)},
        "verdict": "Not enough to map Senna: few sightings inside the reserves and the dry-season greenness signal "
                   "barely separates sightings from forest. Needs department-mapped Senna stands.",
    }


def _median(v: Sequence[float]) -> float | None:
    s = sorted(v)
    if not s:
        return None
    m = len(s) // 2
    return round(s[m] if len(s) % 2 else (s[m - 1] + s[m]) / 2, 4)


def main(argv: Sequence[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--project", default=os.environ.get("EE_PROJECT"))
    a = ap.parse_args(argv)
    RAW.parent.mkdir(parents=True, exist_ok=True)
    raw = fetch()
    RAW.write_text(json.dumps(raw), encoding="utf-8")
    pts = usable(raw)
    gj = json.loads((ML_DIR / "common" / "reserve_boundaries.geojson").read_text(encoding="utf-8"))
    outlines = {f["properties"].get("reserve") or f["properties"].get("name"): f["geometry"] for f in gj["features"]}
    inside: dict[str, int] = {}
    for p in pts:
        r = reserve_of(p["lat"], p["lng"], outlines)
        if r:
            inside[r] = inside.get(r, 0) + 1

    from common.ee_init import init_ee
    from common.reserves import RESERVES, reserve_geometry

    ee = init_ee(a.project)
    cs_id, s2_id = "GOOGLE/CLOUD_SCORE_PLUS/V1/S2_HARMONIZED", "COPERNICUS/S2_SR_HARMONIZED"
    area = ee.Geometry.Rectangle([75.5, 10.0, 77.6, 12.6])

    def ndvi(s, e):
        cs = ee.ImageCollection(cs_id).filterDate(s, e)
        return (ee.ImageCollection(s2_id).filterDate(s, e).filterBounds(area).linkCollection(cs, ["cs_cdf"])
                .map(lambda i: i.normalizedDifference(["B8", "B4"]).updateMask(i.select("cs_cdf").gte(0.6)))
                .median())

    dry = ee.ImageCollection([ndvi(f"{y}-02-01", f"{y}-04-15") for y in (2024, 2025, 2026)]).median().rename("dry")
    nb = dry.reduceNeighborhood(ee.Reducer.mean(), ee.Kernel.circle(500, "meters")).rename("nb")
    img = ee.Image.cat(dry, nb, dry.subtract(nb).rename("anom"))
    fc = ee.FeatureCollection([ee.Feature(ee.Geometry.Point([p["lng"], p["lat"]])) for p in pts])
    got = [f["properties"] for f in img.reduceRegions(fc, ee.Reducer.first(), 20).getInfo()["features"]]
    region, _ = reserve_geometry(RESERVES["Mudumalai"], None)
    bgs = [f["properties"] for f in img.sample(region, 20, numPixels=3000, seed=1, geometries=False).getInfo()["features"]]
    keys = ("dry", "nb", "anom")
    sig = {k: [g[k] for g in got if g.get(k) is not None] for k in keys}
    bg = {k: [g[k] for g in bgs if g.get(k) is not None] for k in keys}
    res = summarise(len(raw), pts, inside, sig, bg)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(res, indent=1) + "\n", encoding="utf-8")
    print(json.dumps(res, indent=1))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
