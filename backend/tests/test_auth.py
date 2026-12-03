"""Authentication and RBAC behaviour."""

from __future__ import annotations

import uuid

from tests.conftest import ADMIN_EMAIL, ADMIN_PASSWORD, CLIENT_PASSWORD


def test_bootstrap_admin_can_log_in(client):
    response = client.post(
        "/api/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD}
    )
    assert response.status_code == 200
    body = response.json()
    assert body["token_type"] == "bearer"
    assert body["user"]["role"] == "admin"
    assert body["user"]["credit_balance"] > 0


def test_login_rejects_bad_password(client):
    response = client.post(
        "/api/auth/login", json={"email": ADMIN_EMAIL, "password": "wrong-password"}
    )
    assert response.status_code == 401


def test_registration_validates_password_length(client):
    email = f"short-{uuid.uuid4().hex[:8]}@example.com"
    response = client.post(
        "/api/auth/register",
        json={"email": email, "password": "short", "full_name": "Short"},
    )
    assert response.status_code == 422


def test_registration_rejects_duplicate_email(client, client_account):
    response = client.post(
        "/api/auth/register",
        json={
            "email": client_account["email"],
            "password": CLIENT_PASSWORD,
            "full_name": "Duplicate",
        },
    )
    assert response.status_code == 409


def test_me_requires_authentication(client):
    assert client.get("/api/auth/me").status_code == 401


def test_me_returns_current_account(client, client_headers, client_account):
    response = client.get("/api/auth/me", headers=client_headers)
    assert response.status_code == 200
    assert response.json()["email"] == client_account["email"]
    assert response.json()["role"] == "client"


def test_profile_update(client, client_headers):
    response = client.patch(
        "/api/auth/me", headers=client_headers, json={"full_name": "Renamed Client"}
    )
    assert response.status_code == 200
    assert response.json()["full_name"] == "Renamed Client"


def test_password_change_rejects_wrong_current_password(client, client_headers):
    response = client.post(
        "/api/auth/change-password",
        headers=client_headers,
        json={"current_password": "not-the-password", "new_password": "AnotherPassword123!"},
    )
    assert response.status_code == 400


def test_password_change_then_login_with_new_password(client, client_account):
    response = client.post(
        "/api/auth/change-password",
        headers=client_account["headers"],
        json={
            "current_password": client_account["password"],
            "new_password": "BrandNewPassword123!",
        },
    )
    assert response.status_code == 200

    old = client.post(
        "/api/auth/login",
        json={"email": client_account["email"], "password": client_account["password"]},
    )
    assert old.status_code == 401

    new = client.post(
        "/api/auth/login",
        json={"email": client_account["email"], "password": "BrandNewPassword123!"},
    )
    assert new.status_code == 200


def test_api_key_authenticates_requests(client, client_headers):
    created = client.post("/api/api-keys", headers=client_headers, json={"name": "pytest"})
    assert created.status_code == 201
    plaintext = created.json()["plaintext"]
    assert plaintext.startswith("lgc_")

    response = client.get("/api/auth/me", headers={"X-API-Key": plaintext})
    assert response.status_code == 200

    revoked = client.delete(
        f"/api/api-keys/{created.json()['key']['id']}", headers=client_headers
    )
    assert revoked.status_code == 200

    after = client.get("/api/auth/me", headers={"X-API-Key": plaintext})
    assert after.status_code == 401
