# Troubleshooting

Start with the health endpoint — it reports the actual state of each subsystem:

```bash
curl -s http://127.0.0.1:8000/api/health | jq
```

```json
{
  "status": "ok",
  "database": true,
  "redis": true,
  "gpu": true,
  "sandbox_ready": true,
  "details": {
    "queue_backend": "redis",
    "sandbox": { "images": { "cpu": true, "gpu": true, "cuda": false } }
  }
}
```

`status: "ok"` with `sandbox_ready: false` is a valid, honest state: the API is
up but jobs will not run.

---

## GPU

### `gpu: false` / "No NVIDIA device"

- `nvidia-smi` on the host must work.
- Inside WSL2, `nvidia-smi` must also work — Docker Desktop's GPU support is
  per-distribution.
- The monitor uses NVML (`nvidia-ml-py`); if NVML cannot load it falls back to
  `nvidia-smi`. Check the backend log for the provider error.
- Windows WDDM can report `free_memory_mb` lower than expected. That is real.

### GPU jobs stay queued with "not enough free VRAM"

Admission is intentionally conservative. Look at `/api/gpu/status`:

- `free_memory_mb` — currently free.
- `admission.reserved_mb` — safety margin + minimum free.
- `admission.required_mb` — what the job asked for.

Close games/browsers using the GPU, or lower the request (min 128 MB). Do not
lower `LGC_GPU_MEMORY_SAFETY_MARGIN_MB` below ~512 MB on a desktop — you will
start failing to create CUDA contexts.

### "exceeds usable VRAM"

`required_mb > total_mb - margin`. On a 4 GB card with a 1 GB margin the ceiling
is ~3 GB; the default per-job maximum is 2.5 GB. Raise
`LGC_GPU_MAX_JOB_MEMORY_MB` only if you reduce what the desktop uses.

### PyTorch warns "Failed to initialize NumPy"

Older GPU images omitted NumPy. The supplied `Dockerfile.gpu` now installs
`numpy`, so rebuild the image (`build_runtime.ps1 -Target gpu`) if you still see
the warning. It never affected CUDA execution, only NumPy interop.

---

## Sandbox and Docker

### `sandbox_ready: false` — "Docker is not available"

The backend shells out to `docker`. Confirm the same user that runs the backend
can run `docker info`. On Linux, add the user to the `docker` group; in Compose,
set `DOCKER_GID` to the socket's group.

### "GPU containers are not verified on this host"

The probe runs a CUDA base image with `--gpus all`. Fix that first:

```bash
docker run --rm --gpus all nvidia/cuda:12.4.1-base-ubuntu22.04 nvidia-smi
```

Common causes: NVIDIA Container Toolkit not installed, Docker Desktop GPU
support disabled, or the daemon restarted without the runtime.

### "GPU runtime image is missing" / `images.gpu: false`

Build the image (see `docs/INSTALL.md`). Then re-probe:

```bash
curl -X POST http://127.0.0.1:8000/api/admin/sandbox/probe \
  -H "Authorization: Bearer $ADMIN_TOKEN"
```

or use **Admin → Probe sandbox**.

### Sandbox not ready: "Control plane is containerised: set LGC_HOST_STORAGE_DIR…"

You are running the control plane in Docker (the compose layout) without telling
it where `./storage` lives on the host. The Docker daemon resolves job
bind-mount sources on the *host*, so it needs an absolute host path:

```bash
LGC_HOST_STORAGE_DIR=C:/Users/you/Desktop/Cloud-Gpu/storage   # Windows
LGC_HOST_STORAGE_DIR=/home/you/cloud-gpu/storage              # Linux
```

Confirm the daemon accepts that exact form:

```powershell
docker run --rm --mount "type=bind,source=C:/path/to/storage,target=/x,readonly" alpine:3 ls /x
```

This is deliberately fail-closed: without it the job would start with an empty
workspace and fail confusingly.

### Jobs fail with `PermissionError: '/output/...'` and exit code 1

The sandbox runs as uid 1000 while the control plane may run as a different uid
(the container image uses 10001), so it cannot write into a results directory
owned by the control plane. The runner widens permissions on each job's own
results directory before launch. If you see this, the backend is an older build.

### Jobs fail instantly with `exit_code 125`

Docker rejected the run command. Reproduce with the logged container name:

```bash
docker logs lgc-job-<first 12 chars of job id>
```

Usually a missing image or an unsupported flag on an old Docker version.

### `cuda` jobs fail with `exit_code 126`

`126` means the compiled binary could not be executed — historically because
`/tmp` was mounted `noexec`. The runner now mounts `/tmp` with `exec,nosuid,nodev`.
If you see it again, confirm the backend is not an older build.

### GPU smoke tests queue forever while the desktop is busy

Admission reserves `safety_margin` on top of the requested VRAM. A game, browser
or local LLM using 2-3 GB leaves too little headroom on a 4 GB card. Either free
the GPU, or ask for less memory explicitly:

```bash
python infrastructure/scripts/smoke_test.py --workload cuda --gpu-memory-mb 128
```

