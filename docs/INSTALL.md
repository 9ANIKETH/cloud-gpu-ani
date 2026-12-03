# Installation

Two supported layouts:

1. **Host-native** (recommended for a laptop): Python + Node on the host, Docker
   used only for job sandboxes. Lowest privilege exposure.
2. **Containerised**: everything in Docker Compose. Convenient, but the control
   plane needs the Docker socket — see the warning at the end.

Both assume a working NVIDIA driver and `nvidia-smi`.

---

## 1. Prerequisites

| Requirement | Check |
| --- | --- |
| NVIDIA driver | `nvidia-smi` lists the GPU and a driver version |
| Docker Engine / Desktop | `docker version` shows client and server |
| NVIDIA Container Toolkit | `docker run --rm --gpus all nvidia/cuda:12.4.1-base-ubuntu22.04 nvidia-smi` |
| Python 3.11+ | `python --version` |
| Node 20+ | `node --version` |
| Redis (optional) | `redis-cli ping` → `PONG` |

On Windows 11 use WSL2 with Docker Desktop's WSL integration, or Docker inside
the WSL distro. The GPU must be visible *inside* the WSL distribution:

```bash
nvidia-smi          # inside WSL
docker run --rm --gpus all nvidia/cuda:12.4.1-base-ubuntu22.04 nvidia-smi
```

If the second command fails, fix Docker/NVIDIA tooling before continuing. The
platform deliberately refuses to run GPU jobs until this works.

---

## 2. Configuration

```powershell
Copy-Item .env.example .env
```

Mandatory changes:

- `LGC_SECRET_KEY` — at least 16 random characters (`python -c "import secrets;print(secrets.token_urlsafe(48))"`).
- `LGC_ADMIN_PASSWORD` — the bootstrap admin password, used **only** when no
  admin row exists yet. Change it after first login.
- `LGC_CORS_ORIGINS` — must include wherever the dashboard is served from.
- `LGC_REDIS_URL` — `redis://127.0.0.1:6379/0` for a locally published Redis.

Storage defaults are relative to the repository root (`./storage/...`). The
backend creates them on start. For Docker Compose, the image resolves these to
`/storage`, which is the mounted volume.

### Tuning for a 4 GB device

Defaults already assume ~4 GB of usable VRAM:

| Setting | Default | Meaning |
| --- | --- | --- |
| `LGC_MAX_CONCURRENT_GPU_JOBS` | 1 | never two GPU containers |
| `LGC_GPU_MEMORY_SAFETY_MARGIN_MB` | 1024 | kept free for the desktop compositor |
| `LGC_GPU_MIN_FREE_MEMORY_MB` | 512 | absolute floor before admitting work |
| `LGC_GPU_DEFAULT_JOB_MEMORY_MB` | 1024 | used when a client omits a request |
| `LGC_GPU_MAX_JOB_MEMORY_MB` | 2560 | hard per-job ceiling |

If you have a bigger card, raise the ceiling and the margin together — never
lower the margin to "fit one more job".

---

## 3. Runtime images

The backend never executes code from the host filesystem. It runs images built
from `gpu-runtime/docker/`:

| Image | Contents | Used for |
| --- | --- | --- |
| `lgc-runtime-cpu` | Python 3.11 slim | `python_cpu` |
| `lgc-runtime-gpu` | CUDA runtime + PyTorch (cu124) | `python`, `pytorch` |
| `lgc-runtime-cuda` | CUDA devel (nvcc) + build tools | `cuda` |

```powershell
.\infrastructure\scripts\build_runtime.ps1 -Target all
```

Or individually:

```bash
docker build -t lgc-runtime-cpu:latest -f docker/Dockerfile.cpu .
docker build -t lgc-runtime-gpu:latest -f docker/Dockerfile.gpu .
docker build -t lgc-runtime-cuda:latest -f docker/Dockerfile.cuda .
# run from gpu-runtime/
```

The GPU/CUDA images download several GB. Let them finish; an interrupted build
resumes from the last cached layer.

---

## 4. Run the backend (host-native)

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

On first start the app:

1. creates directories,
2. applies Alembic migrations (or stamps an existing pre-Alembic database),
3. restores admin setting overrides,
4. creates the bootstrap administrator if none exists,
5. samples the GPU and probes the sandbox.

Watch the log for:

```
Database schema is at Alembic head
Job queue backend: redis
Execution sandbox: ...
Execution sandbox ready
```

Then check:

```bash
curl http://127.0.0.1:8000/api/health
```

A healthy response reports `database`, `gpu`, and sandbox/image status. See
`/docs` for the generated OpenAPI UI.

---

## 5. Run the dashboard

