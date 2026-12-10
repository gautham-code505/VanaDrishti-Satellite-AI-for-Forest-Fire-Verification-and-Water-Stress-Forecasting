"""Write ml/outputs/mock_clearing_verified.json: 24 unverified clearing alerts (CONTRACT.md, M7), made-up places."""

from __future__ import annotations

import json
import random
from datetime import date, timedelta
from pathlib import Path

OUT = Path(__file__).resolve().parents[1] / "outputs" / "mock_clearing_verified.json"
CENTRES = {"MUD": ("Mudumalai", 11.58, 76.55), "SAT": ("Sathyamangalam", 11.60, 77.20),
           "ANA": ("Anamalai", 10.40, 77.00), "BAN": ("Bandipur", 11.70, 76.50)}


def main() -> None:
    rng = random.Random(7)
    out = []
    for code, (reserve, lat, lng) in CENTRES.items():
        for i in range(6):
            d = date(2026, 11, 30) - timedelta(days=rng.randint(0, 100))
            out.append({"id": f"DIST_{d}_{code}_{i:04d}", "reserve": reserve,
                        "lat": round(lat + rng.uniform(-0.05, 0.05), 3), "lng": round(lng + rng.uniform(-0.05, 0.05), 3),
                        "date": d.isoformat(), "area_ha": round(rng.uniform(0.6, 6), 2), "p_clearing": None,
                        "ci_low": None, "ci_high": None, "label": "unverified", "top_reasons": [],
                        "glad_agrees": rng.random() < 0.3})
    out.sort(key=lambda a: (a["date"], a["id"]))
    OUT.write_text(json.dumps(out, indent=1) + "\n", encoding="utf-8")
    print(f"Wrote {OUT.name}: {len(out)} alerts")


if __name__ == "__main__":
    main()
