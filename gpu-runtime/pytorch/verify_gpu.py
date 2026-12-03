"""PyTorch CUDA verification workload for Lucas GPU Cloud.

Prints real device properties and verifies a matrix multiplication.
Fails with a non-zero exit code when CUDA is unavailable.
"""

import sys
import time

import torch


def main() -> int:
    print(f"torch={torch.__version__} cuda_build={torch.version.cuda}")
    if not torch.cuda.is_available():
        print("FAIL: torch.cuda.is_available() is False", file=sys.stderr)
        return 2
    name = torch.cuda.get_device_name(0)
    props = torch.cuda.get_device_properties(0)
    print(f"device={name}")
    print(f"capability={torch.cuda.get_device_capability(0)}")
    print(f"vram_total_mb={props.total_memory // (1024 * 1024)}")
    print(f"remembered_alloc_mb={torch.cuda.memory_allocated(0) // (1024 * 1024)}")

    size = 2048
    start = time.perf_counter()
    a = torch.rand((size, size), device="cuda", dtype=torch.float32)
    b = torch.rand((size, size), device="cuda", dtype=torch.float32)
    c = a @ b
    torch.cuda.synchronize()
    elapsed = time.perf_counter() - start
    checksum = float(c[0, 0].item())
    print(f"matmul_{size}x{size}_seconds={elapsed:.3f}")
    print(f"sample_value={checksum:.6f}")
    print(f"peak_alloc_mb={torch.cuda.max_memory_allocated(0) // (1024 * 1024)}")
    if not (c.shape == (size, size)) or checksum <= 0:
        print("FAIL: unexpected matmul result", file=sys.stderr)
        return 1
    print("OK: PyTorch CUDA verified")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
