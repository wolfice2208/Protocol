"""Дополнительный GraphQL-слой (Strawberry), подключённый к React через Apollo.

Смысл: витрина графиков и сводок требует гибких выборок (период, порог маржи,
лимит). GraphQL отдаёт их одним запросом вместо трёх REST-вызовов.
"""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any

import strawberry
from fastapi import Request
from sqlalchemy import select
from strawberry.fastapi import GraphQLRouter
from strawberry.types import Info

from models.database import SessionLocal
from models.entities import PriceSnapshot, as_utc, utcnow


@strawberry.type
class MarketStats:
    items_tracked: int
    deals_total: int
    avg_margin_pct: float
    best_margin_pct: float
    scans_total: int
    last_scan_at: datetime | None
    data_source: str


@strawberry.type
class Deal:
    item_id: str
    title: str
    category: str
    margin_pct: float
    buy_price: float
    sell_target: float
    sales_per_day: float
    competition: int
    verdict: str


@strawberry.type
class PricePoint:
    ts: datetime
    median_price: float
    buy_price: float
    sell_target: float
    lots_count: int


def _ingestion(info: Info) -> Any:
    request: Request = info.context["request"]
    return request.app.state.ingestion


@strawberry.type
class Query:
    @strawberry.field(description="Сводка по рынку и воркеру")
    async def market_stats(self, info: Info) -> MarketStats:
        ingestion = _ingestion(info)
        deals = ingestion.deal_payloads()
        margins = [deal["quote"]["margin_pct"] for deal in deals]
        buy = [deal for deal in deals if deal["quote"]["verdict"] == "buy"]
        return MarketStats(
            items_tracked=len(deals),
            deals_total=len(buy),
            avg_margin_pct=round(sum(margins) / len(margins), 2) if margins else 0.0,
            best_margin_pct=round(max(margins), 2) if margins else 0.0,
            scans_total=ingestion.scans_total,
            last_scan_at=ingestion.last_scan_at,
            data_source=info.context["request"].app.state.settings.data_source,
        )

    @strawberry.field(description="Выгодные лоты с фильтрацией по марже")
    async def deals(self, info: Info, min_margin_pct: float = 0.0, limit: int = 20) -> list[Deal]:
        ingestion = _ingestion(info)
        result: list[Deal] = []
        for payload in ingestion.deal_payloads():
            quote = payload["quote"]
            if quote["margin_pct"] < min_margin_pct:
                continue
            result.append(
                Deal(
                    item_id=payload["item_id"],
                    title=payload["title"],
                    category=payload["category"],
                    margin_pct=quote["margin_pct"],
                    buy_price=quote["buy_price"],
                    sell_target=quote["sell_target"],
                    sales_per_day=quote["sales_per_day"],
                    competition=quote["competition"],
                    verdict=quote["verdict"],
                )
            )
            if len(result) >= limit:
                break
        return result

    @strawberry.field(description="История снимков цены по предмету")
    async def price_history(self, item_id: str, days: int = 7, limit: int = 200) -> list[PricePoint]:
        since = utcnow() - timedelta(days=max(1, days))
        async with SessionLocal() as session:
            rows = await session.execute(
                select(PriceSnapshot)
                .where(PriceSnapshot.item_id == item_id)
                .where(PriceSnapshot.ts >= since)
                .order_by(PriceSnapshot.ts)
                .limit(limit)
            )
            return [
                PricePoint(
                    ts=as_utc(row.ts) or utcnow(),
                    median_price=round(row.median_price, 2),
                    buy_price=round(row.buy_price, 2),
                    sell_target=round(row.sell_target, 2),
                    lots_count=row.lots_count,
                )
                for row in rows.scalars().all()
            ]


schema = strawberry.Schema(query=Query)


def _context_getter(request: Request) -> dict[str, Any]:
    return {"request": request}


graphql_router = GraphQLRouter(schema, context_getter=_context_getter)
