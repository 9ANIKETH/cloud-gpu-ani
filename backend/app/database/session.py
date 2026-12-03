"""Engine and session factory creation."""

from __future__ import annotations

import logging
from pathlib import Path
from typing import Iterator

from sqlalchemy import create_engine, event
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import Settings

logger = logging.getLogger(__name__)


class Database:
    """Owns the SQLAlchemy engine and session factory for one application."""

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        url = settings.resolved_database_url

        connect_args: dict = {}
        if settings.is_sqlite:
            connect_args["check_same_thread"] = False
            prefix = "sqlite:///"
            raw = url[len(prefix):]
            if raw and raw != ":memory:":
                Path(raw).parent.mkdir(parents=True, exist_ok=True)

        self.engine: Engine = create_engine(
            url,
            connect_args=connect_args,
            pool_pre_ping=True,
            future=True,
        )

        if settings.is_sqlite:
            # WAL improves concurrent readers (monitoring + scheduler).
            @event.listens_for(self.engine, "connect")
            def _sqlite_pragmas(dbapi_connection, _record):  # noqa: ANN001
                cursor = dbapi_connection.cursor()
                cursor.execute("PRAGMA journal_mode=WAL")
                cursor.execute("PRAGMA foreign_keys=ON")
                cursor.execute("PRAGMA busy_timeout=5000")
                cursor.close()

        self.session_factory = sessionmaker(
            bind=self.engine,
            autoflush=False,
            autocommit=False,
            expire_on_commit=False,
            class_=Session,
        )

    def create_all(self) -> None:
        from app.database.base import Base
        from app import models  # noqa: F401  (register mappers)

        Base.metadata.create_all(bind=self.engine)

    def ensure_schema(self) -> None:
        """Create or migrate the schema.

        Tests use ``create_all`` for speed; every real deployment runs the
        Alembic migration tree so upgrades are explicit and reproducible.
        """
        if self.settings.environment == "test":
            self.create_all()
            return

        from app.database.migrations import upgrade_to_head

        upgrade_to_head(self.engine, self.settings)

    def session(self) -> Session:
        return self.session_factory()

    def dispose(self) -> None:
        self.engine.dispose()

    def ping(self) -> bool:
        try:
            with self.engine.connect() as conn:
                conn.exec_driver_sql("SELECT 1")
            return True
        except Exception:  # pragma: no cover - defensive
            logger.exception("Database ping failed")
            return False


def session_scope(factory: sessionmaker) -> Iterator[Session]:
    session = factory()
    try:
        yield session
    finally:
        session.close()
