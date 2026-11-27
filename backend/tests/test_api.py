"""Интеграционный тест: поднимает приложение целиком на mock-источнике.

Проверяет сквозной сценарий: обход → лента сделок → фильтр → алерт (БД) →
WebSocket hello → GraphQL → загрузка аватара через Pillow.

Запуск (из каталога backend):  python -m pytest tests/test_api.py
"""

from __future__ import annotations

import io
import os
import shutil
import tempfile
import time
from pathlib import Path

import pytest

# Настройки должны быть выставлены до импорта приложения (engine создаётся при импорте).
# Временная БД лежит в .pytest_tmp рядом с проектом: каталог в .gitignore и удаляется после прогона.
_TMP_ROOT = Path(__file__).resolve().parent.parent / ".pytest_tmp"
_TMP_ROOT.mkdir(parents=True, exist_ok=True)
_tmp_dir = tempfile.mkdtemp(prefix="run-", dir=_TMP_ROOT)
os.environ["DATA_SOURCE"] = "mock"
os.environ["DATABASE_URL"] = f"sqlite+aiosqlite:///{(_TMP_ROOT / Path(_tmp_dir).name / 'test.db').as_posix()}"
os.environ["DEFAULT_MIN_MARGIN_PCT"] = "0"
# Воркер в тестах выключен: обходы запускаем явно, чтобы результат был детерминированным.
os.environ["ENABLE_INGESTION"] = "false"
os.environ["UPLOAD_DIR"] = f"{_tmp_dir}/uploads"
os.environ["MAX_REQUESTS_PER_MINUTE"] = "600"

from fastapi.testclient import TestClient  # noqa: E402
from PIL import Image  # noqa: E402

from main import app  # noqa: E402

HEADERS = {"X-User-Id": "test-user"}


@pytest.fixture(scope="module")
def client():
    """Один клиент на модуль: lifespan (БД, seed, первый обход) выполняется один раз."""
    with TestClient(app) as test_client:
        yield test_client


def _png_bytes() -> bytes:
    image = Image.new("RGB", (640, 480), (30, 120, 200))
    buffer = io.BytesIO()
    image.save(buffer, format="PNG")
    return buffer.getvalue()


def test_health_and_root(client: TestClient) -> None:
    health = client.get("/api/system/health")
    assert health.status_code == 200
    body = health.json()
    assert body["status"] == "ok"
    assert body["data_source"] == "mock"
    assert body["items_tracked"] >= 1

    root = client.get("/")
    assert root.status_code == 200
    assert root.json()["docs"] == "/docs"


def test_deals_after_ingestion(client: TestClient) -> None:
    deals = client.get("/api/deals?limit=100")
    assert deals.status_code == 200
    rows = deals.json()
    assert rows, "после первого обхода mock-источник должен дать лоты"
    first = rows[0]
    assert first["quote"]["buy_price"] > 0
    assert first["quote"]["sell_target"] > 0
    assert "verdict" in first["quote"]

    stats = client.get("/api/deals/stats")
    assert stats.status_code == 200
    summary = stats.json()
    # В статистику попадают все обойдённые предметы, в ленту — только с маржой ≥ 0.
    assert summary["items_tracked"] >= len(rows)


def test_item_detail_and_history(client: TestClient) -> None:
    items = client.get("/api/items").json()
    item_id = items[0]["item_id"]
    detail = client.get(f"/api/items/{item_id}")
    assert detail.status_code == 200
    payload = detail.json()
    assert payload["quote"] is not None
    assert payload["lots"], "в карточке должны быть активные лоты"

    history = client.get(f"/api/items/{item_id}/history")
    assert history.status_code == 200
    assert isinstance(history.json(), list)


def test_catalog_endpoint(client: TestClient) -> None:
    page = client.get("/api/catalog").json()
    assert page["catalog_total"] > 800, "в каталоге должен быть весь ассортимент аукциона"
    assert page["total"] == page["catalog_total"]
    assert len(page["items"]) == page["limit"]
    first = page["items"][0]
    assert first["title"] and first["title"] != first["id"]
    assert first["group"]

    groups = client.get("/api/catalog/groups").json()
    assert groups
    filtered = client.get("/api/catalog", params={"group": first["group"]}).json()
    assert filtered["items"] and all(row["group"] == first["group"] for row in filtered["items"])

    by_search = client.get("/api/catalog", params={"search": first["id"]}).json()
    assert any(row["id"] == first["id"] for row in by_search["items"])

    # Пагинация: вторая страница не пересекается с первой.
    second = client.get("/api/catalog", params={"offset": 50, "limit": 20}).json()
    first_ids = {row["id"] for row in page["items"]}
    assert not (first_ids & {row["id"] for row in second["items"]})

    # Точечная выборка по id — этим пользуются фильтры.
    lookup = client.get("/api/catalog/by-ids", params={"ids": first["id"]}).json()
    assert len(lookup) == 1 and lookup[0]["id"] == first["id"]


