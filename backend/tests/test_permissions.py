"""Permission boundaries between clients and administrators."""

from __future__ import annotations

from tests.conftest import submit_job

ADMIN_ENDPOINTS = [
    ("get", "/api/admin/overview"),
    ("get", "/api/admin/users"),
    ("get", "/api/admin/jobs"),
    ("get", "/api/admin/settings"),
    ("get", "/api/admin/logs"),
    ("get", "/api/admin/audit"),
    ("get", "/api/admin/scheduler"),
]


def test_client_is_denied_admin_endpoints(client, client_headers):
    for method, path in ADMIN_ENDPOINTS:
        response = getattr(client, method)(path, headers=client_headers)
        assert response.status_code == 403, f"{method.upper()} {path} returned {response.status_code}"


def test_anonymous_is_denied_admin_endpoints(client):
    for method, path in ADMIN_ENDPOINTS:
        response = getattr(client, method)(path)
        assert response.status_code == 401, f"{method.upper()} {path} returned {response.status_code}"


def test_admin_can_read_overview(client, admin_headers):
    response = client.get("/api/admin/overview", headers=admin_headers)
    assert response.status_code == 200
    body = response.json()
    assert body["users_total"] >= 1
    assert "gpu" in body


def test_account_suspension_blocks_login(client, admin_headers, client_account):
    target_id = client_account["user"]["id"]
    suspended = client.patch(
        f"/api/admin/users/{target_id}",
        headers=admin_headers,
        json={"is_active": False, "suspended_reason": "pytest suspension"},
    )
    assert suspended.status_code == 200

    denied = client.post(
        "/api/auth/login",
        json={"email": client_account["email"], "password": client_account["password"]},
    )
    assert denied.status_code == 403
    assert "suspended" in denied.json()["detail"].lower()


def test_admin_cannot_suspend_self(client, admin_headers):
    me = client.get("/api/auth/me", headers=admin_headers).json()
    response = client.patch(
        f"/api/admin/users/{me['id']}", headers=admin_headers, json={"is_active": False}
    )
    assert response.status_code == 400


def test_clients_cannot_read_each_others_jobs(client, client_account):
    created = submit_job(client, client_account["headers"], name="private job")
    assert created.status_code == 202
    job_id = created.json()["job"]["id"]

    other = client.post(
        "/api/auth/register",
        json={
            "email": "intruder@example.com",
            "password": "IntruderPassword123!",
            "full_name": "Intruder",
        },
    )
    assert other.status_code == 201
    intruder_headers = {"Authorization": f"Bearer {other.json()['access_token']}"}

    assert client.get(f"/api/jobs/{job_id}", headers=intruder_headers).status_code == 404
    assert client.get(f"/api/jobs/{job_id}/logs", headers=intruder_headers).status_code == 404
    assert (
        client.post(f"/api/jobs/{job_id}/cancel", headers=intruder_headers).status_code == 404
    )

    listed = client.get("/api/jobs", headers=intruder_headers).json()
    assert all(item["id"] != job_id for item in listed["items"])


def test_admin_can_see_any_job(client, admin_headers, client_account):
    created = submit_job(client, client_account["headers"], name="visible to admin")
    job_id = created.json()["job"]["id"]

    response = client.get(f"/api/jobs/{job_id}", headers=admin_headers)
    assert response.status_code == 200
    assert response.json()["job"]["user_email"] == client_account["email"]
