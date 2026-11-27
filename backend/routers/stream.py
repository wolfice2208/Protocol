"""Роутер SSE: поток live-обновлений рынка.

Серверный генератор (раздел 4 курса) держит соединение открытым и отправляет
события по мере поступления из EventBus. Клиент ничего не опрашивает.
"""

from __future__ import annotations

import asyncio
import json
import logging

from fastapi import APIRouter, Request
from fastapi.responses import StreamingResponse

from deps import BusDep

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/stream", tags=["stream"])

HEARTBEAT_SECONDS = 15


@router.get("")
async def stream_events(request: Request, bus: BusDep) -> StreamingResponse:
    async def event_generator():
        queue = await bus.subscribe()
        try:
            # Первое сообщение — сразу, чтобы EventSource зафиксировал соединение.
            yield "event: ready\ndata: {\"status\":\"connected\"}\n\n"
            while True:
                if await request.is_disconnected():
                    break
                try:
                    event = await asyncio.wait_for(queue.get(), timeout=HEARTBEAT_SECONDS)
                except asyncio.TimeoutError:
                    yield ": keep-alive\n\n"
                    continue
                payload = json.dumps(event["data"], ensure_ascii=False, default=str)
                yield f"event: {event['type']}\ndata: {payload}\n\n"
        except asyncio.CancelledError:  # клиент закрыл вкладку
            raise
        finally:
            bus.unsubscribe(queue)
            logger.debug("SSE-клиент отключился, осталось: %s", bus.subscriber_count)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
