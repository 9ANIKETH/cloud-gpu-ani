"""Usage aggregation, system endpoints and runtime settings."""

from __future__ import annotations

from tests.conftest import submit_job


def test_usage_summary_is_serialisable(client, client_headers):
    response = client.get("/api/usage", headers=client_headers)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["credit_balance"] > 0
    assert body["totals"] == {"gpu_seconds": 0.0, "cpu_seconds": 0.0, "credits": 0.0, "jobs": 0}
    assert body["pricing"]["currency"] == "credits"
    assert body["pricing"]["gpu_credits_per_second"] > 0
    assert len(body["daily"]) == 14
    assert body["recent"] == []


def test_usage_window_is_respected(client, client_headers):
    response = client.get("/api/usage?days=7", headers=client_headers)
    assert response.status_code == 200
    assert len(response.json()["daily"]) == 7


def test_usage_history_endpoint(client, client_headers):
    response = client.get("/api/usage/history?days=30", headers=client_headers)
    assert response.status_code == 200
    assert len(response.json()["daily"]) == 30


def test_cancelled_queued_job_has_no_charge(client, client_headers):
    job_id = submit_job(client, client_headers).json()["job"]["id"]
    client.post(f"/api/jobs/{job_id}/cancel", headers=client_headers)

    usage = client.get("/api/usage", headers=client_headers).json()
    assert usage["totals"]["jobs"] == 0
    assert usage["totals"]["credits"] == 0


def test_health_reports_sandbox_and_queue(client):
    response = client.get("/api/health")
    assert response.status_code == 200
    body = response.json()
    assert body["database"] is True
    assert body["gpu"] is True
    assert "sandbox" in body["details"]
    assert body["details"]["queue_backend"] == "memory"


def test_client_config_exposes_limits(client, client_headers):
    response = client.get("/api/config", headers=client_headers)
    assert response.status_code == 200
    body = response.json()
    assert body["limits"]["max_concurrent_gpu_jobs"] == 1
    assert body["limits"]["gpu_max_job_memory_mb"] >= body["limits"]["gpu_default_job_memory_mb"]
    assert "python_cpu" in body["workloads"]
    assert body["execution"]["mode"] in {"auto", "docker", "disabled"}


def test_gpu_status_and_metrics(client, client_headers):
    status = client.get("/api/gpu/status", headers=client_headers)
    assert status.status_code == 200
    body = status.json()
    assert body["gpu"]["name"] == "Test RTX Device"
    assert body["admission"]["allowed"] is True

    metrics = client.get("/api/gpu/metrics?limit=10", headers=client_headers)
    assert metrics.status_code == 200
    assert isinstance(metrics.json()["history"], list)


def test_admin_settings_update_and_read_back(client, admin_headers):
    update = client.put(
        "/api/admin/settings",
        headers=admin_headers,
        json={"max_concurrent_cpu_jobs": 3, "gpu_credits_per_second": 0.05},
    )
    assert update.status_code == 200
    assert update.json()["max_concurrent_cpu_jobs"] == 3
    assert update.json()["gpu_credits_per_second"] == 0.05

    read = client.get("/api/admin/settings", headers=admin_headers).json()
    assert read["max_concurrent_cpu_jobs"] == 3


def test_invalid_settings_do_not_mutate_live_state(client, admin_headers, app):
    before = app.state.settings.gpu_max_job_memory_mb
    response = client.put(
        "/api/admin/settings",
        headers=admin_headers,
        json={"gpu_max_job_memory_mb": 128},
    )
    assert response.status_code == 422
    assert app.state.settings.gpu_max_job_memory_mb == before


def test_settings_are_audited(client, admin_headers):
    client.put(
        "/api/admin/settings", headers=admin_headers, json={"max_concurrent_cpu_jobs": 2}
    )
    entries = client.get("/api/admin/audit?limit=20", headers=admin_headers).json()
    assert any(entry["action"] == "settings.update" for entry in entries)


def test_audit_entries_name_the_actor(client, admin_headers, client_account):
    submit_job(client, client_account["headers"], name="audited job")
    entries = client.get("/api/admin/audit?limit=20", headers=admin_headers).json()
    created = next(entry for entry in entries if entry["action"] == "job.create")
    assert created["actor_email"] == client_account["email"]


def test_admin_overview_totals(client, admin_headers, client_headers):
    submit_job(client, client_headers, name="counted job")
    body = client.get("/api/admin/overview", headers=admin_headers).json()
    assert body["jobs_total"] >= 1
    assert body["users_total"] >= 2
    assert body["gpu"]["gpu_present"] is True


def test_scheduler_diagnostics(client, admin_headers):
    response = client.get("/api/admin/scheduler", headers=admin_headers)
    assert response.status_code == 200
    body = response.json()
    assert isinstance(body, dict)
    # `running` reports loop liveness, not the number of active jobs: an idle
    # scheduler must not look stopped in the admin console.
    assert body["running"] is False  # scheduler is disabled in tests
    assert body["active_jobs"] == 0
    assert body["gpu_slots"] >= 1
    assert body["cpu_slots"] >= 1
    assert body["strategy"] in {"fair", "fifo", "priority"}
    assert body["queue_backend"] in {"memory", "redis"}


def test_admin_job_list_includes_status_counts(client, admin_headers, client_headers):
    submit_job(client, client_headers, name="counted")
    body = client.get("/api/admin/jobs?page_size=10", headers=admin_headers).json()
    assert body["counts"]
    assert body["counts"]["queued"] >= 1
    assert body["counts"].get("succeeded", 0) == 0

