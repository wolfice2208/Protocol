"""Начальное наполнение watchlist.

Каталог аукциона содержит 2367 позиций — обойти их все в пределах лимита API
нельзя, поэтому в мониторинг по умолчанию попадает компактный набор
(`SEED_ITEMS_LIMIT`): предметы берутся по кругу из всех подкатегорий, чтобы
в ленте были и оружие, и броня, и артефакты, и расходники.

Любой предмет из каталога можно добавить в мониторинг галочкой на экране
«Предметы» или прямо в фильтре.
"""

from __future__ import annotations

import logging
from typing import Any

from sqlalchemy import func, select

from config import get_settings
from models.database import SessionLocal
from models.entities import WatchItem
from services.catalog import get_catalog

logger = logging.getLogger(__name__)

# Если каталога нет — минимальный набор, чтобы приложение не было пустым.
DEFAULT_ITEM_IDS = ["y1q9", "0n9q", "40vn", "zyv9", "9nd0", "ab12", "c3d4", "e5f6"]


def _pick_spread(limit: int) -> list[Any]:
    """Берёт предметы по кругу из всех подкатегорий: широкий охват рынка."""
    catalog = get_catalog()
    buckets: dict[tuple[str, str], list[Any]] = {}
    for item in catalog.all():
        buckets.setdefault((item.group, item.subgroup), []).append(item)

    selected: list[Any] = []
    while len(selected) < limit and any(buckets.values()):
        for key in list(buckets):
            if len(selected) >= limit:
                break
            bucket = buckets[key]
            if bucket:
                selected.append(bucket.pop(0))
        # чистим опустевшие корзины, чтобы цикл завершился
        if not any(buckets.values()):
            break
    return selected


async def seed_watchlist(source: Any) -> int:
    async with SessionLocal() as session:
        count = (await session.execute(select(func.count()).select_from(WatchItem))).scalar_one()
        if count:
            return 0

        settings = get_settings()
        catalog = get_catalog()
        entries: list[dict[str, Any]] = []

        if len(catalog) and settings.seed_items_limit > 0:
            picked = _pick_spread(settings.seed_items_limit)
            entries = [
                {
                    "item_id": item.id,
                    "title": item.title,
                    "category": item.category,
                    "icon_url": item.icon_url,
                    "priority": 100 + index,
                }
                for index, item in enumerate(picked)
            ]
        else:
            catalog_entries = source.catalog() if hasattr(source, "catalog") else []
            if catalog_entries:
                entries = [
                    {
                        "item_id": row["item_id"],
                        "title": row.get("title", ""),
                        "category": row.get("category", ""),
                        "icon_url": row.get("icon_url", ""),
                        "priority": 100 + index,
                    }
                    for index, row in enumerate(catalog_entries)
                ]
            else:
                entries = [
                    {"item_id": item_id, "title": item_id, "category": "", "priority": 100 + index}
                    for index, item_id in enumerate(DEFAULT_ITEM_IDS)
                ]

        session.add_all(WatchItem(**entry) for entry in entries)
        await session.commit()
        logger.info("Watchlist инициализирован: %s предметов", len(entries))
        return len(entries)
