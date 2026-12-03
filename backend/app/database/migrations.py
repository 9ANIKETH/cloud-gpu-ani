"""Schema bootstrapping.

The Alembic migration tree is the single source of truth for the schema.  At
start-up the application upgrades to ``head``.  Two compatibility paths exist:

* A database created by an older build with ``Base.metadata.create_all`` has
  the tables but no ``alembic_version`` row; it is stamped at head so future
  migrations apply incrementally.
* ``environment=test`` keeps using ``create_all`` so the unit-test suite does
  not pay the cost of running the migration tree for every test.

Migration failures are fatal: serving traffic against a half-migrated schema is
worse than refusing to start.
"""

from __future__ import annotations

import logging
from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import Engine, inspect

from app.core.config import Settings

logger = logging.getLogger(__name__)

BACKEND_ROOT = Path(__file__).resolve().parents[2]


def _alembic_config(settings: Settings) -> Config:
    config = Config(str(BACKEND_ROOT / "alembic.ini"))
    config.set_main_option("script_location", str(BACKEND_ROOT / "migrations"))
    config.set_main_option(
        "sqlalchemy.url", settings.resolved_database_url.replace("%", "%%")
    )
    # Let env.py reuse the exact Settings instance the app booted with.
    config.attributes["settings"] = settings
    return config


def upgrade_to_head(engine: Engine, settings: Settings) -> None:
    config = _alembic_config(settings)
    inspector = inspect(engine)

    has_version_table = inspector.has_table("alembic_version")
    has_app_tables = inspector.has_table("users")

    if not has_version_table and has_app_tables:
        logger.warning(
            "Existing schema without alembic_version detected; stamping at head "
            "before applying future migrations"
        )
        command.stamp(config, "head")

    command.upgrade(config, "head")
    logger.info("Database schema is at Alembic head")
