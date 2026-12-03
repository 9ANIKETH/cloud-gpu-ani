"""Job submission, lifecycle and resource validation."""

from __future__ import annotations

import io
import zipfile

from tests.conftest import submit_job


def test_submit_cpu_job_is_queued(client, client_headers):
    response = submit_job(client, client_headers, name="cpu smoke")
    assert response.status_code == 202, response.text
    body = response.json()
    job = body["job"]
    assert job["status"] == "queued"
    assert job["execution_target"] == "cpu"
    assert job["entrypoint"] == "main.py"
    assert body["queue_position"] == 1


def test_submit_gpu_job_reports_admission(client, client_headers):
    response = submit_job(
        client,
        client_headers,
        name="gpu smoke",
        workload_type="pytorch",
        gpu_memory_mb=1024,
    )
    assert response.status_code == 202, response.text
    job = response.json()["job"]
    assert job["execution_target"] == "gpu"
    assert job["gpu_memory_mb"] == 1024
    admission = response.json()["admission"]
    assert admission is not None
    assert admission["allowed"] is True


def test_job_detail_includes_events_and_empty_logs(client, client_headers):
    job_id = submit_job(client, client_headers).json()["job"]["id"]
    response = client.get(f"/api/jobs/{job_id}", headers=client_headers)
    assert response.status_code == 200
    body = response.json()
    assert body["job"]["id"] == job_id
    assert [event["event"] for event in body["events"]] == ["queued"]
    assert body["logs"] == ""
    assert body["results"] == []


def test_cancel_queued_job(client, client_headers):
    job_id = submit_job(client, client_headers).json()["job"]["id"]
    response = client.post(f"/api/jobs/{job_id}/cancel", headers=client_headers)
    assert response.status_code == 200
    assert response.json()["job"]["status"] == "cancelled"

    detail = client.get(f"/api/jobs/{job_id}", headers=client_headers).json()
    assert detail["job"]["status"] == "cancelled"
    assert any(event["event"] == "cancelled" for event in detail["events"])


def test_cannot_cancel_finished_job(client, client_headers):
    job_id = submit_job(client, client_headers).json()["job"]["id"]
    assert client.post(f"/api/jobs/{job_id}/cancel", headers=client_headers).status_code == 200
    again = client.post(f"/api/jobs/{job_id}/cancel", headers=client_headers)
    assert again.status_code == 409


def test_unknown_job_returns_404(client, client_headers):
    assert (
        client.get("/api/jobs/00000000-0000-4000-8000-000000000000", headers=client_headers).status_code
        == 404
    )
    assert client.get("/api/jobs/not-a-uuid", headers=client_headers).status_code == 404


def test_unsupported_workload_is_rejected(client, client_headers):
    response = submit_job(client, client_headers, workload_type="webassembly")
    assert response.status_code == 422


def test_timeout_above_server_limit_is_rejected(client, client_headers, app):
    limit = app.state.settings.max_job_timeout_limit_seconds
    response = submit_job(client, client_headers, timeout_seconds=limit + 1)
    assert response.status_code == 422


def test_gpu_memory_below_minimum_is_rejected(client, client_headers):
    response = submit_job(
        client, client_headers, workload_type="pytorch", gpu_memory_mb=64
    )
    assert response.status_code == 422


def test_gpu_memory_is_clamped_to_configured_maximum(client, client_headers, app):
    maximum = app.state.settings.gpu_max_job_memory_mb
    response = submit_job(
        client, client_headers, workload_type="pytorch", gpu_memory_mb=maximum * 4
    )
    assert response.status_code == 202
    assert response.json()["job"]["gpu_memory_mb"] == maximum


def test_project_zip_submission(client, client_headers):
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("src/main.py", "print('from zip')\n")
        archive.writestr("README.md", "# project\n")
    buffer.seek(0)

    response = client.post(
        "/api/jobs",
        headers=client_headers,
        data={
            "name": "zip project",
            "workload_type": "python_cpu",
            "entrypoint": "src/main.py",
            "cpu_cores": "1",
            "memory_mb": "512",
            "timeout_seconds": "30",
        },
        files={"project": ("project.zip", buffer.read(), "application/zip")},
    )
    assert response.status_code == 202, response.text
    assert response.json()["job"]["entrypoint"] == "src/main.py"


def test_queue_limit_returns_429(client, admin_headers, client_headers):
    updated = client.put(
        "/api/admin/settings",
        headers=admin_headers,
        json={"max_queued_jobs_per_user": 1},
    )
    assert updated.status_code == 200

    first = submit_job(client, client_headers, name="first")
    assert first.status_code == 202
    second = submit_job(client, client_headers, name="second")
    assert second.status_code == 429


def test_zero_balance_is_rejected(client, admin_headers, client_headers):
    me = client.get("/api/auth/me", headers=client_headers).json()
    adjust = client.patch(
        f"/api/admin/users/{me['id']}",
        headers=admin_headers,
        json={"credit_delta": -me["credit_balance"]},
    )
    assert adjust.status_code == 200

    response = submit_job(client, client_headers)
    assert response.status_code == 402


def test_missing_upload_is_rejected(client, client_headers):
    response = client.post(
        "/api/jobs",
        headers=client_headers,
        data={"name": "no upload", "workload_type": "python_cpu"},
    )
    assert response.status_code == 422


def test_listing_counts_filters(client, client_headers):
    first = submit_job(client, client_headers, name="alpha").json()["job"]["id"]
    submit_job(client, client_headers, name="beta")
    client.post(f"/api/jobs/{first}/cancel", headers=client_headers)

    listed = client.get("/api/jobs?status=cancelled", headers=client_headers).json()
    assert listed["total"] == 1
    assert listed["items"][0]["id"] == first

    searched = client.get("/api/jobs?search=beta", headers=client_headers).json()
    assert searched["total"] == 1

    invalid = client.get("/api/jobs?status=exploded", headers=client_headers)
    assert invalid.status_code == 422


def test_default_timeout_comes_from_settings(client, client_headers, app):
    response = client.post(
        "/api/jobs",
        headers=client_headers,
        data={"name": "default timeout", "workload_type": "python_cpu"},
        files={"file": ("main.py", b"print('ok')\n", "application/octet-stream")},
    )
    assert response.status_code == 202, response.text
    assert (
        response.json()["job"]["timeout_seconds"]
        == app.state.settings.max_job_duration_seconds
    )


def test_client_may_request_up_to_the_timeout_ceiling(client, client_headers, app):
    ceiling = app.state.settings.max_job_timeout_limit_seconds
    requested = min(ceiling, 120)
    response = client.post(
        "/api/jobs",
        headers=client_headers,
        data={
            "name": "longer timeout",
            "workload_type": "python_cpu",
            "timeout_seconds": str(requested),
        },
        files={"file": ("main.py", b"print('ok')\n", "application/octet-stream")},
    )
    assert response.status_code == 202, response.text
    assert response.json()["job"]["timeout_seconds"] == requested
