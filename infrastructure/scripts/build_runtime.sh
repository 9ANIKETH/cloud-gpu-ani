#!/usr/bin/env bash
# Build the three sandbox runtimes. Run from the repository root or via the
# PowerShell wrapper on Windows.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
CONTEXT="${ROOT}/gpu-runtime"
TARGET="${1:-all}"

build_cpu() {
  echo "==> Building lgc-runtime-cpu"
  docker build -t lgc-runtime-cpu:latest -f "${CONTEXT}/docker/Dockerfile.cpu" "${CONTEXT}"
}
build_gpu() {
  echo "==> Building lgc-runtime-gpu (downloads CUDA PyTorch, several GB)"
  docker build -t lgc-runtime-gpu:latest -f "${CONTEXT}/docker/Dockerfile.gpu" "${CONTEXT}"
}
build_cuda() {
  echo "==> Building lgc-runtime-cuda (CUDA devel image, several GB)"
  docker build -t lgc-runtime-cuda:latest -f "${CONTEXT}/docker/Dockerfile.cuda" "${CONTEXT}"
}

case "${TARGET}" in
  cpu) build_cpu ;;
  gpu) build_gpu ;;
  cuda) build_cuda ;;
  all) build_cpu; build_gpu; build_cuda ;;
  *) echo "usage: $0 [all|cpu|gpu|cuda]" >&2; exit 2 ;;
esac

echo "Runtime images:"
docker images --filter reference='lgc-runtime-*'
