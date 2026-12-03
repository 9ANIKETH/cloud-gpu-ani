"""Conservative VRAM admission control."""

from __future__ import annotations

from datetime import datetime, timezone

from app.gpu.admission import evaluate_admission
from app.gpu.base import GpuSnapshot
from app.gpu.monitor import GpuMonitor
from tests.conftest import FakeGpuProvider, build_settings


def snapshot(total: int = 4096, free: int = 3072) -> GpuSnapshot:
    return GpuSnapshot(
        index=0,
        name="Test GPU",
        total_memory_mb=total,
        used_memory_mb=max(total - free, 0),
        free_memory_mb=free,
        sampled_at=datetime.now(timezone.utc),
    )


def test_missing_telemetry_is_denied(tmp_path):
    settings = build_settings(tmp_path)
    decision = evaluate_admission(gpu=None, required_mb=1024, settings=settings)
    assert decision.allowed is False
    assert "unavailable" in decision.reason.lower()


def test_request_that_cannot_fit_after_margin_is_denied(tmp_path):
    settings = build_settings(tmp_path)
    # 4 GB total, 1 GB margin -> usable ceiling is 3072 MB.
    decision = evaluate_admission(gpu=snapshot(free=3800), required_mb=3500, settings=settings)
    assert decision.allowed is False
    assert "exceeds usable vram" in decision.reason.lower()


def test_insufficient_free_memory_is_denied(tmp_path):
    settings = build_settings(tmp_path)
    decision = evaluate_admission(gpu=snapshot(free=1500), required_mb=1024, settings=settings)
    assert decision.allowed is False
    assert "not enough free vram" in decision.reason.lower()


def test_exactly_enough_headroom_is_allowed(tmp_path):
    settings = build_settings(tmp_path)
    decision = evaluate_admission(gpu=snapshot(free=2048), required_mb=1024, settings=settings)
    assert decision.allowed is True
    assert decision.required_mb == 1024
    assert decision.reserved_mb >= 1024


def test_zero_vram_device_is_denied(tmp_path):
    settings = build_settings(tmp_path)
    decision = evaluate_admission(gpu=snapshot(total=0, free=0), required_mb=512, settings=settings)
    assert decision.allowed is False


def test_monitor_exposes_status_and_history(tmp_path):
    settings = build_settings(tmp_path)
    monitor = GpuMonitor(settings, provider=FakeGpuProvider())
    monitor.sample_once()

    status = monitor.status()
    assert status["available"] is True
    assert status["gpu_present"] is True
    assert status["gpu"]["name"] == "Test RTX Device"
    assert status["gpu"]["total_memory_mb"] == 4096
    assert status["admission"]["allowed"] is True
    assert len(monitor.history()) == 1


def test_monitor_reports_unavailable_provider(tmp_path):
    from tests.conftest import UnavailableGpuProvider

    settings = build_settings(tmp_path)
    monitor = GpuMonitor(settings, provider=UnavailableGpuProvider())
    monitor.sample_once()

    status = monitor.status()
    assert status["gpu_present"] is False
    assert status["available"] is False
    assert status["admission"]["allowed"] is False
