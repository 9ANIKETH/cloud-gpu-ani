"""Audit logging helpers."""

from __future__ import annotations

import json
import logging
from typing import Any

from sqlalchemy.orm import Session

from app.models import AuditLog, User

logger = logging.getLogger(__name__)


def record_audit(
    db: Session,
    *,
    action: str,
    actor: User | None = None,
    resource: str = "",
    resource_id: str | None = None,
    detail: dict[str, Any] | str | None = None,
    ip_address: str | None = None,
    commit: bool = True,
) -> AuditLog:
    if isinstance(detail, dict):
        detail_text = json.dumps(detail, default=str)[:4000]
    else:
        detail_text = (detail or "")[:4000] or None
    entry = AuditLog(
        actor_id=actor.id if actor else None,
        action=action[:80],
        resource=resource[:40],
        resource_id=resource_id,
        detail=detail_text,
        ip_address=(ip_address or "")[:64] or None,
    )
    db.add(entry)
    if commit:
        db.commit()
    logger.info(
        "audit action=%s actor=%s resource=%s/%s",
        action,
        actor.email if actor else "system",
        resource,
        resource_id,
    )
    return entry
