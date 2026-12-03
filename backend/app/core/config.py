"""Application configuration.

Every value can be overridden with an environment variable using the LGC_
prefix (see .env.example). The defaults are deliberately conservative for a
single small NVIDIA GPU (4-6 GB VRAM). They are not a substitute for
per-deployment tuning.
"""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

PROJECT_ROOT = Path(__file__).resolve().parents[3]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="LGC_",
        env_file=(str(PROJECT_ROOT / ".env"), ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    # --- Application ---
    app_name: str = "Lucas GPU Cloud"
    environment: Literal["development", "production", "test"] = "development"
    debug: bool = False
    api_prefix: str = "/api"
    secret_key: str = "dev-only-insecure-secret-change-me"
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 720
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173,http://localhost:5174,http://127.0.0.1:5174"

    # --- Database / queue ---
    database_url: str = "sqlite:///./storage/lucas.db"
    redis_url: str = "redis://127.0.0.1:6379/0"
    queue_strategy: Literal["fifo", "priority", "fair"] = "fair"
    queue_window: int = 50

    # --- Scheduling ---
    max_concurrent_gpu_jobs: int = Field(default=1, ge=0, le=16)
    max_concurrent_cpu_jobs: int = Field(default=2, ge=0, le=64)
    max_job_duration_seconds: int = Field(default=60, ge=5, le=3600)
    max_job_timeout_limit_seconds: int = Field(default=600, ge=10, le=86400)
    gpu_memory_safety_margin_mb: int = Field(default=1024, ge=0)
    gpu_min_free_memory_mb: int = Field(default=512, ge=0)
    gpu_default_job_memory_mb: int = Field(default=1024, ge=128)
    gpu_max_job_memory_mb: int = Field(default=2560, ge=128)
    max_active_jobs_per_user: int = Field(default=2, ge=1, le=64)
    max_queued_jobs_per_user: int = Field(default=5, ge=1, le=1000)
    job_retry_limit: int = Field(default=1, ge=0, le=5)
    scheduler_poll_seconds: float = Field(default=1.0, ge=0.2, le=30)
    job_heartbeat_seconds: float = 2.0

    # --- Execution isolation ---
    execution_mode: Literal["auto", "docker", "disabled"] = "auto"
    runtime_image_gpu: str = "lgc-runtime-gpu:latest"
    runtime_image_cuda: str = "lgc-runtime-cuda:latest"
    runtime_image_cpu: str = "lgc-runtime-cpu:latest"
    sandbox_network: str = "none"
    sandbox_max_output_mb: int = 16
    container_tmp_mb: int = 256
    docker_probe_image: str = "nvidia/cuda:12.4.1-base-ubuntu22.04"

    # Path to the storage directory **as the Docker daemon sees it**. Only needed
    # when the control plane itself runs in a container (the compose deployment):
    # the daemon resolves bind-mount sources on the host, where the control
    # plane's "/storage" does not exist. Empty means "same machine, same path".
    host_storage_dir: str = ""

    # --- Uploads ---
    max_upload_mb: int = 25
    max_project_files: int = 200
    max_project_uncompressed_mb: int = 100
    allowed_extensions: str = (
        ".py,.cu,.cuh,.cpp,.cc,.c,.h,.hpp,.txt,.md,.json,.yaml,.yml,.csv,.pt,.pth,.bin"
    )

    # --- CORS / auth bootstrap ---
    admin_email: str = "admin@lucasgpu.cloud"
    admin_password: str = "ChangeThisAdminPassword1!"
    admin_name: str = "Lucas Administrator"
    initial_credits: float = 100.0
    # Development-only demo logins used by the "Client demo" / "Admin demo"
    # quick-fill buttons on the sign-in screen.
    seed_demo_accounts: bool = True

    # --- Billing ---
    gpu_credits_per_second: float = 0.02
    cpu_credits_per_second: float = 0.002

    # --- Rate limiting ---
    rate_limit_per_minute: int = 120
    auth_rate_limit_per_minute: int = 10

    # --- Monitoring ---
    gpu_poll_interval_seconds: float = Field(default=2.0, ge=0.5, le=60)
    metrics_history_points: int = Field(default=180, ge=10, le=10000)
    enable_scheduler: bool = True
    enable_sandbox_probe: bool = True

    # --- Logging ---
    log_level: str = "INFO"
    log_dir: str = "./storage/logs"

    # --- Storage ---
    storage_dir: str = "./storage"
    uploads_dir: str = "./storage/uploads"
    results_dir: str = "./storage/results"
    job_logs_dir: str = "./storage/logs/jobs"

    @field_validator("secret_key")
    @classmethod
    def _validate_secret(cls, value: str) -> str:
        if len(value) < 16:
            raise ValueError("LGC_SECRET_KEY must be at least 16 characters")
        return value

    @field_validator("gpu_max_job_memory_mb")
    @classmethod
    def _validate_gpu_cap(cls, value: int, info) -> int:
        default = info.data.get("gpu_default_job_memory_mb", 1024)
        if value < default:
            raise ValueError("gpu_max_job_memory_mb must be >= gpu_default_job_memory_mb")
        return value

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def allowed_extension_set(self) -> set[str]:
        return {e.strip().lower() for e in self.allowed_extensions.split(",") if e.strip()}

    @property
    def is_sqlite(self) -> bool:
        return self.database_url.startswith("sqlite")

    @property
    def resolved_database_url(self) -> str:
        """Database URL with relative SQLite paths anchored at the project root.

        The application and Alembic must agree on the file. Resolving here (and
        only here) means `alembic upgrade head` from any working directory still
        targets the database the app will open.
        """
        if not self.is_sqlite:
            return self.database_url

        prefix = "sqlite:///"
        if not self.database_url.startswith(prefix):
            return self.database_url
        raw = self.database_url[len(prefix):]
        if not raw or raw == ":memory:" or Path(raw).is_absolute():
            return self.database_url
        return f"{prefix}{self.resolve_path(raw).as_posix()}"

    @property
    def is_production(self) -> bool:
        return self.environment == "production"

    def ensure_directories(self) -> None:
        for value in (
            self.storage_dir,
            self.uploads_dir,
            self.results_dir,
            self.log_dir,
            self.job_logs_dir,
        ):
            self.resolve_path(value).mkdir(parents=True, exist_ok=True)

    def resolve_path(self, value: str) -> Path:
        path = Path(value)
        if path.is_absolute():
            return path
        return (PROJECT_ROOT / path).resolve()


@lru_cache
def get_settings() -> Settings:
    return Settings()