def test_bulk_add_and_item_checkbox_filter(client: TestClient) -> None:
    # Берём предмет, по которому уже есть выгодный лот: так тест не зависит
    # от того, попал ли конкретный артефакт в «скипочный» диапазон качества.
    deals = client.get("/api/deals", params={"limit": 100}).json()
    target_id = deals[0]["item_id"]
    target = {"id": target_id}

    # Убираем предмет из мониторинга и добавляем обратно пакетно.
    client.delete(f"/api/items/{target['id']}")
    response = client.post("/api/items/bulk", json={"item_ids": [target["id"]]})
    assert response.status_code == 201
    assert response.json()["added"] == 1

    created = client.post(
        "/api/filters",
        json={
            "name": "Только выбранные предметы",
            "min_margin_pct": 0,
            "min_sales_per_day": 0,
            "max_competition": 1000,
            "category_prefix": "",
            "item_ids": [target["id"]],
            "enabled": True,
        },
        headers=HEADERS,
    )
    assert created.status_code == 201
    assert created.json()["item_ids"] == [target["id"]]

    scan = client.post("/api/system/scan")
    assert scan.status_code == 200

    # Алерт пишется в БД внутри обхода; фоновый обход после bulk может ещё дорабатывать.
    matching: list[dict] = []
    for _ in range(40):
        alerts = client.get("/api/alerts", params={"limit": 200}, headers=HEADERS).json()
        matching = [row for row in alerts if row["filter_id"] == created.json()["id"]]
        if matching:
            break
        time.sleep(0.05)
    assert matching, f"нет алертов: filter={created.json()}, alerts={alerts[:2]}, scan={scan.json()}"
    assert {row["item_id"] for row in matching} == {target["id"]}


def test_filter_creates_targeted_alert(client: TestClient) -> None:
    created = client.post(
        "/api/filters",
        json={
            "name": "Все сделки",
            "min_margin_pct": 0,
            "min_sales_per_day": 0,
            "max_competition": 1000,
            "category_prefix": "",
            "enabled": True,
        },
        headers=HEADERS,
    )
    assert created.status_code == 201

    scan = client.post("/api/system/scan")
    assert scan.status_code == 200
    assert scan.json()["scanned"] >= 1

    alerts = client.get("/api/alerts", headers=HEADERS)
    assert alerts.status_code == 200
    rows = alerts.json()
    assert rows, "фильтр без ограничений должен поймать хотя бы один лот"
    assert rows[0]["user_id"] == "test-user"

    # Чужой пользователь не видит эти алерты (изоляция по user_id).
    other = client.get("/api/alerts", headers={"X-User-Id": "another-user"})
    assert other.json() == []

    unread = client.get("/api/alerts/unread-count", headers=HEADERS).json()
    assert unread["unread"] >= 1


def test_catalog_tier_sorting_and_filter(client: TestClient) -> None:
    """Качество снаряжения: сортировка и фильтр. У артефактов ранга нет — качество в лоте."""
    weapons = client.get("/api/catalog", params={"group": "Оружие", "sort": "tier_desc", "limit": 200}).json()
    values = [item["tier_value"] for item in weapons["items"]]
    known = [value for value in values if value > 0]
    assert known, "у оружия должен быть ранг"
    assert known == sorted(known, reverse=True)

    only_top = client.get("/api/catalog", params={"group": "Оружие", "tier": max(known)}).json()
    assert only_top["total"] > 0
    assert all(item["tier_value"] == max(known) for item in only_top["items"])

    artifacts = client.get("/api/catalog", params={"group": "Артефакты", "limit": 200}).json()
    assert artifacts["items"]
    assert all(item["tier_kind"] == "" for item in artifacts["items"])


