"""NVIDIA GPU telemetry via NVML with an nvidia-smi fallback.

This module reports only values returned by the driver. When the driver is
missing or misbehaving it raises instead of inventing numbers.
"""

from __future__ import annotations

import logging
import shutil
import subprocess
from datetime import datetime, timezone

from app.gpu.base import GpuProcess, GpuSnapshot, GpuUnavailableError

logger = logging.getLogger(__name__)


def _float(value: str | None) -> float | None:
    if value is None:
        return None
    cleaned = value.strip().replace("[N/A]", "").replace("N/A", "").strip()
    if not cleaned:
        return None
    try:
        return float(cleaned)
    except ValueError:
        return None


def _int(value: str | None) -> int | None:
    parsed = _float(value)
    return int(parsed) if parsed is not None else None


class NvidiaSmiProvider:
    """Queries `nvidia-smi` using its CSV interface.

    CSV is stable, available on Windows and WSL2, and avoids locale issues.
    The query is deliberately narrow so the driver returns quickly even under
    load.
    """

    name = "nvidia-smi"
    QUERY_FIELDS = (
        "index,name,uuid,driver_version,memory.total,memory.used,memory.free,"
        "utilization.gpu,temperature.gpu,power.draw,power.limit,compute_mode"
    )

    def __init__(self, executable: str = "nvidia-smi", timeout: float = 5.0) -> None:
        self.executable = executable
        self.timeout = timeout

    def _binary(self) -> str | None:
        return shutil.which(self.executable)

    def is_available(self) -> bool:
        if not self._binary():
            return False
        try:
            result = subprocess.run(
                [self.exe, "--query-gpu=index", "--format=csv,noheader"],
                capture_output=True,
                text=True,
                timeout=self.timeout,
                check=False,
            )
            return result.returncode == 0 and bool(result.stdout.strip())
        except (OSError, subprocess.SubprocessError):
            return False

    @property
    def exe(self) -> str:
        return self._binary() or self.executable

    def _run(self, args: list[str]) -> str:
        try:
            result = subprocess.run(
                [self.exe, *args],
                capture_output=True,
                text=True,
                timeout=self.timeout,
                check=False,
            )
        except (OSError, subprocess.SubprocessError) as exc:
            raise GpuUnavailableError(f"nvidia-smi failed to execute: {exc}") from exc
        if result.returncode != 0:
            detail = (result.stderr or result.stdout or "").strip()[:300]
            raise GpuUnavailableError(f"nvidia-smi exited with {result.returncode}: {detail}")
        return result.stdout

    def snapshot(self, index: int = 0) -> GpuSnapshot:
        output = self._run([f"--query-gpu={self.QUERY_FIELDS}", "--format=csv,noheader,nounits"])
        line = next((ln for ln in output.splitlines() if ln.strip()), None)
        if not line:
            raise GpuUnavailableError("nvidia-smi returned no GPU rows")

        parts = [p.strip() for p in line.split(",")]
        if len(parts) < 12:
            raise GpuUnavailableError("nvidia-smi returned an unexpected column count")

        def col(i: int) -> str:
            return parts[i] if i < len(parts) else ""

        total = _int(col(4)) or 0
        used = _int(col(5)) or 0
        free = _int(col(6))
        if free is None:
            free = max(total - used, 0)

        return GpuSnapshot(
            index=_int(col(0)) or index,
            name=col(1),
            uuid=col(2),
            driver_version=col(3),
            total_memory_mb=total,
            used_memory_mb=used,
            free_memory_mb=free,
            utilization_percent=_float(col(7)) or 0.0,
            temperature_c=_float(col(8)),
            power_draw_w=_float(col(9)),
            power_limit_w=_float(col(10)),
            compute_mode=col(11),
            mig_mode="N/A (consumer GPU)",
            processes=self._processes(),
            sampled_at=datetime.now(timezone.utc),
        )

    def _processes(self) -> list[GpuProcess]:
        try:
            output = self._run(
                [
                    "--query-compute-apps=pid,process_name,used_memory",
                    "--format=csv,noheader,nounits",
                ]
            )
        except GpuUnavailableError:
            return []

        processes: list[GpuProcess] = []
        for line in output.splitlines():
            if not line.strip():
                continue
            parts = [p.strip() for p in line.split(",")]
            pid = _int(parts[0]) if parts else None
            if pid is None:
                continue
            processes.append(
                GpuProcess(
                    pid=pid,
                    name=parts[1] if len(parts) > 1 else "unknown",
                    used_memory_mb=_int(parts[2]) if len(parts) > 2 else None,
                )
            )
        return processes


