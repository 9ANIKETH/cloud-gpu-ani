"""GPU domain types and provider contract."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Protocol


@dataclass(slots=True)
class GpuProcess:
    pid: int
    name: str
    used_memory_mb: int | None = None
    process_type: str | None = None


@dataclass(slots=True)
class GpuSnapshot:
    index: int
    name: str
    uuid: str = ""
    driver_version: str = ""
    total_memory_mb: int = 0
    used_memory_mb: int = 0
    free_memory_mb: int = 0
    utilization_percent: float = 0.0
    temperature_c: float | None = None
    power_draw_w: float | None = None
    power_limit_w: float | None = None
    compute_mode: str = ""
    mig_mode: str = ""
    processes: list[GpuProcess] = field(default_factory=list)
    sampled_at: datetime = field(default_factory=lambda: datetime.now(timezone.utc))

    @property
    def memory_utilization_percent(self) -> float:
        if self.total_memory_mb <= 0:
            return 0.0
        return round(self.used_memory_mb / self.total_memory_mb * 100, 2)

    def to_dict(self) -> dict:
        return {
            "index": self.index,
            "name": self.name,
            "uuid": self.uuid,
            "driver_version": self.driver_version,
            "total_memory_mb": self.total_memory_mb,
            "used_memory_mb": self.used_memory_mb,
            "free_memory_mb": self.free_memory_mb,
            "memory_utilization_percent": self.memory_utilization_percent,
            "utilization_percent": self.utilization_percent,
            "temperature_c": self.temperature_c,
            "power_draw_w": self.power_draw_w,
            "power_limit_w": self.power_limit_w,
            "compute_mode": self.compute_mode,
            "mig_mode": self.mig_mode,
            "processes": [
                {
                    "pid": p.pid,
                    "name": p.name,
                    "used_memory_mb": p.used_memory_mb,
                    "process_type": p.process_type,
                }
                for p in self.processes
            ],
            "sampled_at": self.sampled_at.isoformat(),
        }


class GpuUnavailableError(RuntimeError):
    """Raised when no usable NVIDIA GPU can be queried."""


class GpuProvider(Protocol):
    name: str

    def is_available(self) -> bool: ...

    def snapshot(self) -> GpuSnapshot: ...


@dataclass(slots=True)
class AdmissionDecision:
    allowed: bool
    reason: str
    required_mb: int
    reserved_mb: int
    available_mb: int
    total_mb: int

    def to_dict(self) -> dict:
        return {
            "allowed": self.allowed,
            "reason": self.reason,
            "required_mb": self.required_mb,
            "reserved_mb": self.reserved_mb,
            "available_mb": self.available_mb,
            "total_mb": self.total_mb,
        }