def test_artifact_quality_lives_in_lots(client: TestClient) -> None:
    """Качество артефакта роллится на экземпляр: у лотов есть ступень 1–6."""
    artifacts = client.get("/api/deals", params={"category": "artefact", "limit": 200}).json()
    assert artifacts, "в мониторинге должны быть артефакты"
    qualities = {deal["quality"] for deal in artifacts if deal.get("quality")}
    assert qualities, "у артефактных лотов должно быть качество"
    assert qualities <= {1, 2, 3, 4, 5, 6, 7}
    with_label = [deal for deal in artifacts if deal.get("quality_label")]
    assert with_label and with_label[0]["quality_label"]

    best = with_label[0]["quality"]
    filtered = client.get("/api/deals", params={"category": "artefact", "quality": best, "limit": 200}).json()
    assert filtered
    assert all(deal["quality"] == best for deal in filtered)

    # Прокачка +0…+15 и фильтр по диапазонам
    assert any(deal["level"] >= 0 for deal in artifacts)
    band = client.get("/api/deals", params={"category": "artefact", "level_min": 10, "level_max": 15}).json()
    assert all(10 <= deal["level"] <= 15 for deal in band)


def test_filter_delete_keeps_alert_history(client: TestClient) -> None:
    """Удаление фильтра не падает из-за внешнего ключа и не стирает историю алертов."""
    deals = client.get("/api/deals", params={"limit": 50}).json()
    item_id = deals[0]["item_id"]
    created = client.post(
        "/api/filters",
        json={
            "name": "Удаляемый фильтр",
            "min_margin_pct": 0,
            "min_sales_per_day": 0,
            "max_competition": 1000,
            "category_prefix": "",
            "item_ids": [item_id],
            "enabled": True,
        },
        headers=HEADERS,
    ).json()
    client.post("/api/system/scan")

    alerts_before = client.get("/api/alerts", params={"limit": 200}, headers=HEADERS).json()
    assert any(row["filter_id"] == created["id"] for row in alerts_before)

    deleted = client.delete(f"/api/filters/{created['id']}", headers=HEADERS)
    assert deleted.status_code == 204

    alerts_after = client.get("/api/alerts", params={"limit": 200}, headers=HEADERS).json()
    assert len(alerts_after) >= len(alerts_before)
    kept = [row for row in alerts_after if row["filter_id"] is None]
    assert kept, "алерты удалённого фильтра должны остаться с filter_id = None"


def test_websocket_hello(client: TestClient) -> None:
    with client.websocket_connect("/ws/alerts?user_id=test-user") as socket:
        hello = socket.receive_json()
        assert hello["type"] == "hello"
        assert hello["data"]["user_id"] == "test-user"
        socket.send_text("ping")
        pong = socket.receive_json()
        assert pong["type"] == "pong"


def test_graphql_query(client: TestClient) -> None:
    response = client.post(
        "/graphql",
        json={"query": "{ marketStats { itemsTracked dataSource } deals(limit: 3) { itemId marginPct } }"},
    )
    assert response.status_code == 200
    body = response.json()
    assert "errors" not in body, body.get("errors")
    assert body["data"]["marketStats"]["dataSource"] == "mock"
    assert body["data"]["deals"]


def test_avatar_upload_with_pillow(client: TestClient) -> None:
    response = client.post(
        "/api/uploads/avatar",
        files={"file": ("avatar.png", _png_bytes(), "image/png")},
        headers=HEADERS,
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["avatar_url"]
    assert body["avatar_version"] == 1

    # Тип файла проверяется до обработки.
    bad = client.post(
        "/api/uploads/avatar",
        files={"file": ("notes.txt", b"hello", "text/plain")},
        headers=HEADERS,
    )
    assert bad.status_code == 415


def test_bulk_remove_all_items(client: TestClient) -> None:
    """Кнопка «Снять все»: один запрос снимает весь мониторинг."""
    page = client.get("/api/catalog", params={"limit": 200}).json()
    tracked = page["tracked_total"]
    assert tracked > 0
    all_ids = client.get("/api/catalog/ids").json()["ids"]
    assert len(all_ids) == page["catalog_total"]

    response = client.post("/api/items/bulk-remove", json={"item_ids": []})
    assert response.status_code == 200
    body = response.json()
    assert body["removed"] == tracked
    assert body["total_tracked"] == 0

    after = client.get("/api/catalog", params={"limit": 50}).json()
    assert after["tracked_total"] == 0
    assert client.get("/api/deals").json() == []

    # Возвращаем каталог в мониторинг, чтобы состояние оставалось предсказуемым.
    restored = client.post("/api/items/bulk", json={"item_ids": all_ids})
    assert restored.json()["added"] == len(all_ids)
