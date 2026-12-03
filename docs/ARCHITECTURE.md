# Architecture

A single-node GPU-as-a-Service control plane. Everything is designed around one
constraint: **one small consumer GPU, shared by untrusted users**.

---

## Process layout

```
┌──────────────┐   HTTPS/WS   ┌───────────────┐
│   Browser    │ ───────────► │     nginx     │
│ React + Vite │              │ static + proxy│
└──────────────┘              └───────┬───────┘
                                      │ /api, /ws
                              ┌───────▼────────┐
                              │    FastAPI     │
                              │  (uvicorn)     │
                              ├────────────────┤
                              │ auth / RBAC    │
                              │ GPU monitor    │──► NVML / nvidia-smi
                              │ scheduler      │
                              │ docker runner  │──► docker CLI ──► job container
                              │ usage ledger   │
                              └───┬────────┬───┘
                                  │        │
                          ┌───────▼──┐  ┌──▼──────────┐
                          │  SQLite  │  │    Redis    │
                          │ or PgSQL │  │ queue index │
                          └──────────┘  └─────────────┘
```

One uvicorn process owns the API, the monitor loop and the scheduler. This is
deliberate: a single GPU means a single admission authority. Scaling out means
replacing both the queue and the runner, not adding API replicas.

---

## Request path

1. **nginx** terminates the browser connection, serves the bundle, proxies
   `/api` and upgrades `/ws`.
2. **Middleware** applies a body-size cap, security headers and per-IP rate
   limits before routing.
3. **Auth dependency** resolves a JWT or API key into a `User`, rejecting
   suspended accounts.
4. **Router** validates input with Pydantic, applies ownership scoping, and
   delegates to a service.

---

## Job lifecycle

```
        submit
          │
          ▼
      ┌────────┐   scheduler admits    ┌─────────┐   exit 0    ┌───────────┐
      │ queued │ ────────────────────► │ running │ ──────────► │ succeeded │
      └────────┘                       └─────────┘             └───────────┘
          │                                 │
          │ cancel                          │ non-zero exit   ┌──────────┐
          ├────────────────────────────────►├───────────────► │  failed  │
          │                                 │                 └──────────┘
          │                                 │ timeout         ┌──────────┐
          │                                 ├───────────────► │ timeout  │
          │                                 │                 └──────────┘
          │                                 │ user/admin stop ┌───────────┐
          │                                 └───────────────► │ cancelled │
          ▼                                                   └───────────┘
     ┌───────────┐
     │ cancelled │
     └───────────┘
```

The **database is the source of truth**. Redis holds only an ordering index of
pending IDs; every state transition is a database write plus a `JobEvent` row.
On start-up the scheduler reconciles the index against the database, so a Redis
flush or restart cannot lose work. If Redis is unreachable entirely, an
equivalent in-memory index is used and a warning is logged.

### Submission

1. Validate the workload type and map it to `cpu` or `gpu`.
2. Enforce quotas: zero balance (clients), active/queued limits, timeout ceiling.
3. Clamp `gpu_memory_mb` into `[128, gpu_max_job_memory_mb]`.
4. Validate and extract the upload into an isolated workspace.
5. Insert the job + queue event + audit row in one transaction.
6. Enqueue the job ID and return `202`.

GPU submissions also return a **provisional admission decision** computed from
the current snapshot. It is advisory: the real decision is re-evaluated at
dispatch, because free VRAM changes between submission and start.

### Dispatch

Each scheduler tick:

1. Refuse to run if the sandbox probe has not succeeded (fail-closed).
2. Count active jobs per target and compare with the configured slots.
3. Ask the queue for ordered candidates; re-check per-user active limits.
4. For GPU work, re-sample telemetry and require
   `free_vram - safety_margin >= requested` **and** `free_vram >= min_free`.
5. Atomically transition `queued → running`, record `started_at`, remove the ID
   from the index, and hand the job to a worker thread.
6. Worker builds the Docker command, streams output to a per-job log, enforces
   the timeout by killing the container, and records the exit code.
