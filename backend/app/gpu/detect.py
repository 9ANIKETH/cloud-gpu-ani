"""GPU environment verification for Phase 1.

Run:  python -m app.gpu.detect
Prints real driver data plus a PyTorch CUDA self-test. Exits non-zero when no
GPU is usable so setup scripts can fail loudly.
"""

from __future__ import annotations

import json
import sys

from app.gpu.nvidia import ResilientGpuProvider


def detect() -> dict:
    provider = ResilientGpuProvider()
    result: dict = {"nvidia_smi_available": provider.is_available()}
    if not provider.is_available():
        result["error"] = "No NVIDIA GPU/driver detected via NVML or nvidia-smi"
        return result
    snap = provider.snapshot()
    result["gpu"] = snap.to_dict()
    result["provider"] = provider.last_provider
    try:
        import torch

        result["torch"] = {
            "version": torch.__version__,
            "cuda_available": torch.cuda.is_available(),
            "cuda_version": torch.version.cuda,
            "device_count": torch.cuda.device_count(),
            "device_name": torch.cuda.get_device_name(0) if torch.cuda.is_available() else None,
            "capability": list(torch.cuda.get_device_capability(0))
            if torch.cuda.is_available()
            else None,
        }
        if torch.cuda.is_available():
            tensor = torch.rand(1024, 1024, device="cuda")
            product = tensor @ tensor
            torch.cuda.synchronize()
            result["torch"]["matmul_ok"] = bool(product.shape == (1024, 1024))
            result["torch"]["allocated_mb"] = round(torch.cuda.memory_allocated() / 1024 / 1024, 2)
            del tensor, product
            torch.cuda.empty_cache()
    except Exception as exc:  # noqa: BLE001
        result["torch"] = {"error": str(exc)}
    return result


def main() -> int:
    data = detect()
    print(json.dumps(data, indent=2))
    gpu_ok = data.get("nvidia_smi_available", False)
    torch_ok = data.get("torch", {}).get("cuda_available", False)
    if not gpu_ok:
        print("FAIL: GPU not detected", file=sys.stderr)
        return 2
    if not torch_ok:
        print("WARN: GPU detected but PyTorch CUDA is unavailable", file=sys.stderr)
        return 3
    print("OK: NVIDIA GPU and PyTorch CUDA verified")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
