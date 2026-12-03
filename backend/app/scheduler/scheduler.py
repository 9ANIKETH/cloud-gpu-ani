"""FIFO/priority/fair GPU job scheduler.

Design constraints for a single consumer GPU:
  * one GPU job at a time by default
  * GPU admission is re-checked immediately before the container starts
  * VRAM is never treated as a hard isolation boundary
  * per-user active-job and queue caps prevent monopolisation
  * jobs are recovered or requeued after crashes
  * every state transition is persisted and broadcast
"""

from __future__ import annotations

import asyncio
import logging
from collections import OrderedDict, deque
from datetime import datetime
from typing import Any, Awaitable, Callable

import psutil
from sqlalchemy import func, select
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import Settings
from app.database.base import utcnow
from app.gpu.admission import evaluate_admission
from app.gpu.monitor import GpuMonitor
from app.models import (
    ExecutionTarget,
    Job,
    JobEvent,
    JobStatus,
    TERMINAL_STATUSES,
    UsageRecord,
    User,
)
from app.scheduler.queue import JobQueue
from app.services.jobs import job_order_clause, queue_position, read_job_log
from app.workers.context import JobContext
from app.workers.docker_runner import DockerRunner
from app.workers.sandbox import SandboxManager

logger = logging.getLogger(__name__)

EventCallback = Callable[[dict[str, Any]], Awaitable[None]]
MB = 1024 * 1024

# Exit codes that mean the sandbox could not run the workload at all, as
# opposed to the workload running and failing on its own terms. Only these
# (and runner exceptions) are retried: retrying a genuine user bug just burns
# GPU time twice and shows the same traceback again.
RETRYABLE_EXIT_CODES = frozenset({125, 126, 127})


def is_retryable_failure(exit_code: int | None, infra_error: str | None) -> bool:
    """True when a failure was caused by the execution platform, not the code."""
    if infra_error:
        return True
    return exit_code in RETRYABLE_EXIT_CODES


