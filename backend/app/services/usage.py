"""Usage aggregation and credit calculations."""

from __future__ import annotations

from collections import OrderedDict
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.database.base import utcnow
from app.models import Job, UsageRecord, User
from app.schemas.usage import (
    DailyUsage,
    UsageRecordRead,
    UsageSummaryResponse,
    UsageTotals,
)


def usage_summary(
    db: Session, settings: Settings, user: User, *, days: int = 14
) -> UsageSummaryResponse:
    records = list(
        db.scalars(
            select(UsageRecord)
            .where(UsageRecord.user_id == user.id)
            .order_by(UsageRecord.created_at.desc())
        ).all()
    )
    job_ids = {r.job_id for r in records}
    jobs = {
        j.id: j.name
        for j in db.scalars(select(Job).where(Job.id.in_(job_ids))).all()
    } if job_ids else {}

    gpu_seconds = round(sum(r.gpu_seconds for r in records), 3)
    cpu_seconds = round(sum(r.cpu_seconds for r in records), 3)
    credits = round(sum(r.credits for r in records), 4)

    day_keys = OrderedDict()
    today = utcnow().date()
    for offset in range(days - 1, -1, -1):
        key = (today - timedelta(days=offset)).isoformat()
        day_keys[key] = {"gpu_seconds": 0.0, "cpu_seconds": 0.0, "credits": 0.0, "jobs": 0}

    for record in records:
        key = record.created_at.date().isoformat()
        if key not in day_keys:
            continue
        bucket = day_keys[key]
        bucket["gpu_seconds"] += record.gpu_seconds
        bucket["cpu_seconds"] += record.cpu_seconds
        bucket["credits"] += record.credits
        bucket["jobs"] += 1

    daily = [
        DailyUsage(
            date=key,
            gpu_seconds=round(value["gpu_seconds"], 2),
            cpu_seconds=round(value["cpu_seconds"], 2),
            credits=round(value["credits"], 4),
            jobs=value["jobs"],
        )
        for key, value in day_keys.items()
    ]

    recent = [
        UsageRecordRead(
            job_id=record.job_id,
            job_name=jobs.get(record.job_id),
            execution_target=record.execution_target.value,
            gpu_seconds=round(record.gpu_seconds, 2),
            cpu_seconds=round(record.cpu_seconds, 2),
            credits=round(record.credits, 4),
            created_at=record.created_at,
        )
        for record in records[:50]
    ]

    return UsageSummaryResponse(
        totals=UsageTotals(
            gpu_seconds=gpu_seconds,
            cpu_seconds=cpu_seconds,
            credits=credits,
            jobs=len(records),
        ),
        daily=daily,
        recent=recent,
        credit_balance=round(user.credit_balance, 4),
        pricing={
            "gpu_credits_per_second": settings.gpu_credits_per_second,
            "cpu_credits_per_second": settings.cpu_credits_per_second,
            "currency": "credits",
        },
    )


def platform_usage(db: Session, settings: Settings) -> dict[str, Any]:
    records = list(db.scalars(select(UsageRecord)).all())
    return {
        "gpu_seconds": round(sum(r.gpu_seconds for r in records), 3),
        "cpu_seconds": round(sum(r.cpu_seconds for r in records), 3),
        "credits": round(sum(r.credits for r in records), 4),
        "records": len(records),
        "pricing": {
            "gpu_credits_per_second": settings.gpu_credits_per_second,
            "cpu_credits_per_second": settings.cpu_credits_per_second,
        },
    }
