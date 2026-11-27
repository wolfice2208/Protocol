"""Полная проверка работоспособности API на живом сервере.

Запуск (при запущенном backend):
    python tools/check_all.py
    python tools/check_all.py --api http://127.0.0.1:8000

Скрипт проходит по всем группам функций, печатает OK/FAIL и в конце итог.
Ничего не удаляет из вашего watchlist: тестовый предмет добавляется и снимается обратно.
"""

from __future__ import annotations

import argparse
import io
import json
import sys

import httpx
from PIL import Image

USER = {"X-User-Id": "smoke-check"}
RESULTS: list[tuple[str, bool, str]] = []


def check(name: str, condition: bool, details: str = "") -> None:
    RESULTS.append((name, condition, details))
    mark = "OK  " if condition else "FAIL"
    print(f"{mark} {name}" + (f" — {details}" if details and not condition else ""))


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--api", default="http://127.0.0.1:8020")
    parser.add_argument("--graphql", default="")
    args = parser.parse_args()
    api = args.api.rstrip("/")
    graphql = args.graphql or f"{api}/graphql"

    with httpx.Client(timeout=60, base_url=api, headers=USER) as c:
        # --- system ---
        health = c.get("/api/system/health")
        check("health", health.status_code == 200 and health.json()["status"] == "ok", health.text[:120])

        config = c.get("/api/system/config")
        check("system/config", config.status_code == 200 and "data_source" in config.json())

        # --- catalog ---
        page = c.get("/api/catalog", params={"limit": 20}).json()
        check("catalog: пагинация", page["catalog_total"] > 0 and len(page["items"]) == 20)
        check("catalog: цена у предметов", all(item["base_price"] > 0 for item in page["items"]))

        meta = c.get("/api/catalog/meta").json()
        check("catalog/meta", bool(meta.get("fetched_at")) and meta.get("items", 0) > 0)

        groups = c.get("/api/catalog/groups").json()
        check("catalog/groups", len(groups) > 0)

        search = c.get("/api/catalog", params={"search": page["items"][0]["title"][:4]}).json()
        check("catalog: поиск", search["total"] >= 1)

        by_price = c.get("/api/catalog", params={"sort": "price_desc", "limit": 5}).json()["items"]
        prices = [item["base_price"] for item in by_price]
        check("catalog: сортировка по цене", prices == sorted(prices, reverse=True))

        weapons = c.get("/api/catalog", params={"group": "Оружие", "sort": "tier_desc", "limit": 20}).json()
        tiers = [item["tier_value"] for item in weapons["items"] if item["tier_value"] > 0]
        check("catalog: сортировка по качеству", bool(tiers) and tiers == sorted(tiers, reverse=True))

        tier_target = max(tiers) if tiers else 1
        filtered = c.get("/api/catalog", params={"group": "Оружие", "tier": tier_target}).json()
        check(
            "catalog: фильтр по качеству",
            filtered["total"] > 0 and all(item["tier_value"] == tier_target for item in filtered["items"]),
        )

        ids_payload = c.get("/api/catalog/ids", params={"group": "Артефакты"}).json()
        check("catalog/ids", ids_payload["total"] > 0 and len(ids_payload["ids"]) == ids_payload["total"])

        lookup = c.get("/api/catalog/by-ids", params={"ids": page["items"][0]["id"]}).json()
        check("catalog/by-ids", len(lookup) == 1 and lookup[0]["id"] == page["items"][0]["id"])

        # --- deals ---
        deals = c.get("/api/deals", params={"limit": 300}).json()
        check("deals: лента", len(deals) > 0)

        stats = c.get("/api/deals/stats").json()
        check(
            "deals/stats",
            stats["items_tracked"] > 0 and "items_with_data" in stats and "deals_total" in stats,
        )

        artifacts = [d for d in deals if (d.get("category") or "").startswith("artefact/")]
        check("deals: артефакты в ленте", bool(artifacts))
        qualities = {d["quality"] for d in artifacts if d.get("quality")}
        check("deals: качество артефактов", bool(qualities))
        levels = {d["level"] for d in artifacts if d.get("quality")}
        check("deals: прокачка артефактов", bool(levels))

        if qualities:
            one_quality = sorted(qualities)[0]
            q_filtered = c.get("/api/deals", params={"quality": one_quality, "limit": 300}).json()
            check(
                "deals: фильтр по качеству",
                bool(q_filtered) and all(d["quality"] == one_quality for d in q_filtered),
            )
        else:
            check("deals: фильтр по качеству", False, "нет артефактов с качеством")

        band = c.get("/api/deals", params={"level_min": 10, "level_max": 15, "limit": 300}).json()
        check(
            "deals: фильтр по прокачке 10–15",
            all(10 <= d.get("level", 0) <= 15 for d in band),
            f"лотов в диапазоне: {len(band)}",
        )

        buy_only = c.get("/api/deals", params={"verdict": "buy", "limit": 300}).json()
        check("deals: фильтр по вердикту", all(d["quote"]["verdict"] == "buy" for d in buy_only))

        # --- items: detail / history / refresh ---
        item_id = deals[0]["item_id"]
        detail = c.get(f"/api/items/{item_id}").json()
        check("item: карточка", detail["quote"] is not None and len(detail["lots"]) > 0)
        history = c.get(f"/api/items/{item_id}/history").json()
        check("item: история цены", isinstance(history, list) and len(history) >= 1)
        refresh = c.post(f"/api/items/{item_id}/refresh")
        check("item: обновление", refresh.status_code == 202)

        # --- items: bulk add / remove (с восстановлением состояния) ---
        tracked_page = c.get("/api/catalog", params={"tracked_only": True, "limit": 5}).json()
        probe_id = tracked_page["items"][0]["id"] if tracked_page["items"] else page["items"][0]["id"]
        before = c.get("/api/catalog", params={"limit": 1}).json()["tracked_total"]
        c.delete(f"/api/items/{probe_id}")
        after_delete = c.get("/api/catalog", params={"limit": 1}).json()["tracked_total"]
        added = c.post("/api/items/bulk", json={"item_ids": [probe_id]}).json()
        after_add = c.get("/api/catalog", params={"limit": 1}).json()["tracked_total"]
        check(
            "items: удаление + пакетное добавление",
            after_delete == before - 1 and after_add == before and added["added"] == 1,
        )

        # --- filters & alerts ---
        rule = c.post(
            "/api/filters",
            json={
                "name": "smoke-check",
                "min_margin_pct": 0,
                "min_sales_per_day": 0,
                "max_competition": 1000,
                "category_prefix": "",
                "item_ids": [item_id],
                "enabled": True,
            },
        )
        check("filters: создание", rule.status_code == 201)
        rule_id = rule.json()["id"]

        listed = c.get("/api/filters").json()
        check("filters: список", any(r["id"] == rule_id for r in listed))

        c.post("/api/system/scan")
        alerts = c.get("/api/alerts", params={"limit": 200}).json()
        check("alerts: список", isinstance(alerts, list))
        unread = c.get("/api/alerts/unread-count").json()
        check("alerts: счётчик", "unread" in unread)

        if alerts:
            marked = c.post(f"/api/alerts/{alerts[0]['id']}/read")
            check("alerts: прочитано", marked.status_code == 200 and marked.json()["is_read"])
        c.post("/api/alerts/read-all")
        check("alerts: прочитать все", c.get("/api/alerts/unread-count").json()["unread"] == 0)

        check("filters: удаление", c.delete(f"/api/filters/{rule_id}").status_code == 204)

        # --- uploads (Pillow) ---
        buffer = io.BytesIO()
        Image.new("RGB", (320, 240), (40, 120, 200)).save(buffer, format="PNG")
        upload = c.post(
            "/api/uploads/avatar",
            files={"file": ("avatar.png", buffer.getvalue(), "image/png")},
        )
        check("uploads: аватар", upload.status_code == 200 and upload.json()["avatar_url"])
        profile = c.get("/api/uploads/profile").json()
        check("uploads: профиль", profile["avatar_url"] is not None)
        bad = c.post("/api/uploads/avatar", files={"file": ("x.txt", b"hi", "text/plain")})
        check("uploads: отказ для не-картинки", bad.status_code == 415)

        # --- SSE ---
        sse_ok = False
        sse_details = ""
        try:
            with c.stream("GET", "/api/stream", timeout=20) as response:
                for line in response.iter_lines():
                    if line.startswith("event: ready"):
                        sse_ok = True
                        break
        except Exception as exc:  # noqa: BLE001
            sse_details = str(exc)[:80]
        check("stream: SSE подключается", sse_ok, sse_details)

        # --- GraphQL ---
        gql = c.post(
            graphql,
            json={"query": "{ marketStats { itemsTracked dataSource } deals(limit: 3) { itemId marginPct } }"},
        )
        body = gql.json() if gql.status_code == 200 else {}
        check(
            "graphql: запрос",
            gql.status_code == 200 and "errors" not in body and body.get("data", {}).get("deals"),
            json.dumps(body)[:120],
        )

        # --- scan ---
        scan = c.post("/api/system/scan").json()
        check("system/scan", scan["scanned"] > 0)

        health2 = c.get("/api/system/health").json()
        check(
            "health после нагрузки",
            health2["status"] == "ok" and health2["scans_total"] >= 2,
            json.dumps(health2)[:120],
        )

    failed = [row for row in RESULTS if not row[1]]
    print()
    print(f"итого: {len(RESULTS) - len(failed)}/{len(RESULTS)} проверок прошли")
    if failed:
        print("провалились:")
        for name, _, details in failed:
            print(f"  - {name}: {details}")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