class Scheduler:
    def __init__(
        self,
        *,
        settings: Settings,
        session_factory: sessionmaker,
        monitor: GpuMonitor,
        queue: JobQueue,
        runner: DockerRunner,
        sandbox: SandboxManager,
        event_callback: EventCallback | None = None,
    ) -> None:
        self.settings = settings
        self.session_factory = session_factory
        self.monitor = monitor
        self.queue = queue
        self.runner = runner
        self.sandbox = sandbox
        self.event_callback = event_callback
        self._tasks: dict[str, asyncio.Task] = {}
        self._targets: dict[str, str] = {}
        self._loop_task: asyncio.Task | None = None
        self._stop = asyncio.Event()
        self._last_started_user: str | None = None
        self._last_error: str | None = None
        self._started_at: datetime | None = None
        self.worker_id = f"worker-{id(self):x}"

    # ------------------------------------------------------------------ lifecycle
    async def start(self) -> None:
        cleanup = await asyncio.to_thread(self.runner.cleanup_orphans)
        if cleanup:
            logger.info("Removed %s orphaned sandbox containers", cleanup)
        self._recover_incomplete_jobs()
        self._rebuild_queue()
        self._stop.clear()
        self._started_at = utcnow()
        self._loop_task = asyncio.create_task(self._loop(), name="job-scheduler")
        logger.info("Scheduler started (%s queue backend)", self.queue.backend)

    async def stop(self) -> None:
        self._stop.set()
        if self._loop_task:
            self._loop_task.cancel()
            try:
                await self._loop_task
            except (asyncio.CancelledError, Exception):  # noqa: BLE001
                pass
            self._loop_task = None

        if self._tasks:
            logger.info("Stopping %s running job(s) for shutdown", len(self._tasks))
            for job_id in list(self._tasks):
                await asyncio.to_thread(self.runner.kill, job_id)
            try:
                await asyncio.wait(list(self._tasks.values()), timeout=12)
            except Exception:  # noqa: BLE001
                pass
            for task in self._tasks.values():
                task.cancel()
            self._tasks.clear()
            self._targets.clear()

    # ------------------------------------------------------------------ recovery
    def _recover_incomplete_jobs(self) -> None:
        db = self.session_factory()
        try:
            running = db.scalars(
                select(Job).where(Job.status == JobStatus.running)
            ).all()
            for job in running:
                if job.retry_count < job.max_retries:
                    job.retry_count += 1
                    job.status = JobStatus.queued
                    job.started_at = None
                    job.queued_at = utcnow()
                    job.error_message = "Backend restarted during execution; requeued"
                    message = "Requeued after backend restart"
                else:
                    job.status = JobStatus.failed
                    job.finished_at = utcnow()
                    job.error_message = "Backend restarted during execution; retries exhausted"
                    message = "Failed: backend restart"
                db.add(JobEvent(job_id=job.id, event="recovery", message=message))
            if running:
                db.commit()
                logger.warning("Recovered %s interrupted job(s)", len(running))
        finally:
            db.close()

    def _rebuild_queue(self) -> None:
        db = self.session_factory()
        try:
            jobs = db.scalars(
                select(Job)
                .where(Job.status == JobStatus.queued)
                .order_by(*job_order_clause(self.settings.queue_strategy))
            ).all()
            items = [(j.id, j.priority, j.queued_at.timestamp()) for j in jobs]
        finally:
            db.close()
        asyncio.create_task(self.queue.reconcile(items))

    # ------------------------------------------------------------------ main loop
    async def _loop(self) -> None:
        while not self._stop.is_set():
            try:
                await self._tick()
            except asyncio.CancelledError:
                raise
            except Exception as exc:  # noqa: BLE001 - scheduler must never die
                self._last_error = str(exc)
                logger.exception("Scheduler tick failed")
            try:
                await asyncio.wait_for(
                    self._stop.wait(), timeout=self.settings.scheduler_poll_seconds
                )
            except asyncio.TimeoutError:
                continue

    async def _tick(self) -> None:
        for job_id, task in list(self._tasks.items()):
            if task.done():
                self._tasks.pop(job_id, None)
                self._targets.pop(job_id, None)

        if not self.sandbox.status.ready:
            return

        started = 0
        while started < 5:
            if not self.sandbox.status.ready:
                return
            running_targets = list(self._targets.values())
            gpu_running = running_targets.count(ExecutionTarget.gpu.value)
            cpu_running = running_targets.count(ExecutionTarget.cpu.value)
            gpu_slot = self.settings.max_concurrent_gpu_jobs - gpu_running
            cpu_slot = self.settings.max_concurrent_cpu_jobs - cpu_running
            if gpu_slot <= 0 and cpu_slot <= 0:
                return

            db = self.session_factory()
            try:
                jobs, active_by_user = self._candidate_jobs(db)
            finally:
                db.close()
            if not jobs:
                return

            gpu_checked = False
            chosen: Job | None = None
            for job in jobs:
                target = job.execution_target.value
                if target == ExecutionTarget.gpu.value and gpu_slot <= 0:
                    continue
                if target == ExecutionTarget.cpu.value and cpu_slot <= 0:
                    continue
                if active_by_user.get(job.user_id, 0) >= self.settings.max_active_jobs_per_user:
                    continue
                if not self._system_memory_ok(job):
                    continue
                ready, reason = self.runner.job_ready(job)
                if not ready:
                    self._last_error = reason
                    continue
                if target == ExecutionTarget.gpu.value:
                    if not gpu_checked:
                        await asyncio.to_thread(self.monitor.refresh)
                        gpu_checked = True
                    decision = self.monitor.admission_for(job.gpu_memory_mb)
                    if not decision.allowed:
                        self._last_error = decision.reason
                        continue
                chosen = job
                break

            if chosen is None:
                return

            claimed = self._claim_job(chosen.id)
            if not claimed:
                continue
            self._last_started_user = claimed.user_id
            task = asyncio.create_task(self._execute(claimed.id), name=f"job-{claimed.id[:8]}")
            self._tasks[claimed.id] = task
            self._targets[claimed.id] = claimed.execution_target.value
            await self.queue.remove(claimed.id)
            await self._broadcast_job(claimed, "running")
            started += 1
            if claimed.execution_target.value == ExecutionTarget.gpu.value:
                gpu_slot -= 1
            else:
                cpu_slot -= 1

    def _candidate_jobs(self, db: Session) -> tuple[list[Job], dict[str, int]]:
        jobs = list(
            db.scalars(
                select(Job)
                .where(Job.status == JobStatus.queued)
                .order_by(*job_order_clause(self.settings.queue_strategy))
                .limit(200)
            ).all()
        )
        active_rows = db.execute(
            select(Job.user_id, func.count(Job.id))
            .where(Job.status == JobStatus.running)
            .group_by(Job.user_id)
        ).all()
        active_by_user = {str(user_id): int(count) for user_id, count in active_rows}

        if self.settings.queue_strategy != "fair" or len(jobs) < 2:
            return jobs, active_by_user

        groups: OrderedDict[str, deque[Job]] = OrderedDict()
        for job in jobs:
            groups.setdefault(job.user_id, deque()).append(job)
        users = sorted(
            groups.keys(),
            key=lambda uid: (
                active_by_user.get(uid, 0),
                0 if uid == self._last_started_user else 1,
                groups[uid][0].queued_at,
            ),
        )
        ordered: list[Job] = []
        while any(groups[uid] for uid in users):
            for uid in users:
                if groups[uid]:
                    ordered.append(groups[uid].popleft())
        return ordered, active_by_user

    def _system_memory_ok(self, job: Job) -> bool:
        available = psutil.virtual_memory().available
        reserve = 1024 * MB if job.execution_target == ExecutionTarget.gpu else 512 * MB
        return available >= job.memory_mb * MB + reserve

    def _claim_job(self, job_id: str) -> Job | None:
        db = self.session_factory()
        try:
            job = db.scalar(
                select(Job).where(Job.id == job_id, Job.status == JobStatus.queued)
            )
            if not job:
                return None
            job.status = JobStatus.running
            job.started_at = utcnow()
            job.finished_at = None
            job.worker_id = self.worker_id
            job.error_message = None
            db.add(JobEvent(job_id=job.id, event="started", message="Sandbox claimed the job"))
            db.commit()
            db.refresh(job)
            return job
        finally:
            db.close()

    # ------------------------------------------------------------------ execution
    async def _execute(self, job_id: str) -> None:
        db = self.session_factory()
        try:
            job = db.get(Job, job_id)
            if not job or job.status != JobStatus.running:
                return
            if job.execution_target == ExecutionTarget.gpu:
                snap = await asyncio.to_thread(self.monitor.refresh)
                decision = evaluate_admission(
                    gpu=snap, required_mb=job.gpu_memory_mb, settings=self.settings
                )
                if not decision.allowed:
                    logger.warning("GPU admission changed for %s: %s", job.id, decision.reason)
                    self._defer_job(db, job, decision.reason)
                    await self._broadcast_job(job, "queued")
                    return
            workspace = job.workspace_path
            results_dir = str(self.settings.resolve_path(self.settings.results_dir) / job.id)
            log_path = str(
                self.settings.resolve_path(self.settings.job_logs_dir) / f"{job.id}.log"
            )
            context = JobContext(
                job=job,
                workspace=workspace,
                results_dir=results_dir,
                log_path=log_path,
            )
            # The session must not be held during execution.
            db.close()
            db = None
            outcome = await asyncio.to_thread(self.runner.run, context)
            infra_error = None
        except Exception as exc:  # noqa: BLE001
            from app.workers.base import ExecutionResult

            logger.exception("Execution infrastructure failure for job %s", job_id)
            outcome = ExecutionResult(
                exit_code=None,
                stderr=f"Sandbox execution failed: {exc}",
                duration_seconds=0.0,
                metadata={"infrastructure_error": True},
            )
            infra_error = str(exc)
        finally:
            if db is not None:
                db.close()

        await self._finalize(job_id, outcome, infra_error)

    def _defer_job(self, db: Session, job: Job, reason: str) -> None:
        job.status = JobStatus.queued
        job.started_at = None
        job.worker_id = None
        db.add(
            JobEvent(
                job_id=job.id,
                level="warning",
                event="deferred",
                message=f"GPU admission re-check failed: {reason}",
            )
        )
        db.commit()
        asyncio.create_task(self.queue.enqueue(job.id, job.priority, job.queued_at.timestamp()))

    async def _finalize(self, job_id: str, outcome: Any, infra_error: str | None) -> None:
        db = self.session_factory()
        try:
            job = db.get(Job, job_id)
            if not job:
                return
            if job.status in TERMINAL_STATUSES:
                return

            duration = max(0.0, float(outcome.duration_seconds or 0.0))
            if duration == 0.0 and job.started_at:
                duration = max(0.0, (utcnow() - job.started_at).total_seconds())

            cancelled = bool(getattr(outcome, "cancelled", False) or job.cancel_requested)
            timed_out = bool(getattr(outcome, "timed_out", False))
            exit_code = getattr(outcome, "exit_code", None)
            stderr = (getattr(outcome, "stderr", "") or "").strip()
            error_text = stderr[-4000:] if stderr else None

            if cancelled:
                status = JobStatus.cancelled
            elif timed_out:
                status = JobStatus.timeout
                error_text = f"Execution exceeded the {job.timeout_seconds}s time limit"
            elif exit_code == 0:
                status = JobStatus.succeeded
                error_text = None
            else:
                status = JobStatus.failed
                if not error_text:
                    error_text = (
                        f"Sandbox error: {infra_error}"
                        if infra_error
                        else f"Process exited with code {exit_code}"
                    )

            previous_attempts = job.retry_count
            should_retry = (
                status == JobStatus.failed
                and not cancelled
                and is_retryable_failure(exit_code, infra_error)
                and job.retry_count < job.max_retries
            )

            if should_retry:
                job.retry_count += 1
                job.status = JobStatus.queued
                job.queued_at = utcnow()
                job.started_at = None
                job.finished_at = None
                job.exit_code = exit_code
                job.error_message = error_text
                db.add(
                    JobEvent(
                        job_id=job.id,
                        level="warning",
                        event="retry",
                        message=(
                            f"Retry {job.retry_count}/{job.max_retries} scheduled: "
                            "sandbox could not run the workload"
                        ),
                    )
                )
                db.commit()
                await self.queue.enqueue(job.id, job.priority, job.queued_at.timestamp())
                await self._broadcast_job(job, "queued")
                logger.warning("Job %s failed; retry %s/%s", job.id, job.retry_count, job.max_retries)
                return

            job.status = status
            job.finished_at = utcnow()
            job.exit_code = exit_code
            job.error_message = error_text
            job.worker_id = None

            if job.execution_target == ExecutionTarget.gpu:
                job.gpu_seconds = round(job.gpu_seconds + duration, 3)
            else:
                job.cpu_seconds = round(job.cpu_seconds + duration, 3)

            gpu_rate = self.settings.gpu_credits_per_second
            cpu_rate = self.settings.cpu_credits_per_second
            credits = round(
                job.gpu_seconds * gpu_rate + job.cpu_seconds * cpu_rate, 4
            )
            user = db.get(User, job.user_id)
            if user:
                user.credit_balance = round(user.credit_balance - credits, 4)

            existing = db.scalar(select(UsageRecord).where(UsageRecord.job_id == job.id))
            if existing is None:
                db.add(
                    UsageRecord(
                        user_id=job.user_id,
                        job_id=job.id,
                        execution_target=job.execution_target,
                        gpu_seconds=job.gpu_seconds,
                        cpu_seconds=job.cpu_seconds,
                        credits=credits,
                    )
                )
            else:
                existing.gpu_seconds = job.gpu_seconds
                existing.cpu_seconds = job.cpu_seconds
                existing.credits = credits

            message = {
                JobStatus.succeeded: f"Completed successfully in {duration:.2f}s",
                JobStatus.failed: f"Failed after {duration:.2f}s",
                JobStatus.timeout: f"Timed out after {duration:.2f}s",
                JobStatus.cancelled: "Cancelled by request",
            }[status]
            db.add(
                JobEvent(
                    job_id=job.id,
                    level="info" if status == JobStatus.succeeded else "error",
                    event=status.value,
                    message=message,
                )
            )
            db.commit()
            db.refresh(job)
            logger.info(
                "Job %s finished status=%s duration=%.2fs credits=%.4f attempts=%s",
                job.id,
                status.value,
                duration,
                credits,
                previous_attempts + 1,
            )
            await self._broadcast_job(job, status.value)
        finally:
            db.close()

    # ------------------------------------------------------------------ controls
    async def cancel_job(self, job: Job) -> Job:
        db = self.session_factory()
        try:
            current = db.get(Job, job.id)
            if not current:
                return job
            if current.status in TERMINAL_STATUSES:
                return current
            current.cancel_requested = True
            was_queued = current.status == JobStatus.queued
            if was_queued:
                current.status = JobStatus.cancelled
                current.finished_at = utcnow()
                db.add(
                    JobEvent(
                        job_id=current.id,
                        level="warning",
                        event="cancelled",
                        message="Job cancelled while queued",
                    )
                )
            else:
                db.add(
                    JobEvent(
                        job_id=current.id,
                        level="warning",
                        event="cancel_requested",
                        message="Cancellation requested; stopping the sandbox",
                    )
                )
            db.commit()
            db.refresh(current)
            if was_queued:
                await self.queue.remove(current.id)
            else:
                await asyncio.to_thread(self.runner.kill, current.id)
            await self._broadcast_job(current, current.status.value)
            return current
        finally:
            db.close()

    async def stop_all(self) -> int:
        db = self.session_factory()
        try:
            running = db.scalars(select(Job).where(Job.status == JobStatus.running)).all()
            count = len(running)
        finally:
            db.close()
        for job in running:
            await self.cancel_job(job)
        return count

    # ------------------------------------------------------------------ telemetry
    async def _broadcast_job(self, job: Job, status: str) -> None:
        if not self.event_callback:
            return
        try:
            from app.schemas.jobs import JobRead

            payload = {
                "type": "job.updated",
                "user_id": job.user_id,
                "data": JobRead.from_job(job).model_dump(mode="json"),
                "status": status,
            }
            await self.event_callback(payload)
        except Exception:  # noqa: BLE001
            logger.exception("Failed to broadcast job update")

    def status(self) -> dict[str, Any]:
        gpu_running = list(self._targets.values()).count("gpu")
        cpu_running = list(self._targets.values()).count("cpu")
        loop_alive = self._loop_task is not None and not self._loop_task.done()
        return {
            # `running` is liveness of the scheduler loop, not job count. An
            # idle-but-healthy scheduler must not be reported as stopped.
            "running": loop_alive,
            "active_jobs": len(self._tasks),
            "gpu_running": gpu_running,
            "cpu_running": cpu_running,
            "active_gpu": gpu_running,
            "active_cpu": cpu_running,
            "gpu_slots": self.settings.max_concurrent_gpu_jobs,
            "cpu_slots": self.settings.max_concurrent_cpu_jobs,
            "strategy": self.settings.queue_strategy,
            "queue_backend": self.queue.backend,
            "sandbox": self.sandbox.status.to_dict(),
            "started_at": self._started_at.isoformat() if self._started_at else None,
            "last_error": self._last_error,
            "worker_id": self.worker_id,
        }
