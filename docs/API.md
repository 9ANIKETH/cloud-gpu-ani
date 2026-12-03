# API reference

Base URL: `http://127.0.0.1:8000/api` (or `/api` behind nginx).

Interactive schema: `/docs` (Swagger UI) and `/redoc`. This document explains
the parts a client actually has to reason about.

---

## Authentication

Two credential types are accepted:

| Header | Purpose |
| --- | --- |
| `Authorization: Bearer <jwt>` | Browser and interactive clients |
| `X-API-Key: lgc_...` | Machine-to-machine scripts |

JWTs are returned by `/auth/login` and `/auth/register` and expire after
`LGC_ACCESS_TOKEN_EXPIRE_MINUTES` (default 12 hours). API keys are created on the
dashboard's **API Keys** page (`/keys`) or via `POST /api/api-keys`; the
plaintext is shown **once**.

```bash
TOKEN=$(curl -s -X POST http://127.0.0.1:8000/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"pilot@example.com","password":"TestPassword123!"}' | jq -r .access_token)

curl -s http://127.0.0.1:8000/api/jobs -H "Authorization: Bearer $TOKEN"
```

Authentication failures return `401`. Authorization failures return `403`.
Suspended accounts cannot authenticate (`403` with a reason).

---

## Endpoints

### Auth — `/auth`

| Method | Path | Description |
| --- | --- | --- |
| POST | `/register` | Create a client account, returns a token |
| POST | `/login` | Exchange email/password for a token |
| GET | `/me` | Current account |
| PATCH | `/me` | Update display name |
| POST | `/change-password` | Requires the current password |
| POST | `/logout` | Acknowledgement only (JWTs are stateless) |

Registration is rate limited and the very first account is not special — the
administrator is created from the environment on first start.

### GPU — `/gpu`

| Method | Path | Description |
| --- | --- | --- |
| GET | `/status` | Live snapshot, admission decision, safety limits, processes |
| GET | `/metrics?limit=120` | Recent samples for charts |

Values originate from NVML (with an `nvidia-smi` fallback). When the driver is
unavailable, `gpu_present` is false and `admission.allowed` is false; the API
never fabricates numbers.

### Jobs — `/jobs`

| Method | Path | Description |
| --- | --- | --- |
| POST | `/` | Submit a job (multipart) |
| GET | `/` | List jobs (`status`, `search`, `page`, `page_size`) |
| GET | `/{id}` | Detail with events, log tail and result listing |
| POST | `/{id}/cancel` | Cancel queued or running work |
| GET | `/{id}/logs` | Full stdout/stderr |
| GET | `/{id}/results` | List result files |
| GET | `/{id}/results/{path}` | Download one result file |

Submission is `multipart/form-data`:

| Field | Required | Notes |
| --- | --- | --- |
| `name` | yes | 1–120 characters |
| `workload_type` | yes | `python`, `pytorch`, `cuda`, `python_cpu` |
| `file` **or** `project` | yes | single source file, or a `.zip` |
| `entrypoint` | for zips | path inside the upload, defaults to `main.py` |
| `cpu_cores` | no | 0.25–4, default 1 |
| `memory_mb` | no | 256–8192, default 1024 |
| `timeout_seconds` | no | capped by `LGC_MAX_JOB_TIMEOUT_LIMIT_SECONDS` |
| `gpu_memory_mb` | no | GPU targets only; clamped to the configured maximum |
| `priority` | no | 1–10, default 5 |

Workload → target mapping is fixed: `python_cpu` runs on CPU, everything else
runs on the GPU. CUDA entrypoints must end in `.cu`; the runner compiles with
`nvcc` inside the CUDA image.

Responses:

- `202` queued, with `job` and (for GPU) the admission decision.
- `402` the account has no credits left.
- `422` validation/upload failure (message explains which rule).
- `429` per-user active/queued limit reached.
- `409` cancelling something already finished.

Example:

```bash
curl -s -X POST http://127.0.0.1:8000/api/jobs \
  -H "Authorization: Bearer $TOKEN" \
  -F name="matmul check" \
  -F workload_type=pytorch \
  -F gpu_memory_mb=1024 \
  -F timeout_seconds=120 \
  -F file=@verify_gpu.py
```

### Usage — `/usage`

| Method | Path | Description |
| --- | --- | --- |
| GET | `/` | Balance, totals, pricing, 14-day daily series, recent charges |
| GET | `/history?days=30` | Daily series for an arbitrary window |

`pricing` is a mixed map: `currency` plus per-second rates. Credits are metered
per second of wall-clock execution and recorded once per job when it reaches a
terminal state.

### API keys — `/api-keys`

| Method | Path | Description |
| --- | --- | --- |
| GET | `/` | List keys (never the secret) |
| POST | `/` | Create a key; `plaintext` is returned once |
| DELETE | `/{id}` | Revoke |

### Administration — `/admin` (admin role only)

| Method | Path | Description |
| --- | --- | --- |
| GET | `/overview` | Platform totals, GPU summary, recent activity |
| GET | `/users?search=` | All accounts with job counts and usage |
| PATCH | `/users/{id}` | Role, active flag, suspension reason, credit delta |
| GET | `/jobs` | Every job, all clients |
| POST | `/jobs/{id}/stop` | Force-stop a running container |
| GET | `/settings` | Effective runtime limits and pricing |
| PUT | `/settings` | Partial update, validated then audited |
| POST | `/sandbox/probe` | Re-run Docker/GPU/image readiness |
| GET | `/logs?lines=300` | Tail the server log |
| GET | `/audit?limit=100` | Audit trail |
| GET | `/scheduler` | Scheduler/queue diagnostics |

Administrators cannot suspend or demote themselves, and the platform refuses to
remove the last active administrator.

Audit entries carry `actor_id` plus a resolved `actor_email` (null for actions
taken by the scheduler or system), the action name, resource, IP address and a
free-form `detail` JSON string. The trail is append-only through the API — there
is no update or delete endpoint.

Settings validation examples: `gpu_max_job_memory_mb` must be ≥
`gpu_default_job_memory_mb`; `max_job_duration_seconds` must be ≤
`max_job_timeout_limit_seconds`. Invalid requests return `422` and change
nothing.

### System

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| GET | `/api/health` | none | Database, GPU, queue and sandbox status |
| GET | `/api/config` | user | Client-safe limits, workloads and capabilities |

### WebSocket

`GET /ws/monitoring?token=<jwt>` — upgrades to a WebSocket.

- Server pushes `{"type":"metrics", ...}` snapshots on every GPU poll.
- Server pushes `{"type":"job", ...}` events when jobs change state.
- Client may send `ping`; the server replies `pong`.
- Invalid/missing token closes with code `4401`.

---

## Error envelope

All errors use FastAPI's shape:

```json
{ "detail": "human readable explanation" }
```

Validation errors return `detail` as a list of `{loc, msg, type}` objects. The
dashboard flattens those into a single message.

## Rate limits

Two buckets, per client IP:

- general API: `LGC_RATE_LIMIT_PER_MINUTE` (default 120)
- auth endpoints: `LGC_AUTH_RATE_LIMIT_PER_MINUTE` (default 10)

Exceeding a bucket returns `429` with `Retry-After`. Responses also carry
`X-RateLimit-Limit` and `X-RateLimit-Remaining`.

## CORS

Only origins listed in `LGC_CORS_ORIGINS` are allowed. In production the
dashboard is same-origin through nginx, so CORS can be narrowed to nothing.
