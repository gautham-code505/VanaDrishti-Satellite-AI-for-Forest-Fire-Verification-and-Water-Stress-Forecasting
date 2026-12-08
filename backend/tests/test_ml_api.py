"""ML endpoints (ml/CONTRACT.md): real-file preference with mock fallback, filters, errors, no water points."""
import json
import shutil
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from backend.app.core.auth import get_current_user
from backend.app.main import app
from backend.app.models import models

MOCKS = Path(__file__).resolve().parents[2] / "ml" / "outputs"
client = TestClient(app)
_ANALYST = models.User(id="USR-TEST-ANALYST", username="test.analyst", displayName="Test", passwordHash="-",
                       role="ANALYST", reserve=None, rangeName=None, beatId=None, active=1, createdAt="")


@pytest.fixture(autouse=True)
def _signed_in():
    app.dependency_overrides[get_current_user] = lambda: _ANALYST
    yield
    app.dependency_overrides.pop(get_current_user, None)


@pytest.fixture
def outputs(tmp_path, monkeypatch):
    """A private outputs folder holding only the committed mock files."""
    for name in ("mock_alerts_verified.json", "mock_water_grid.geojson", "mock_tanker_list.json"):
        shutil.copy(MOCKS / name, tmp_path / name)
    monkeypatch.setenv("VANADRISHTI_ML_OUTPUTS", str(tmp_path))
    return tmp_path


@pytest.mark.parametrize("prefix", ["", "/api"])
def test_endpoints_serve_mocks_when_no_real_files(outputs, prefix):
    assert client.get(f"{prefix}/ml/status").json()["alerts_verified.json"]["source"] == "mock"
    alerts = client.get(f"{prefix}/alerts/verified").json()
    assert len(alerts) == 20
    grid = client.get(f"{prefix}/water/stress").json()
    assert grid["type"] == "FeatureCollection" and len(grid["features"]) == 30
    assert len(client.get(f"{prefix}/water/tankers").json()) == 10


def test_real_file_wins_over_mock(outputs):
    real = json.loads((outputs / "mock_alerts_verified.json").read_text())[:3]
    (outputs / "alerts_verified.json").write_text(json.dumps(real))
    assert len(client.get("/alerts/verified").json()) == 3
    assert client.get("/ml/status").json()["alerts_verified.json"]["source"] == "real"


def test_alert_filters(outputs):
    alerts = client.get("/alerts/verified").json()
    some = alerts[0]
    by_reserve = client.get("/alerts/verified", params={"reserve": some["reserve"]}).json()
    assert by_reserve and all(a["reserve"] == some["reserve"] for a in by_reserve)
    by_label = client.get("/alerts/verified", params={"label": "verified"}).json()
    assert all(a["label"] == "verified" for a in by_label)
    day = client.get("/alerts/verified", params={"from": some["date"], "to": some["date"]}).json()
    assert day and all(a["date"] == some["date"] for a in day)
    dates = [a["date"] for a in alerts]
    assert dates == sorted(dates, reverse=True), "newest first"


@pytest.mark.parametrize("params", [{"reserve": "Yosemite"}, {"from": "2025-03-02", "to": "2025-03-01"},
                                    {"label": "maybe"}, {"from": "yesterday"}])
def test_alert_bad_input_is_422(outputs, params):
    assert client.get("/alerts/verified", params=params).status_code == 422


def test_water_week_and_reserve(outputs):
    grid = client.get("/water/stress").json()
    week = grid["features"][0]["properties"]["week"]
    assert client.get("/water/stress", params={"week": week}).status_code == 200
    assert client.get("/water/stress", params={"week": "2019-W01"}).status_code == 404
    assert client.get("/water/tankers", params={"week": "2019-W01"}).status_code == 404
    assert client.get("/water/stress", params={"week": "W14"}).status_code == 422
    mud = client.get("/water/stress", params={"reserve": "Mudumalai"}).json()["features"]
    assert mud and all(f["properties"]["reserve"] == "Mudumalai" for f in mud)


def test_tankers_for_one_reserve_are_reranked(outputs):
    tankers = client.get("/water/tankers", params={"reserve": "Mudumalai"}).json()
    assert tankers and [t["rank"] for t in tankers] == list(range(1, len(tankers) + 1))
    assert all(t["reserve"] == "Mudumalai" and t["days_to_dry"] > 0 for t in tankers)
    days = [t["days_to_dry"] for t in tankers]
    assert days == sorted(days)


def test_water_responses_have_no_points(outputs):
    text = client.get("/water/stress").text
    assert '"Point"' not in text and '"lat"' not in text and '"lng"' not in text
    assert '"lat"' not in client.get("/water/tankers").text


def test_missing_files_give_503(tmp_path, monkeypatch):
    monkeypatch.setenv("VANADRISHTI_ML_OUTPUTS", str(tmp_path))
    assert client.get("/alerts/verified").status_code == 503
    assert client.get("/water/stress").status_code == 503
    assert client.get("/ml/status").json()["water_week"] is None
