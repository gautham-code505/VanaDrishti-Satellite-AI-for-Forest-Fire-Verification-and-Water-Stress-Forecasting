"""Login, roles, areas, field reports and the audit log (ml/CONTRACT.md, "Auth, roles and field reports")."""
import shutil
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from backend.app import main
from backend.app.core import security
from backend.app.core.auth import get_current_user, parse_sector
from backend.app.core.database import Base, get_db
from backend.app.models import models

PASSWORD = "test-demo-password-1"
MOCKS = Path(__file__).resolve().parents[2] / "ml" / "outputs"


@pytest.fixture()
def client(tmp_path, monkeypatch):
    """The real app on a fresh seeded SQLite file, mock ML outputs and demo accounts; no auth override."""
    for name in ("mock_alerts_verified.json", "mock_water_grid.geojson", "mock_tanker_list.json"):
        shutil.copy(MOCKS / name, tmp_path / name)
    monkeypatch.setenv("VANADRISHTI_ML_OUTPUTS", str(tmp_path))
    monkeypatch.setenv("DEMO_PASSWORD", PASSWORD)
    monkeypatch.delenv("VERCEL", raising=False)
    engine = create_engine(f"sqlite:///{tmp_path / 'auth.db'}", connect_args={"check_same_thread": False})
    Base.metadata.create_all(bind=engine)
    Session = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    monkeypatch.setattr(main, "SessionLocal", Session)
    main.seed_database()

    def db_override():
        db = Session()
        try:
            yield db
        finally:
            db.close()

    saved = dict(main.app.dependency_overrides)
    main.app.dependency_overrides.pop(get_current_user, None)
    main.app.dependency_overrides[get_db] = db_override
    yield TestClient(main.app)
    main.app.dependency_overrides.clear()
    main.app.dependency_overrides.update(saved)
    engine.dispose()


def login(client, username, password=PASSWORD):
    return client.post("/api/auth/login", json={"username": username, "password": password})


def as_user(client, username):
    token = login(client, username).json()["accessToken"]
    return {"Authorization": f"Bearer {token}"}


# --- security primitives -------------------------------------------------------------------

def test_password_hash_round_trip_and_salted():
    h1, h2 = security.hash_password("correct horse"), security.hash_password("correct horse")
    assert h1 != h2 and h1.startswith("scrypt$")
    assert security.verify_password("correct horse", h1)
    assert not security.verify_password("wrong", h1)
    assert not security.verify_password("x", "not-a-hash")


def test_token_rejects_tampering_and_expiry():
    token, exp = security.create_token("USR-1", "ANALYST", now=1_000_000)
    assert security.decode_token(token, now=1_000_001)["sub"] == "USR-1"
    assert security.decode_token(token, now=exp + 1) is None
    header, body, sig = token.split(".")
    forged_body = security._b64(b'{"sub":"USR-2","role":"FIELD_DIRECTOR","iat":0,"exp":9999999999}')
    assert security.decode_token(f"{header}.{forged_body}.{sig}", now=1_000_001) is None
    assert security.decode_token("garbage") is None


def test_deployed_server_secret(monkeypatch):
    monkeypatch.setenv("VERCEL", "1")
    monkeypatch.delenv("AUTH_SECRET", raising=False)
    monkeypatch.delenv("DATABASE_URL", raising=False)
    with pytest.raises(security.AuthConfigError):
        security.create_token("USR-1", "ANALYST")
    # With a Postgres DATABASE_URL (Neon), a stable secret is derived from it: no extra setup.
    monkeypatch.setenv("DATABASE_URL", "postgres://u:p@host/db")
    token, _ = security.create_token("USR-1", "ANALYST")
    assert security.decode_token(token)["sub"] == "USR-1"
    monkeypatch.setenv("DATABASE_URL", "postgres://u:other@host/db")
    assert security.decode_token(token) is None


def test_parse_sector():
    assert parse_sector("Mudumalai TR - Masinagudi Range - Dry Thorn Scrub") == ("Mudumalai", "Masinagudi Range")
    assert parse_sector("Sector 1A - Pine Valley") == (None, None)


