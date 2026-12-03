"""Execution runner contract and result types."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Protocol


@dataclass(slots=True)
class ExecutionResult:
    exit_code: int | None
    timed_out: bool = False
    cancelled: bool = False
    duration_seconds: float = 0.0
    stdout: str = ""
    stderr: str = ""
    log_path: str | None = None
    peak_gpu_memory_mb: int | None = None
    metadata: dict[str, Any] = field(default_factory=dict)

    @property
    def succeeded(self) -> bool:
        return not self.timed_out and not self.cancelled and self.exit_code == 0


class RunnerError(RuntimeError):
    """Raised when the sandbox itself fails (not the client program)."""


class Runner(Protocol):
    name: str

    def run(self, context: Any) -> ExecutionResult: ...

    def kill(self, job_id: str) -> bool: ...
