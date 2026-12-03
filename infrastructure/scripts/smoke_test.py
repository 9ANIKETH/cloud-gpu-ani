"""End-to-end smoke test against a running Lucas GPU Cloud instance.

Usage:
    python infrastructure/scripts/smoke_test.py --base-url http://127.0.0.1:8000
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[2]


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--base-url", default="http://127.0.0.1:8000")
    parser.add_argument("--email", default="smoke@example.com")
    parser.add_argument("--password", default="SmokeTest1234!")
    parser.add_argument("--admin-email", default="admin@lucasgpu.cloud")
    parser.add_argument("--admin-password", default="ChangeThisAdminPassword1!")
    parser.add_argument("--workload", default="python_cpu", choices=["python_cpu", "pytorch", "cuda", "python"])
    parser.add_argument(
        "--gpu-memory-mb",
        default=1024,
        type=int,
        help="VRAM to request for GPU workloads (lower it when the desktop is using the GPU)",
    )
    args = parser.parse_args()

    base = args.base_url.rstrip("/")
    with httpx.Client(base_url=base, timeout=60) as client:
        health = client.get("/api/health")
        health.raise_for_status()
        print("health:", json.dumps(health.json()["details"]["sandbox"], indent=2))

        register = client.post(
            "/api/auth/register",
            json={"email": args.email, "password": args.password, "full_name": "Smoke Test"},
        )
        if register.status_code == 409:
            login = client.post(
                "/api/auth/login", json={"email": args.email, "password": args.password}
            )
            login.raise_for_status()
        else:
            register.raise_for_status()
            login = register
        token = login.json()["access_token"]
        headers = {"Authorization": f"Bearer {token}"}
        print("authenticated:", login.json()["user"]["email"])

        status = client.get("/api/gpu/status", headers=headers)
        status.raise_for_status()
        gpu = status.json()
        print(
            "gpu:",
            (gpu.get("gpu") or {}).get("name"),
            f"free={(gpu.get('gpu') or {}).get('free_memory_mb')}MB",
            f"available={gpu['available']}",
        )

        if args.workload == "python_cpu":
            source = ROOT / "gpu-runtime" / "python" / "hello.py"
            workload = "python_cpu"
            timeout = 30
        elif args.workload == "pytorch":
            source = ROOT / "gpu-runtime" / "pytorch" / "verify_gpu.py"
            workload = "pytorch"
            timeout = 120
        elif args.workload == "cuda":
            source = ROOT / "gpu-runtime" / "cuda" / "vector_add.cu"
            workload = "cuda"
            timeout = 120
        else:
            source = ROOT / "gpu-runtime" / "python" / "hello.py"
            workload = "python"
            timeout = 60

        with source.open("rb") as handle:
            response = client.post(
                "/api/jobs",
                headers=headers,
                data={
                    "name": f"{workload} smoke test",
                    "workload_type": workload,
                    "entrypoint": source.name,
                    "cpu_cores": "1",
                    "memory_mb": "1024",
                    "gpu_memory_mb": str(args.gpu_memory_mb),
                    "timeout_seconds": str(timeout),
                    "priority": "5",
                },
                files={"file": (source.name, handle, "application/octet-stream")},
            )
        if response.status_code >= 400:
            print("submit failed:", response.status_code, response.text, file=sys.stderr)
            return 1
        job = response.json()
        job_id = job["job"]["id"]
        print("submitted:", job_id, job["message"])

        deadline = time.time() + timeout + 120
        last_status = None
        while time.time() < deadline:
            detail = client.get(f"/api/jobs/{job_id}", headers=headers)
            detail.raise_for_status()
            data = detail.json()
            current = data["job"]["status"]
            if current != last_status:
                print(f"status: {current}")
                last_status = current
            if current in {"succeeded", "failed", "timeout", "cancelled"}:
                print("exit_code:", data["job"]["exit_code"])
                print("duration:", data["job"]["duration_seconds"])
                print("gpu_seconds:", data["job"]["gpu_seconds"])
                print("--- logs ---")
                print(data["logs"])
                if "files" in data:
                    print("results:", data.get("results"))
                return 0 if current == "succeeded" else 1
            time.sleep(2)
        print("timed out waiting for job", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
