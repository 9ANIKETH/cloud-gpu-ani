"""Usage, billing and admin schemas."""

from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel, Field


class UsageTotals(BaseModel):
    gpu_seconds: float
    cpu_seconds: float
    credits: float
    jobs: int


class UsageRecordRead(BaseModel):
    job_id: str
    job_name: str | None = None
    execution_target: str
    gpu_seconds: float
    cpu_seconds: float
    credits: float
    created_at: datetime


class DailyUsage(BaseModel):
    date: str
    gpu_seconds: float
    cpu_seconds: float
    credits: float
    jobs: int


class UsageSummaryResponse(BaseModel):
    totals: UsageTotals
    daily: list[DailyUsage]
    recent: list[UsageRecordRead]
    credit_balance: float
    pricing: dict[str, float | str]


class AdminUserRead(BaseModel):
    id: str
    email: str
    full_name: str
    role: str
    is_active: bool
    credit_balance: float
    created_at: datetime
    last_login_at: datetime | None
    job_count: int = 0
    active_job_count: int = 0
    gpu_seconds: float = 0.0


class AdminUserUpdate(BaseModel):
    is_active: bool | None = None
    role: str | None = Field(default=None, pattern="^(admin|client)$")
    suspended_reason: str | None = Field(default=None, max_length=500)
    credit_delta: float | None = Field(default=None, ge=-100000, le=100000)


class AdminSettingsRead(BaseModel):
    max_concurrent_gpu_jobs: int
    max_concurrent_cpu_jobs: int
    max_job_duration_seconds: int
    max_job_timeout_limit_seconds: int
    gpu_memory_safety_margin_mb: int
    gpu_min_free_memory_mb: int
    gpu_default_job_memory_mb: int
    gpu_max_job_memory_mb: int
    max_active_jobs_per_user: int
    max_queued_jobs_per_user: int
    job_retry_limit: int
    queue_strategy: str
    gpu_credits_per_second: float
    cpu_credits_per_second: float
    execution_mode: str
    sandbox_ready: bool


class AdminSettingsUpdate(BaseModel):
    max_concurrent_gpu_jobs: int | None = Field(default=None, ge=0, le=8)
    max_concurrent_cpu_jobs: int | None = Field(default=None, ge=0, le=32)
    max_job_duration_seconds: int | None = Field(default=None, ge=5, le=3600)
    max_job_timeout_limit_seconds: int | None = Field(default=None, ge=10, le=86400)
    gpu_memory_safety_margin_mb: int | None = Field(default=None, ge=0, le=8192)
    gpu_min_free_memory_mb: int | None = Field(default=None, ge=0, le=8192)
    gpu_default_job_memory_mb: int | None = Field(default=None, ge=128, le=16384)
    gpu_max_job_memory_mb: int | None = Field(default=None, ge=128, le=16384)
    max_active_jobs_per_user: int | None = Field(default=None, ge=1, le=64)
    max_queued_jobs_per_user: int | None = Field(default=None, ge=1, le=1000)
    job_retry_limit: int | None = Field(default=None, ge=0, le=5)
    queue_strategy: str | None = Field(default=None, pattern="^(fifo|priority|fair)$")
    gpu_credits_per_second: float | None = Field(default=None, ge=0, le=1000)
    cpu_credits_per_second: float | None = Field(default=None, ge=0, le=1000)


class AdminJobRead(BaseModel):
    id: str
    user_id: str
    user_email: str
    name: str
    workload_type: str
    execution_target: str
    status: str
    priority: int
    cpu_cores: float
    memory_mb: int
    gpu_memory_mb: int
    timeout_seconds: int
    retry_count: int
    exit_code: int | None
    error_message: str | None
    queued_at: datetime
    started_at: datetime | None
    finished_at: datetime | None
    gpu_seconds: float
    cpu_seconds: float


class AdminOverviewResponse(BaseModel):
    users_total: int
    users_active: int
    jobs_total: int
    jobs_running: int
    jobs_queued: int
    jobs_failed: int
    gpu_seconds_total: float
    credits_total: float
    gpu: dict


class AdminLogResponse(BaseModel):
    lines: list[str]
    truncated: bool
    source: str


class AuditLogRead(BaseModel):
    id: str
    actor_id: str | None
    actor_email: str | None = None
    action: str
    resource: str
    resource_id: str | None
    detail: str | None
    ip_address: str | None
    created_at: datetime

    class Config:
        from_attributes = True