7. On a terminal state: write `finished_at`, metered seconds, a usage record,
   debit credits, emit events, and notify WebSocket subscribers.

Only sandbox-side failures are retried: runner exceptions and container exit
codes 125/126/127 (Docker could not start or execute the workload). They
increment `retry_count` up to `job_retry_limit` and requeue. A workload that
runs and fails on its own terms (any other non-zero exit) goes straight to
`failed`, so a user bug is never executed twice.

---

## Admission control

Consumer GPUs cannot partition VRAM, and WDDM/desktop compositing consumes a few
hundred MB unpredictably. The rule is therefore pessimistic:

```
available = free_memory_mb                       # from NVML, right now
usable_cap = total_memory_mb - safety_margin
allowed = (
    gpu_present
    and required_mb <= usable_cap
    and free_memory_mb - safety_margin >= required_mb
    and free_memory_mb >= min_free_memory_mb
    and gpu_jobs_running < max_concurrent_gpu_jobs
)
```

Defaults on the 4 GB host: margin 1 GB, `min_free` 512 MB, per-job default 1 GB,
ceiling 2.5 GB, one GPU slot. The decision is exposed on `/api/gpu/status` with
the numbers that produced it, so a queued job can always be explained.

Inside the container, `run_python.py` additionally calls
`torch.cuda.set_per_process_memory_fraction(requested / total)`. That prevents
runaway allocation from taking down the desktop; it is not a security boundary.

---

## Telemetry

`GpuMonitor` samples NVML on a timer (default 2 s) and keeps a bounded history.
NVML is preferred; `nvidia-smi --query-gpu` is the fallback. A failed sample is
recorded as an error, not as zeroed metrics. Listeners push snapshots to the
WebSocket manager and the scheduler reads the same snapshot — there is no second
source of truth.

---

## Usage and credits

- One `UsageRecord` per terminal job (unique on `job_id`), written in the same
  transaction as the status change.
- GPU jobs meter GPU wall-clock seconds; CPU jobs meter CPU seconds.
- Credits = seconds × configured per-second rate at completion time.
- Cancelled queued jobs produce no usage record.
- Admin credit adjustments are **deltas**, so concurrent changes cannot silently
  overwrite a balance.

Credits are not money and there is no payment integration.

---

## Storage layout

```
storage/
  lucas.db            SQLite database (unless PostgreSQL is configured)
  uploads/<job-id>/   extracted, validated upload (read-only to the container)
  results/<job-id>/   writable output mount
  logs/jobs/<job-id>.log
  logs/lucas.log      rotating server log
```

Docker mounts uploads read-only at `/workspace` and results read-write at
`/output`. Nothing else from the host is visible inside a job.

Because the Docker daemon resolves those sources on the host, a containerised
control plane remaps them through `LGC_HOST_STORAGE_DIR`; a source outside
`storage/` is refused instead of mounted.

---

## Frontend

React 18 + TypeScript + Vite + Tailwind, with Recharts for telemetry and usage
charts. The dashboard is a thin client: all authorization and every number come
from the API. Notable choices:

- A single API module owns tokens, error normalisation and blob downloads.
- `useLive` maintains one WebSocket with reconnect/backoff, falling back to REST
  polling when the socket is down.
- The "Terminal" page is an explicitly **read-only job log console**, not an
  interactive shell — no PTY is exposed to clients.
- Admin routes are guarded by role on the client *and* enforced by the API.

---

## Migrations

Alembic is authoritative. On start-up the backend runs `upgrade head`; an
existing database created before migrations is stamped at head first. Tests use
`create_all` for speed. `alembic check` is clean, so models and migrations agree.

---

## Extending to Kubernetes

The seams are intentional:

- `JobQueue` is a protocol (Redis and memory implementations today).
- The runner exposes `probe`, `job_ready`, `run` and `cancel`; a Kubernetes
  backend would create a `Job` with the same hardened pod spec.
- Admission decisions are already a pure function of telemetry + settings.

What blocks multi-node scaling is physical: one GPU, one driver, one Docker
daemon. MIG or time-slicing would need explicit admission changes — do not
assume partitioning works.
