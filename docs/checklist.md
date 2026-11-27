# Соответствие финальному заданию (тема 6.2)

Проверка по критериальному листу на 40 баллов и обязательным требованиям.
Дата проверки: 26.11.2026. Версия проекта: 1.1.0.

## Обязательные требования

| № | Требование задания | Статус | Где смотреть |
|---|---|---|---|
| 1 | Backend на FastAPI со структурой `main.py`, `config.py`, `models/`, `routers/` | ✅ | `backend/main.py`, `backend/config.py`, `backend/models/`, `backend/routers/` |
| 2 | Минимум одна real-time технология (WebSocket или SSE) | ✅ обе | SSE: `backend/routers/stream.py` → `GET /api/stream`; WS: `backend/routers/ws.py` → `/ws/alerts` |
| 3 | React-фронтенд, подключённый к backend, live-обновления без перезагрузки | ✅ | `frontend/src/`, SSE-хук в `frontend/src/hooks.ts`, лента обновляется по событиям |
| 4 | Минимум 3 связанных экрана/компонента | ✅ 5 экранов | `frontend/src/App.tsx`: `/`, `/items`, `/items/:id`, `/alerts`, `/analytics` |
| 5 | CORS настроен корректно через `.env` | ✅ | `CORS_ORIGINS` в `backend/.env`, `config.py` → `cors_origin_list`, `CORSMiddleware` в `main.py` |

Проверка CORS (фактический вывод):

```
Origin: http://127.0.0.1:5180  -> 200, Access-Control-Allow-Origin: http://127.0.0.1:5180
Origin: http://localhost:5180  -> 200, Access-Control-Allow-Origin: http://localhost:5180
Origin: http://evil.example    -> 400, заголовка нет
```

## Дополнительные требования (по плану)

| Требование | Статус | Где смотреть |
|---|---|---|
| GraphQL через Strawberry + Apollo Client | ✅ | `backend/routers/graphql_api.py` → `/graphql`; `frontend/src/pages/AnalyticsPage.tsx`, Apollo в `api.ts` |
| Загрузка и обработка изображений: UploadFile + Pillow | ✅ | `backend/routers/uploads.py` → `POST /api/uploads/avatar` (WebP 256×256) |
| Личные (targeted) уведомления отдельно от broadcast | ✅ | `ConnectionManager` с комнатами по `user_id`; `send_to_room()` vs `broadcast()` в `services/connections.py` |

## Критериальный лист (40 баллов)

| Критерий | Баллы | Что сделано | Как проверить |
|---|---|---|---|
| Backend: структура и работоспособность | 10 | `main.py/config.py/models/routers`, запуск без ошибок, CORS из `.env`, health-check | `GET /api/system/health` → `{"status":"ok"}`; `backend/.venv/Scripts/python -m pytest` — 28 тестов |
| Backend: real-time технология | 10 | SSE-генератор + WebSocket с `ConnectionManager` и комнатами, heartbeat, переподключение | `GET /api/stream` отдаёт `event: ready` и поток `deal`/`scan`; `/ws/alerts` отвечает `hello` |
| Frontend: подключение к backend | 10 | 5 экранов на реальных данных: каталог, лента, карточка, фильтры/алерты, аналитика | `npm run dev` или собранный `dist`; проверены сценарии «каталог → галочки → фильтр → алерт» |
| Frontend: real-time функциональность | 6 | обновления ленты по SSE, алерты по WS, две вкладки синхронны | Открыть две вкладки, нажать «Обновить сейчас» — обе обновляются без перезагрузки |
| Защита проекта | 4 | речь 3–5 минут, объяснение архитектуры и выбора технологий, ответы на вопросы | `docs/defense.md` |

## Как проверяющему запустить

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\python -m pip install -r requirements.txt
.\.venv\Scripts\python -m uvicorn main:app --port 8000
```

```powershell
cd frontend
python -m http.server 5173 --bind 127.0.0.1 --directory dist
```

Открыть `http://127.0.0.1:5173`. Либо в папке «Финальный проект» — `.\запустить.ps1`.

## Результаты проверок на сдаче

- `pytest`: **28 тестов** — пройдены (модель цены, каталог, интеграционные сценарии).
- смоук-тест API (`backend/tools/check_all.py`): **38 проверок** — пройдены.
- каталог: **1127** предметов, **1016** с реальными ценами, максимум 550 млн ₽.
- эндпоинтов в OpenAPI: **28**.

## Многопользовательский сценарий (для защиты)

1. Открыть две вкладки на «Ленте сделок» — обе получают `deal`/`scan` по SSE, метка «онлайн».
2. Во второй вкладке сменить пользователя (кнопка профиля → id) — алерты и фильтры у неё свои.
3. Создать фильтр в первой вкладке с низкой маржой и галочками на 2–3 предмета.
4. Дождаться обхода — алерт приходит **только** в первую вкладку (WS-комната `user_id`),
   вторая остаётся пустой. Это доказывает targeted-уведомления, а не broadcast.

## Что сдавать

- папку «Финальный проект» (backend + frontend + docs) или её архив `Финальный проект.zip`;
- этот чек-лист, `docs/plan.md` (план из темы 6.1) и `docs/defense.md` (речь);
- устную защиту 3–5 минут по `docs/defense.md`.

## Честные оговорки

- По умолчанию `DATA_SOURCE=mock`: данные детерминированы и работают без токена. Переключение на
  официальный API — `DATA_SOURCE=demo` или `live` + `STALZONE_APP_TOKEN` в `backend/.env`.
- Цены каталога — снимок публичного агрегатора аукциона на 26.11.2026 (дата видна в интерфейсе);
  в live/demo режиме лоты и история берутся из официального API STALZONE.
- Приложение только читает рынок: ставки и покупки не выполняются — это требование API и правил игры.
