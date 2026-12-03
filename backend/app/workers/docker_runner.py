"""Docker-based isolated execution.

Security posture (see docs/SECURITY.md):
  * dedicated non-root user
  * read-only root filesystem + read-only workspace mount
  * all Linux capabilities dropped, no-new-privileges
  * no network namespace access (``--network none``)
  * pids, CPU, memory and wall-clock limits
  * no Docker socket, no host paths other than the job workspace/results
  * only pre-approved files can be mounted; entrypoints are validated before
    they ever reach this module

A container is still code execution. Only enable the API on a network you
control, and review docs/SECURITY.md before exposing it publicly.
"""

from __future__ import annotations

import logging
import os
import re
import shutil
import subprocess
import threading
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from app.core.config import Settings
from app.models import ExecutionTarget, Job, WorkloadType
from app.workers.base import ExecutionResult, RunnerError

logger = logging.getLogger(__name__)

SAFE_CONTAINER_RE = re.compile(r"^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,62}$")


@dataclass(slots=True)
class SandboxStatus:
    ready: bool
    reason: str
    docker_available: bool = False
    docker_version: str | None = None
    gpu_runtime_ready: bool = False
    image_status: dict[str, bool] | None = None
    checked_at: float = 0.0

    def to_dict(self) -> dict[str, Any]:
        return {
            "ready": self.ready,
            "reason": self.reason,
            "docker_available": self.docker_available,
            "docker_version": self.docker_version,
            "gpu_runtime_ready": self.gpu_runtime_ready,
            "images": self.image_status or {},
            "checked_at": self.checked_at,
        }


