"""Job bind mounts must name paths the Docker daemon can actually resolve.

Host-native that is the resolved path. When the control plane itself runs in a
container the daemon resolves sources on the *host*, so the storage root has to
be remapped or every job would see an empty workspace.
"""

from __future__ import annotations

from pathlib import Path

import pytest

from app.core.config import Settings
from app.workers.docker_runner import DockerRunner, RunnerError


def _runner(tmp_path: Path, host_root: str) -> DockerRunner:
    settings = Settings(
        storage_dir=str(tmp_path / "storage"),
        host_storage_dir=host_root,
    )
    return DockerRunner(settings)


def test_host_native_paths_are_used_unchanged(tmp_path):
    runner = _runner(tmp_path, "")
    workspace = tmp_path / "storage" / "uploads" / "job-1"
    assert runner._mount_source(workspace) == str(workspace.resolve())


def test_containerised_paths_are_remapped_to_the_host(tmp_path):
    host_root = "/mnt/host/cloud-gpu/storage"
    runner = _runner(tmp_path, host_root)
    workspace = tmp_path / "storage" / "uploads" / "job-1"

    expected = str(Path(host_root) / "uploads" / "job-1")
    assert runner._mount_source(workspace) == expected


def test_nested_relative_paths_are_preserved(tmp_path):
    host_root = "/srv/lgc/storage"
    runner = _runner(tmp_path, host_root)
    results = tmp_path / "storage" / "results" / "job-9" / "nested"

    expected = str(Path(host_root) / "results" / "job-9" / "nested")
    assert runner._mount_source(results) == expected


def test_paths_outside_storage_are_rejected(tmp_path):
    runner = _runner(tmp_path, "/srv/lgc/storage")
    with pytest.raises(RunnerError):
        runner._mount_source(tmp_path / "elsewhere" / "job")
