"""Job submission, serialization and log/result helpers."""

from __future__ import annotations

import logging
import re
import shutil
from pathlib import Path
from typing import Any

from fastapi import HTTPException, UploadFile
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.database.base import utcnow
from app.models import (
    ExecutionTarget,
    Job,
    JobEvent,
    JobStatus,
    User,
    UserRole,
    WorkloadType,
)
from app.scheduler.queue import JobQueue
from app.security.files import (
    UploadValidationError,
    save_upload,
    sanitize_filename,
    safe_extract_zip,
    validate_extension,
    validate_relative_path,
)
from app.services.audit import record_audit

logger = logging.getLogger(__name__)

WORKLOAD_TARGETS: dict[WorkloadType, ExecutionTarget] = {
    WorkloadType.python: ExecutionTarget.gpu,
    WorkloadType.pytorch: ExecutionTarget.gpu,
    WorkloadType.cuda: ExecutionTarget.gpu,
    WorkloadType.python_cpu: ExecutionTarget.cpu,
}

EXTENSIONS_BY_WORKLOAD: dict[WorkloadType, set[str]] = {
    WorkloadType.python: {".py"},
    WorkloadType.pytorch: {".py"},
    WorkloadType.python_cpu: {".py"},
    WorkloadType.cuda: {".cu", ".cpp", ".cc", ".c"},
}

MAX_CLIENT_PRIORITY = 5


def job_order_clause(strategy: str):
    if strategy in {"priority", "fair"}:
        return (Job.priority.desc(), Job.queued_at.asc())
    return (Job.queued_at.asc(),)


def queue_position(db: Session, job: Job, strategy: str) -> int | None:
    if job.status != JobStatus.queued:
        return None
    clauses = job_order_clause(strategy)
    rows = db.scalars(
        select(Job)
        .where(Job.status == JobStatus.queued)
        .order_by(*clauses)
    ).all()
    for idx, candidate in enumerate(rows, start=1):
        if candidate.id == job.id:
            return idx
    return None


def _validate_resources(
    settings: Settings,
    *,
    workload_type: WorkloadType,
    priority: int,
    cpu_cores: float,
    memory_mb: int,
    gpu_memory_mb: int | None,
    timeout_seconds: int,
    user: User,
) -> tuple[ExecutionTarget, int, int, float]:
    target = WORKLOAD_TARGETS[workload_type]
    max_priority = 10 if user.role == UserRole.admin else MAX_CLIENT_PRIORITY
    priority = max(1, min(priority, max_priority))

    if cpu_cores < 0.1 or cpu_cores > 8:
        raise HTTPException(status_code=422, detail="cpu_cores must be between 0.1 and 8")
    if memory_mb < 256 or memory_mb > 12288:
        raise HTTPException(status_code=422, detail="memory_mb must be between 256 and 12288")
    if timeout_seconds < 5:
        raise HTTPException(status_code=422, detail="timeout_seconds must be at least 5")
    max_timeout = settings.max_job_timeout_limit_seconds
    if timeout_seconds > max_timeout:
        raise HTTPException(
            status_code=422,
            detail=f"timeout_seconds cannot exceed the server limit of {max_timeout}s",
        )

    if target == ExecutionTarget.gpu:
        requested = gpu_memory_mb or settings.gpu_default_job_memory_mb
        if requested < 128:
            raise HTTPException(status_code=422, detail="GPU jobs must request at least 128 MB")
        # Requests above the ceiling are clamped, not rejected: the job still
        # runs, and live free-VRAM admission is re-checked at dispatch anyway.
        gpu_memory_mb = min(requested, settings.gpu_max_job_memory_mb)
    else:
        gpu_memory_mb = 0

    if user.role != UserRole.admin and user.credit_balance <= 0:
        raise HTTPException(
            status_code=402,
            detail="Insufficient credits. Ask an administrator for a top-up.",
        )
    return target, priority, gpu_memory_mb, round(cpu_cores, 2)


