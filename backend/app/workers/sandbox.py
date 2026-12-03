"""Execution readiness service.

The API intentionally starts in a fail-closed state: jobs are accepted and
queued, but nothing executes until the Docker sandbox and NVIDIA runtime have
been probed successfully.
"""

from __future__ import annotations

import asyncio
import logging

from app.core.config import Settings
from app.workers.docker_runner import DockerRunner, SandboxStatus

logger = logging.getLogger(__name__)


class SandboxManager:
    def __init__(self, settings: Settings, runner: DockerRunner) -> None:
        self.settings = settings
        self.runner = runner
        self._lock = asyncio.Lock()
        self._task: asyncio.Task | None = None
        self._last_probe = 0.0

    @property
    def status(self) -> SandboxStatus:
        return self.runner.status

    async def probe(self, *, check_gpu: bool = True) -> SandboxStatus:
        async with self._lock:
            status = await asyncio.to_thread(self.runner.probe, check_gpu=check_gpu)
            self._last_probe = asyncio.get_event_loop().time()
            return status

    async def start(self, *, probe: bool = True) -> None:
        if probe:
            await self.probe()
        self._task = asyncio.create_task(self._loop(), name="sandbox-monitor")

    async def stop(self) -> None:
        if self._task:
            self._task.cancel()
            try:
                await self._task
            except (asyncio.CancelledError, Exception):  # noqa: BLE001
                pass
            self._task = None

    async def _loop(self) -> None:
        while True:
            try:
                await asyncio.sleep(60)
                # Re-probe periodically; image availability can change.
                await self.probe(check_gpu=True)
            except asyncio.CancelledError:
                raise
            except Exception:  # noqa: BLE001
                logger.exception("Sandbox probe failed")
