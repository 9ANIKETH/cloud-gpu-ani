"""Live GPU/system monitor shared by REST, WebSocket and the scheduler."""

from __future__ import annotations

import asyncio
import logging
import time
from collections import deque
from datetime import datetime, timezone
from typing import Any, Awaitable, Callable

import psutil

from app.core.config import Settings
from app.gpu.admission import evaluate_admission
from app.gpu.base import AdmissionDecision, GpuSnapshot, GpuUnavailableError, GpuProvider
from app.gpu.nvidia import ResilientGpuProvider

logger = logging.getLogger(__name__)

Listener = Callable[[dict[str, Any]], Awaitable[None] | None]


class GpuMonitor:
    def __init__(self, settings: Settings, provider: GpuProvider | None = None) -> None:
        self.settings = settings
        self.provider = provider or ResilientGpuProvider()
        self._snapshot: GpuSnapshot | None = None
        self._error: str | None = None
        self._provider_name: str | None = None
        self._sampled_at: float = 0.0
        self._history: deque[dict[str, Any]] = deque(maxlen=settings.metrics_history_points)
        self._listeners: list[Listener] = []
        self._task: asyncio.Task | None = None
        self._stop = asyncio.Event()
        self._lock = asyncio.Lock()

    # ------------------------------------------------------------------ sampling
    def sample_once(self) -> GpuSnapshot | None:
        """Blocking sample. Safe to call from sync code/tests."""
        try:
            snap = self.provider.snapshot()
            self._snapshot = snap
            self._error = None
            self._provider_name = getattr(self.provider, "last_provider", None) or self.provider.name
            self._sampled_at = time.time()
            self._history.append(
                {
                    "t": snap.sampled_at.isoformat(),
                    "utilization": snap.utilization_percent,
                    "memory_used_mb": snap.used_memory_mb,
                    "memory_total_mb": snap.total_memory_mb,
                    "temperature_c": snap.temperature_c,
                    "power_w": snap.power_draw_w,
                }
            )
            return snap
        except GpuUnavailableError as exc:
            self._snapshot = None
            self._error = str(exc)
            self._provider_name = self.provider.name
            self._sampled_at = time.time()
            logger.warning("GPU unavailable: %s", exc)
            return None
        except Exception as exc:  # noqa: BLE001 - never crash the sampler
            self._snapshot = None
            self._error = f"Unexpected GPU telemetry failure: {exc}"
            self._sampled_at = time.time()
            logger.exception("Unexpected GPU telemetry failure")
            return None

    async def start(self) -> None:
        await asyncio.to_thread(self.sample_once)
        self._stop.clear()
        self._task = asyncio.create_task(self._loop(), name="gpu-monitor")

    async def stop(self) -> None:
        self._stop.set()
        if self._task:
            self._task.cancel()
            try:
                await self._task
            except (asyncio.CancelledError, Exception):  # noqa: BLE001
                pass
            self._task = None

    async def _loop(self) -> None:
        while not self._stop.is_set():
            try:
                await asyncio.to_thread(self.sample_once)
                await self._broadcast()
            except asyncio.CancelledError:
                raise
            except Exception:  # noqa: BLE001
                logger.exception("GPU monitor loop error")
            try:
                await asyncio.wait_for(
                    self._stop.wait(), timeout=self.settings.gpu_poll_interval_seconds
                )
            except asyncio.TimeoutError:
                continue

    # ------------------------------------------------------------------ accessors
    @property
    def latest(self) -> GpuSnapshot | None:
        return self._snapshot

    @property
    def last_error(self) -> str | None:
        return self._error

    def refresh(self) -> GpuSnapshot | None:
        """Blocking refresh used by the scheduler right before starting a job."""
        return self.sample_once()

    def _system(self) -> dict[str, Any]:
        memory = psutil.virtual_memory()
        try:
            load = psutil.getloadavg()
        except (AttributeError, OSError):  # Windows
            load = (0.0, 0.0, 0.0)
        return {
            "cpu_percent": psutil.cpu_percent(interval=None),
            "memory_total_mb": round(memory.total / 1024 / 1024),
            "memory_used_mb": round(memory.used / 1024 / 1024),
            "memory_percent": memory.percent,
            "load_average": [round(x, 2) for x in load],
            "process_count": len(psutil.pids()),
        }

    def admission_for(self, required_mb: int) -> AdmissionDecision:
        snap = self._snapshot
        return evaluate_admission(gpu=snap, required_mb=required_mb, settings=self.settings)

    def status(self) -> dict[str, Any]:
        snap = self._snapshot
        admission = self.admission_for(self.settings.gpu_default_job_memory_mb)
        available = snap is not None and admission.allowed
        if snap is not None and not admission.allowed:
            availability_reason = admission.reason
        elif self._error:
            availability_reason = self._error
        else:
            availability_reason = "Ready for a GPU job" if available else "No GPU detected"
        return {
            "available": available,
            "gpu_present": snap is not None,
            "error": self._error,
            "provider": self._provider_name,
            "availability_reason": availability_reason,
            "gpu": snap.to_dict() if snap else None,
            "admission": admission.to_dict(),
            "safety": {
                "safety_margin_mb": self.settings.gpu_memory_safety_margin_mb,
                "min_free_memory_mb": self.settings.gpu_min_free_memory_mb,
                "default_job_memory_mb": self.settings.gpu_default_job_memory_mb,
                "max_job_memory_mb": self.settings.gpu_max_job_memory_mb,
                "max_concurrent_gpu_jobs": self.settings.max_concurrent_gpu_jobs,
                "max_concurrent_cpu_jobs": self.settings.max_concurrent_cpu_jobs,
                "max_job_duration_seconds": self.settings.max_job_duration_seconds,
            },
            "system": self._system(),
            "sampled_at": datetime.fromtimestamp(
                self._sampled_at or time.time(), tz=timezone.utc
            ).isoformat(),
        }

    def history(self, limit: int | None = None) -> list[dict[str, Any]]:
        points = list(self._history)
        if limit:
            points = points[-limit:]
        return points

    def metrics_payload(self) -> dict[str, Any]:
        return {"status": self.status(), "history": list(self._history)}

    # ------------------------------------------------------------------ listeners
    def add_listener(self, listener: Listener) -> None:
        self._listeners.append(listener)

    def remove_listener(self, listener: Listener) -> None:
        if listener in self._listeners:
            self._listeners.remove(listener)

    async def _broadcast(self) -> None:
        if not self._listeners:
            return
        payload = {"type": "gpu.metrics", "data": self.status()}
        for listener in list(self._listeners):
            try:
                result = listener(payload)
                if asyncio.iscoroutine(result):
                    await result
            except Exception:  # noqa: BLE001
                logger.exception("GPU monitor listener failed")

    async def notify(self, payload: dict[str, Any]) -> None:
        for listener in list(self._listeners):
            try:
                result = listener(payload)
                if asyncio.iscoroutine(result):
                    await result
            except Exception:  # noqa: BLE001
                logger.exception("Monitor listener failed")