async def create_job(
    *,
    db: Session,
    settings: Settings,
    queue: JobQueue,
    user: User,
    name: str,
    workload_type: str,
    priority: int,
    cpu_cores: float,
    memory_mb: int,
    gpu_memory_mb: int | None,
    timeout_seconds: int | None,
    entrypoint: str | None,
    file: UploadFile | None,
    project: UploadFile | None,
    ip_address: str | None = None,
) -> tuple[Job, int | None]:
    try:
        workload = WorkloadType(workload_type)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail="Unsupported workload_type") from exc

    name = (name or "").strip()[:120]
    if not name:
        raise HTTPException(status_code=422, detail="Job name is required")
    if not file and not project:
        raise HTTPException(status_code=422, detail="Upload a source file or a project ZIP")

    # The admin-editable default applies when the client omits a timeout.
    if timeout_seconds is None:
        timeout_seconds = settings.max_job_duration_seconds

    queued_count = db.scalar(
        select(func.count(Job.id)).where(
            Job.user_id == user.id, Job.status == JobStatus.queued
        )
    )
    if (queued_count or 0) >= settings.max_queued_jobs_per_user:
        raise HTTPException(
            status_code=429,
            detail=(
                f"Queue limit reached ({settings.max_queued_jobs_per_user}). "
                "Wait for jobs to finish or cancel one."
            ),
        )

    target, priority, gpu_memory_mb, cpu_cores = _validate_resources(
        settings,
        workload_type=workload,
        priority=priority,
        cpu_cores=cpu_cores,
        memory_mb=memory_mb,
        gpu_memory_mb=gpu_memory_mb,
        timeout_seconds=timeout_seconds,
        user=user,
    )

    job = Job(
        user_id=user.id,
        name=name,
        workload_type=workload,
        execution_target=target,
        priority=priority,
        entrypoint="pending",
        workspace_path="",
        cpu_cores=cpu_cores,
        memory_mb=memory_mb,
        gpu_memory_mb=gpu_memory_mb,
        timeout_seconds=timeout_seconds,
        max_retries=settings.job_retry_limit,
        image=(
            settings.runtime_image_cpu
            if target == ExecutionTarget.cpu
            else (
                settings.runtime_image_cuda
                if workload == WorkloadType.cuda
                else settings.runtime_image_gpu
            )
        ),
    )
    db.add(job)
    db.flush()

    workspace = settings.resolve_path(settings.uploads_dir) / job.id
    try:
        workspace.mkdir(parents=True, exist_ok=False)
        allowed = settings.allowed_extension_set

        if project:
            archive_name = sanitize_filename(project.filename or "project.zip")
            if not archive_name.lower().endswith(".zip"):
                raise UploadValidationError("Project upload must be a .zip archive")
            archive_path = workspace / "_project.zip"
            await save_upload(
                project,
                archive_path,
                max_bytes=settings.max_upload_mb * 1024 * 1024,
                allowed_extensions={".zip"},
            )
            safe_extract_zip(
                archive_path,
                workspace,
                allowed_extensions=allowed,
                max_files=settings.max_project_files,
                max_uncompressed_bytes=settings.max_project_uncompressed_mb * 1024 * 1024,
            )
            archive_path.unlink(missing_ok=True)

        if file:
            source_name = sanitize_filename(file.filename or "main.py")
            validate_extension(source_name, allowed)
            await save_upload(
                file,
                workspace / source_name,
                max_bytes=settings.max_upload_mb * 1024 * 1024,
                allowed_extensions=allowed,
            )
            if not entrypoint:
                entrypoint = source_name

        if not entrypoint:
            raise UploadValidationError("entrypoint is required for project uploads")

        entry_rel = validate_relative_path(entrypoint)
        entry_path = (workspace / entry_rel).resolve()
        if not entry_path.is_relative_to(workspace.resolve()):
            raise UploadValidationError("Entrypoint escapes the job workspace")
        if not entry_path.exists() or not entry_path.is_file():
            raise UploadValidationError(
                f"Entrypoint '{entry_rel}' was not found in the uploaded files"
            )
        entry_suffix = entry_path.suffix.lower()
        if entry_suffix not in EXTENSIONS_BY_WORKLOAD[workload]:
            expected = ", ".join(sorted(EXTENSIONS_BY_WORKLOAD[workload]))
            raise UploadValidationError(
                f"Entrypoint for {workload.value} must use: {expected}"
            )
        if entry_path.stat().st_size > settings.max_upload_mb * 1024 * 1024:
            raise UploadValidationError("Entrypoint is too large")

        job.entrypoint = entry_rel
        job.workspace_path = str(workspace)
    except UploadValidationError as exc:
        db.rollback()
        shutil.rmtree(workspace, ignore_errors=True)
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except HTTPException:
        db.rollback()
        shutil.rmtree(workspace, ignore_errors=True)
        raise
    except Exception:
        db.rollback()
        shutil.rmtree(workspace, ignore_errors=True)
        logger.exception("Failed to prepare job workspace")
        raise HTTPException(status_code=500, detail="Failed to store uploaded files")

    db.add(
        JobEvent(
            job_id=job.id,
            event="queued",
            message=f"Job queued with priority {job.priority}",
        )
    )
    record_audit(
        db,
        action="job.create",
        actor=user,
        resource="job",
        resource_id=job.id,
        detail={
            "workload": workload.value,
            "target": target.value,
            "gpu_memory_mb": gpu_memory_mb,
            "timeout": timeout_seconds,
        },
        ip_address=ip_address,
        commit=False,
    )
    db.commit()
    db.refresh(job)

    await queue.enqueue(job.id, job.priority, job.queued_at.timestamp())
    position = queue_position(db, job, settings.queue_strategy)
    logger.info("Job %s queued by %s (position %s)", job.id, user.email, position)
    return job, position


