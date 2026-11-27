"""Общие зависимости FastAPI: сессия БД, пользователь, сервисы приложения."""

from __future__ import annotations

from typing import Annotated

from fastapi import Depends, Header, Request
from sqlalchemy.ext.asyncio import AsyncSession

from models.database import get_session
from services.connections import ConnectionManager
from services.events import EventBus
from services.ingestion import IngestionService

DEFAULT_USER = "demo-user"


async def current_user(
    x_user_id: Annotated[str | None, Header(alias="X-User-Id")] = None,
) -> str:
    """Демо-идентификация.

    В учебном проекте полноценный OAuth не нужен: клиент присылает свой
    идентификатор в заголовке. Именно он используется как «комната» для
    персональных WebSocket-уведомлений.
    """
    value = (x_user_id or DEFAULT_USER).strip()[:64]
    return value or DEFAULT_USER


def get_ingestion(request: Request) -> IngestionService:
    return request.app.state.ingestion


def get_bus(request: Request) -> EventBus:
    return request.app.state.bus


def get_manager(request: Request) -> ConnectionManager:
    return request.app.state.manager


SessionDep = Annotated[AsyncSession, Depends(get_session)]
UserDep = Annotated[str, Depends(current_user)]
IngestionDep = Annotated[IngestionService, Depends(get_ingestion)]
BusDep = Annotated[EventBus, Depends(get_bus)]
ManagerDep = Annotated[ConnectionManager, Depends(get_manager)]
