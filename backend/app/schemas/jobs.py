"""Pydantic schemas for jobs."""

from __future__ import annotations

from datetime import datetime
from typing import Any

from pydantic import BaseModel, Field


class JobRead(BaseModel):
    id: str
    name: str
    user_id: str
    user_email: str | None = None
    workload_type: str
    execution_target: str
    status: str
    priority: int
    entrypoint: str
    cpu_cores: float
    memory_mb: int
    gpu_memory_mb: int
    timeout_seconds: int
    exit_code: int | None
    error_message: str | None
    retry_count: int
    max_retries: int
    gpu_seconds: float
    cpu_seconds: float
    peak_gpu_memory_mb: int | None
    queued_at: datetime
    started_at: datetime | None
    finished_at: datetime | None
    created_at: datetime
    duration_seconds: float | None
    queue_position: int | None = None
    progress: str | None = None

    @classmethod
    def from_job(cls, job, *, user_email: str | None = None, **extra: Any) -> "JobRead":  # noqa: ANN001
        return cls(
            id=job.id,
            name=job.name,
            user_id=job.user_id,
            user_email=user_email,
            workload_type=job.workload_type.value,
            execution_target=job.execution_target.value,
            status=job.status.value,
            priority=job.priority,
            entrypoint=job.entrypoint,
            cpu_cores=job.cpu_cores,
            memory_mb=job.memory_mb,
            gpu_memory_mb=job.gpu_memory_mb,
            timeout_seconds=job.timeout_seconds,
            exit_code=job.exit_code,
            error_message=job.error_message,
            retry_count=job.retry_count,
            max_retries=job.max_retries,
            gpu_seconds=job.gpu_seconds,
            cpu_seconds=job.cpu_seconds,
            peak_gpu_memory_mb=job.peak_gpu_memory_mb,
            queued_at=job.queued_at,
            started_at=job.started_at,
            finished_at=job.finished_at,
            created_at=job.created_at,
            duration_seconds=job.duration_seconds,
            **extra,
        )


class JobListResponse(BaseModel):
    items: list[JobRead]
    total: int
    page: int
    page_size: int
    counts: dict[str, int] = {}


class JobEventRead(BaseModel):
    id: str
    level: str
    event: str
    message: str
    created_at: datetime

    class Config:
        from_attributes = True


class JobDetailResponse(BaseModel):
    job: JobRead
    events: list[JobEventRead]
    logs: str
    log_truncated: bool = False
    results: list[dict[str, Any]] = []


class JobLogsResponse(BaseModel):
    job_id: str
    logs: str
    truncated: bool
    bytes: int


class JobSubmitResponse(BaseModel):
    job: JobRead
    queue_position: int | None
    admission: dict[str, Any] | None = None
    message: str


class JobCreateOptions(BaseModel):
    """Documented multipart form fields (OpenAPI helper)."""

    name: str = Field(min_length=1, max_length=120)
    workload_type: str = "python"
    entrypoint: str = "main.py"
    priority: int = Field(default=5, ge=1, le=10)
    cpu_cores: float = Field(default=1.0, ge=0.1, le=8)
    memory_mb: int = Field(default=1024, ge=256, le=12288)
    gpu_memory_mb: int = Field(default=1024, ge=0, le=65536)
    timeout_seconds: int = Field(default=60, ge=5, le=86400)


class CancelResponse(BaseModel):
    job: JobRead
    message: str
