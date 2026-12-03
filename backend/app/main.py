"""Application factory and lifecycle wiring."""

from __future__ import annotations

import logging
import time
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, RedirectResponse
from starlette.middleware.base import BaseHTTPMiddleware

from app import __version__
from app.api import admin, auth, gpu, jobs, keys, system, usage, ws
from app.auth.service import bootstrap_admin, seed_demo_accounts
from app.core.config import Settings, get_settings
from app.core.logging import configure_logging
from app.database.session import Database
from app.gpu.base import GpuProvider
from app.gpu.monitor import GpuMonitor
from app.monitoring.ws import ConnectionManager
from app.scheduler.queue import JobQueue
from app.scheduler.scheduler import Scheduler
from app.services.settings_service import load_overrides
from app.workers.docker_runner import DockerRunner
from app.workers.sandbox import SandboxManager

logger = logging.getLogger(__name__)

DESCRIPTION = """
Lucas GPU Cloud is a GPU-as-a-Service control plane for a single consumer
NVIDIA GPU. It provides multi-user authentication, conservative VRAM
admission control, a Redis-backed queue, Docker-isolated execution, live
telemetry and usage accounting.

Uploaded programs are untrusted. API access should remain private until the
sandbox has been verified on the host (see docs/SECURITY.md).
"""


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):  # noqa: ANN001, ANN201
        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "no-referrer")
        response.headers.setdefault("Permissions-Policy", "geolocation=(), microphone=()")
        response.headers.setdefault("Cross-Origin-Resource-Policy", "same-site")
        if request.url.path.startswith("/api") and not request.url.path.startswith("/api/health"):
            response.headers.setdefault("Cache-Control", "no-store")
        return response


class BodySizeLimitMiddleware(BaseHTTPMiddleware):
    def __init__(self, app, max_bytes: int) -> None:  # noqa: ANN001
        super().__init__(app)
        self.max_bytes = max_bytes

    async def dispatch(self, request: Request, call_next):  # noqa: ANN001, ANN201
        content_length = request.headers.get("content-length")
        if content_length and content_length.isdigit() and int(content_length) > self.max_bytes:
            return JSONResponse(
                status_code=413,
                content={"detail": "Request body exceeds the configured upload limit"},
            )
        return await call_next(request)


def create_app(
    settings: Settings | None = None,
    gpu_provider: GpuProvider | None = None,
) -> FastAPI:
    settings = settings or get_settings()
    settings.ensure_directories()
    configure_logging(settings)

    @asynccontextmanager
    async def lifespan(app: FastAPI):  # noqa: ANN202
        app.state.started_at = time.monotonic()
        app.state.uptime_seconds = lambda: round(time.monotonic() - app.state.started_at, 1)
        app.state.settings = settings

        database = Database(settings)
        app.state.db = database
        database.ensure_schema()

        db = database.session()
        try:
            restored = load_overrides(db, settings)
            if restored:
                logger.info("Restored %s admin setting override(s)", restored)
            bootstrap_admin(db, settings)
            seeded = seed_demo_accounts(db, settings)
            if seeded:
                logger.info("Seeded %s development demo account(s)", seeded)
        finally:
            db.close()

        monitor = GpuMonitor(settings, provider=gpu_provider)
        app.state.monitor = monitor
        ws_manager = ConnectionManager()
        app.state.ws_manager = ws_manager
        monitor.add_listener(ws_manager.broadcast)

        queue = JobQueue(settings)
        backend = await queue.connect()
        app.state.queue = queue
        logger.info("Job queue backend: %s", backend)

        runner = DockerRunner(settings)
        app.state.runner = runner
        sandbox = SandboxManager(settings, runner)
        app.state.sandbox = sandbox

        scheduler = Scheduler(
            settings=settings,
            session_factory=database.session_factory,
            monitor=monitor,
            queue=queue,
            runner=runner,
            sandbox=sandbox,
            event_callback=ws_manager.broadcast,
        )
        app.state.scheduler = scheduler

        await monitor.start()
        if settings.enable_sandbox_probe:
            status = await sandbox.probe(check_gpu=True)
            logger.info("Execution sandbox: %s", status.reason)
            await sandbox.start(probe=False)
        if settings.enable_scheduler:
            await scheduler.start()

        try:
            yield
        finally:
            if settings.enable_scheduler:
                await scheduler.stop()
            await sandbox.stop()
            await monitor.stop()
            await ws_manager.close_all()
            await queue.close()
            database.dispose()

    app = FastAPI(
        title=settings.app_name,
        version=__version__,
        description=DESCRIPTION,
        lifespan=lifespan,
        docs_url="/docs",
        redoc_url="/redoc",
        openapi_tags=[
            {"name": "Authentication", "description": "Registration, login and profile"},
            {"name": "GPU", "description": "Live NVIDIA telemetry"},
            {"name": "Jobs", "description": "Submit, monitor and cancel workloads"},
            {"name": "Usage", "description": "GPU/CPU seconds and credits"},
            {"name": "API Keys", "description": "Machine-to-machine credentials"},
            {"name": "Administration", "description": "Admin-only controls"},
            {"name": "System", "description": "Health and configuration"},
            {"name": "WebSocket", "description": "Live telemetry and job events"},
        ],
    )

    app.add_middleware(
        BodySizeLimitMiddleware,
        max_bytes=int(settings.max_upload_mb * 1024 * 1024 * 1.35) + 65536,
    )
    app.add_middleware(SecurityHeadersMiddleware)
    if settings.cors_origin_list:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=settings.cors_origin_list,
            allow_credentials=True,
            allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
            allow_headers=["Authorization", "Content-Type", "X-API-Key"],
            expose_headers=["X-RateLimit-Limit", "X-RateLimit-Remaining"],
            max_age=600,
        )

    api = settings.api_prefix
    app.include_router(auth.router, prefix=api)
    app.include_router(keys.router, prefix=api)
    app.include_router(gpu.router, prefix=api)
    app.include_router(jobs.router, prefix=api)
    app.include_router(usage.router, prefix=api)
    app.include_router(admin.router, prefix=api)
    app.include_router(system.router, prefix=api)
    app.include_router(ws.router)

    # Rate limiting is imported late to keep app creation cheap in tests.
    from app.security.rate_limit import RateLimitMiddleware

    app.add_middleware(RateLimitMiddleware, settings=settings)

    @app.get("/", include_in_schema=False)
    def root() -> RedirectResponse:
        return RedirectResponse(url="/docs")

    @app.get("/health", include_in_schema=False)
    def health_alias() -> RedirectResponse:
        return RedirectResponse(url="/api/health")

    @app.exception_handler(Exception)
    async def unhandled_exception(request: Request, exc: Exception) -> JSONResponse:
        logger.exception("Unhandled error on %s %s", request.method, request.url.path)
        return JSONResponse(status_code=500, content={"detail": "Internal server error"})

    return app


app = create_app()
