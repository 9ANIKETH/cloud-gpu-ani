# Cloud-GPU: a simple guide

This guide is for people who want to run a project without needing to understand
computer hardware or software setup.

## What is Cloud-GPU?

Cloud-GPU is a website where you can upload a small program, ask the computer to
run it, and check how it is doing. A **job** simply means one run of your
program. The administrator sets up the service and gives you an account.

## Watch the quick tour

![Cloud-GPU sign-in, dashboard, and job setup](docs/assets/cloud-gpu-demo.gif)

The animation shows how to sign in, view the dashboard, and open the job setup
page. It stops before submitting a job.
> Internal service name: Lucas GPU Cloud.

> New users: start with the [simple guide](README.md%281%29) and its [short demo](docs/assets/cloud-gpu-demo.gif).

A working, multi-user GPU-as-a-Service control plane for a **single consumer
NVIDIA GPU**. Clients register, upload a small Python / PyTorch / CUDA project,
and the platform queues it, runs it in a hardened Docker container with
conservative VRAM admission control, streams the logs, and meters GPU/CPU
seconds against a credit balance. Administrators get a separate console for
users, jobs, limits, logs and the audit trail.

This is not a cloud-provider emulator: every number it shows (VRAM, utilisation,
temperature, GPU seconds) comes from the host's NVIDIA driver and the container
runtime. Nothing is synthesised, and when the GPU cannot be verified the
scheduler refuses to run GPU work rather than pretending.

---

## One command

Everything — build, configuration and deploy — is wrapped in a launcher:

```powershell
# Windows (PowerShell, from the repository root)
.\start.ps1

# Linux / macOS / WSL / Git Bash
./start.sh
```

The launcher:

1. checks that the Docker daemon is reachable;
2. creates `.env` from `.env.example` with a generated `LGC_SECRET_KEY` and
   `LGC_ADMIN_PASSWORD` if no `.env` exists yet (it never rewrites an existing
   one);
3. builds the backend and frontend images, and the CPU sandbox runtime if it is
   missing;
4. deploys to **Kubernetes if a cluster answers, otherwise Docker Compose**;
5. waits for health checks and prints the dashboard URL and admin credentials.

Typical result:

```
Dashboard: http://127.0.0.1:8080/login     # Docker Compose
Dashboard: http://localhost:30080/login    # Kubernetes
API docs:  http://127.0.0.1:8000/docs      # Docker Compose
```

### Launcher flags

| Flag | Meaning |
| --- | --- |
| `--target compose` / `-Target compose` | Force Docker Compose |
| `--target k8s` / `-Target k8s` | Force Kubernetes; fails with instructions if no cluster |
| `--runtime all` / `-Runtime all` | Also build CPU/GPU/CUDA sandbox images (multi-GB, slow) |
| `--skip-build` / `-SkipBuild` | Deploy images that already exist |
| `--recreate` / `-Recreate` | Force-recreate containers/pods |
| `--down` / `-Down` | Stop and remove the stack |
| `-h`, `--help` | Show usage |

