#!/usr/bin/env python3
"""Lucas GPU Cloud Python entrypoint.

Applies a soft VRAM cap for PyTorch jobs before running the user's script.
This is not a security boundary (see docs/SECURITY.md); it is a guardrail
against accidental OOM on a shared small GPU.
"""
from __future__ import annotations

import os
import runpy
import sys


def apply_memory_fraction() -> None:
    limit_mb = int(os.environ.get("LGC_GPU_MEMORY_MB", "0") or 0)
    if limit_mb <= 0:
        return
    try:
        import torch

        if not torch.cuda.is_available():
            return
        total = torch.cuda.get_device_properties(0).total_memory
        if total <= 0:
            return
        fraction = min(1.0, max(0.02, (limit_mb * 1024 * 1024) / total))
        torch.cuda.set_per_process_memory_fraction(fraction, 0)
        print(
            f"[lgc] CUDA memory fraction set to {fraction:.3f} "
            f"({limit_mb} MB of {total // (1024 * 1024)} MB)",
            flush=True,
        )
    except Exception as exc:  # noqa: BLE001 - never block the user's script
        print(f"[lgc] Could not apply CUDA memory guard: {exc}", file=sys.stderr, flush=True)


def main() -> int:
    if len(sys.argv) < 2:
        print("usage: run_python.py <script.py> [args...]", file=sys.stderr)
        return 2
    script = sys.argv[1]
    sys.argv = [script, *sys.argv[2:]]
    sys.path.insert(0, os.path.dirname(script) or ".")
    apply_memory_fraction()
    try:
        runpy.run_path(script, run_name="__main__")
    except SystemExit as exc:
        return int(exc.code) if isinstance(exc.code, int) else 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
