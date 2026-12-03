"""System/health endpoints."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Request

from app.auth.deps import AdminUser, CurrentUser
from app.schemas.gpu import HealthResponse

router = APIRouter(tags=["System"])


@router.get("/health", response_model=HealthResponse, summary="Health check")
def health(request: Request) -> HealthResponse:
    from app import __version__

    app = request.app
    db_ok = app.state.db.ping()
    gpu_status = app.state.monitor.status()
    sandbox = app.state.sandbox.status
    redis_ok = app.state.queue.backend == "redis"
    details = {
        "queue_backend": app.state.queue.backend,
        "sandbox": sandbox.to_dict(),
        "gpu_error": gpu_status.get("error"),
        "uptime_seconds": app.state.uptime_seconds(),
    }
    healthy = db_ok and gpu_status.get("gpu_present", False)
    return HealthResponse(
        status="ok" if healthy else "degraded",
        version=__version__,
        database=db_ok,
        redis=redis_ok,
        gpu=bool(gpu_status.get("gpu_present")),
        execution_mode=app.state.settings.execution_mode,
        sandbox_ready=sandbox.ready,
        details=details,
    )


@router.get("/config", summary="Client-safe platform configuration")
def client_config(request: Request, user: CurrentUser) -> dict[str, Any]:
    s = request.app.state.settings
    return {
        "app_name": s.app_name,
        "limits": {
            "max_concurrent_gpu_jobs": s.max_concurrent_gpu_jobs,
            "max_concurrent_cpu_jobs": s.max_concurrent_cpu_jobs,
            "max_job_duration_seconds": s.max_job_duration_seconds,
            "max_job_timeout_limit_seconds": s.max_job_timeout_limit_seconds,
            "gpu_max_job_memory_mb": s.gpu_max_job_memory_mb,
            "gpu_default_job_memory_mb": s.gpu_default_job_memory_mb,
            "gpu_memory_safety_margin_mb": s.gpu_memory_safety_margin_mb,
            "max_upload_mb": s.max_upload_mb,
            "max_active_jobs_per_user": s.max_active_jobs_per_user,
            "max_queued_jobs_per_user": s.max_queued_jobs_per_user,
        },
        "pricing": {
            "gpu_credits_per_second": s.gpu_credits_per_second,
            "cpu_credits_per_second": s.cpu_credits_per_second,
        },
        "workloads": {
            "python": {"target": "gpu", "entrypoint_ext": [".py"]},
            "pytorch": {"target": "gpu", "entrypoint_ext": [".py"]},
            "cuda": {"target": "gpu", "entrypoint_ext": [".cu", ".cpp", ".cc", ".c"]},
            "python_cpu": {"target": "cpu", "entrypoint_ext": [".py"]},
        },
        "execution": {
            "mode": s.execution_mode,
            "sandbox_ready": request.app.state.sandbox.status.ready,
            "reason": request.app.state.sandbox.status.reason,
            "gpu_container_support": request.app.state.sandbox.status.gpu_runtime_ready,
        },
        "queue_strategy": s.queue_strategy,
    }


@router.get("/admin/scheduler", tags=["Administration"], summary="Scheduler diagnostics")
def scheduler_status(request: Request, admin: AdminUser) -> dict:
    return request.app.state.scheduler.status()
