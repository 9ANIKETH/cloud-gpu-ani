"""Administrator endpoints."""

from __future__ import annotations

from pathlib import Path

from fastapi import APIRouter, HTTPException, Query, Request
from sqlalchemy import case, func, or_, select

from app.api.common import job_with_email
from app.auth.deps import AdminUser, DbSession, client_ip, require_uuid
from app.models import (
    AuditLog,
    Job,
    JobStatus,
    UsageRecord,
    User,
    UserRole,
)
from app.schemas.jobs import JobListResponse, JobRead
from app.schemas.usage import (
    AdminJobRead,
    AdminLogResponse,
    AdminOverviewResponse,
    AdminSettingsRead,
    AdminSettingsUpdate,
    AdminUserRead,
    AdminUserUpdate,
    AuditLogRead,
)
from app.services.audit import record_audit
from app.services.jobs import job_counts
from app.services.settings_service import update_runtime_settings
from app.services.usage import platform_usage

router = APIRouter(prefix="/admin", tags=["Administration"])


@router.get("/overview", response_model=AdminOverviewResponse, summary="Platform overview")
def overview(request: Request, admin: AdminUser, db: DbSession) -> AdminOverviewResponse:
    total_users = db.scalar(select(func.count(User.id))) or 0
    active_users = db.scalar(select(func.count(User.id)).where(User.is_active.is_(True))) or 0
    jtotal = db.scalar(select(func.count(Job.id))) or 0
    counts = {
        status.value: db.scalar(
            select(func.count(Job.id)).where(Job.status == status)
        ) or 0
        for status in JobStatus
    }
    usage = platform_usage(db, request.app.state.settings)
    return AdminOverviewResponse(
        users_total=total_users,
        users_active=active_users,
        jobs_total=jtotal,
        jobs_running=counts.get("running", 0),
        jobs_queued=counts.get("queued", 0),
        jobs_failed=counts.get("failed", 0),
        gpu_seconds_total=usage["gpu_seconds"],
        credits_total=usage["credits"],
        gpu=request.app.state.monitor.status(),
    )


@router.get("/users", response_model=list[AdminUserRead], summary="List all users")
def list_users(
    admin: AdminUser,
    db: DbSession,
    search: str | None = Query(default=None, max_length=120),
) -> list[AdminUserRead]:
    query = select(User).order_by(User.created_at.desc())
    if search:
        query = query.where(
            or_(User.email.ilike(f"%{search}%"), User.full_name.ilike(f"%{search}%"))
        )
    users = list(db.scalars(query).all())
    job_rows = db.execute(
        select(
            Job.user_id,
            func.count(Job.id),
            func.sum(case((Job.status == JobStatus.running, 1), else_=0)),
        ).group_by(Job.user_id)
    ).all()
    job_map = {uid: (int(count), int(active or 0)) for uid, count, active in job_rows}
    usage_rows = db.execute(
        select(UsageRecord.user_id, func.sum(UsageRecord.gpu_seconds)).group_by(
            UsageRecord.user_id
        )
    ).all()
    usage_map = {uid: float(seconds or 0) for uid, seconds in usage_rows}

    return [
        AdminUserRead(
            id=u.id,
            email=u.email,
            full_name=u.full_name,
            role=u.role.value,
            is_active=u.is_active,
            credit_balance=round(u.credit_balance, 4),
            created_at=u.created_at,
            last_login_at=u.last_login_at,
            job_count=job_map.get(u.id, (0, 0))[0],
            active_job_count=job_map.get(u.id, (0, 0))[1],
            gpu_seconds=round(usage_map.get(u.id, 0.0), 2),
        )
        for u in users
    ]


@router.patch("/users/{user_id}", response_model=AdminUserRead, summary="Update a user")
def update_user(
    user_id: str,
    payload: AdminUserUpdate,
    request: Request,
    admin: AdminUser,
    db: DbSession,
) -> AdminUserRead:
    target = db.get(User, require_uuid(user_id))
    if not target:
        raise HTTPException(status_code=404, detail="User not found")

    if target.id == admin.id and (
        payload.is_active is False or (payload.role and payload.role != "admin")
    ):
        raise HTTPException(
            status_code=400, detail="You cannot suspend or demote your own admin account"
        )

    demoting = target.role == UserRole.admin and (
        payload.role == "client" or payload.is_active is False
    )
    if demoting:
        other_admins = db.scalar(
            select(func.count(User.id)).where(
                User.role == UserRole.admin,
                User.is_active.is_(True),
                User.id != target.id,
            )
        ) or 0
        if other_admins == 0:
            raise HTTPException(status_code=400, detail="At least one active admin is required")

    if payload.role and payload.role != target.role.value:
        target.role = UserRole(payload.role)
    if payload.is_active is not None:
        target.is_active = payload.is_active
        if payload.is_active:
            target.suspended_reason = None
        elif payload.suspended_reason is None:
            target.suspended_reason = "Suspended by administrator"
    if payload.suspended_reason is not None:
        target.suspended_reason = payload.suspended_reason or None
    if payload.credit_delta is not None:
        target.credit_balance = round(target.credit_balance + payload.credit_delta, 4)
    db.commit()
    db.refresh(target)
    record_audit(
        db,
        action="admin.user_update",
        actor=admin,
        resource="user",
        resource_id=target.id,
        detail=payload.model_dump(exclude_none=True),
        ip_address=client_ip(request),
    )
    return AdminUserRead(
        id=target.id,
        email=target.email,
        full_name=target.full_name,
        role=target.role.value,
        is_active=target.is_active,
        credit_balance=round(target.credit_balance, 4),
        created_at=target.created_at,
        last_login_at=target.last_login_at,
    )


