"""Authentication and account services."""

from __future__ import annotations

import logging
import re

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.database.base import utcnow
from app.models import ApiKey, User, UserRole
from app.security.passwords import hash_password, verify_password
from app.security.tokens import generate_api_key

logger = logging.getLogger(__name__)

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
MIN_PASSWORD_LENGTH = 10


def normalize_email(email: str) -> str:
    normalized = email.strip().lower()
    if len(normalized) > 320 or not EMAIL_RE.match(normalized):
        raise HTTPException(status_code=422, detail="Enter a valid email address")
    return normalized


def validate_password(password: str) -> None:
    if len(password) < MIN_PASSWORD_LENGTH:
        raise HTTPException(
            status_code=422,
            detail=f"Password must be at least {MIN_PASSWORD_LENGTH} characters",
        )
    if len(password.encode("utf-8")) > 72:
        raise HTTPException(status_code=422, detail="Password must be at most 72 bytes")
    if password.lower() in {"password123", "12345678910", "qwertyuiop"}:
        raise HTTPException(status_code=422, detail="Password is too common")


def register_user(
    db: Session,
    settings: Settings,
    *,
    email: str,
    password: str,
    full_name: str,
) -> User:
    normalized = normalize_email(email)
    validate_password(password)
    if db.scalar(select(User).where(User.email == normalized)):
        raise HTTPException(status_code=409, detail="An account with this email already exists")

    user = User(
        email=normalized,
        full_name=full_name.strip()[:120],
        password_hash=hash_password(password),
        role=UserRole.client,
        credit_balance=settings.initial_credits,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    logger.info("Registered user %s", user.id)
    return user


def authenticate_user(db: Session, email: str, password: str) -> User:
    normalized = email.strip().lower()
    user = db.scalar(select(User).where(User.email == normalized))
    # Always run a hash comparison to reduce timing differences.
    stored = user.password_hash if user else "$2b$12$" + "x" * 53
    if not verify_password(password, stored) or not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
        )
    if not user.is_active:
        raise HTTPException(
            status_code=403,
            detail=f"Account suspended: {user.suspended_reason or 'contact an administrator'}",
        )
    user.last_login_at = utcnow()
    db.commit()
    return user


def bootstrap_admin(db: Session, settings: Settings) -> User | None:
    """Create the configured admin once. Never overwrites an existing account."""
    existing = db.scalar(select(User).where(User.role == UserRole.admin))
    if existing:
        return None
    email = normalize_email(settings.admin_email)
    if db.scalar(select(User).where(User.email == email)):
        return None
    if len(settings.admin_password) < MIN_PASSWORD_LENGTH:
        logger.warning("Admin bootstrap skipped: LGC_ADMIN_PASSWORD is too short")
        return None
    admin = User(
        email=email,
        full_name=settings.admin_name,
        password_hash=hash_password(settings.admin_password),
        role=UserRole.admin,
        credit_balance=settings.initial_credits,
    )
    db.add(admin)
    db.commit()
    db.refresh(admin)
    if settings.admin_password == "ChangeThisAdminPassword1!":
        logger.warning("Bootstrap admin uses the default password. Change it immediately.")
    logger.info("Created bootstrap administrator %s", email)
    return admin


DEMO_ACCOUNTS: tuple[tuple[str, str, str, UserRole], ...] = (
    ("client@lucas.internal", "ClientPass123!", "Demo Client", UserRole.client),
    ("admin@lucas.internal", "AdminPass123!", "Demo Admin", UserRole.admin),
)


def seed_demo_accounts(db: Session, settings: Settings) -> int:
    """Create or repair the development demo logins used by the sign-in page.

    Only runs outside production. Existing demo rows keep their name and
    credits, but their password is reset when it no longer verifies, so the
    quick-fill buttons always work after an upgrade.
    """
    if settings.environment != "development" or not settings.seed_demo_accounts:
        return 0

    created = 0
    for email, password, full_name, role in DEMO_ACCOUNTS:
        user = db.scalar(select(User).where(User.email == email))
        if user is None:
            user = User(
                email=email,
                full_name=full_name,
                password_hash=hash_password(password),
                role=role,
                is_active=True,
                credit_balance=settings.initial_credits,
            )
            db.add(user)
            db.commit()
            db.refresh(user)
            created += 1
            logger.info("Created demo account %s", email)
            continue

        repaired = False
        if not verify_password(password, user.password_hash):
            user.password_hash = hash_password(password)
            repaired = True
        if not user.is_active:
            user.is_active = True
            user.suspended_reason = None
            repaired = True
        if repaired:
            db.commit()
            logger.info("Repaired demo account %s", email)
    return created


def create_api_key(db: Session, user: User, name: str) -> tuple[ApiKey, str]:
    active_count = db.scalar(
        select(func.count(ApiKey.id)).where(
            ApiKey.user_id == user.id, ApiKey.revoked_at.is_(None)
        )
    )
    if (active_count or 0) >= 10:
        raise HTTPException(status_code=409, detail="Maximum of 10 active API keys per account")
    plaintext, prefix, key_hash = generate_api_key()
    record = ApiKey(
        user_id=user.id,
        name=(name.strip() or "Unnamed key")[:80],
        prefix=prefix,
        key_hash=key_hash,
    )
    db.add(record)
    db.commit()
    db.refresh(record)
    return record, plaintext


def revoke_api_key(db: Session, user: User, key_id: str) -> ApiKey:
    record = db.get(ApiKey, key_id)
    if not record or record.user_id != user.id:
        raise HTTPException(status_code=404, detail="API key not found")
    if record.revoked_at is None:
        record.revoked_at = utcnow()
        db.commit()
    return record


def change_password(db: Session, user: User, current_password: str, new_password: str) -> None:
    if not verify_password(current_password, user.password_hash):
        raise HTTPException(status_code=400, detail="Current password is incorrect")
    validate_password(new_password)
    user.password_hash = hash_password(new_password)
    db.commit()