The CUDA and plain-Python workloads need very little VRAM; PyTorch's context
needs several hundred MB.

### A failing job ran twice

Jobs are only retried when the sandbox itself failed: a runner exception, or a
container exit code of `125`/`126`/`127` (Docker could not start or execute the
workload). Any other non-zero exit is treated as the workload's own failure and
is **not** retried, so a user bug never costs two GPU slots. If a job shows
`retry_count > 0`, look at the backend log for the runner error. Lower or raise
the ceiling with the `job_retry_limit` admin setting.

### Builds are enormous / slow

The GPU image downloads ~2.5 GB of CUDA wheels and the CUDA devel image is
larger still. Build them once; Docker layer caching means rebuilds only redo the
changed layer. Do not interrupt a build mid-`pip install` unless you accept
redoing that layer.

---

## Redis

### `queue_backend: "memory"` with "Redis unavailable"

The backend logs a warning and falls back to an in-memory index. Correctness is
unaffected (the database is authoritative); ordering is lost across restarts.

Check `LGC_REDIS_URL`, that the container is running, and that the host is
reachable. `redis://127.0.0.1:6379/0` is the default — `localhost` can resolve
to IPv6 and fail in some WSL setups.

---

## Database

### "no such column" / schema errors after an upgrade

The app runs `alembic upgrade head` on start. If you edited models without
generating a migration, create one:

```bash
cd backend
alembic revision --autogenerate -m "describe change"
alembic upgrade head
```

`alembic check` should report no pending operations.

### "database is locked" (SQLite)

WAL is enabled and a 5 s busy timeout is set, but SQLite still dislikes heavy
concurrency. For more than a few users, switch to PostgreSQL.

### `(sqlite3.OperationalError) disk I/O error` at startup

Usually seen with the containerised backend and a **host-native backend still
running against the same `storage/lucas.db`**. SQLite WAL locking does not work
across the Windows host and the Linux container on the same bind-mounted file,
so the container fails at `PRAGMA journal_mode=WAL`.

Run one control plane per database:

```powershell
# find and stop the host-native server
Get-CimInstance Win32_Process -Filter "Name='python.exe'" | Select-Object ProcessId,CommandLine
Stop-Process -Id <pid>

# then restart the container backend
.\start.ps1
```

If you really need both, point them at separate databases (`LGC_DATABASE_URL`).

### Where is the database?

The URL is resolved relative to the **repository root**, not the current
directory. `sqlite:///./storage/lucas.db` means
`<repo>/storage/lucas.db` regardless of where you launched uvicorn or Alembic.

---

## API and auth

### `401` immediately after login

Tokens expire (`LGC_ACCESS_TOKEN_EXPIRE_MINUTES`). The dashboard clears the
session on a 401; sign in again. API keys are a better fit for scripts.

### `403 Administrator access required`

The account is a `client`. Promote it from the admin console, or log in with the
bootstrap administrator.

### `403` with "suspended"

An administrator disabled the account. The reason is stored on the user row.

### `429` on login

The auth rate limit is per IP and deliberately low (10/min). Wait a minute, or
raise `LGC_AUTH_RATE_LIMIT_PER_MINUTE` while testing.

### `402 Insufficient credits`

Clients cannot submit with a zero balance. Admins can top up from **Admin →
Clients → Edit → Credit adjustment**.

### CORS errors in the browser dev console

Add the exact origin (scheme, host, port) to `LGC_CORS_ORIGINS`, restart the
backend, and reload. Behind nginx the dashboard is same-origin and CORS is not
involved.

---

## Uploads

### `422` "Path escapes workspace" / "symlink"

Working as intended. Remove `../` components and symlinks from the archive, then
re-zip. Entrypoints must be real files inside the upload.

### `413` body too large

Raise `LGC_MAX_UPLOAD_MB` (and nginx `client_max_body_size`, which is 40 MB in
the supplied config).

### `422` for `.sh` / `.exe`

Only the extension allow-list is accepted. Add the extension to
`LGC_ALLOWED_EXTENSIONS` if you truly need it — remember the code is untrusted.

---

## Frontend

### Blank page after `npm run build`

Serve `dist/` with the SPA fallback from `infrastructure/nginx/default.conf`
(`try_files $uri /index.html`). Opening `index.html` from disk will not work.

### WebSocket never connects

- The URL is `/ws/monitoring?token=…` on the same origin.
- nginx must forward `Upgrade`/`Connection` (the supplied config does).
- A `4401` close means the token is missing/expired — reload after signing in.

### Live data stops updating

`useLive` reconnects with backoff and falls back to REST polling. If it never
recovers, check the backend log for a crashed scheduler thread.

---

## Tests

```bash
cd backend
python -m pytest -q
```

The suite fakes the GPU and disables Docker. A failure in
`test_migrations.py` usually means models changed without a migration.

---

## Still stuck

Collect: `docker version`, `nvidia-smi`, `docker images | grep lgc`,
`curl /api/health`, and the last 100 lines of `storage/logs/lucas.log`.
Those five cover almost every failure mode.
