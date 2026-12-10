"""Field photos and voice notes: metadata (GPS) removed, type and size checks, retries, area rules."""
import base64
import io

import pytest

from backend.app.services import attachments as att
from test_auth import as_user, client  # noqa: F401  (client is a fixture)

PIL = pytest.importorskip("PIL.Image")


def _gps_exif():
    from PIL import Image

    exif = Image.Exif()
    exif[0x010F] = "PhoneMaker"  # camera make
    gps = {1: "N", 2: (11.0, 34.0, 59.0), 3: "E", 4: (76.0, 39.0, 41.0)}
    exif[0x8825] = gps
    return exif


def photo(fmt="JPEG", size=(64, 48)):
    from PIL import Image

    buf = io.BytesIO()
    Image.new("RGB", size, (40, 120, 60)).save(buf, fmt, exif=_gps_exif(), quality=80)
    return buf.getvalue()


def _b64(data):
    return base64.b64encode(data).decode()


def _event(client, who="guard.masinagudi"):
    rfo = as_user(client, "rfo.masinagudi")
    eid = client.get("/api/events", headers=rfo, params={"family": "FIRE"}).json()["items"][0]["id"]
    client.patch(f"/api/events/{eid}", headers=rfo, json={"assigneeId": "USR-GUARD-MASINAGUDI"})
    return eid, as_user(client, who)


@pytest.mark.parametrize("fmt,mime", [("JPEG", "image/jpeg"), ("WEBP", "image/webp")])
def test_photo_metadata_and_gps_are_removed(fmt, mime):
    from PIL import Image

    raw = photo(fmt)
    assert Image.open(io.BytesIO(raw)).getexif().get(0x8825)  # the test photo really has GPS
    clean = att.check("PHOTO", mime, raw, None)
    img = Image.open(io.BytesIO(clean))
    img.load()  # still a valid image
    assert img.size == (64, 48) and not img.getexif() and b"PhoneMaker" not in clean and b"Exif" not in clean


def test_upload_download_retry_and_detail(client):
    eid, guard = _event(client)
    body = {"kind": "PHOTO", "mime": "image/jpeg", "dataBase64": _b64(photo()), "clientId": "ph-1",
            "offlineCreatedAt": "2026-02-10T08:00:00+05:30"}
    res = client.post(f"/api/events/{eid}/attachments", headers=guard, json=body)
    assert res.status_code == 201, res.text
    meta = res.json()
    assert meta["kind"] == "PHOTO" and meta["url"] == f"/api/attachments/{meta['id']}" and meta["sizeBytes"] > 0
    again = client.post(f"/api/events/{eid}/attachments", headers=guard, json=body)
    assert again.status_code == 200 and again.json()["id"] == meta["id"]  # offline retry: no duplicate
    got = client.get(meta["url"], headers=as_user(client, "director.mudumalai"))
    assert got.status_code == 200 and got.headers["content-type"] == "image/jpeg" and b"Exif" not in got.content
    assert "private" in got.headers["cache-control"]
    detail = client.get(f"/api/events/{eid}", headers=guard).json()
    assert [a["id"] for a in detail["attachments"]] == [meta["id"]] and "data" not in detail["attachments"][0]
    # outside the area: Bhavanisagar RFO cannot see a Mudumalai event's photo
    assert client.get(meta["url"], headers=as_user(client, "rfo.bhavanisagar")).status_code == 404
    assert client.get(meta["url"]).status_code == 401


def test_voice_note_and_link_to_offline_verdict(client):
    eid, guard = _event(client)
    client.post(f"/api/events/{eid}/verdicts", headers=guard, json={"verdict": "FIRE", "clientId": "v-1"})
    webm = b"\x1a\x45\xdf\xa3" + b"\x00" * 2000
    res = client.post(f"/api/events/{eid}/attachments", headers=guard, json={
        "kind": "VOICE", "mime": "audio/webm", "dataBase64": _b64(webm), "durationSeconds": 12.5,
        "clientId": "vo-1", "verdictClientId": "v-1"})
    assert res.status_code == 201 and res.json()["durationSeconds"] == 12.5 and res.json()["verdictId"]
    detail = client.get(f"/api/events/{eid}", headers=guard).json()
    assert detail["state"] == "RESOLVED" and detail["attachments"][0]["verdictId"] == detail["verdicts"][0]["id"]


def test_upload_checks(client):
    eid, guard = _event(client)

    def post(**kw):
        body = {"kind": "PHOTO", "mime": "image/jpeg", "dataBase64": _b64(photo()), **kw}
        return client.post(f"/api/events/{eid}/attachments", headers=guard, json=body).status_code

    assert post(mime="image/png") == 422
    assert post(mime="image/webp") == 422  # says WebP, bytes are JPEG
    assert post(dataBase64="not base64!!") == 422
    assert post(dataBase64=_b64(b"\xff\xd8\xff" + b"\x00" * (301 * 1024))) == 413
    webm = _b64(b"\x1a\x45\xdf\xa3" + b"\x00" * 100)
    assert post(kind="VOICE", mime="audio/webm", dataBase64=webm) == 422  # no duration
    assert post(kind="VOICE", mime="audio/webm", dataBase64=webm, durationSeconds=61) == 422
    assert post(extra=1) == 422
    assert client.post(f"/api/events/{eid}/attachments", headers=as_user(client, "viewer"),
                       json={"kind": "PHOTO", "mime": "image/jpeg", "dataBase64": _b64(photo())}).status_code == 403


def test_at_most_ten_per_event(client):
    eid, guard = _event(client)
    for i in range(10):
        assert client.post(f"/api/events/{eid}/attachments", headers=guard, json={
            "kind": "PHOTO", "mime": "image/jpeg", "dataBase64": _b64(photo()), "clientId": f"p{i}"}).status_code == 201
    assert client.post(f"/api/events/{eid}/attachments", headers=guard, json={
        "kind": "PHOTO", "mime": "image/jpeg", "dataBase64": _b64(photo())}).status_code == 409
