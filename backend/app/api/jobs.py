"""Job submission, listing, cancellation and log/result access."""

from __future__ import annotations

from pathlib import Path

from fastapi import APIRouter, File, Form, HTTPException, Query, Request, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy import func, or_, select

from app.api.common import job_with_email
from app.auth.deps import CurrentUser, DbSession, client_ip, require_uuid
from app.models import ExecutionTarget, Job, JobEvent, JobStatus, User, UserRole
from app.schemas.jobs import (
    CancelResponse,
    JobDetailResponse,
    JobEventRead,
    JobListResponse,
    JobLogsResponse,
    JobRead,
    JobSubmitResponse,
)
from app.services.audit import record_audit
from app.services.jobs import (
    create_job,
    job_counts,
    list_result_files,
    queue_position,
    read_job_log,
    resolve_result_file,
)

router = APIRouter(prefix="/jobs", tags=["Jobs"])


def _job_or_404(request: Request, db, job_id: str) -> Job:  # noqa: ANN001
    job = db.get(Job, require_uuid(job_id))
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    return job


def _authorize(request: Request, job: Job, user: User) -> None:
    if user.role != UserRole.admin and job.user_id != user.id:
        # 404 avoids leaking the existence of other users' jobs.
        raise HTTPException(status_code=404, detail="Job not found")


@router.post(
    "",
    response_model=JobSubmitResponse,
    status_code=status.HTTP_202_ACCEPTED,
    summary="Submit a GPU or CPU job",
)
async def submit_job(
    request: Request,
    user: CurrentUser,
    db: DbSession,
    name: str = Form(..., max_length=120),
    workload_type: str = Form("python"),
    entrypoint: str | None = Form(None, max_length=255),
    priority: int = Form(5, ge=1, le=10),
    cpu_cores: float = Form(1.0, gt=0, le=8),
    memory_mb: int = Form(1024, ge=256, le=12288),
    gpu_memory_mb: int | None = Form(None, ge=0, le=65536),
    timeout_seconds: int | None = Form(None, ge=5, le=86400),
    file: UploadFile | None = File(None, description="Single source file"),
    project: UploadFile | None = File(None, description="ZIP archive of a project"),
) -> JobSubmitResponse:
    settings = request.app.state.settings
    job, position = await create_job(
        db=db,
        settings=settings,
        queue=request.app.state.queue,
        user=user,
        name=name,
        workload_type=workload_type,
        priority=priority,
        cpu_cores=cpu_cores,
        memory_mb=memory_mb,
        gpu_memory_mb=gpu_memory_mb,
        timeout_seconds=timeout_seconds,
        entrypoint=entrypoint,
        file=file,
        project=project,
        ip_address=client_ip(request),
    )
    admission = None
    if job.execution_target == ExecutionTarget.gpu:
        admission = request.app.state.monitor.admission_for(job.gpu_memory_mb).to_dict()
    sandbox_ready = request.app.state.sandbox.status.ready
    if not sandbox_ready:
        message = (
            "Job queued. Execution is currently paused because the isolated "
            "sandbox is not ready on this host."
        )
    elif position and position > 1:
        message = f"Job queued at position {position}."
    else:
        message = "Job queued. It will start as soon as capacity is available."
    return JobSubmitResponse(
        job=job_with_email(job, db, user),
        queue_position=position,
        admission=admission,
        message=message,
    )


