"""WebSocket monitoring endpoint (mounted at /ws/monitoring)."""

from __future__ import annotations

from fastapi import APIRouter, Query, WebSocket, WebSocketDisconnect
from sqlalchemy import select

from app.models import ApiKey, User
from app.security.tokens import TokenError, decode_access_token, hash_api_key

router = APIRouter(tags=["WebSocket"])


@router.websocket("/ws/monitoring")
async def websocket_monitoring(
    websocket: WebSocket,
    token: str | None = Query(default=None),
    api_key: str | None = Query(default=None),
) -> None:
    app = websocket.app
    if not token and not api_key:
        await websocket.close(code=4401, reason="Authentication required")
        return

    db = app.state.db.session()
    try:
        user = None
        if api_key:
            record = db.scalar(
                select(ApiKey).where(
                    ApiKey.key_hash == hash_api_key(api_key),
                    ApiKey.revoked_at.is_(None),
                )
            )
            user = db.get(User, record.user_id) if record else None
        elif token:
            try:
                payload = decode_access_token(token, app.state.settings)
                user = db.get(User, payload["sub"])
            except TokenError:
                user = None
        if not user or not user.is_active:
            await websocket.close(code=4401, reason="Invalid credentials")
            return
        role = user.role.value
        user_id = user.id
    finally:
        db.close()

    manager = app.state.ws_manager
    connection = await manager.connect(websocket, user)
    try:
        await manager.send_to(
            connection,
            {
                "type": "hello",
                "data": {
                    "user_id": user_id,
                    "role": role,
                    "scheduler": app.state.scheduler.status(),
                    "gpu": app.state.monitor.status(),
                    "connections": manager.count,
                },
            },
        )
        while True:
            message = await websocket.receive_text()
            if message.strip().lower() in {'"ping"', "ping", "ping"}:
                await manager.send_to(connection, {"type": "pong"})
    except WebSocketDisconnect:
        pass
    except Exception:  # noqa: BLE001
        pass
    finally:
        await manager.disconnect(connection)
