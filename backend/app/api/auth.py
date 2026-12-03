"""Authentication endpoints."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException, Request, status

from app.auth.deps import CurrentUser, DbSession, client_ip
from app.auth.service import (
    authenticate_user,
    change_password,
    register_user,
    validate_password,
)
from app.models import User
from app.schemas.auth import (
    ChangePasswordRequest,
    LoginRequest,
    ProfileUpdateRequest,
    RegisterRequest,
    TokenResponse,
    UserPublic,
)
from app.security.passwords import hash_password
from app.security.tokens import create_access_token
from app.services.audit import record_audit

router = APIRouter(prefix="/auth", tags=["Authentication"])


def user_public(user: User) -> UserPublic:
    return UserPublic(
        id=user.id,
        email=user.email,
        full_name=user.full_name,
        role=user.role.value,
        is_active=user.is_active,
        credit_balance=round(user.credit_balance, 4),
        created_at=user.created_at,
        last_login_at=user.last_login_at,
    )


def token_response(user: User, request: Request) -> TokenResponse:
    settings = request.app.state.settings
    token, expires_in = create_access_token(
        user_id=user.id, role=user.role.value, settings=settings
    )
    return TokenResponse(
        access_token=token,
        expires_in=expires_in,
        user=user_public(user),
    )


@router.post(
    "/register",
    response_model=TokenResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create a client account",
)
def register(payload: RegisterRequest, request: Request, db: DbSession) -> TokenResponse:
    settings = request.app.state.settings
    user = register_user(
        db,
        settings,
        email=str(payload.email),
        password=payload.password,
        full_name=payload.full_name,
    )
    record_audit(
        db,
        action="auth.register",
        actor=user,
        resource="user",
        resource_id=user.id,
        ip_address=client_ip(request),
    )
    return token_response(user, request)


@router.post("/login", response_model=TokenResponse, summary="Obtain a JWT access token")
def login(payload: LoginRequest, request: Request, db: DbSession) -> TokenResponse:
    user = authenticate_user(db, str(payload.email), payload.password)
    record_audit(
        db,
        action="auth.login",
        actor=user,
        resource="user",
        resource_id=user.id,
        ip_address=client_ip(request),
    )
    return token_response(user, request)


@router.get("/me", response_model=UserPublic, summary="Current account")
def me(user: CurrentUser) -> UserPublic:
    return user_public(user)


@router.patch("/me", response_model=UserPublic, summary="Update display name")
def update_me(payload: ProfileUpdateRequest, user: CurrentUser, db: DbSession) -> UserPublic:
    user.full_name = payload.full_name.strip()[:120]
    db.commit()
    db.refresh(user)
    return user_public(user)


@router.post("/change-password", summary="Change account password")
def change_my_password(
    payload: ChangePasswordRequest,
    request: Request,
    user: CurrentUser,
    db: DbSession,
) -> dict:
    change_password(db, user, payload.current_password, payload.new_password)
    validate_password(payload.new_password)
    record_audit(
        db,
        action="auth.password_change",
        actor=user,
        resource="user",
        resource_id=user.id,
        ip_address=client_ip(request),
    )
    return {"message": "Password updated. Existing tokens remain valid until they expire."}


@router.post("/logout", summary="Client-side logout acknowledgement")
def logout(request: Request, user: CurrentUser, db: DbSession) -> dict:
    record_audit(
        db,
        action="auth.logout",
        actor=user,
        resource="user",
        resource_id=user.id,
        ip_address=client_ip(request),
    )
    return {"message": "Signed out. Discard the access token on the client."}