```powershell
cd frontend
npm install
npm run dev
```

The Vite dev server proxies `/api` and `/ws` to `127.0.0.1:8000`, so no
frontend environment variables are needed in development.

The default port is 5173. If something else already owns it, Vite silently
moves to 5174 and the URL you open must match. Pin it instead:

```powershell
npm run dev -- --port 5180 --strictPort
```

Production build:

```powershell
npm run build      # emits dist/
```

Serve `dist/` behind nginx using `infrastructure/nginx/default.conf`.

---

## 6. Log in and verify

1. Open <http://127.0.0.1:5173>.
2. Sign in with `LGC_ADMIN_EMAIL` / `LGC_ADMIN_PASSWORD`.
3. **Admin → Settings** should show `sandbox_ready = true` and the real GPU.
4. Register a client account, then submit a `python_cpu` job — it should finish
   within a second or two.
5. Submit `pytorch` (entrypoint `main.py`, upload `verify_gpu.py` renamed to
   `main.py`) and confirm the log prints the RTX 3050 name and `OK: PyTorch CUDA verified`.

Automated end-to-end check:

```powershell
python infrastructure\scripts\smoke_test.py --workload python_cpu
python infrastructure\scripts\smoke_test.py --workload cuda --gpu-memory-mb 128
python infrastructure\scripts\smoke_test.py --workload pytorch
```

The script registers/logs in a smoke user, submits the workload, polls until it
reaches a terminal state, and exits non-zero unless it succeeded. `--gpu-memory-mb`
lowers the requested VRAM when the desktop (browser, game, local LLM) is already
using the GPU; admission reserves a 1 GB safety margin on top of the request.

---

## 7. Tests

```powershell
cd backend
python -m pytest -q
```

The suite uses a fake GPU provider and disables Docker, so it runs on any
machine in a couple of minutes. It does **not** prove GPU isolation — that is
what the smoke test and the sandbox probe are for.

---

## 8. PostgreSQL

SQLite is the default. To migrate:

```yaml
# .env
LGC_DATABASE_URL=postgresql+psycopg://lucas:password@127.0.0.1:5432/lucas
```

Then:

```bash
alembic upgrade head        # run inside backend/
```

Or with Compose, use the overlay:

```bash
POSTGRES_PASSWORD=... docker compose \
  -f docker-compose.yml \
  -f infrastructure/postgres/docker-compose.postgres.yml up -d --build
```

The schema is created by the same Alembic tree; no manual SQL is required.
Back up with `pg_dump` (or copy the SQLite file while the backend is stopped).

---

## 9. Containerised deployment

```bash
cp .env.example .env         # edit secrets
stat -c '%g' /var/run/docker.sock   # put this in DOCKER_GID
docker compose up -d --build
docker compose logs -f backend
```

- Dashboard: <http://127.0.0.1:8080>
- API: <http://127.0.0.1:8000>

### Two things the containerised layout needs that the native one does not

**1. `LGC_HOST_STORAGE_DIR` — the host path of `./storage`.** The control plane
creates job containers by talking to the host daemon, and the daemon resolves
every bind-mount *source* on the host. The control plane's own `/storage` does
not exist on the host, so left unset the sandbox refuses to run and the reason
says so. Set it in `.env` to the absolute host path of the repository's
`storage` directory:

```bash
# Windows
LGC_HOST_STORAGE_DIR=C:/Users/you/Desktop/Cloud-Gpu/storage
# Linux / macOS
LGC_HOST_STORAGE_DIR=/home/you/cloud-gpu/storage
```

Use the form the daemon accepts. On Windows with Docker Desktop that is the
`C:/...` path, not `/mnt/c/...`. Quick check:

```powershell
docker run --rm --mount "type=bind,source=C:/path/to/storage,target=/x,readonly" alpine:3 ls /x
```

The compose file bind-mounts `./storage` (not a named volume) for exactly this
reason: a named volume's host path is opaque to you and to this setting.

**2. GPU access for the control plane.** `gpus: all` is set in the compose file
so NVML telemetry and VRAM admission work. Without it the dashboard reports no
GPU (correctly) and every GPU job stays queued.

`DOCKER_GID` must match the socket's group or the container cannot talk to the
daemon.

### Warning: the Docker socket

The backend container mounts `/var/run/docker.sock` because it launches job
containers. Anyone who controls the backend process controls the host. That is
an accepted trade-off for a self-hosted demo, but:

- keep the API bound to loopback (the compose file does),
- never expose the backend directly to untrusted users,
- prefer the host-native layout if you can,
- treat a compromise of the API as a compromise of the machine.

See [SECURITY.md](SECURITY.md) for the full model.
