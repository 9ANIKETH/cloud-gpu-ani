"""WebSocket connection manager for monitoring and job updates."""

from __future__ import annotations

import asyncio
import logging
from dataclasses import dataclass, field
from typing import Any

from fastapi import WebSocket

logger = logging.getLogger(__name__)


@dataclass
class Connection:
    websocket: WebSocket
    user_id: str
    role: str
    is_admin: bool
    subscriptions: set[str] = field(default_factory=set)


class ConnectionManager:
    def __init__(self) -> None:
        self._connections: list[Connection] = []
        self._lock = asyncio.Lock()

    async def connect(self, websocket: WebSocket, user) -> Connection:  # noqa: ANN001
        await websocket.accept()
        connection = Connection(
            websocket=websocket,
            user_id=user.id,
            role=user.role.value,
            is_admin=user.role.value == "admin",
            subscriptions={"gpu", "jobs"},
        )
        async with self._lock:
            self._connections.append(connection)
        logger.info("WebSocket connected user=%s", user.id)
        return connection

    async def disconnect(self, connection: Connection) -> None:
        async with self._lock:
            if connection in self._connections:
                self._connections.remove(connection)
        logger.info("WebSocket disconnected user=%s", connection.user_id)

    async def broadcast(self, payload: dict[str, Any]) -> None:
        async with self._lock:
            connections = list(self._connections)
        if not connections:
            return

        target_user = payload.get("user_id")
        dead: list[Connection] = []
        for conn in connections:
            if target_user and not conn.is_admin and conn.user_id != target_user:
                continue
            try:
                await conn.websocket.send_json(payload)
            except Exception:  # noqa: BLE001
                dead.append(conn)
        if dead:
            async with self._lock:
                for conn in dead:
                    if conn in self._connections:
                        self._connections.remove(conn)

    async def send_to(self, connection: Connection, payload: dict[str, Any]) -> None:
        try:
            await connection.websocket.send_json(payload)
        except Exception:  # noqa: BLE001
            await self.disconnect(connection)

    @property
    def count(self) -> int:
        return len(self._connections)

    async def close_all(self) -> None:
        async with self._lock:
            connections = list(self._connections)
            self._connections.clear()
        for conn in connections:
            try:
                await conn.websocket.close(code=1001)
            except Exception:  # noqa: BLE001
                pass
