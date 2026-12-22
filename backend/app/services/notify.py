"""Tell the ranger on Telegram about new fire events from the live feed.

Off unless TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID are set on the server. A failure never affects the ingest, and
the error text is not logged because it can contain the bot token.
"""

from __future__ import annotations

import json
import logging
import os
import urllib.request

from sqlalchemy.orm import Session

from backend.app.models import models

logger = logging.getLogger(__name__)
MAX_LINES = 5


def _send(token: str, chat: str, text: str) -> None:
    req = urllib.request.Request(f"https://api.telegram.org/bot{token}/sendMessage",
                                 data=json.dumps({"chat_id": chat, "text": text}).encode(),
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=5):  # noqa: S310 (fixed https host)
        pass


def _line(ev: models.Event) -> str:
    sure = "not scored" if ev.confidence is None else f"{round(ev.confidence * 100)}% likely fire"
    return (f"{ev.priority} {ev.reserve}, {ev.observedAt}: {sure}\n"
            f"https://maps.google.com/?q={ev.lat:.3f},{ev.lng:.3f}")


def fire_alerts(db: Session, run: models.IngestRun) -> None:
    """One message for the events this run created, most urgent first."""
    token, chat = os.environ.get("TELEGRAM_BOT_TOKEN"), os.environ.get("TELEGRAM_CHAT_ID")
    if not (token and chat and run.created):
        return
    events = db.query(models.Event).filter(models.Event.sourceId == run.sourceId, models.Event.family == "FIRE",
                                           models.Event.createdAt == run.startedAt) \
        .order_by(models.Event.priorityScore.desc()).all()
    if not events:
        return
    head = f"VanaDrishti: {len(events)} new fire alert{'s' if len(events) > 1 else ''}. Please check on the ground."
    more = [f"...and {len(events) - MAX_LINES} more in the app"] if len(events) > MAX_LINES else []
    try:
        _send(token, chat, "\n\n".join([head, *map(_line, events[:MAX_LINES]), *more]))
    except Exception as err:  # never fail the ingest over a notification
        logger.warning(f"Telegram alert not sent ({type(err).__name__})")