# --- login ------------------------------------------------------------------------------------

def test_login_and_me(client):
    res = login(client, "rfo.masinagudi")
    assert res.status_code == 200
    body = res.json()
    assert body["user"]["role"] == "RANGE_OFFICER" and body["user"]["rangeName"] == "Masinagudi Range"
    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {body['accessToken']}"})
    assert me.json()["username"] == "rfo.masinagudi"


def test_bad_login_and_missing_token(client):
    assert login(client, "rfo.masinagudi", "wrong-password").status_code == 401
    assert login(client, "nobody", "whatever").status_code == 401
    assert client.get("/api/incidents").status_code == 401
    assert client.get("/alerts/verified").status_code == 401
    assert client.get("/api/incidents", headers={"Authorization": "Bearer junk"}).status_code == 401
    assert client.get("/health").status_code == 200


def _seed_db(tmp_path, name):
    engine = create_engine(f"sqlite:///{tmp_path / name}")
    Base.metadata.create_all(bind=engine)
    return engine, sessionmaker(bind=engine)()


def test_role_accounts_use_1234_in_demo_mode(tmp_path, monkeypatch):
    monkeypatch.delenv("DEMO_PASSWORD", raising=False)
    monkeypatch.delenv("ROLE_PICKER", raising=False)
    engine, db = _seed_db(tmp_path, "demo.db")
    assert main.seed_demo_users(db) == len(main.DEMO_USERS)
    assert main.seed_demo_users(db) == 0  # never duplicated
    for user in db.query(models.User).all():
        assert security.verify_password("1234", user.passwordHash)
    db.close()
    engine.dispose()


def test_startup_resets_role_accounts_to_demo_password(tmp_path, monkeypatch):
    monkeypatch.delenv("ROLE_PICKER", raising=False)
    monkeypatch.setenv("DEMO_PASSWORD", "old-password")
    engine, db = _seed_db(tmp_path, "reset.db")
    main.seed_demo_users(db)
    db.add(models.User(id="USR-OWN", username="rfo.own", displayName="Own", passwordHash=security.hash_password("own-pw"),
                       role="RANGE_OFFICER", reserve="Mudumalai", rangeName="Masinagudi Range", active=1, createdAt="x"))
    db.commit()
    monkeypatch.delenv("DEMO_PASSWORD")
    main.seed_demo_users(db)  # demo mode, default password
    director = db.query(models.User).filter_by(username="director.mudumalai").one()
    assert security.verify_password("1234", director.passwordHash)
    own = db.query(models.User).filter_by(username="rfo.own").one()
    assert security.verify_password("own-pw", own.passwordHash)  # accounts made by a director are left alone
    db.close()
    engine.dispose()


def test_ending_demo_mode_retires_1234(tmp_path, monkeypatch):
    monkeypatch.delenv("DEMO_PASSWORD", raising=False)
    monkeypatch.delenv("ROLE_PICKER", raising=False)
    engine, db = _seed_db(tmp_path, "off.db")
    main.seed_demo_users(db)
    monkeypatch.setenv("ROLE_PICKER", "0")
    main.seed_demo_users(db)
    for user in db.query(models.User).all():
        assert not security.verify_password("1234", user.passwordHash)
        assert not security.verify_password("", user.passwordHash)
    db.close()
    engine.dispose()


# --- role picker (click to sign in) -------------------------------------------------------------

def test_role_accounts_listed_and_sign_in_with_password(client):
    accounts = client.get("/api/auth/accounts").json()
    assert [a["username"] for a in accounts] == [row[0] for row in main.DEMO_USERS]
    res = login(client, accounts[0]["username"])
    assert res.status_code == 200 and res.json()["user"]["role"] == "FIELD_DIRECTOR"


def test_passwordless_sign_in_is_off_by_default(client):
    assert client.post("/api/auth/select", json={"username": "analyst"}).status_code == 403


