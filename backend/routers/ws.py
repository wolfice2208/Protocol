"""Роутер WebSocket: личные уведомления и общий канал рынка.

Один эндпоинт, но два режима работы ConnectionManager:
* комната = user_id → targeted-сообщения (только владельцу фильтра);
* broadcast → события рынка для всех открытых вкладок.
"""

from __future__ import annotations

import logging

from fastapi import APIRouter, Query, WebSocket, WebSocketDisconnect

logger = logging.getLogger(__name__)

router = APIRouter(tags=["websocket"])


@router.websocket("/ws/alerts")
async def alerts_socket(websocket: WebSocket, user_id: str = Query("demo-user", min_length=1, max_length=64)) -> None:
    manager = websocket.app.state.manager
    room = user_id.strip() or "demo-user"

    await manager.connect(websocket, room)
    try:
        await websocket.send_json(
            {
                "type": "hello",
                "data": {
                    "user_id": room,
                    "rooms": manager.rooms,
                    "connections": manager.total_connections,
                },
            }
        )
        while True:
            message = await websocket.receive_text()
            if message == "ping":
                await websocket.send_json({"type": "pong", "data": {}})
    except WebSocketDisconnect:
        logger.info("WS клиент %s отключился", room)
    except Exception:  # не даём одному сокету уронить приложение
        logger.exception("Ошибка WebSocket-соединения (%s)", room)
    finally:
        manager.disconnect(websocket, room)
