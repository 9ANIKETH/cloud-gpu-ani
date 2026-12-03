"""GPU telemetry endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Query, Request

from app.auth.deps import CurrentUser
from app.schemas.gpu import GpuMetricsResponse, GpuStatusResponse

router = APIRouter(prefix="/gpu", tags=["GPU"])


@router.get("/status", response_model=GpuStatusResponse, summary="Current GPU status")
def gpu_status(request: Request, user: CurrentUser) -> GpuStatusResponse:
    payload = request.app.state.monitor.status()
    return GpuStatusResponse(**payload)


@router.get("/metrics", response_model=GpuMetricsResponse, summary="GPU metrics history")
def gpu_metrics(
    request: Request,
    user: CurrentUser,
    limit: int = Query(default=120, ge=1, le=1000),
) -> GpuMetricsResponse:
    monitor = request.app.state.monitor
    return GpuMetricsResponse(status=monitor.status(), history=monitor.history(limit))
