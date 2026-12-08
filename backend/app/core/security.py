"""Password hashing (scrypt) and signed access tokens (JWT, HS256), standard library only."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import logging
import os
import secrets
import time

logger = logging.getLogger(__name__)

TOKEN_HOURS = 12
_SCRYPT = {"n": 2**14, "r": 8, "p": 1}
_DEV_SECRET = "vanadrishti-local-dev-secret"


class AuthConfigError(RuntimeError):
    """AUTH_SECRET is missing on a deployed server."""


def auth_secret() -> bytes:
    """AUTH_SECRET signs tokens. Without it a deployment derives one from its (secret) DATABASE_URL,
    so no extra setup is needed; a fixed dev secret is used locally."""
    secret = os.environ.get("AUTH_SECRET")
    if secret:
        return secret.encode()
    if os.environ.get("VERCEL"):
        db_url = os.environ.get("DATABASE_URL", "")
        if not db_url.startswith(("postgres://", "postgresql")):
            raise AuthConfigError("Set AUTH_SECRET (or a Postgres DATABASE_URL) on this deployment")
        return hmac.new(b"vanadrishti-auth-secret", db_url.encode(), hashlib.sha256).digest()
    logger.warning("AUTH_SECRET not set; using the local development secret")
    return _DEV_SECRET.encode()


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode(), salt=salt, **_SCRYPT)
    return "scrypt${n}${r}${p}${salt}${hash}".format(
        **_SCRYPT, salt=salt.hex(), hash=digest.hex()
    )


def verify_password(password: str, stored: str) -> bool:
    try:
        scheme, n, r, p, salt, expected = stored.split("$")
        if scheme != "scrypt":
            return False
        digest = hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt), n=int(n), r=int(r), p=int(p))
    except (ValueError, TypeError):
        return False
    return hmac.compare_digest(digest.hex(), expected)


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def _unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def create_token(user_id: str, role: str, hours: float = TOKEN_HOURS, now: float | None = None) -> tuple[str, int]:
    """(token, expiry as unix seconds)."""
    issued = int(now if now is not None else time.time())
    exp = issued + int(hours * 3600)
    header = _b64(json.dumps({"alg": "HS256", "typ": "JWT"}, separators=(",", ":")).encode())
    body = _b64(json.dumps({"sub": user_id, "role": role, "iat": issued, "exp": exp}, separators=(",", ":")).encode())
    signature = hmac.new(auth_secret(), f"{header}.{body}".encode(), hashlib.sha256).digest()
    return f"{header}.{body}.{_b64(signature)}", exp


def decode_token(token: str, now: float | None = None) -> dict | None:
    """Claims of a valid, unexpired token; None otherwise."""
    try:
        header, body, signature = token.split(".")
        expected = hmac.new(auth_secret(), f"{header}.{body}".encode(), hashlib.sha256).digest()
        if not hmac.compare_digest(_unb64(signature), expected):
            return None
        if json.loads(_unb64(header)).get("alg") != "HS256":
            return None
        claims = json.loads(_unb64(body))
    except (ValueError, json.JSONDecodeError):
        return None
    if claims.get("exp", 0) < (now if now is not None else time.time()):
        return None
    return claims
