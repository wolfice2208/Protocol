"""Конфигурация приложения.

Все значения читаются из переменных окружения / файла .env (pydantic-settings).
CORS-источники задаются строкой через запятую, чтобы их можно было менять
без правки кода (требование темы 1.2).
"""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=BASE_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    # --- Приложение ---
    app_name: str = "Протокол"
    app_version: str = "1.1.0"
    # User-Agent должен быть ASCII: HTTP-заголовки не умеют кириллицу.
    user_agent: str = "Protokol/1.1 (stalzone-auction-monitor)"
    debug: bool = False
    api_prefix: str = "/api"

    # --- Источник данных: mock | demo | live ---
    # mock — синтетические данные, работает без сети (страховка на защите);
    # demo — официальный demo API STALZONE (dapi), публичные токены из документации;
    # live — production API (eapi) с токеном, выданным EXBO после регистрации приложения.
    data_source: Literal["mock", "demo", "live"] = "mock"

    stalzone_api_base: str = "https://eapi.stalcraft.net"
    stalzone_demo_base: str = "https://dapi.stalzone.com"
    stalzone_region: str = "RU"
    stalzone_app_token: str = ""
    stalzone_client_id: str = ""
    stalzone_client_secret: str = ""
    # scope запрашивается у EXBO вместе с доступом к приложению;
    # для большинства кейсов достаточно выдать готовый app-токен.
    stalzone_scope: str = ""
    stalzone_token_url: str = ""  # по умолчанию <base>/oauth/token
    stalzone_timeout_seconds: float = 15.0

    # --- Сеть / CORS ---
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    # --- База данных ---
    database_url: str = ""
    data_dir: Path = BASE_DIR / "data"
    upload_dir: Path = BASE_DIR / "data" / "uploads"

    # --- Каталог предметов ---
    # Собран из официальной базы EXBO (stalzone-database): названия, группы, иконки.
    catalog_file: Path = BASE_DIR / "catalog.json"
    catalog_meta_file: Path = BASE_DIR / "catalog_meta.json"
    icon_base_url: str = "https://raw.githubusercontent.com/EXBO-Studio/stalzone-database/main"
    # Сколько id можно запросить одним вызовом /catalog/by-ids.
    catalog_lookup_limit: int = 300
    # Стартовый watchlist: сколько предметов из каталога брать в мониторинг.
    # Каталог целиком (2367 позиций) обойти в пределах лимита API нельзя,
    # поэтому по умолчанию отслеживается компактный набор из всех групп.
    seed_items_limit: int = 120

    # --- Экономика аукциона ---
    # Комиссия аукциона в долях (0.05 = 5%). Значение проверяйте в игре:
    # оно вынесено в .env именно потому, что может меняться.
    fee_pct: float = 0.05
    # Минимальная маржа, при которой лот считается кандидатом на перепродажу.
    default_min_margin_pct: float = 15.0
    # Окно истории продаж для расчёта медианы/перцентиля.
    history_window_days: int = 7
    history_limit: int = 200
    lots_limit: int = 50
    # «Конкуренты» — лоты в пределах этого отклонения от лучшей цены.
    competition_tolerance: float = 0.05

    # --- Ingestion ---
    enable_ingestion: bool = True
    scan_interval_seconds: int = 45
    max_requests_per_minute: int = 180
    http_retries: int = 3
    # История продаж меняется медленно: обновляем её не на каждом обходе,
    # чтобы не тратить лимит запросов (лоты обновляются всегда).
    history_refresh_seconds: int = 180
    # Сколько предметов обходить за один проход. Если в мониторинге больше
    # (каталог — 2367 позиций), воркер идёт по кругу: сначала те, что дольше
    # всех не обновлялись. Так лимит API никогда не превышается.
    max_items_per_scan: int = 120

    # --- Доп. технологии ---
    enable_graphql: bool = True
    max_upload_bytes: int = 5 * 1024 * 1024
    avatar_size: int = 256

    @field_validator("fee_pct")
    @classmethod
    def _check_fee(cls, value: float) -> float:
        if not 0 <= value < 1:
            raise ValueError("fee_pct должен быть в диапазоне [0, 1)")
        return value

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def resolved_database_url(self) -> str:
        if self.database_url:
            return self.database_url
        return f"sqlite+aiosqlite:///{(self.data_dir / 'app.db').as_posix()}"

    @property
    def resolved_api_base(self) -> str:
        return self.stalzone_demo_base if self.data_source == "demo" else self.stalzone_api_base

    @property
    def resolved_token_url(self) -> str:
        if self.stalzone_token_url:
            return self.stalzone_token_url
        return f"{self.resolved_api_base.rstrip('/')}/oauth/token"

    def ensure_dirs(self) -> None:
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.upload_dir.mkdir(parents=True, exist_ok=True)


@lru_cache
def get_settings() -> Settings:
    return Settings()