@router.get("/jobs", response_model=JobListResponse, summary="List every job")
def admin_jobs(
    request: Request,
    admin: AdminUser,
    db: DbSession,
    status_filter: str | None = Query(default=None, alias="status"),
    user_id: str | None = Query(default=None),
    search: str | None = Query(default=None, max_length=120),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=25, ge=1, le=100),
) -> JobListResponse:
    query = select(Job)
    if status_filter:
        try:
            query = query.where(Job.status == JobStatus(status_filter))
        except ValueError as exc:
            raise HTTPException(status_code=422, detail="Invalid status filter") from exc
    if user_id:
        query = query.where(Job.user_id == require_uuid(user_id))
    if search:
        query = query.where(or_(Job.name.ilike(f"%{search}%"), Job.id.like(f"{search}%")))
    total = db.scalar(select(func.count()).select_from(query.subquery())) or 0
    jobs = db.scalars(
        query.order_by(Job.created_at.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()
    owners = {
        u.id: u.email
        for u in db.scalars(select(User).where(User.id.in_({j.user_id for j in jobs}))).all()
    } if jobs else {}
    return JobListResponse(
        items=[JobRead.from_job(j, user_email=owners.get(j.user_id)) for j in jobs],
        total=total,
        page=page,
        page_size=page_size,
        counts=job_counts(db, user_id),
    )


@router.post("/jobs/{job_id}/stop", response_model=JobRead, summary="Stop any job")
async def stop_job(
    job_id: str,
    request: Request,
    admin: AdminUser,
    db: DbSession,
) -> JobRead:
    job = db.get(Job, require_uuid(job_id))
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    if job.status in {JobStatus.succeeded, JobStatus.failed, JobStatus.cancelled, JobStatus.timeout}:
        raise HTTPException(status_code=409, detail=f"Job is already {job.status.value}")
    updated = await request.app.state.scheduler.cancel_job(job)
    record_audit(
        db,
        action="admin.job_stop",
        actor=admin,
        resource="job",
        resource_id=job.id,
        ip_address=client_ip(request),
    )
    owner = db.get(User, updated.user_id)
    return job_with_email(updated, db, owner)


@router.get("/settings", response_model=AdminSettingsRead, summary="Runtime settings")
def get_settings_admin(request: Request, admin: AdminUser) -> AdminSettingsRead:
    s = request.app.state.settings
    return AdminSettingsRead(
        max_concurrent_gpu_jobs=s.max_concurrent_gpu_jobs,
        max_concurrent_cpu_jobs=s.max_concurrent_cpu_jobs,
        max_job_duration_seconds=s.max_job_duration_seconds,
        max_job_timeout_limit_seconds=s.max_job_timeout_limit_seconds,
        gpu_memory_safety_margin_mb=s.gpu_memory_safety_margin_mb,
        gpu_min_free_memory_mb=s.gpu_min_free_memory_mb,
        gpu_default_job_memory_mb=s.gpu_default_job_memory_mb,
        gpu_max_job_memory_mb=s.gpu_max_job_memory_mb,
        max_active_jobs_per_user=s.max_active_jobs_per_user,
        max_queued_jobs_per_user=s.max_queued_jobs_per_user,
        job_retry_limit=s.job_retry_limit,
        queue_strategy=s.queue_strategy,
        gpu_credits_per_second=s.gpu_credits_per_second,
        cpu_credits_per_second=s.cpu_credits_per_second,
        execution_mode=s.execution_mode,
        sandbox_ready=request.app.state.sandbox.status.ready,
    )


@router.put("/settings", response_model=AdminSettingsRead, summary="Update runtime settings")
def put_settings(
    payload: AdminSettingsUpdate,
    request: Request,
    admin: AdminUser,
    db: DbSession,
) -> AdminSettingsRead:
    settings = request.app.state.settings
    changes = payload.model_dump(exclude_none=True)
    update_runtime_settings(
        db, settings, changes, actor=admin, ip_address=client_ip(request)
    )
    return get_settings_admin(request, admin)


@router.post("/sandbox/probe", summary="Re-run the sandbox readiness probe")
async def probe_sandbox(request: Request, admin: AdminUser) -> dict:
    status = await request.app.state.sandbox.probe(check_gpu=True)
    return status.to_dict()


@router.get("/logs", response_model=AdminLogResponse, summary="Tail server logs")
def server_logs(
    request: Request,
    admin: AdminUser,
    lines: int = Query(default=200, ge=10, le=2000),
) -> AdminLogResponse:
    settings = request.app.state.settings
    path = settings.resolve_path(settings.log_dir) / "lucas.log"
    if not path.exists():
        return AdminLogResponse(lines=[], truncated=False, source="lucas.log")
    with path.open("r", encoding="utf-8", errors="replace") as handle:
        content = handle.readlines()
    truncated = len(content) > lines
    return AdminLogResponse(
        lines=[line.rstrip("\n") for line in content[-lines:]],
        truncated=truncated,
        source="lucas.log",
    )


@router.get("/audit", response_model=list[AuditLogRead], summary="Audit trail")
def audit_log(
    admin: AdminUser,
    db: DbSession,
    limit: int = Query(default=100, ge=1, le=500),
) -> list[AuditLogRead]:
    rows = db.scalars(select(AuditLog).order_by(AuditLog.created_at.desc()).limit(limit)).all()
    actor_ids = {row.actor_id for row in rows if row.actor_id}
    emails = (
        {
            user.id: user.email
            for user in db.scalars(select(User).where(User.id.in_(actor_ids))).all()
        }
        if actor_ids
        else {}
    )
    return [
        AuditLogRead.model_validate(row).model_copy(
            update={"actor_email": emails.get(row.actor_id)}
        )
        for row in rows
    ]
