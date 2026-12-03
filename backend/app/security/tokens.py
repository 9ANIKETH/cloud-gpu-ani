"""JWT access tokens and API key primitives."""

from __future__ import annotations

import hashlib
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

import jwt

from app.core.config import Settings

API_KEY_PREFIX = "lgc_"
TOKEN_TYPE_ACCESS = "access"


class TokenError(Exception):
    pass


def create_access_token(
    *,
    user_id: str,
    role: str,
    settings: Settings,
    expires_minutes: int | None = None,
) -> tuple[str, int]:
    now = datetime.now(timezone.utc)
    expires_delta = timedelta(minutes=expires_minutes or settings.access_token_expire_minutes)
    payload = {
        "sub": user_id,
        "role": role,
        "type": TOKEN_TYPE_ACCESS,
        "iat": int(now.timestamp()),
        "exp": int((now + expires_delta).timestamp()),
        "jti": uuid.uuid4().hex,
        "iss": "lucas-gpu-cloud",
    }
    token = jwt.encode(payload, settings.secret_key, algorithm=settings.jwt_algorithm)
    return token, int(expires_delta.total_seconds())


def decode_access_token(token: str, settings: Settings) -> dict[str, Any]:
    try:
        payload = jwt.decode(
            token,
            settings.secret_key,
            algorithms=[settings.jwt_algorithm],
            issuer="lucas-gpu-cloud",
        )
    except jwt.ExpiredSignatureError as exc:
        raise TokenError("Token expired") from exc
    except jwt.InvalidTokenError as exc:
        raise TokenError("Invalid token") from exc
    if payload.get("type") != TOKEN_TYPE_ACCESS or not payload.get("sub"):
        raise TokenError("Invalid token payload")
    return payload


def generate_api_key() -> tuple[str, str, str]:
    """Return (plaintext, prefix, hash). The plaintext is shown once only."""
    secret = secrets.token_urlsafe(32)
    prefix = secrets.token_hex(4)
    plaintext = f"{API_KEY_PREFIX}{prefix}_{secret}"
    return plaintext, prefix, hash_api_key(plaintext)


def hash_api_key(plaintext: str) -> str:
    return hashlib.sha256(plaintext.encode("utf-8")).hexdigest()


def api_key_prefix_of(plaintext: str) -> str | None:
    if not plaintext.startswith(API_KEY_PREFIX):
        return None
    rest = plaintext[len(API_KEY_PREFIX):]
    return rest.split("_", 1)[0] if "_" in rest else None


def generate_password_reset_token() -> str:
    return secrets.token_urlsafe(32)
