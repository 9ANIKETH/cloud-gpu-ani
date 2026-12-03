"""Shared response helpers."""

from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session

from app.models import Job, User
from app.schemas.jobs import JobRead


def job_with_email(job: Job, db: Session | None = None, user: User | None = None) -> JobRead:
    email = user.email if user else None
    if email is None and db is not None:
        owner = db.get(User, job.user_id)
        email = owner.email if owner else None
    return JobRead.from_job(job, user_email=email)


def paginate(page: int, page_size: int, total: int) -> dict[str, Any]:
    return {
        "page": page,
        "page_size": page_size,
        "total": total,
        "pages": max(1, (total + page_size - 1) // page_size),
    }
