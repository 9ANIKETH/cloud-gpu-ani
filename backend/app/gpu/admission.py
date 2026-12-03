"""Conservative GPU memory admission control.

Consumer GPUs cannot partition VRAM and WDDM already uses a few hundred MB for
the desktop. Admission is therefore pessimistic: a job only starts when the
driver reports enough *free* memory after reserving a safety margin.
"""

from __future__ import annotations

import logging

from app.core.config import Settings
from app.gpu.base import AdmissionDecision, GpuSnapshot

logger = logging.getLogger(__name__)


def evaluate_admission(
    *,
    gpu: GpuSnapshot | None,
    required_mb: int,
    settings: Settings,
) -> AdmissionDecision:
    if gpu is None:
        return AdmissionDecision(
            allowed=False,
            reason="GPU telemetry unavailable",
            required_mb=required_mb,
            reserved_mb=settings.gpu_memory_safety_margin_mb,
            available_mb=0,
            total_mb=0,
        )

    margin = max(settings.gpu_memory_safety_margin_mb, settings.gpu_min_free_memory_mb)
    available = max(gpu.free_memory_mb, 0)
    needed = max(required_mb, 0) + margin

    if gpu.total_memory_mb <= 0:
        return AdmissionDecision(
            allowed=False,
            reason="GPU reports zero VRAM",
            required_mb=required_mb,
            reserved_mb=margin,
            available_mb=available,
            total_mb=gpu.total_memory_mb,
        )

    if required_mb > gpu.total_memory_mb - margin:
        return AdmissionDecision(
            allowed=False,
            reason=(
                f"Requested {required_mb} MB exceeds usable VRAM "
                f"({gpu.total_memory_mb - margin} MB after the {margin} MB safety margin)"
            ),
            required_mb=required_mb,
            reserved_mb=margin,
            available_mb=available,
            total_mb=gpu.total_memory_mb,
        )

    if available < needed:
        return AdmissionDecision(
            allowed=False,
            reason=(
                f"Not enough free VRAM: {available} MB free, "
                f"{needed} MB required ({required_mb} MB job + {margin} MB safety margin)"
            ),
            required_mb=required_mb,
            reserved_mb=margin,
            available_mb=available,
            total_mb=gpu.total_memory_mb,
        )

    return AdmissionDecision(
        allowed=True,
        reason=(
            f"{available} MB free, {needed} MB required "
            f"({required_mb} MB job + {margin} MB safety margin)"
        ),
        required_mb=required_mb,
        reserved_mb=margin,
        available_mb=available,
        total_mb=gpu.total_memory_mb,
    )