def read_job_log(settings: Settings, job: Job, max_bytes: int = 512 * 1024) -> tuple[str, bool]:
    path = settings.resolve_path(settings.job_logs_dir) / f"{job.id}.log"
    if not path.exists():
        return "", False
    size = path.stat().st_size
    truncated = size > max_bytes
    with path.open("rb") as handle:
        if truncated:
            handle.seek(size - max_bytes)
        data = handle.read()
    text = data.decode("utf-8", errors="replace")
    if truncated:
        text = "[lgc] Showing the most recent log lines.\n" + text
    return text, truncated


def list_result_files(settings: Settings, job: Job) -> list[dict[str, Any]]:
    root = settings.resolve_path(settings.results_dir) / job.id
    if not root.exists():
        return []
    files: list[dict[str, Any]] = []
    for path in sorted(root.rglob("*")):
        if path.is_file():
            stat = path.stat()
            files.append(
                {
                    "name": path.relative_to(root).as_posix(),
                    "size_bytes": stat.st_size,
                    "modified_at": stat.st_mtime,
                }
            )
            if len(files) >= 200:
                break
    return files


def resolve_result_file(settings: Settings, job: Job, relative_path: str) -> Path:
    root = (settings.resolve_path(settings.results_dir) / job.id).resolve()
    try:
        cleaned = validate_relative_path(relative_path)
    except UploadValidationError as exc:
        raise HTTPException(status_code=404, detail="Result file not found") from exc
    target = (root / cleaned).resolve()
    if not target.is_relative_to(root) or not target.is_file():
        raise HTTPException(status_code=404, detail="Result file not found")
    return target


def job_counts(db: Session, user_id: str | None = None) -> dict[str, int]:
    query = select(Job.status, func.count(Job.id)).group_by(Job.status)
    if user_id:
        query = query.where(Job.user_id == user_id)
    counts = {status.value: 0 for status in JobStatus}
    for status, count in db.execute(query).all():
        counts[status.value if hasattr(status, "value") else str(status)] = count
    return counts
