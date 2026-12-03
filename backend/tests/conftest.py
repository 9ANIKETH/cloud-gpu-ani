"""Shared pytest fixtures.

Tests run without a GPU or Docker: a deterministic fake provider supplies
telemetry and the scheduler/sandbox probe are disabled. Execution isolation is
covered by the Docker runner's own probe at runtime, not by these unit tests.
"""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.gpu.base import GpuSnapshot
from app.main import create_app

ADMIN_EMAIL = "admin@lucasgpu.cloud"
ADMIN_PASSWORD = "ChangeThisAdminPassword1!"
CLIENT_PASSWORD = "ClientPassword123!"


class FakeGpuProvider:
    """Deterministic 4 GB device with a configurable amount of free VRAM."""

    name = "fake-nvml"

    def __init__(self, total_mb: int = 4096, free_mb: int = 3072) -> None:
        self.total_mb = total_mb
        self.free_mb = free_mb

    def is_available(self) -> bool:
        return True

    def snapshot(self) -> GpuSnapshot:
        used = max(self.total_mb - self.free_mb, 0)
        return GpuSnapshot(
            index=0,
            name="Test RTX Device",
            uuid="GPU-test-0000",
            driver_version="999.99",
            total_memory_mb=self.total_mb,
            used_memory_mb=used,
            free_memory_mb=self.free_mb,
            utilization_percent=12.5,
            temperature_c=48.0,
            power_draw_w=35.0,
            power_limit_w=80.0,
            compute_mode="Default",
            mig_mode="Disabled",
            sampled_at=datetime.now(timezone.utc),
        )


class UnavailableGpuProvider:
    name = "fake-unavailable"

    def is_available(self) -> bool:
        return False

    def snapshot(self) -> GpuSnapshot:  # pragma: no cover - defensive
        from app.gpu.base import GpuUnavailableError

        raise GpuUnavailableError("No NVIDIA device in test environment")


def build_settings(tmp_path: Path, **overrides) -> Settings:
    values = {
        "environment": "test",
        "secret_key": "test-secret-key-0123456789abcdef",
        "database_url": f"sqlite:///{(tmp_path / 'test.db').as_posix()}",
        "storage_dir": str(tmp_path / "storage"),
        "uploads_dir": str(tmp_path / "storage" / "uploads"),
        "results_dir": str(tmp_path / "storage" / "results"),
        "log_dir": str(tmp_path / "storage" / "logs"),
        "job_logs_dir": str(tmp_path / "storage" / "logs" / "jobs"),
        "redis_url": "redis://127.0.0.1:1/0",
        "enable_scheduler": False,
        "enable_sandbox_probe": False,
        "rate_limit_per_minute": 100_000,
        "auth_rate_limit_per_minute": 100_000,
        "gpu_poll_interval_seconds": 60,
        "max_queued_jobs_per_user": 20,
        "max_active_jobs_per_user": 10,
        "gpu_memory_safety_margin_mb": 1024,
        "gpu_min_free_memory_mb": 512,
        "gpu_default_job_memory_mb": 1024,
        "gpu_max_job_memory_mb": 2560,
    }
    values.update(overrides)
    return Settings(_env_file=None, **values)


@pytest.fixture()
def settings(tmp_path: Path) -> Settings:
    return build_settings(tmp_path)


@pytest.fixture()
def app(settings: Settings):
    return create_app(settings, gpu_provider=FakeGpuProvider())


@pytest.fixture()
def client(app):
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture()
def admin_headers(client: TestClient) -> dict[str, str]:
    response = client.post(
        "/api/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD}
    )
    assert response.status_code == 200, response.text
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


@pytest.fixture()
def client_account(client: TestClient):
    email = f"client-{uuid.uuid4().hex[:10]}@example.com"
    response = client.post(
        "/api/auth/register",
        json={"email": email, "password": CLIENT_PASSWORD, "full_name": "Test Client"},
    )
    assert response.status_code == 201, response.text
    body = response.json()
    return {
        "email": email,
        "password": CLIENT_PASSWORD,
        "token": body["access_token"],
        "user": body["user"],
        "headers": {"Authorization": f"Bearer {body['access_token']}"},
    }


@pytest.fixture()
def client_headers(client_account) -> dict[str, str]:
    return client_account["headers"]


def submit_job(
    client: TestClient,
    headers: dict[str, str],
    *,
    filename: str = "main.py",
    content: bytes = b"print('hello from test')\n",
    workload_type: str = "python_cpu",
    name: str = "test job",
    entrypoint: str | None = None,
    **fields,
):
    data = {
        "name": name,
        "workload_type": workload_type,
        "cpu_cores": "1",
        "memory_mb": "512",
        "timeout_seconds": "30",
        "priority": "5",
    }
    if entrypoint:
        data["entrypoint"] = entrypoint
    for key, value in fields.items():
        data[key] = str(value)
    return client.post(
        "/api/jobs",
        headers=headers,
        data=data,
        files={"file": (filename, content, "application/octet-stream")},
    )
