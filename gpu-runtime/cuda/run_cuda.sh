#!/usr/bin/env bash
# Compile and run a CUDA C++ source file inside the isolated sandbox.
set -euo pipefail

if [[ $# -lt 1 ]]; then
  echo "usage: run_cuda.sh <source.cu> [args...]" >&2
  exit 2
fi

SRC="$1"
shift
OUT="/tmp/lgc_job"

echo "[lgc] Compiling ${SRC}"
if nvcc -O2 -std=c++17 -arch=native "${SRC}" -o "${OUT}" 2>/tmp/lgc_nvcc.log; then
  echo "[lgc] Compilation succeeded (arch=native)"
else
  echo "[lgc] arch=native failed; retrying with default architecture" >&2
  cat /tmp/lgc_nvcc.log >&2
  nvcc -O2 -std=c++17 "${SRC}" -o "${OUT}"
fi

echo "[lgc] Running ${OUT}"
exec "${OUT}" "$@"
