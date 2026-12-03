# Security model

Lucas GPU Cloud runs **untrusted code uploaded by clients**. The security
posture is fail-closed: if isolation cannot be verified, nothing runs.

Read this before exposing the platform to another person.

---

## Trust boundaries

| Component | Trust |
| --- | --- |
| Client uploads | Hostile |
| Client credentials | Untrusted input |
| Job containers | Hostile |
| Control plane process | Trusted |
| Docker daemon | Trusted (root-equivalent) |
| Host kernel / driver | Trusted |

The control plane is the only trusted component, and it holds the Docker socket.
Compromise of the control plane is compromise of the host. That is inherent to
running containers on the same machine and is why the API is bound to loopback.

---

## What protects the host

### Execution isolation (mandatory)

`app/workers/docker_runner.py` launches every job with:

| Control | Flag |
| --- | --- |
| No network namespace access | `--network none` |
| Non-root user | `--user 1000:1000` |
| No Linux capabilities | `--cap-drop ALL` |
| No privilege escalation | `--security-opt no-new-privileges` |
| Read-only root filesystem | `--read-only` |
| Writable temp only | `--tmpfs /tmp:rw,exec,nosuid,nodev,size=…` |
| CPU limit | `--cpus <requested>` |
| Memory limit (no swap) | `--memory <m> --memory-swap <m>` |
| Process limit | `--pids-limit 128` |
| No host mounts except the job | workspace (read-only) + output |
| Fixed hostname | `--hostname lgc-sandbox` |
| GPU only when requested | `--gpus all` for GPU targets |

There is **no local-subprocess execution path**. If the Docker probe fails, the
scheduler refuses to launch and jobs stay queued. Setting
`LGC_EXECUTION_MODE=disabled` is the supported way to run the control plane
without executing anything.

Mount sources are always the job's own workspace (read-only) and results
directory, both under the storage root. When the control plane is containerised
they are remapped through `LGC_HOST_STORAGE_DIR`, and a path that escapes the
storage root is refused rather than mounted.

The Docker CLI is invoked with argument lists (never a shell), container names
are derived from validated UUIDs, and stale containers are removed by exact
name before each run.

### Upload handling

`app/security/files.py` treats every upload as hostile:

- Extension allow-list (`.py .cu .cuh .cpp .h .txt .json .csv .pt .bin`, …).
- Single files and `.zip` projects; archives must actually be ZIPs.
- Path traversal rejected after normalisation (`../`, absolute paths, drive
  letters, backslash tricks).
- Symlink entries rejected outright.
- File-count and uncompressed-size budgets enforced **before** writing.
- Zip-bomb style ratio checks.
- Entrypoints must resolve inside the workspace and match the workload
  (`.cu` for CUDA).
- Result downloads are re-validated against the job's result directory.

### Input and identity

- Passwords hashed with bcrypt; JWTs signed with `LGC_SECRET_KEY`.
- API keys stored as SHA-256 hashes; the plaintext is shown once.
- Every query is scoped to the authenticated user unless the caller is an admin.
- Admin endpoints depend on the `admin` role, not a client-supplied flag.
- Administrators cannot suspend/demote themselves; the last active admin is
  protected.
- Suspended accounts cannot log in or submit work.
- Rate limits: per-IP buckets for general and auth endpoints.
- Audit log records auth, job lifecycle, admin changes and key operations.

### Output and resource abuse

- Job output is streamed to a per-job log with a size cap
  (`LGC_SANDBOX_MAX_OUTPUT_MB`); excess output is truncated, not buffered.
- Wall-clock timeouts are enforced twice: scheduler-side and by killing the
  container.
- Per-user active and queued limits bound queue growth.
- Upload body size is rejected at the middleware layer before parsing.

---

## What this does *not* protect against

Be honest about the limits:

1. **Kernel and driver exploits.** A container is not a VM. A privileged kernel
   bug or NVIDIA driver flaw can escape. Use a dedicated machine for hostile
   tenants.
2. **GPU side channels and VRAM oversubscription.** Consumer GPUs cannot be
   partitioned. `torch.cuda.set_per_process_memory_fraction` is a guardrail
   against accidental OOM, **not** a memory isolation boundary. Two GPU jobs
   never run concurrently by default, but a job can still observe device-wide
   utilisation and timing.
3. **Shared CPU caches.** Co-tenancy side channels (Spectre-class) are not
   addressed.
4. **Denial of service.** A job can burn its full CPU/GPU/time budget. Quotas
   and timeouts limit the blast radius, not the impact.
5. **Docker socket exposure.** See below.
6. **Secrets in job logs.** Clients can print anything they like; logs are not
   scrubbed.

---

## Docker socket warning

In the Compose layout the backend mounts `/var/run/docker.sock`. Anything that
can execute code in the backend container — a dependency compromise, an SSRF
chain, a bug in an admin endpoint — can start a privileged container and own the
host.

Mitigations, in order of preference:

1. Run the backend natively on the host and keep the socket local.
2. Keep the API bound to `127.0.0.1` and put TLS + auth in front.
3. Do not run the backend as root (the image uses uid 10001 and only adds the
   socket's group).
4. Monitor `docker events` and the audit table for unexpected container starts.
5. If you need stronger separation, replace the Docker runner with a rootless
   or VM-based backend (the scheduler is written behind a small interface).

---

## Production checklist

- [ ] `LGC_SECRET_KEY` is random and not the example value.
- [ ] Bootstrap admin password changed; the bootstrap account is not shared.
- [ ] `LGC_ENVIRONMENT=production`, `LGC_DEBUG=false`.
- [ ] `LGC_CORS_ORIGINS` is exactly the dashboard origin (or empty behind nginx).
- [ ] API bound to loopback; TLS terminated by nginx or a reverse proxy.
- [ ] PostgreSQL instead of SQLite for multi-user use.
- [ ] Redis bound to loopback / private network, not the internet.
- [ ] `docker run --rm --gpus all nvidia/cuda:12.4.1-base-ubuntu22.04 nvidia-smi` works.
- [ ] Admin console shows `sandbox_ready = true` with the expected images.
- [ ] Rate limits and per-user quotas reviewed.
- [ ] Backups configured for the database and `storage/`.
- [ ] Audit log retention decided.
- [ ] You have read the "does not protect against" section and accept it.

---

## Reporting

This is a personal project with no security team. If you find a flaw, open an
issue privately or fix it; do not assume a response SLA.
