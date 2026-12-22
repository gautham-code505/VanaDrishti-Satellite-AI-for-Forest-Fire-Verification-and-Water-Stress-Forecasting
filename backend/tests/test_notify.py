"""Telegram alert to the ranger when the live feed creates new fire events."""
from backend.app.services import notify
from test_auth import as_user, client  # noqa: F401  (client is a fixture)
from test_ingest import KEY, _fire, _post


def _capture(monkeypatch):
    sent = []
    monkeypatch.setattr(notify, "_send", lambda token, chat, text: sent.append((chat, text)))
    monkeypatch.setenv("VD_INGEST_KEY_FIRMS", KEY)
    monkeypatch.setenv("TELEGRAM_BOT_TOKEN", "t0ken")
    monkeypatch.setenv("TELEGRAM_CHAT_ID", "42")
    return sent


def test_new_fire_events_are_sent_once(client, monkeypatch):
    sent = _capture(monkeypatch)
    body = {"sourceId": "firms", "runId": "n1", "records": [_fire("A"), _fire("B", lat=11.604, lng=76.552)]}
    assert _post(client, body).status_code == 200
    assert _post(client, body).status_code == 200  # the same run retried
    assert len(sent) == 1
    chat, text = sent[0]
    assert chat == "42" and "1 new fire alert" in text and "80%" in text and "11.600,76.550" in text


def test_silent_without_settings_and_when_nothing_is_new(client, monkeypatch):
    sent = _capture(monkeypatch)
    assert _post(client, {"sourceId": "firms", "runId": "n2", "records": []}).status_code == 200
    monkeypatch.delenv("TELEGRAM_BOT_TOKEN")
    assert _post(client, {"sourceId": "firms", "runId": "n3", "records": [_fire("A")]}).status_code == 200
    assert sent == []


def test_a_telegram_failure_never_fails_the_ingest_or_logs_the_token(client, monkeypatch, caplog):
    _capture(monkeypatch)

    def boom(token, chat, text):
        raise OSError(f"https://api.telegram.org/bot{token}/sendMessage refused")

    monkeypatch.setattr(notify, "_send", boom)
    res = _post(client, {"sourceId": "firms", "runId": "n4", "records": [_fire("A")]})
    assert res.status_code == 200 and res.json()["created"] == 1
    assert "t0ken" not in caplog.text
