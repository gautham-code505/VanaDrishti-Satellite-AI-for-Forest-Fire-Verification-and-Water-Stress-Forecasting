"""Write ml/outputs/mock_stress_grid.geojson on the mock water grid's cells (contract shape, synthetic values)."""

from __future__ import annotations

import json
import random
from pathlib import Path

OUT = Path(__file__).resolve().parents[1] / "outputs"
LEVELS = ((0.8, "severe"), (0.6, "high"), (0.4, "moderate"), (0.0, "normal"))


def main() -> int:
    water = json.loads((OUT / "mock_water_grid.geojson").read_text(encoding="utf-8"))
    rng = random.Random(42)
    feats = []
    for i, f in enumerate(water["features"]):
        comps = {"ndmi": round(rng.random(), 3), "rain": round(rng.random(), 3), "lst": round(rng.random(), 3),
                 "water": round(rng.random(), 3) if rng.random() < 0.4 else None}
        got = [v for v in comps.values() if v is not None]
        idx = round(0.8 + 0.18 * rng.random(), 3) if i % 4 == 0 else round(sum(got) / len(got) * 0.75, 3)
        feats.append({"type": "Feature", "geometry": f["geometry"], "properties": {
            "cell_id": f["properties"]["cell_id"], "reserve": f["properties"]["reserve"], "index": idx,
            "level": next(n for c, n in LEVELS if idx >= c), "components": comps,
            "forecast": {"waterLossNext": round(rng.uniform(0, 0.3), 3) if comps["water"] is not None else None,
                         "fireProbNext": round(rng.random() * 0.4, 3), "skillVsClimatology": 0.12}}})
    out = {"type": "FeatureCollection", "issueDate": "2026-04-01", "period": "2026-P05",
           "modelVersion": "stress@mock", "features": feats}
    (OUT / "mock_stress_grid.geojson").write_text(json.dumps(out, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"{len(feats)} cells, {sum(f['properties']['level'] == 'severe' for f in feats)} severe")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
