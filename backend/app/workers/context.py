"""Context handed to a runner for one job."""

from __future__ import annotations

from dataclasses import dataclass

from app.models import Job


@dataclass(slots=True)
class JobContext:
    job: Job
    workspace: str
    results_dir: str
    log_path: str
