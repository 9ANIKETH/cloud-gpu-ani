"""Admin-editable runtime limits and pricing.

Overrides live in the settings table so they survive restarts. The in-memory
Settings object is mutated for immediate effect; every change is validated
and audited.
"""

from __future__ import annotations

import json
import logging
from typing import Any

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.models import Setting, User
from app.services.audit import record_audit

logger = logging.getLogger(__name__)

EDITABLE_FIELDS = (
    "max_concurrent_gpu_jobs",
    "max_concurrent_cpu_jobs",
    "max_job_duration_seconds",
    "max_job_timeout_limit_seconds",
    "gpu_memory_safety_margin_mb",
    "gpu_min_free_memory_mb",
    "gpu_default_job_memory_mb",
    "gpu_max_job_memory_mb",
    "max_active_jobs_per_user",
    "max_queued_jobs_per_user",
    "job_retry_limit",
    "queue_strategy",
    "gpu_credits_per_second",
    "cpu_credits_per_second",
)

SETTING_PREFIX = "runtime."


def load_overrides(db: Session, settings: Settings) -> int:
    count = 0
    rows = db.scalars(select(Setting).where(Setting.key.like(f"{SETTING_PREFIX}%"))).all()
    for row in rows:
        field = row.key[len(SETTING_PREFIX):]
        if field not in EDITABLE_FIELDS:
            continue
        try:
            value = json.loads(row.value)
            setattr(settings, field, value)
            count += 1
        except (ValueError, TypeError, json.JSONDecodeError):
            logger.warning("Ignoring invalid stored setting %s", row.key)
    if count:
        # Cross-field guards after bulk restore.
        if settings.gpu_max_job_memory_mb < settings.gpu_default_job_memory_mb:
            settings.gpu_default_job_memory_mb = settings.gpu_max_job_memory_mb
    return count


def update_runtime_settings(
    db: Session,
    settings: Settings,
    changes: dict[str, Any],
    *,
    actor: User,
    ip_address: str | None = None,
) -> dict[str, Any]:
    applied: dict[str, Any] = {}
    for field, value in changes.items():
        if field not in EDITABLE_FIELDS or value is None:
            continue
        applied[field] = value

    # Validate the prospective values before mutating the live process state.
    prospective_max = applied.get("gpu_max_job_memory_mb", settings.gpu_max_job_memory_mb)
    prospective_default = applied.get(
        "gpu_default_job_memory_mb", settings.gpu_default_job_memory_mb
    )
    if prospective_max < prospective_default:
        raise HTTPException(
            status_code=422,
            detail="gpu_max_job_memory_mb cannot be lower than gpu_default_job_memory_mb",
        )
    prospective_duration = applied.get(
        "max_job_duration_seconds", settings.max_job_duration_seconds
    )
    prospective_limit = applied.get(
        "max_job_timeout_limit_seconds", settings.max_job_timeout_limit_seconds
    )
    if prospective_duration > prospective_limit:
        raise HTTPException(
            status_code=422,
            detail="max_job_duration_seconds cannot exceed max_job_timeout_limit_seconds",
        )
    if not applied:
        raise HTTPException(status_code=422, detail="No valid settings supplied")

    for field, value in applied.items():
        setattr(settings, field, value)

    for field, value in applied.items():
        key = f"{SETTING_PREFIX}{field}"
        row = db.get(Setting, key)
        if row is None:
            row = Setting(key=key, value=json.dumps(value), updated_by=actor.id)
            db.add(row)
        else:
            row.value = json.dumps(value)
            row.updated_by = actor.id
    record_audit(
        db,
        action="settings.update",
        actor=actor,
        resource="settings",
        detail=applied,
        ip_address=ip_address,
        commit=False,
    )
    db.commit()
    logger.info("Runtime settings updated by %s: %s", actor.email, applied)
    return applied
