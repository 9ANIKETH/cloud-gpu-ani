"""Retry policy: only sandbox failures are retried, never user bugs."""

from __future__ import annotations

import asyncio

import pytest

from app.scheduler.scheduler import is_retryable_failure
from app.workers.base import ExecutionResult
from tests.conftest import submit_job


@pytest.mark.parametrize("exit_code", [1, 2, 64, 101, 137, 255])
def test_user_exit_codes_are_not_retried(exit_code):
    assert is_retryable_failure(exit_code, None) is False


@pytest.mark.parametrize("exit_code", [125, 126, 127])
def test_sandbox_exit_codes_are_retried(exit_code):
    assert is_retryable_failure(exit_code, None) is True


def test_runner_exceptions_are_retried():
    assert is_retryable_failure(None, "no such image") is True


def _finish(app, job_id: str, exit_code: int | None, infra_error: str | None = None):
    outcome = ExecutionResult(
        exit_code=exit_code,
        stderr="boom" if exit_code else "",
        duration_seconds=1.0,
        metadata={},
    )
    asyncio.run(app.state.scheduler._finalize(job_id, outcome, infra_error))


def test_user_program_failure_is_terminal(client, client_headers, app):
    job_id = submit_job(client, client_headers, name="user bug").json()["job"]["id"]

    _finish(app, job_id, exit_code=1)

    detail = client.get(f"/api/jobs/{job_id}", headers=client_headers).json()
    assert detail["job"]["status"] == "failed"
    assert detail["job"]["retry_count"] == 0
    events = [event["event"] for event in detail["events"]]
    assert "retry" not in events


def test_sandbox_failure_is_requeued_once(client, client_headers, app):
    job_id = submit_job(client, client_headers, name="sandbox bug").json()["job"]["id"]

    _finish(app, job_id, exit_code=126)

    detail = client.get(f"/api/jobs/{job_id}", headers=client_headers).json()
    assert detail["job"]["status"] == "queued"
    assert detail["job"]["retry_count"] == 1

    # A second sandbox failure exhausts max_retries and becomes terminal.
    _finish(app, job_id, exit_code=126)
    detail = client.get(f"/api/jobs/{job_id}", headers=client_headers).json()
    assert detail["job"]["status"] == "failed"
    assert detail["job"]["retry_count"] == 1