Run only one control plane per database: stop any host-native backend before
starting the containerised stack (see [Troubleshooting](#troubleshooting)).

---

## Verified hardware

The development host differs from the original specification, and the defaults
are tuned for what is actually present:

| Component | This host |
| --- | --- |
| GPU | NVIDIA GeForce RTX 3050 Laptop GPU |
| VRAM | **4096 MiB (4 GB)** — not 6 GB |
| Driver | 610.91 (WDDM on Windows 11) |
| CPU | Intel Core i7-12650H |
| RAM | 16 GB |
| Runtime | Windows 11 + WSL2 Ubuntu 22.04, Docker 29.7.2 |

Because the device is small and WDDM already reserves memory for the desktop,
admission control defaults to **one GPU job at a time**, a **1 GB safety
margin**, and a **2.5 GB per-job ceiling**. CUDA/PyTorch workloads are capped
further through `torch.cuda.set_per_process_memory_fraction`, which is a
guardrail against accidental OOM — not a security boundary.

---

## What works

- JWT authentication, registration, bcrypt password hashing, API keys, RBAC.
- Admin bootstrap on first start, client suspension, credit adjustments, audit log.
- Live NVML telemetry over REST + WebSocket, with honest unavailable states.
- Conservative admission control evaluated at submission *and* at dispatch.
- Redis-backed queue with in-memory fallback; the database is the source of truth.
- Fail-closed Docker execution: no network, no capabilities, read-only root FS,
  CPU/RAM/PID/tmpfs limits, capped output, workspace-only mounts.
- Upload hardening: extension allow-list, ZIP traversal/symlink rejection,
  file-count and uncompressed-size budgets, entrypoint path validation.
- Usage accounting, per-second billing, balances, daily breakdown, job cancellation.
- React dashboard (client + admin) with live telemetry, job console, usage charts.
- Alembic migrations, SQLite by default, PostgreSQL overlay.
- 101 backend tests covering auth, permissions, uploads, admission, queue, retry
  policy, migrations and system APIs.

## Frontend design

The client and admin consoles use a dark studio visual language with layered,
3D-style surfaces rather than flat panels:

- **Login / register** — full-page stage with the product GPU render blended
  behind the hero copy and the auth card, a custom monochrome `Cloud-GPU` mark,
  and neutral signal colours instead of neon glows.
- **Dashboard** — elevated glass cards with inset wells, a perspective floor
  grid, a floating sidebar and top bar, and an image-backed GPU node hero on the
  Overview page.
- **GPU visual** — a real studio render of an NVIDIA GeForce RTX GPU, committed at
  `frontend/public/assets/gpu-rtx-5060.jpg` and shared by the auth screen and the
  dashboard hero.
- **Responsive** — the GPU stage fades and stacks under the form on small screens.

Development demo logins (seeded only when `LGC_ENVIRONMENT=development` and
`LGC_SEED_DEMO_ACCOUNTS=true`):

| Role | Email | Password |
| --- | --- | --- |
| Client | `client@lucas.internal` | `ClientPass123!` |
| Admin | `admin@lucas.internal` | `AdminPass123!` |

The quick-fill buttons on the sign-in screen use these accounts. The backend
restarts the demo rows on startup if their password no longer matches, so the
buttons keep working after an upgrade. Demo seeding is skipped in production and
in tests.

See [docs/INSTALL.md](docs/INSTALL.md) for setup, [docs/API.md](docs/API.md) for
the REST surface, and [docs/SECURITY.md](docs/SECURITY.md) before exposing this
to anyone else.

---

## Architecture

### System map

```mermaid
flowchart LR
    subgraph CLIENT["Client experience"]
        BROWSER["Client and admin browser<br/>React 18 · Vite"]
    end

    subgraph EDGE["Web edge"]
        NGINX["nginx<br/>SPA hosting · /api and /ws proxy"]
    end

    subgraph CONTROL["Control plane · single FastAPI / Uvicorn process"]
        direction TB
        MIDDLEWARE["Request middleware<br/>body cap · security headers · rate limits"]
        AUTH["Authentication and access control<br/>JWT / API keys · RBAC · ownership"]
        API["API routers and services"]
        UPLOAD["Upload guard<br/>allow-list · ZIP safety · size and file limits"]
        JOBS["Job service<br/>quotas · lifecycle · audit · billing"]
        TELEMETRY["GPU monitor<br/>NVML with nvidia-smi fallback"]
        WS["WebSocket manager<br/>telemetry · job events · streamed logs"]
        SCHEDULER["Scheduler<br/>sandbox probe · capacity checks · dispatch"]
        WORKER["Worker thread<br/>timeout · exit handling · retry policy"]

        MIDDLEWARE --> AUTH --> API
        API --> UPLOAD
        API --> JOBS
        API --> TELEMETRY
        TELEMETRY --> WS
        SCHEDULER --> WORKER
    end

    subgraph STATE["State and queue"]
        direction TB
        DB[("SQLite / PostgreSQL<br/>authoritative users, jobs and usage")]
        REDIS[("Redis queue index<br/>in-memory fallback")]
        STORAGE[("Host storage<br/>validated uploads · logs · results")]
    end

    subgraph EXECUTION["Execution plane"]
        direction TB
        RUNNER["Docker runner"]
        DOCKER["Host Docker daemon"]
        CONTAINER["Sibling job container<br/>no network · cap-drop ALL<br/>read-only root · resource limits"]
        GPU["NVIDIA GPU"]

        RUNNER --> DOCKER --> CONTAINER
        CONTAINER -->|"GPU workload"| GPU
    end

    BROWSER -->|"HTTPS"| NGINX
    NGINX -->|"serves SPA"| BROWSER
    NGINX -->|"/api"| MIDDLEWARE
    BROWSER <-->|"WebSocket"| NGINX
    NGINX <-->|"/ws proxy"| WS

    UPLOAD -->|"validated workspace"| STORAGE
    JOBS -->|"job, event and audit"| DB
    JOBS -->|"enqueue job ID"| REDIS
    SCHEDULER -->|"ordered candidates"| REDIS
    SCHEDULER -->|"authoritative state checks"| DB
    SCHEDULER -->|"fresh GPU snapshot"| TELEMETRY
    SCHEDULER -->|"probe and dispatch"| RUNNER
    WORKER -->|"start or cancel"| RUNNER
    WORKER -->|"terminal state, usage and credits"| DB
    WORKER -->|"logs and results"| STORAGE
    WORKER -->|"progress and terminal events"| WS
    STORAGE -->|"read-only /workspace"| CONTAINER
    CONTAINER -->|"/output"| STORAGE
    TELEMETRY -->|"NVML samples"| GPU

    classDef client fill:#eaf2ff,stroke:#3973c6,color:#17365d,stroke-width:1.5px
    classDef edge fill:#e7f7f5,stroke:#198f83,color:#124d47,stroke-width:1.5px
    classDef control fill:#f1edff,stroke:#7556c9,color:#30205f,stroke-width:1.5px
    classDef state fill:#eef8ec,stroke:#4b8a43,color:#244b20,stroke-width:1.5px
    classDef execution fill:#fff3e5,stroke:#c87820,color:#663b0d,stroke-width:1.5px

    class BROWSER client
    class NGINX edge
    class MIDDLEWARE,AUTH,API,UPLOAD,JOBS,TELEMETRY,WS,SCHEDULER,WORKER control
    class DB,REDIS,STORAGE state
    class RUNNER,DOCKER,CONTAINER,GPU execution
```

### Job submission and execution

```mermaid
flowchart TD
    START([Client submits a job])
    AUTH{"Authenticated and authorized?"}
    VALIDATE["Validate request and upload<br/>file allow-list · ZIP safety · entrypoint"]
    QUOTAS{"User and job limits pass?"}
    STORE["Extract validated project<br/>into isolated workspace"]
    CREATE["Database transaction<br/>job + queued event + audit row"]
    QUEUE["Enqueue job ID<br/>Redis or in-memory fallback"]
    TICK["Scheduler tick"]
    PROBE{"Sandbox probe ready?"}
    CANDIDATE["Select ordered candidate<br/>recheck state and user limits"]
    ADMIT{"Current capacity available?<br/>GPU VRAM and slots, or CPU slot"}
    RUN["Run isolated container<br/>stream logs · enforce timeout"]
    OUTCOME{"Execution outcome"}
    SUCCESS["Mark succeeded"]
    RETRYABLE{"Sandbox-start failure<br/>and retry limit remains?"}
    RETRY["Increment retry count<br/>return job to queue"]
    FAILURE["Mark failed, timed out<br/>or cancelled"]
    FINALIZE["Persist final state and event<br/>record usage and debit credits<br/>when execution occurred"]
    NOTIFY["Notify dashboard over WebSocket"]
    DONE([Client sees updated job])
    WAIT["Leave queued<br/>try again on a later tick"]

    START --> AUTH
    AUTH -->|yes| VALIDATE
    AUTH -->|no| REJECT([Reject request])
    VALIDATE --> QUOTAS
    QUOTAS -->|yes| STORE
    QUOTAS -->|no| REJECT
    STORE --> CREATE --> QUEUE --> TICK
    TICK --> PROBE
    PROBE -->|no| WAIT
    PROBE -->|yes| CANDIDATE --> ADMIT
    ADMIT -->|no| WAIT
    WAIT --> TICK
    ADMIT -->|yes| RUN --> OUTCOME
    OUTCOME -->|exit code 0| SUCCESS --> FINALIZE
    OUTCOME -->|runner or sandbox-start error| RETRYABLE
    RETRYABLE -->|yes| RETRY --> QUEUE
    RETRYABLE -->|no| FAILURE --> FINALIZE
    OUTCOME -->|timeout or cancellation| FAILURE
    FINALIZE --> NOTIFY --> DONE

    classDef start fill:#eaf2ff,stroke:#3973c6,color:#17365d,stroke-width:1.5px
    classDef decision fill:#fff7df,stroke:#c18a19,color:#5a4006,stroke-width:1.5px
    classDef process fill:#f1edff,stroke:#7556c9,color:#30205f,stroke-width:1.5px
    classDef success fill:#e8f6e8,stroke:#4b8a43,color:#244b20,stroke-width:1.5px
    classDef failure fill:#fff0ee,stroke:#c45345,color:#66251d,stroke-width:1.5px

    class START,DONE start
    class AUTH,QUOTAS,PROBE,ADMIT,OUTCOME,RETRYABLE decision
    class VALIDATE,STORE,CREATE,QUEUE,TICK,CANDIDATE,RUN,RETRY,FINALIZE,NOTIFY,WAIT process
    class SUCCESS success
    class FAILURE,REJECT failure
```

Redis stores queue ordering only; the database remains authoritative. Capacity or
sandbox-probe misses leave jobs queued for a later scheduler tick. Only
sandbox-start failures are retried; application failures are not. Cancelling a
queued job does not create a usage record.

Key invariants:

1. **The database owns lifecycle state.** Redis only holds ordering.
2. **Admission is pessimistic.** A job starts only if free VRAM minus the safety
   margin can hold the request right now.
3. **Isolation is mandatory.** If the Docker probe fails, the scheduler does not
   start containers. There is no "run locally anyway" fallback.
4. **Uploads are hostile.** Every archive member is validated before extraction.

More detail in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

---

## Deployment modes

### Docker Compose (default on this machine)

```bash
cp .env.example .env      # optional: the launcher does this for you
docker compose up -d --build
docker compose logs -f backend
```

| Service | Container | Published on |
| --- | --- | --- |
| `redis` | `lgc-redis` | internal only |
| `backend` | `lgc-backend` | `127.0.0.1:8000` |
| `frontend` | `lgc-frontend` | `127.0.0.1:8080` |

The backend mounts `/var/run/docker.sock` (to launch job containers) and
`./storage` (job data). The launcher exports `LGC_HOST_STORAGE_DIR` as the
absolute host path of `./storage`, because the Docker daemon resolves job
bind-mounts on the **host**, not inside the container. The backend also needs
`gpus: all` for NVML telemetry and VRAM admission; without it the dashboard
reports no GPU and GPU jobs stay queued.

Verify:

```bash
curl -s http://127.0.0.1:8000/api/health
```

### Kubernetes (Docker Desktop cluster)

Kubernetes on this host runs **inside Docker**: Docker Desktop provisions a
single-node cluster that shares the Docker image store and the node Docker
daemon. That is why locally built images work without a registry, and why job
execution through the Docker socket behaves the same as in Compose.

One-time prerequisite (no script can toggle this): **Docker Desktop → Settings →
Kubernetes → Enable Kubernetes → Apply & restart**.

Then:

```powershell
.\start.ps1 -Target k8s
```

or manually:

```powershell
kubectl apply -f infrastructure/k8s/namespace.yaml
kubectl apply -k infrastructure/k8s
kubectl -n cloud-gpu get pods,svc
```

What the manifests configure:

- **Storage** — `hostPath: /var/lib/cloud-gpu/storage` mounted at `/storage`, and
  `LGC_HOST_STORAGE_DIR` pointing at the same node path.
- **Docker socket** — `hostPath: /var/run/docker.sock`; an init container fixes
  socket and storage permissions for uid `10001`.
- **Database** — SQLite at `/storage/lucas.db`; Redis at `redis://redis:6379/0`.
- **Frontend** — nginx proxies `/api` and `/ws` to the `backend` Service, exposed
  as NodePort `30080`.
- **Secret** — `cloud-gpu-secrets` (created by the launcher with a random secret
  key and admin password, saved to `infrastructure/k8s/.admin-credentials`).

GPU telemetry: a plain pod does not inherit GPU devices from Docker Desktop, so
the dashboard can show *No GPU* while the job runner still has GPU access through
the node Docker socket. Install the NVIDIA device plugin or mount `/dev/dxg` and
`/usr/lib/wsl/lib` as described in
[infrastructure/k8s/README.md](infrastructure/k8s/README.md). CPU jobs run either
way.

A `kind`/`k3d` cluster is intentionally not used: those run their own daemon
without the host Docker socket, which this scheduler requires.

### Host-native development

Useful while editing code; **not** run together with the containerised stack
(see Troubleshooting).

```powershell
# 1. Dependencies
cd backend
python -m venv .venv; .\.venv\Scripts\Activate.ps1
pip install -r requirements.txt

# 2. Redis (or let the backend fall back to in-memory ordering)
docker run -d --name lgc-redis-dev -p 127.0.0.1:6379:6379 redis:7.4-alpine

# 3. Backend (development mode seeds the demo accounts)
$env:LGC_ENVIRONMENT="development"
$env:LGC_SEED_DEMO_ACCOUNTS="true"
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000

# 4. Frontend (second terminal)
cd frontend
npm install
npm run dev
```

Open <http://localhost:5174/login>. The Vite dev server is pinned to port **5174**
(`strictPort`), so it either starts there or exits with a clear error instead of
silently moving. It proxies `/api` and `/ws` to `http://127.0.0.1:8000`.

---

## Configuration

Copy `.env.example` to `.env` and edit every secret. All backend variables use
the `LGC_` prefix; the important ones:

| Variable | Purpose |
| --- | --- |
| `LGC_SECRET_KEY` | JWT signing key (64 random characters) |
| `LGC_ADMIN_EMAIL` / `LGC_ADMIN_PASSWORD` | Bootstrap administrator, created on first start |
| `LGC_DATABASE_URL` | `sqlite:///./storage/lucas.db` by default |
| `LGC_REDIS_URL` | Queue index; falls back to in-memory when unreachable |
| `LGC_HOST_STORAGE_DIR` | Host path of `./storage` for the containerised control plane |
| `LGC_ENVIRONMENT` | `development` enables demo seeding and quick-fill logins |
| `LGC_GPU_MEMORY_SAFETY_MARGIN_MB` / `LGC_GPU_MAX_JOB_MEMORY_MB` | Admission tuning |
| `LGC_EXECUTION_MODE` | `auto`, `docker`, or `disabled` (fail-closed) |
| `LGC_CORS_ORIGINS` | Comma-separated allowed browser origins |

Precedence: shell environment > `.env` > defaults. The launcher uses this to set
`LGC_HOST_STORAGE_DIR` and `DOCKER_GID` without editing your secrets.

For PostgreSQL run the overlay:

```bash
docker compose -f docker-compose.yml -f infrastructure/postgres/docker-compose.postgres.yml up -d
```

---

## Runtime images

Jobs run in one of three sandbox images:

| Image | Contents |
| --- | --- |
| `lgc-runtime-cpu:latest` | Python 3.11, standard library only |
| `lgc-runtime-gpu:latest` | CUDA runtime + PyTorch (multi-GB) |
| `lgc-runtime-cuda:latest` | CUDA devel + `nvcc` (multi-GB) |

Build them with the launcher (`-Runtime all`) or directly:

```powershell
.\infrastructure\scripts\build_runtime.ps1 -Target all
./infrastructure/scripts/build_runtime.sh all
./start.sh --runtime cpu
```

The backend reports which images exist in `/api/health` under
`details.sandbox.images`; a missing GPU image keeps GPU jobs queued rather than
failing silently.

---

## Verify the GPU end to end

```powershell
# PyTorch: prints the real device, runs a 2048x2048 matmul
python infrastructure\scripts\smoke_test.py --workload pytorch

# Raw CUDA: compiles vector_add.cu with nvcc and checks the result
python infrastructure\scripts\smoke_test.py --workload cuda
```

If the desktop is already using the GPU, admission will refuse the default 1 GB
request. Pass `--gpu-memory-mb 128` for the CUDA/plain-Python checks; PyTorch
needs several hundred MB for its CUDA context.

Or, after an admin session, re-probe the sandbox from the admin console
(*Probe sandbox*) and confirm `images.gpu` / `images.cuda` are true.

---

## Troubleshooting

The health endpoint reports the actual state of each subsystem:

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

| Symptom | Cause / fix |
| --- | --- |
| `ports are not available ... 127.0.0.1:8000` | A native backend or another process owns port 8000. `netstat -ano \| findstr :8000`, then `Stop-Process -Id <pid>`. The launcher now checks ports before starting Compose. |
| Backend restart loop with `(sqlite3.OperationalError) disk I/O error` at `PRAGMA journal_mode=WAL` | A host-native backend is still holding `storage/lucas.db`. SQLite WAL locking does not work across the Windows host and the Linux container on the same bind-mounted file. Stop the native server, then `docker compose restart backend` or re-run the launcher. Run only one control plane per database. |
| Backend healthy but `gpu: false` | The backend lacks GPU access, or NVML/NVIDIA tooling is broken. Check `docker run --rm --gpus all nvidia/cuda:12.4.1-base-ubuntu22.04 nvidia-smi`. On Kubernetes see the device-plugin note above. |
| `sandbox_ready: false` — "Docker is not available" | The backend cannot reach `/var/run/docker.sock`. Confirm the socket mount and `DOCKER_GID` (`stat -c '%g' /var/run/docker.sock`). |
| "Control plane is containerised: set `LGC_HOST_STORAGE_DIR`" | Compose/Kubernetes path is not the host path of `./storage`. The launcher sets it; for manual runs export it yourself. |
| GPU jobs stay queued with "not enough free VRAM" | Admission is conservative by design. Close GPU-using apps or request less memory (min 128 MB). See [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md). |
| Login says `Invalid email or password` for a demo account | Demo rows are only seeded outside production. Run with `LGC_ENVIRONMENT=development` and `LGC_SEED_DEMO_ACCOUNTS=true`. |
| `Cannot reach the Cloud-GPU API` on the Vite dev server | The backend must be reachable at `127.0.0.1:8000`; hard-refresh after starting it. |
| `429` on login / `402 Insufficient credits` | Rate limit or credit balance — both are intentional. An admin can adjust credits. |
| Vite exits with `EBUSY ... .tmp/.../Cookies` | Leftover headless-browser profiles under `frontend/.tmp` are locked. Close the browser or delete the stale profile. |

More in [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md).

---

## Tests

```bash
cd backend
pytest -q          # 101 tests
```

Tests use an in-memory/temporary SQLite database and skip the demo seeding.

---

## Layout

```
start.ps1 / start.sh   one-command build + deploy (Compose or Kubernetes)
docker-compose.yml     single-host stack: redis, backend, frontend
backend/
  app/                 FastAPI application (api, auth, gpu, scheduler, workers, services)
  migrations/          Alembic tree
  tests/               pytest suite (101 tests)
frontend/              React + TypeScript + Tailwind + Recharts dashboard
  public/assets/       GPU studio render used by the auth and overview stages
gpu-runtime/           Runtime Dockerfiles and verification programs
  cuda/                vector_add.cu
  docker/              Dockerfile.cpu / Dockerfile.gpu / Dockerfile.cuda
  pytorch/             verify_gpu.py
  python/              run_python.py (VRAM-fraction wrapper)
infrastructure/
  k8s/                 namespaced manifests + kustomization for the full stack
  nginx/               production reverse proxy config
  postgres/            PostgreSQL compose overlay
  scripts/             build + smoke-test helpers
docs/                  installation, API, security, architecture, troubleshooting
```

---

## Security

Mounting the Docker socket is a **root-equivalent grant**. The control plane must
never be exposed to the public internet without a real reverse proxy with TLS in
front of it. Read [docs/SECURITY.md](docs/SECURITY.md) first, keep the API bound
to loopback (the defaults do), and treat every uploaded project as hostile.

---

## Licence and scope

Built as a self-hosted learning/demo platform for one physical GPU. It is
single-node by design; the scheduler interface is deliberately small so a
Kubernetes backend can replace the Docker runner later. Use at your own risk,
and read the security notes first.
