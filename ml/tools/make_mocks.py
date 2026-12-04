"""Generate mock outputs that follow ml/CONTRACT.md (for frontend/API work before real models exist).

Run from the repo root:  python ml/tools/make_mocks.py
Deterministic (fixed seed). Water data is 1 km grid cells only - no water-source points.
"""
import json
import math
import random
from datetime import date, timedelta
from pathlib import Path

OUT = Path(__file__).resolve().parents[1] / "outputs"
SEED = 42
WEEK = "2025-W14"
KM_LAT = 1 / 110.574  # degrees of latitude per km

# Rough interior boxes (lat_min, lat_max, lng_min, lng_max) inside each reserve
RESERVES = {
    "Mudumalai": {"code": "MUD", "box": (11.52, 11.64, 76.47, 76.70)},
    "Sathyamangalam": {"code": "SAT", "box": (11.50, 11.75, 77.00, 77.35)},
}

REASONS = {
    "verified": ["High fire radiative power", "Dry fuel (low NDMI)", "Inside forest, far from farmland",
                 "Burn scar seen in Sentinel-2", "Several days without rain", "Repeated detections nearby"],
    "uncertain": ["Near forest edge", "Moderate fire radiative power", "Single detection only",
                  "Mixed land cover", "Cloud cover in last Sentinel-2 image"],
    "likely_false": ["Close to cropland", "Low fire radiative power", "Matches seasonal farm burning",
                     "No burn scar in Sentinel-2", "Near village or road"],
}


def km_lng(lat):
    return KM_LAT / math.cos(math.radians(lat))


def label_for(p):
    if p >= 0.7:
        return "verified"
    if p < 0.3:
        return "likely_false"
    return "uncertain"


def make_alerts(rng):
    alerts = []
    start = date(2025, 2, 1)
    names = list(RESERVES)
    for i in range(20):
        name = names[i % 2]
        lat0, lat1, lng0, lng1 = RESERVES[name]["box"]
        d = start + timedelta(days=rng.randint(0, 110))
        p = round(rng.uniform(0.05, 0.97), 2)
        half = round(rng.uniform(0.05, 0.15), 2)
        reasons = rng.sample(REASONS[label_for(p)], 3)
        alerts.append({
            "id": f"FIRMS_{d:%Y%m%d}_{i + 1:04d}",
            "lat": round(rng.uniform(lat0, lat1), 3),
            "lng": round(rng.uniform(lng0, lng1), 3),
            "date": d.isoformat(),
            "reserve": name,
            "source": "VIIRS",
            "p_fire": p,
            "ci_low": round(max(0.0, p - half), 2),
            "ci_high": round(min(1.0, p + half), 2),
            "label": label_for(p),
            "top_reasons": reasons,
        })
    return sorted(alerts, key=lambda a: a["date"])


def make_grid(rng):
    features = []
    for name, cfg in RESERVES.items():
        lat0, _, lng0, _ = cfg["box"]
        # 15 cells per reserve on a 5 x 3 block of the 1 km grid
        for idx in range(15):
            row, col = divmod(idx, 5)
            s = lat0 + row * KM_LAT
            w = lng0 + col * km_lng(s)
            n_lat = s + KM_LAT
            e = w + km_lng(s)
            n_sources = rng.randint(0, 5)
            if n_sources == 0:
                stress, days, ci = round(rng.uniform(0.8, 1.0), 2), None, None
            else:
                days = rng.randint(3, 60)
                stress = round(max(0.0, min(1.0, 1 - days / 60 + rng.uniform(-0.05, 0.05))), 2)
                w_ci = max(2, days // 4)
                ci = [max(0, days - w_ci), days + w_ci]
            ring = [[round(w, 5), round(s, 5)], [round(e, 5), round(s, 5)], [round(e, 5), round(n_lat, 5)],
                    [round(w, 5), round(n_lat, 5)], [round(w, 5), round(s, 5)]]
            features.append({
                "type": "Feature",
                "geometry": {"type": "Polygon", "coordinates": [ring]},
                "properties": {
                    "cell_id": f"{cfg['code']}_{row * 100 + col + 401:04d}",
                    "reserve": name,
                    "week": WEEK,
                    "stress_0_1": stress,
                    "days_to_dry": days,
                    "ci_days": ci,
                    "n_sources": n_sources,
                },
            })
    return {"type": "FeatureCollection", "features": features}


def make_tankers(grid):
    cells = [f["properties"] for f in grid["features"] if f["properties"]["days_to_dry"] is not None]
    cells.sort(key=lambda p: (p["days_to_dry"], -p["stress_0_1"]))
    return [{"rank": i + 1, "cell_id": p["cell_id"], "reserve": p["reserve"],
             "days_to_dry": p["days_to_dry"], "stress_0_1": p["stress_0_1"]} for i, p in enumerate(cells[:10])]


def main():
    rng = random.Random(SEED)
    OUT.mkdir(parents=True, exist_ok=True)
    alerts = make_alerts(rng)
    grid = make_grid(rng)
    tankers = make_tankers(grid)
    (OUT / "mock_alerts_verified.json").write_text(json.dumps(alerts, indent=2) + "\n")
    (OUT / "mock_water_grid.geojson").write_text(json.dumps(grid, indent=2) + "\n")
    (OUT / "mock_tanker_list.json").write_text(json.dumps(tankers, indent=2) + "\n")
    print(f"wrote {len(alerts)} alerts, {len(grid['features'])} cells, {len(tankers)} tanker rows to {OUT}")


if __name__ == "__main__":
    main()
