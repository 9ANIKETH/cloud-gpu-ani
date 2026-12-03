"""Pydantic schemas for GPU telemetry and system status."""

from __future__ import annotations

from typing import Any

from pydantic import BaseModel


class GpuProcessInfo(BaseModel):
    pid: int
    name: str
    used_memory_mb: int | None = None
    process_type: str | None = None


class GpuInfo(BaseModel):
    index: int
    name: str
    uuid: str
    driver_version: str
    total_memory_mb: int
    used_memory_mb: int
    free_memory_mb: int
    memory_utilization_percent: float
    utilization_percent: float
    temperature_c: float | None
    power_draw_w: float | None
    power_limit_w: float | None
    compute_mode: str
    mig_mode: str
    processes: list[GpuProcessInfo]
    sampled_at: str


class SystemInfo(BaseModel):
    cpu_percent: float
    memory_total_mb: int
    memory_used_mb: int
    memory_percent: float
    load_average: list[float]
    process_count: int


class GpuSafetyInfo(BaseModel):
    safety_margin_mb: int
    min_free_memory_mb: int
    default_job_memory_mb: int
    max_job_memory_mb: int
    max_concurrent_gpu_jobs: int
    max_concurrent_cpu_jobs: int
    max_job_duration_seconds: int


class AdmissionInfo(BaseModel):
    allowed: bool
    reason: str
    required_mb: int
    reserved_mb: int
    available_mb: int
    total_mb: int


class GpuStatusResponse(BaseModel):
    available: bool
    gpu_present: bool
    error: str | None
    provider: str | None
    availability_reason: str
    gpu: GpuInfo | None
    admission: AdmissionInfo
    safety: GpuSafetyInfo
    system: SystemInfo
    sampled_at: str


class MetricPoint(BaseModel):
    t: str
    utilization: float
    memory_used_mb: int
    memory_total_mb: int
    temperature_c: float | None = None
    power_w: float | None = None


class GpuMetricsResponse(BaseModel):
    status: GpuStatusResponse
    history: list[MetricPoint]


class HealthResponse(BaseModel):
    status: str
    version: str
    database: bool
    redis: bool
    gpu: bool
    execution_mode: str
    sandbox_ready: bool
    details: dict[str, Any] = {}
