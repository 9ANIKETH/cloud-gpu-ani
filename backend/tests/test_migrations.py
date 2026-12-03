"""Configuration and schema-migration invariants."""

from __future__ import annotations

import sqlite3

from app.core.config import PROJECT_ROOT
from app.database.session import Database
from tests.conftest import build_settings


def test_relative_sqlite_url_is_anchored_at_project_root(tmp_path):
    settings = build_settings(tmp_path, database_url="sqlite:///./storage/example.db")
    resolved = settings.resolved_database_url
    assert resolved.startswith("sqlite:///")
    assert PROJECT_ROOT.as_posix() in resolved.replace("\\", "/")
    assert resolved.endswith("storage/example.db")


def test_absolute_sqlite_url_is_untouched(tmp_path):
    url = f"sqlite:///{(tmp_path / 'abs.db').as_posix()}"
    settings = build_settings(tmp_path, database_url=url)
    assert settings.resolved_database_url == url


def test_postgres_url_is_untouched(tmp_path):
    url = "postgresql+psycopg://user:pass@localhost:5432/lucas"
    settings = build_settings(tmp_path, database_url=url)
    assert settings.resolved_database_url == url


def test_ensure_schema_migrates_and_stamps(tmp_path):
    settings = build_settings(
        tmp_path,
        environment="development",
        database_url=f"sqlite:///{(tmp_path / 'migrated.db').as_posix()}",
    )
    database = Database(settings)
    try:
        database.ensure_schema()
        database.ensure_schema()  # idempotent

        with sqlite3.connect(tmp_path / "migrated.db") as connection:
            revision = connection.execute(
                "SELECT version_num FROM alembic_version"
            ).fetchone()
            tables = {
                row[0]
                for row in connection.execute(
                    "SELECT name FROM sqlite_master WHERE type='table'"
                )
            }
    finally:
        database.dispose()

    assert revision is not None
    assert {"users", "jobs", "job_events", "usage_records", "audit_logs", "settings"} <= tables


def test_ensure_schema_stamps_legacy_database(tmp_path):
    """A database built by create_all has no alembic_version and must be adopted."""
    path = tmp_path / "legacy.db"
    settings = build_settings(
        tmp_path, environment="development", database_url=f"sqlite:///{path.as_posix()}"
    )
    database = Database(settings)
    try:
        database.create_all()
        database.ensure_schema()

        with sqlite3.connect(path) as connection:
            revision = connection.execute(
                "SELECT version_num FROM alembic_version"
            ).fetchone()
            users = connection.execute("SELECT COUNT(*) FROM users").fetchone()[0]
    finally:
        database.dispose()

    assert revision is not None
    assert users == 0
