"""Write the event mock responses (ml/outputs/mock_events.json, ...) from the real API, so they always match it.

Runs the app on a throwaway SQLite file with the current ML outputs, signs in, assigns one fire event and files
a verdict (so the detail mock shows history), then saves the responses. Usage:
    python -m backend.app.tools.make_event_mocks
"""

from __future__ import annotations

import json
import os
import sys
import tempfile
from pathlib import Path

OUT = Path(__file__).resolve().parents[3] / "ml" / "outputs"
PASSWORD = "mock-maker-password"


def main() -> int:
    tmp = Path(tempfile.mkdtemp())
    os.environ["DATABASE_URL"] = f"sqlite:///{tmp / 'mocks.db'}"
    os.environ["DEMO_PASSWORD"] = PASSWORD
    os.environ.pop("VERCEL", None)
    from fastapi.testclient import TestClient

    from backend.app import main as app_main

    app_main.seed_database()
    client = TestClient(app_main.app)

    def headers(user: str) -> dict:
        token = client.post("/api/auth/login", json={"username": user, "password": PASSWORD}).json()["accessToken"]
        return {"Authorization": f"Bearer {token}"}

    analyst, rfo, guard = headers("analyst"), headers("rfo.masinagudi"), headers("guard.masinagudi")
    events = client.get("/api/events", headers=analyst, params={"limit": 50}).json()
    fire = client.get("/api/events", headers=rfo, params={"family": "FIRE"}).json()["items"][0]
    client.patch(f"/api/events/{fire['id']}", headers=rfo, json={"assigneeId": "USR-GUARD-MASINAGUDI"})
    client.patch(f"/api/events/{fire['id']}", headers=guard, json={"state": "VERIFYING"})
    client.post(f"/api/events/{fire['id']}/verdicts", headers=guard,
                json={"verdict": "FIRE", "note": "Ground fire along the road, about 2 ha", "clientId": "mock-1"})
    detail = client.get(f"/api/events/{fire['id']}", headers=rfo).json()
    units = client.get("/api/geo-units", headers=analyst, params={"geometry": True}).json()
    sources = client.get("/api/sources", headers=analyst).json()

    for name, data in [("mock_events.json", events), ("mock_event_detail.json", detail),
                       ("mock_geo_units.json", units), ("mock_sources.json", sources)]:
        (OUT / name).write_text(json.dumps(data, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
        print(f"wrote {name}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