class DockerRunner:
    name = "docker"

    def __init__(self, settings: Settings, status: SandboxStatus | None = None) -> None:
        self.settings = settings
        self.status = status or SandboxStatus(ready=False, reason="Not probed")
        self._active: dict[str, str] = {}
        self._lock = threading.Lock()

    # ------------------------------------------------------------- probing
    def _docker(self, args: list[str], timeout: float = 15.0) -> subprocess.CompletedProcess:
        return subprocess.run(
            ["docker", *args],
            capture_output=True,
            text=True,
            timeout=timeout,
            check=False,
            encoding="utf-8",
            errors="replace",
        )

    def image_for(self, job: Job) -> str:
        if job.execution_target == ExecutionTarget.cpu:
            return self.settings.runtime_image_cpu
        if job.workload_type == WorkloadType.cuda:
            return self.settings.runtime_image_cuda
        return self.settings.runtime_image_gpu

    def probe_gpu_support(self, timeout: float = 90.0) -> bool:
        """Run nvidia-smi in a throwaway container. No client code is involved."""
        if not self._which("docker"):
            return False
        image = self.settings.docker_probe_image
        try:
            inspect = self._docker(["image", "inspect", image], timeout=10)
            if inspect.returncode != 0:
                # Pulling is explicit: don't silently consume gigabytes.
                return False
            result = self._docker(
                [
                    "run", "--rm", "--gpus", "all", "--network", "none",
                    "--cap-drop", "ALL", "--security-opt", "no-new-privileges:true",
                    "--entrypoint", "nvidia-smi", image,
                ],
                timeout=timeout,
            )
            return result.returncode == 0
        except (subprocess.SubprocessError, OSError):
            return False

    def probe(self, *, check_gpu: bool = True) -> SandboxStatus:
        status = SandboxStatus(ready=False, reason="", checked_at=time.time())
        if self.settings.execution_mode == "disabled":
            status.reason = "Execution disabled by LGC_EXECUTION_MODE=disabled"
            self.status = status
            return status

        if not self._which("docker"):
            status.reason = "Docker CLI not found. Install Docker Desktop or Docker Engine."
            self.status = status
            return status

        # Job containers receive bind-mount sources that the *host* daemon must
        # resolve. Inside a container those paths do not exist on the host, so
        # refuse to run rather than hand every job an empty workspace.
        if self._in_container() and not self.settings.host_storage_dir.strip():
            status.reason = (
                "Control plane is containerised: set LGC_HOST_STORAGE_DIR to the host "
                "path of the storage directory so job containers can mount their workspace"
            )
            self.status = status
            return status

        try:
            info = self._docker(["info", "--format", "{{.ServerVersion}}"], timeout=15)
        except (subprocess.SubprocessError, OSError) as exc:
            status.reason = f"Docker daemon unreachable: {exc}"
            self.status = status
            return status
        if info.returncode != 0:
            status.reason = "Docker daemon unavailable (is Docker Desktop running?)"
            self.status = status
            return status

        status.docker_available = True
        status.docker_version = info.stdout.strip()
        images = {
            "gpu": self._image_exists(self.settings.runtime_image_gpu),
            "cuda": self._image_exists(self.settings.runtime_image_cuda),
            "cpu": self._image_exists(self.settings.runtime_image_cpu),
        }
        status.image_status = images

        if not any(images.values()):
            status.reason = (
                "No runtime image found. Build them with "
                "infrastructure/scripts/build_runtime.sh"
            )
            self.status = status
            return status

        if check_gpu:
            status.gpu_runtime_ready = self.probe_gpu_support()
        else:
            status.gpu_runtime_ready = True

        if not status.gpu_runtime_ready and images.get("cpu"):
            status.ready = True
            status.reason = (
                "Docker ready for CPU jobs; NVIDIA Container Toolkit GPU probe failed "
                "(GPU jobs stay queued)"
            )
        elif not status.gpu_runtime_ready:
            status.reason = "NVIDIA GPU is not usable inside Docker containers"
        elif not images.get("gpu"):
            status.ready = bool(images.get("cpu"))
            status.reason = "GPU runtime image missing; GPU jobs stay queued"
        else:
            status.ready = True
            status.reason = "Isolated Docker execution ready"

        self.status = status
        logger.info("Sandbox probe: %s", status.reason)
        return status

    @staticmethod
    def _in_container() -> bool:
        """True when the control plane runs inside a container runtime."""
        return Path("/.dockerenv").exists() or Path("/run/.containerenv").exists()

    def _mount_source(self, path: Path) -> str:
        """Return the bind-mount source the Docker daemon should use.

        Host-native, the resolved path is correct. Under Docker-outside-of-Docker
        the control plane's filesystem is not the host's, so `host_storage_dir`
        maps everything under the storage root into the daemon's namespace.
        """
        resolved = path.resolve()
        host_root = self.settings.host_storage_dir.strip()
        if not host_root:
            return str(resolved)
        local_root = self.settings.resolve_path(self.settings.storage_dir)
        try:
            relative = resolved.relative_to(local_root)
        except ValueError:  # pragma: no cover - guarded by the probe
            raise RunnerError(
                f"refusing to mount {resolved}: outside the storage directory"
            ) from None
        return str(Path(host_root) / relative)

    def _which(self, binary: str) -> str | None:
        return shutil.which(binary)

    def cleanup_orphans(self) -> int:
        """Remove sandbox containers left behind by a previous crash/restart."""
        try:
            result = self._docker(
                ["ps", "-aq", "--filter", "label=lgc.job_id"], timeout=20
            )
        except (subprocess.SubprocessError, OSError):
            return 0
        if result.returncode != 0:
            return 0
        ids = [line.strip() for line in result.stdout.splitlines() if line.strip()]
        if not ids:
            return 0
        try:
            self._docker(["rm", "-f", *ids], timeout=60)
        except (subprocess.SubprocessError, OSError):
            return 0
        return len(ids)

    def _image_exists(self, image: str) -> bool:
        try:
            return self._docker(["image", "inspect", image], timeout=10).returncode == 0
        except (subprocess.SubprocessError, OSError):
            return False

    def job_ready(self, job: Job) -> tuple[bool, str]:
        if not self.status.ready:
            return False, self.status.reason
        if job.execution_target == ExecutionTarget.gpu:
            if not self.status.gpu_runtime_ready:
                return False, "GPU containers are not verified on this host"
            if not (self.status.image_status or {}).get("gpu"):
                return False, "GPU runtime image is missing"
            if job.workload_type == WorkloadType.cuda and not (
                self.status.image_status or {}
            ).get("cuda"):
                return False, "CUDA compile runtime image is missing"
        return True, ""

    # ------------------------------------------------------------- execution
    def _container_name(self, job_id: str) -> str:
        name = f"lgc-job-{job_id[:12]}"
        if not SAFE_CONTAINER_RE.match(name):
            raise RunnerError("Invalid container name derived from job id")
        return name

    def _command_for(self, job: Job) -> list[str]:
        entry = job.entrypoint
        if job.workload_type == WorkloadType.cuda:
            return ["/opt/lgc/run_cuda.sh", f"/workspace/{entry}"]
        if job.workload_type in {WorkloadType.python, WorkloadType.pytorch}:
            return ["/opt/lgc/run_python.py", f"/workspace/{entry}"]
        return ["python3", f"/workspace/{entry}"]

    def build_command(self, job: Job, workspace: Path, results: Path, name: str) -> list[str]:
        image = self.image_for(job)
        user = "1000:1000"
        memory = f"{job.memory_mb}m"
        cmd: list[str] = [
            "docker", "run", "--rm",
            "--name", name,
            "--hostname", "lgc-sandbox",
            "--user", user,
            "--workdir", "/workspace",
            "--network", self.settings.sandbox_network,
            "--read-only",
            "--cap-drop", "ALL",
            "--security-opt", "no-new-privileges:true",
            "--pids-limit", "128",
            "--cpus", str(job.cpu_cores),
            "--memory", memory,
            "--memory-swap", memory,
            # /tmp must remain executable: CUDA workloads compile a binary into
            # it and then run that binary. `noexec` here broke every `cuda` job
            # with exit 126. nosuid/nodev still constrain the mount, and the
            # workload already runs arbitrary code by design.
            "--tmpfs", f"/tmp:rw,exec,nosuid,nodev,size={self.settings.container_tmp_mb}m",
            "--env", "HOME=/tmp",
            "--env", "PYTHONUNBUFFERED=1",
            "--env", "PYTHONDONTWRITEBYTECODE=1",
            "--env", "PYTHONNOUSERSITE=1",
            "--env", f"LGC_GPU_MEMORY_MB={job.gpu_memory_mb}",
            "--env", f"LGC_JOB_ID={job.id}",
            "--label", f"lgc.job_id={job.id}",
            "--label", f"lgc.user_id={job.user_id}",
            "--mount", f"type=bind,source={self._mount_source(workspace)},target=/workspace,readonly",
            "--mount", f"type=bind,source={self._mount_source(results)},target=/output",
        ]
        if job.execution_target == ExecutionTarget.gpu:
            cmd.extend(["--gpus", "all"])
        cmd.extend([image, *self._command_for(job)])
        return cmd

    def run(self, context: Any) -> ExecutionResult:
        """Execute one job synchronously. ``context`` is app.workers.context.JobContext."""
        job: Job = context.job
        ready, reason = self.job_ready(job)
        if not ready:
            raise RunnerError(reason)

        workspace = Path(context.workspace)
        results = Path(context.results_dir)
        log_path = Path(context.log_path)
        results.mkdir(parents=True, exist_ok=True)
        # The sandbox runs as uid 1000 while the control plane may run as another
        # uid (the containerised deployment uses 10001). Widen only this job's
        # own results directory so the job can write its outputs there.
        try:
            os.chmod(results, 0o777)
        except OSError:  # pragma: no cover - permission-model dependent
            pass
        log_path.parent.mkdir(parents=True, exist_ok=True)

        name = self._container_name(job.id)
        cmd = self.build_command(job, workspace, results, name)
        timeout = max(1, job.timeout_seconds)
        started = time.monotonic()

        with self._lock:
            self._active[job.id] = name

        # Remove a stale container with the same deterministic name.
        self._docker(["rm", "-f", name], timeout=15)
        logger.info("Starting container %s for job %s", name, job.id)

        timed_out = False
        cancelled = False
        exit_code: int | None = None
        try:
            with log_path.open("w", encoding="utf-8", errors="replace") as log_file:
                proc = subprocess.Popen(
                    cmd,
                    stdout=subprocess.PIPE,
                    stderr=subprocess.STDOUT,
                    text=True,
                    encoding="utf-8",
                    errors="replace",
                    bufsize=1,
                )
                assert proc.stdout is not None

                def pump() -> None:
                    try:
                        for line in iter(proc.stdout.readline, ""):
                            log_file.write(line)
                            log_file.flush()
                    except (ValueError, OSError):
                        pass

                reader = threading.Thread(target=pump, name=f"log-{job.id[:8]}", daemon=True)
                reader.start()
                try:
                    exit_code = proc.wait(timeout=timeout)
                except subprocess.TimeoutExpired:
                    timed_out = True
                    log_file.write(f"\n[lgc] Timeout after {timeout}s; terminating container.\n")
                    self.kill(job.id)
                    try:
                        exit_code = proc.wait(timeout=15)
                    except subprocess.TimeoutExpired:
                        proc.kill()
                        exit_code = None
                finally:
                    reader.join(timeout=5)
                    try:
                        proc.stdout.close()
                    except Exception:  # noqa: BLE001
                        pass

                if job.cancel_requested:
                    cancelled = True
                duration = time.monotonic() - started
                log_file.write(
                    f"\n[lgc] Finished in {duration:.2f}s with exit code {exit_code}"
                    f"{' (cancelled)' if cancelled else ''}{' (timeout)' if timed_out else ''}\n"
                )
        except FileNotFoundError as exc:
            raise RunnerError("Docker CLI disappeared during execution") from exc
        except OSError as exc:
            raise RunnerError(f"Failed to start container: {exc}") from exc
        finally:
            with self._lock:
                self._active.pop(job.id, None)
            self._docker(["rm", "-f", name], timeout=15)

        stdout = _read_tail(log_path, self.settings.sandbox_max_output_mb * 1024 * 1024)
        return ExecutionResult(
            exit_code=exit_code,
            timed_out=timed_out,
            cancelled=cancelled,
            duration_seconds=round(time.monotonic() - started, 3),
            stdout=stdout,
            log_path=str(log_path),
            metadata={"container": name, "backend": "docker"},
        )

    def kill(self, job_id: str) -> bool:
        with self._lock:
            name = self._active.get(job_id) or self._container_name(job_id)
        try:
            result = self._docker(["kill", name], timeout=15)
            return result.returncode == 0
        except (subprocess.SubprocessError, OSError):
            return False


def _read_tail(path: Path, max_bytes: int) -> str:
    if not path.exists():
        return ""
    size = path.stat().st_size
    with path.open("rb") as handle:
        if size > max_bytes:
            handle.seek(size - max_bytes)
        data = handle.read()
    text = data.decode("utf-8", errors="replace")
    if size > max_bytes:
        text = "[lgc] Log truncated to the last portion.\n" + text
    return text
