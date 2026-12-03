"""Upload hardening: traversal, symlinks, extension and size rules."""

from __future__ import annotations

import io
import zipfile

import pytest

from app.security.files import (
    UploadValidationError,
    sanitize_filename,
    validate_extension,
    validate_relative_path,
)
from tests.conftest import submit_job


@pytest.mark.parametrize(
    "path",
    [
        "../secret.py",
        "a/../../b.py",
        "/etc/passwd",
        "C:\\Windows\\system32\\cmd.exe",
        "..\\..\\escape.py",
    ],
)
def test_validate_relative_path_rejects_escapes(path):
    with pytest.raises(UploadValidationError):
        validate_relative_path(path)


def test_validate_relative_path_accepts_nested_file():
    assert validate_relative_path("src/pkg/main.py") == "src/pkg/main.py"


def test_sanitize_filename_strips_directories():
    assert sanitize_filename("../../etc/passwd") == "passwd"
    assert sanitize_filename("weird name$.py") == "weird name_.py"


def test_validate_extension_rejects_shell_scripts():
    with pytest.raises(UploadValidationError):
        validate_extension("run.sh", {".py", ".cu"})
    validate_extension("main.py", {".py", ".cu"})


def test_disallowed_single_file_is_rejected(client, client_headers):
    response = submit_job(
        client, client_headers, filename="payload.sh", content=b"#!/bin/sh\nrm -rf /\n"
    )
    assert response.status_code == 422


def test_empty_upload_is_rejected(client, client_headers):
    response = submit_job(client, client_headers, content=b"")
    assert response.status_code == 422


def test_zip_slip_is_rejected(client, client_headers):
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("../evil.py", "print('escape')\n")
    buffer.seek(0)

    response = client.post(
        "/api/jobs",
        headers=client_headers,
        data={"name": "zip slip", "workload_type": "python_cpu", "entrypoint": "evil.py"},
        files={"project": ("project.zip", buffer.read(), "application/zip")},
    )
    assert response.status_code == 422
    assert "traversal" in response.json()["detail"].lower() or "invalid" in response.json()["detail"].lower()


def test_zip_with_disallowed_extension_is_rejected(client, client_headers):
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("main.py", "print('ok')\n")
        archive.writestr("setup.sh", "#!/bin/sh\n")
    buffer.seek(0)

    response = client.post(
        "/api/jobs",
        headers=client_headers,
        data={"name": "zip ext", "workload_type": "python_cpu", "entrypoint": "main.py"},
        files={"project": ("project.zip", buffer.read(), "application/zip")},
    )
    assert response.status_code == 422


def test_zip_symlink_is_rejected(client, client_headers):
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        link = zipfile.ZipInfo("link.py")
        link.external_attr = (0o120777 << 16)
        archive.writestr(link, "/etc/passwd")
        archive.writestr("main.py", "print('ok')\n")
    buffer.seek(0)

    response = client.post(
        "/api/jobs",
        headers=client_headers,
        data={"name": "zip symlink", "workload_type": "python_cpu", "entrypoint": "main.py"},
        files={"project": ("project.zip", buffer.read(), "application/zip")},
    )
    assert response.status_code == 422
    assert "symlink" in response.json()["detail"].lower()


def test_non_zip_project_is_rejected(client, client_headers):
    response = client.post(
        "/api/jobs",
        headers=client_headers,
        data={"name": "not zip", "workload_type": "python_cpu", "entrypoint": "main.py"},
        files={"project": ("project.zip", b"this is not a zip archive", "application/zip")},
    )
    assert response.status_code == 422


def test_entrypoint_must_exist_in_upload(client, client_headers):
    response = submit_job(client, client_headers, entrypoint="missing.py")
    assert response.status_code == 422
    assert "not found" in response.json()["detail"].lower()


def test_entrypoint_traversal_is_rejected(client, client_headers):
    response = submit_job(client, client_headers, entrypoint="../../etc/passwd")
    assert response.status_code == 422


def test_result_download_rejects_traversal(client, client_headers):
    job_id = submit_job(client, client_headers).json()["job"]["id"]
    for path in ["..%2Fsecret.txt", "%2e%2e%2fsecret.txt", "..%5Csecret.txt"]:
        response = client.get(f"/api/jobs/{job_id}/results/{path}", headers=client_headers)
        assert response.status_code == 404, f"{path} -> {response.status_code}"


def test_results_listing_is_empty_for_new_job(client, client_headers):
    job_id = submit_job(client, client_headers).json()["job"]["id"]
    response = client.get(f"/api/jobs/{job_id}/results", headers=client_headers)
    assert response.status_code == 200
    assert response.json()["files"] == []


def test_cuda_entrypoint_extension_is_enforced(client, client_headers):
    response = submit_job(client, client_headers, workload_type="cuda", filename="main.py")
    assert response.status_code == 422
    assert ".cu" in response.json()["detail"]
