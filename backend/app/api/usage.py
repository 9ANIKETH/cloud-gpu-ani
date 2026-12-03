"""Usage and credit endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Query, Request

from app.auth.deps import CurrentUser, DbSession
from app.schemas.usage import UsageSummaryResponse
from app.services.usage import usage_summary

router = APIRouter(prefix="/usage", tags=["Usage"])


@router.get("", response_model=UsageSummaryResponse, summary="Usage summary and balance")
def get_usage(
    request: Request,
    user: CurrentUser,
    db: DbSession,
    days: int = Query(default=14, ge=1, le=90),
) -> UsageSummaryResponse:
    return usage_summary(db, request.app.state.settings, user, days=days)


@router.get(
    "/history",
    response_model=UsageSummaryResponse,
    summary="Usage history (same shape as summary, longer window)",
)
def get_usage_history(
    request: Request,
    user: CurrentUser,
    db: DbSession,
    days: int = Query(default=90, ge=1, le=365),
) -> UsageSummaryResponse:
    return usage_summary(db, request.app.state.settings, user, days=days)
