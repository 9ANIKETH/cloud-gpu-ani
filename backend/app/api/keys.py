"""API key management."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException, Request, status
from sqlalchemy import select

from app.auth.deps import CurrentUser, DbSession, client_ip, require_uuid
from app.auth.service import create_api_key, revoke_api_key
from app.models import ApiKey
from app.schemas.auth import ApiKeyCreateRequest, ApiKeyCreatedResponse, ApiKeyPublic
from app.services.audit import record_audit

router = APIRouter(prefix="/api-keys", tags=["API Keys"])


def _public(key: ApiKey) -> ApiKeyPublic:
    return ApiKeyPublic(
        id=key.id,
        name=key.name,
        prefix=key.prefix,
        created_at=key.created_at,
        last_used_at=key.last_used_at,
        revoked_at=key.revoked_at,
    )


@router.get("", response_model=list[ApiKeyPublic], summary="List API keys")
def list_keys(user: CurrentUser, db: DbSession) -> list[ApiKeyPublic]:
    keys = db.scalars(
        select(ApiKey).where(ApiKey.user_id == user.id).order_by(ApiKey.created_at.desc())
    ).all()
    return [_public(k) for k in keys]


@router.post(
    "",
    response_model=ApiKeyCreatedResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create an API key (shown once)",
)
def create_key(
    payload: ApiKeyCreateRequest,
    request: Request,
    user: CurrentUser,
    db: DbSession,
) -> ApiKeyCreatedResponse:
    key, plaintext = create_api_key(db, user, payload.name)
    record_audit(
        db,
        action="apikey.create",
        actor=user,
        resource="api_key",
        resource_id=key.id,
        detail={"name": key.name},
        ip_address=client_ip(request),
    )
    return ApiKeyCreatedResponse(key=_public(key), plaintext=plaintext)


@router.delete("/{key_id}", response_model=ApiKeyPublic, summary="Revoke an API key")
def delete_key(
    key_id: str,
    request: Request,
    user: CurrentUser,
    db: DbSession,
) -> ApiKeyPublic:
    key = revoke_api_key(db, user, require_uuid(key_id))
    record_audit(
        db,
        action="apikey.revoke",
        actor=user,
        resource="api_key",
        resource_id=key.id,
        ip_address=client_ip(request),
    )
    return _public(key)
