"""FastAPI dependencies: database sessions, current user, admin guard."""

from __future__ import annotations

from typing import Annotated, Iterator

from fastapi import Depends, Header, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database.base import utcnow
from app.models import ApiKey, User, UserRole
from app.security.tokens import TokenError, api_key_prefix_of, decode_access_token, hash_api_key

bearer_scheme = HTTPBearer(auto_error=False, description="JWT access token")


def get_db(request: Request) -> Iterator[Session]:
    session = request.app.state.db.session()
    try:
        yield session
    finally:
        session.close()


DbSession = Annotated[Session, Depends(get_db)]


def client_ip(request: Request) -> str:
    # Only the direct peer address is trusted; X-Forwarded-For is spoofable
    # unless nginx is explicitly configured to overwrite it.
    return request.client.host if request.client else "unknown"


def _user_from_api_key(db: Session, raw_key: str) -> User | None:
    record = db.scalar(
        select(ApiKey).where(
            ApiKey.key_hash == hash_api_key(raw_key),
            ApiKey.revoked_at.is_(None),
        )
    )
    if not record:
        return None
    if record.last_used_at is None or (utcnow() - record.last_used_at).total_seconds() > 300:
        record.last_used_at = utcnow()
        db.commit()
    return db.get(User, record.user_id)


def get_current_user(
    request: Request,
    db: DbSession,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer_scheme)] = None,
    x_api_key: Annotated[str | None, Header(alias="X-API-Key")] = None,
) -> User:
    user: User | None = None
    token_error: str | None = None

    raw_key = x_api_key
    if not raw_key and credentials and credentials.credentials.startswith("lgc_"):
        raw_key = credentials.credentials

    if raw_key:
        user = _user_from_api_key(db, raw_key)
        if not user:
            raise HTTPException(status_code=401, detail="Invalid or revoked API key")
    elif credentials:
        try:
            payload = decode_access_token(credentials.credentials, request.app.state.settings)
        except TokenError as exc:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail=str(exc),
                headers={"WWW-Authenticate": "Bearer"},
            ) from exc
        user = db.get(User, payload["sub"])
        if not user:
            token_error = "User no longer exists"
    else:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if token_error:
        raise HTTPException(status_code=401, detail=token_error)
    if not user:
        raise HTTPException(status_code=401, detail="Invalid credentials")
    if not user.is_active:
        raise HTTPException(
            status_code=403,
            detail=f"Account suspended: {user.suspended_reason or 'contact an administrator'}",
        )
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]


def require_admin(user: CurrentUser) -> User:
    if user.role != UserRole.admin:
        raise HTTPException(status_code=403, detail="Administrator access required")
    return user


AdminUser = Annotated[User, Depends(require_admin)]


def require_uuid(value: str) -> str:
    import uuid as _uuid

    try:
        return str(_uuid.UUID(value))
    except ValueError as exc:
        raise HTTPException(status_code=404, detail="Resource not found") from exc