def test_role_picker_lists_accounts_and_signs_in(client, monkeypatch):
    monkeypatch.setenv("PASSWORDLESS_LOGIN", "1")
    accounts = client.get("/api/auth/accounts").json()
    assert [a["username"] for a in accounts] == [row[0] for row in main.DEMO_USERS]
    assert {a["role"] for a in accounts} == {"FIELD_DIRECTOR", "RANGE_OFFICER", "FIELD_STAFF", "ANALYST", "VIEWER"}
    res = client.post("/api/auth/select", json={"username": "rfo.masinagudi"})
    assert res.status_code == 200 and res.json()["user"]["rangeName"] == "Masinagudi Range"
    h = {"Authorization": f"Bearer {res.json()['accessToken']}"}
    assert [i["id"] for i in client.get("/api/incidents", headers=h).json()] == ["INC-2026-0891"]
    audit = client.get("/api/audit", headers=as_user(client, "director.mudumalai")).json()
    assert any(e["action"] == "LOGIN_ROLE" and e["username"] == "rfo.masinagudi" for e in audit)


def test_role_picker_only_offers_role_accounts(client, monkeypatch):
    monkeypatch.setenv("PASSWORDLESS_LOGIN", "1")
    director = as_user(client, "director.mudumalai")
    client.post("/api/users", headers=director, json={
        "username": "rfo.extra", "displayName": "Extra RFO", "password": "long-enough-pw",
        "role": "RANGE_OFFICER", "rangeName": "Masinagudi Range"})
    assert client.post("/api/auth/select", json={"username": "rfo.extra"}).status_code == 404
    assert "rfo.extra" not in {a["username"] for a in client.get("/api/auth/accounts").json()}
    client.patch("/api/users/USR-GUARD-MASINAGUDI", headers=director, json={"active": False})
    assert client.post("/api/auth/select", json={"username": "guard.masinagudi"}).status_code == 404


def test_role_picker_can_be_turned_off(client, monkeypatch):
    monkeypatch.setenv("ROLE_PICKER", "0")
    monkeypatch.setenv("PASSWORDLESS_LOGIN", "1")
    assert client.get("/api/auth/accounts").json() == []
    assert client.post("/api/auth/select", json={"username": "analyst"}).status_code == 403
    assert login(client, "analyst").status_code == 200  # passwords still work


# --- areas ------------------------------------------------------------------------------------

def test_incidents_are_limited_to_the_users_area(client):
    ids = lambda who: {i["id"] for i in client.get("/api/incidents", headers=as_user(client, who)).json()}
    assert ids("rfo.masinagudi") == {"INC-2026-0891"}
    assert ids("director.mudumalai") == {"INC-2026-0891", "INC-2026-0892"}
    assert ids("rfo.bhavanisagar") == {"INC-2025-0220"}
    assert len(ids("analyst")) == len(ids("viewer")) == 4
    other = client.get("/api/incidents/INC-2026-0893", headers=as_user(client, "rfo.masinagudi"))
    assert other.status_code == 403


def test_ml_endpoints_follow_the_reserve(client):
    rfo = as_user(client, "rfo.masinagudi")
    alerts = client.get("/api/alerts/verified", headers=rfo).json()
    assert alerts and {a["reserve"] for a in alerts} == {"Mudumalai"}
    assert client.get("/api/water/tankers?reserve=Sathyamangalam", headers=rfo).status_code == 403
    analyst = client.get("/api/alerts/verified", headers=as_user(client, "analyst")).json()
    assert {a["reserve"] for a in analyst} == {"Mudumalai", "Sathyamangalam"}


def test_field_staff_see_only_their_beat_patrols(client):
    patrols = client.get("/api/patrols", headers=as_user(client, "guard.masinagudi")).json()
    assert [p["beatId"] for p in patrols] == ["BEAT-MASINAGUDI"]
    assert client.get("/api/patrols", headers=as_user(client, "rfo.bhavanisagar")).json() == []


# --- roles ------------------------------------------------------------------------------------