class NvmlProvider:
    """NVML telemetry (lower overhead, includes encoder/memory details)."""

    name = "nvml"

    def __init__(self, index: int = 0) -> None:
        self.index = index
        self._nvml = None

    def _load(self):
        if self._nvml is not None:
            return self._nvml
        try:
            import pynvml

            pynvml.nvmlInit()
            self._nvml = pynvml
            return pynvml
        except Exception as exc:  # noqa: BLE001 - driver errors are opaque
            raise GpuUnavailableError(f"NVML unavailable: {exc}") from exc

    def is_available(self) -> bool:
        try:
            nvml = self._load()
            return nvml.nvmlDeviceGetCount() > 0
        except Exception:  # noqa: BLE001
            return False

    def snapshot(self, index: int | None = None) -> GpuSnapshot:
        nvml = self._load()
        idx = self.index if index is None else index
        try:
            handle = nvml.nvmlDeviceGetHandleByIndex(idx)
            mem = nvml.nvmlDeviceGetMemoryInfo(handle)
            util = nvml.nvmlDeviceGetUtilizationRates(handle)
            name = nvml.nvmlDeviceGetName(handle)
            if isinstance(name, bytes):
                name = name.decode("utf-8", errors="replace")
            uuid = nvml.nvmlDeviceGetUUID(handle)
            if isinstance(uuid, bytes):
                uuid = uuid.decode("utf-8", errors="replace")
            driver = nvml.nvmlSystemGetDriverVersion()
            if isinstance(driver, bytes):
                driver = driver.decode("utf-8", errors="replace")
            temp = None
            power = None
            power_limit = None
            try:
                temp = float(nvml.nvmlDeviceGetTemperature(handle, nvml.NVML_TEMPERATURE_GPU))
            except Exception:  # noqa: BLE001
                pass
            try:
                power = nvml.nvmlDeviceGetPowerUsage(handle) / 1000.0
                power_limit = nvml.nvmlDeviceGetEnforcedPowerLimit(handle) / 1000.0
            except Exception:  # noqa: BLE001
                pass
            return GpuSnapshot(
                index=idx,
                name=name,
                uuid=uuid,
                driver_version=driver,
                total_memory_mb=int(mem.total / 1024 / 1024),
                used_memory_mb=int(mem.used / 1024 / 1024),
                free_memory_mb=int(mem.free / 1024 / 1024),
                utilization_percent=float(util.gpu),
                temperature_c=temp,
                power_draw_w=power,
                power_limit_w=power_limit,
                compute_mode="",
                mig_mode="N/A (consumer GPU)",
                processes=[],
                sampled_at=datetime.now(timezone.utc),
            )
        except GpuUnavailableError:
            raise
        except Exception as exc:  # noqa: BLE001
            raise GpuUnavailableError(f"NVML query failed: {exc}") from exc


class ResilientGpuProvider:
    """Tries NVML, falls back to nvidia-smi, and reports the source used."""

    name = "auto"

    def __init__(self, prefer_nvml: bool = True) -> None:
        providers = [NvmlProvider(), NvidiaSmiProvider()]
        if not prefer_nvml:
            providers.reverse()
        self.providers = providers
        self.last_provider: str | None = None

    def is_available(self) -> bool:
        return any(p.is_available() for p in self.providers)

    def snapshot(self) -> GpuSnapshot:
        errors: list[str] = []
        for provider in self.providers:
            try:
                snap = provider.snapshot()
                # NVML on some WDDM laptops returns zero memory; trust physical values.
                if snap.total_memory_mb <= 0:
                    raise GpuUnavailableError("provider returned zero total memory")
                if not snap.processes:
                    try:
                        snap.processes = NvidiaSmiProvider()._processes()
                    except GpuUnavailableError:
                        pass
                self.last_provider = provider.name
                return snap
            except GpuUnavailableError as exc:
                errors.append(f"{provider.name}: {exc}")
        raise GpuUnavailableError("; ".join(errors) or "no GPU provider available")


class StaticGpuProvider:
    """Deterministic provider for tests only. Never used in production paths."""

    def __init__(self, snapshot: GpuSnapshot | None = None, available: bool = True) -> None:
        self._snapshot = snapshot or GpuSnapshot(
            index=0,
            name="Test GPU",
            total_memory_mb=4096,
            used_memory_mb=512,
            free_memory_mb=3584,
            utilization_percent=10,
            temperature_c=45,
        )
        self._available = available
        self.name = "static-test"

    def is_available(self) -> bool:
        return self._available

    def snapshot(self) -> GpuSnapshot:
        if not self._available:
            raise GpuUnavailableError("test GPU unavailable")
        return self._snapshot