@router.get("", response_model=JobListResponse, summary="List jobs")
def list_jobs(
    request: Request,
    user: CurrentUser,
    db: DbSession,
    status_filter: str | None = Query(default=None, alias="status"),
    search: str | None = Query(default=None, max_length=120),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
) -> JobListResponse:
    settings = request.app.state.settings
    query = select(Job)
    if user.role != UserRole.admin:
        query = query.where(Job.user_id == user.id)
    if status_filter:
        try:
            query = query.where(Job.status == JobStatus(status_filter))
        except ValueError as exc:
            raise HTTPException(status_code=422, detail="Invalid status filter") from exc
    if search:
        query = query.where(or_(Job.name.ilike(f"%{search}%"), Job.id.like(f"{search}%")))

    total = db.scalar(select(func.count()).select_from(query.subquery())) or 0
    jobs = list(
        db.scalars(
            query.order_by(Job.created_at.desc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        ).all()
    )
    owner_ids = {j.user_id for j in jobs}
    owners = {
        u.id: u.email
        for u in db.scalars(select(User).where(User.id.in_(owner_ids))).all()
    } if owner_ids else {}

    items: list[JobRead] = []
    for job in jobs:
        extra = {"queue_position": queue_position(db, job, settings.queue_strategy)}
        items.append(
            JobRead.from_job(job, user_email=owners.get(job.user_id), **extra)
        )

    counts = job_counts(db, None if user.role == UserRole.admin else user.id)
    return JobListResponse(
        items=items, total=total, page=page, page_size=page_size, counts=counts
    )


@router.get("/{job_id}", response_model=JobDetailResponse, summary="Job detail")
def get_job(
    job_id: str,
    request: Request,
    user: CurrentUser,
    db: DbSession,
) -> JobDetailResponse:
    job = _job_or_404(request, db, job_id)
    _authorize(request, job, user)
    owner = db.get(User, job.user_id)
    events = db.scalars(
        select(JobEvent)
        .where(JobEvent.job_id == job.id)
        .order_by(JobEvent.created_at.asc())
        .limit(200)
    ).all()
    logs, truncated = read_job_log(request.app.state.settings, job, max_bytes=128 * 1024)
    return JobDetailResponse(
        job=JobRead.from_job(
            job,
            user_email=owner.email if owner else None,
            queue_position=queue_position(
                db, job, request.app.state.settings.queue_strategy
            ),
        ),
        events=[JobEventRead.model_validate(e) for e in events],
        logs=logs,
        log_truncated=truncated,
        results=list_result_files(request.app.state.settings, job),
    )


@router.post("/{job_id}/cancel", response_model=CancelResponse, summary="Cancel a job")
async def cancel_job(
    job_id: str,
    request: Request,
    user: CurrentUser,
    db: DbSession,
) -> CancelResponse:
    job = _job_or_404(request, db, job_id)
    _authorize(request, job, user)
    if job.status in {
        JobStatus.succeeded,
        JobStatus.failed,
        JobStatus.cancelled,
        JobStatus.timeout,
    }:
        raise HTTPException(status_code=409, detail=f"Job is already {job.status.value}")
    updated = await request.app.state.scheduler.cancel_job(job)
    record_audit(
        db,
        action="job.cancel",
        actor=user,
        resource="job",
        resource_id=job.id,
        ip_address=client_ip(request),
    )
    owner = db.get(User, updated.user_id)
    return CancelResponse(
        job=job_with_email(updated, db, owner),
        message="Cancellation requested. The sandbox will stop shortly."
        if updated.status == JobStatus.running
        else "Job cancelled.",
    )


@router.get("/{job_id}/logs", response_model=JobLogsResponse, summary="Job stdout/stderr")
def job_logs(
    job_id: str,
    request: Request,
    user: CurrentUser,
    db: DbSession,
    max_bytes: int = Query(default=256 * 1024, ge=1024, le=2 * 1024 * 1024),
) -> JobLogsResponse:
    job = _job_or_404(request, db, job_id)
    _authorize(request, job, user)
    logs, truncated = read_job_log(request.app.state.settings, job, max_bytes=max_bytes)
    return JobLogsResponse(
        job_id=job.id, logs=logs, truncated=truncated, bytes=len(logs.encode("utf-8"))
    )


@router.get("/{job_id}/results", summary="List result files")
def job_results(
    job_id: str,
    request: Request,
    user: CurrentUser,
    db: DbSession,
) -> dict:
    job = _job_or_404(request, db, job_id)
    _authorize(request, job, user)
    return {"job_id": job.id, "files": list_result_files(request.app.state.settings, job)}


@router.get("/{job_id}/results/{file_path:path}", summary="Download a result file")
def download_result(
    job_id: str,
    file_path: str,
    request: Request,
    user: CurrentUser,
    db: DbSession,
) -> FileResponse:
    job = _job_or_404(request, db, job_id)
    _authorize(request, job, user)
    path: Path = resolve_result_file(request.app.state.settings, job, file_path)
    return FileResponse(path, filename=path.name, media_type="application/octet-stream")