def test_read_only_roles_cannot_change_anything(client):
    for who in ("analyst", "viewer"):
        h = as_user(client, who)
        assert client.post("/api/incidents/INC-2026-0891/evaluate", headers=h).status_code == 403
        assert client.post("/api/incidents/INC-2026-0891/dispatch", headers=h, json={"unitId": "UNIT-COMMAND-01"}).status_code == 403
        assert client.post("/api/field-reports", headers=h, json={"kind": "WATER", "cellId": "MUD_0401", "verdict": "DRY"}).status_code == 403
    assert client.get("/api/audit", headers=as_user(client, "viewer")).status_code == 403


def test_guard_cannot_dispatch_but_can_check_in_patrol(client):
    guard = as_user(client, "guard.masinagudi")
    assert client.post("/api/incidents/INC-2026-0891/dispatch", headers=guard, json={"unitId": "UNIT-COMMAND-01"}).status_code == 403
    patrol = client.patch("/api/patrols/PATROL-ALPHA-01", headers=guard, json={"status": "COMPLETED"})
    assert patrol.status_code == 200 and patrol.json()["status"] == "COMPLETED"
    rename = client.patch("/api/patrols/PATROL-ALPHA-01", headers=guard, json={"name": "Renamed"})
    assert rename.status_code == 403


def test_aerial_dispatch_needs_field_director(client):
    rfo = as_user(client, "rfo.masinagudi")
    # Release the tanker so only the role rule can refuse it.
    client.post("/api/incidents/INC-2026-0891/resolve?outcome=CONTAINED", headers=as_user(client, "director.mudumalai"))
    created = client.post("/api/incidents", headers=rfo, json={
        "codeName": "MUD-TEST2", "title": "Test fire", "severity": "WARNING", "affectedAreaHectares": 1.0,
        "location": {"lat": 11.56, "lng": 76.65, "sector": "Mudumalai TR - Masinagudi Range - Scrub", "altitudeMeters": 900},
        "weather": {"tempCelsius": 33, "humidityPercent": 20, "windSpeedKmh": 10, "windDirection": "E", "droughtIndex": 500},
    }).json()
    res = client.post(f"/api/incidents/{created['id']}/dispatch", headers=rfo, json={"unitId": "UNIT-TANKER-04"})
    assert res.status_code == 403 and "Field Director" in res.json()["detail"]
    ground = client.post(f"/api/incidents/{created['id']}/dispatch", headers=rfo, json={"unitId": "UNIT-GROUND-T2"})
    assert ground.status_code == 200
    director = as_user(client, "director.mudumalai")
    aerial = client.post(f"/api/incidents/{created['id']}/dispatch", headers=director, json={"unitId": "UNIT-TANKER-04"})
    assert aerial.status_code == 200 and aerial.json()["dispatchedUnitsCount"] == 2


def test_rfo_cannot_create_incident_outside_range(client):
    res = client.post("/api/incidents", headers=as_user(client, "rfo.masinagudi"), json={
        "codeName": "SATHY-X", "title": "Elsewhere", "severity": "WARNING", "affectedAreaHectares": 1.0,
        "location": {"lat": 11.6, "lng": 77.2, "sector": "Sathyamangalam TR - Sathyamangalam Range - Scrub", "altitudeMeters": 700},
        "weather": {"tempCelsius": 33, "humidityPercent": 20, "windSpeedKmh": 10, "windDirection": "E", "droughtIndex": 500},
    })
    assert res.status_code == 403


# --- users ------------------------------------------------------------------------------------

def test_director_manages_users_of_own_reserve(client):
    director = as_user(client, "director.mudumalai")
    listed = {u["username"] for u in client.get("/api/users", headers=director).json()}
    assert listed == {"director.mudumalai", "rfo.masinagudi", "guard.masinagudi"}
    new = client.post("/api/users", headers=director, json={
        "username": "guard.two", "displayName": "Guard Two", "password": "long-enough-pw",
        "role": "FIELD_STAFF", "rangeName": "Masinagudi Range", "beatId": "BEAT-MASINAGUDI"})
    assert new.status_code == 201 and new.json()["reserve"] == "Mudumalai"
    assert login(client, "guard.two", "long-enough-pw").status_code == 200
    wrong_beat = client.post("/api/users", headers=director, json={
        "username": "guard.three", "displayName": "G3", "password": "long-enough-pw",
        "role": "FIELD_STAFF", "rangeName": "Masinagudi Range", "beatId": "BEAT-DHIMBAM"})
    assert wrong_beat.status_code == 422
    off = client.patch(f"/api/users/{new.json()['id']}", headers=director, json={"active": False})
    assert off.json()["active"] is False
    assert login(client, "guard.two", "long-enough-pw").status_code == 401
    assert client.get("/api/users", headers=as_user(client, "rfo.masinagudi")).status_code == 403


def test_deactivated_user_token_stops_working(client):
    director = as_user(client, "director.mudumalai")
    guard = as_user(client, "guard.masinagudi")
    assert client.patch("/api/users/USR-GUARD-MASINAGUDI", headers=director, json={"active": False}).status_code == 200
    assert client.get("/api/auth/me", headers=guard).status_code == 401


# --- field reports ------------------------------------------------------------------------------

def test_field_reports_and_agreement(client):
    guard = as_user(client, "guard.masinagudi")
    director = as_user(client, "director.mudumalai")
    ok = client.post("/api/field-reports", headers=director, json={"kind": "FIRE", "alertId": "FIRMS_20250208_0011", "verdict": "NO_FIRE"})
    assert ok.status_code == 201 and ok.json()["reserve"] == "Mudumalai"
    assert client.post("/api/field-reports", headers=guard, json={"kind": "FIRE", "alertId": "FIRMS_20250219_0013", "verdict": "FIRE"}).status_code == 201
    other_reserve = client.post("/api/field-reports", headers=guard, json={"kind": "FIRE", "alertId": "FIRMS_20250201_0004", "verdict": "FIRE"})
    assert other_reserve.status_code == 403
    water = client.post("/api/field-reports", headers=guard, json={"kind": "WATER", "cellId": "MUD_0401", "verdict": "LOW", "note": "Pond half full"})
    assert water.status_code == 201
    leak = client.post("/api/field-reports", headers=guard, json={"kind": "WATER", "cellId": "MUD_0401", "verdict": "DRY", "note": "at 11.5832, 76.6214"})
    assert leak.status_code == 422
    assert client.post("/api/field-reports", headers=guard, json={"kind": "WATER", "cellId": "MUD_0401", "verdict": "FIRE"}).status_code == 422
    assert client.post("/api/field-reports", headers=guard, json={"kind": "WATER", "cellId": "NOPE_1", "verdict": "DRY"}).status_code == 404

    agreement = client.get("/api/field-reports/agreement", headers=as_user(client, "analyst")).json()
    assert agreement["n"] == 2 and agreement["agree"] == 1 and agreement["agreement"] == 0.5
    assert agreement["matrix"]["likely_false"] == {"FIRE": 1, "NO_FIRE": 1}
    assert len(client.get("/api/field-reports", headers=as_user(client, "rfo.bhavanisagar")).json()) == 0


# --- audit ------------------------------------------------------------------------------------

def test_audit_log_records_who_did_what(client):
    rfo = as_user(client, "rfo.masinagudi")
    client.post("/api/incidents/INC-2026-0891/dispatch", headers=rfo, json={"unitId": "UNIT-GROUND-T2"})
    entries = client.get("/api/audit", headers=as_user(client, "director.mudumalai")).json()
    dispatch = next(e for e in entries if e["action"] == "DISPATCH")
    assert dispatch["username"] == "rfo.masinagudi" and dispatch["targetId"] == "INC-2026-0891"
    assert dispatch["reserve"] == "Mudumalai" and "UNIT-GROUND-T2" in dispatch["detail"]
    assert any(e["action"] == "LOGIN" for e in entries)
    analyst_view = client.get("/api/audit", headers=as_user(client, "analyst")).json()
    assert len(analyst_view) >= len(entries)
