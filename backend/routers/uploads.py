"""Роутер загрузки изображений: аватар пользователя через UploadFile + Pillow.

Pillow нужен не «для галочки»: он выравнивает EXIF-поворот, обрезает по центру
и пережимает в WebP, чтобы в БД и на фронте не лежали мегабайтные фото.
"""

from __future__ import annotations

import hashlib
import io
from pathlib import Path

from fastapi import APIRouter, File, HTTPException, UploadFile, status
from fastapi.responses import FileResponse
from PIL import Image, ImageOps, UnidentifiedImageError
from sqlalchemy import select

from config import get_settings
from deps import SessionDep, UserDep
from models.entities import Profile
from models.schemas import ProfileOut

router = APIRouter(prefix="/uploads", tags=["uploads"])

ALLOWED_TYPES = {"image/jpeg", "image/png", "image/webp", "image/gif", "image/bmp"}


def _safe_name(user_id: str) -> str:
    """Имя файла не должно зависеть от ввода пользователя (path traversal)."""
    return hashlib.sha256(user_id.encode("utf-8")).hexdigest()[:16]


def _avatar_url(user_id: str, version: int) -> str:
    prefix = get_settings().api_prefix
    return f"{prefix}/uploads/avatar/{user_id}?v={version}"


@router.post("/avatar", response_model=ProfileOut)
async def upload_avatar(
    session: SessionDep,
    user: UserDep,
    file: UploadFile = File(..., description="JPEG/PNG/WebP до 5 МБ"),
) -> ProfileOut:
    settings = get_settings()
    if file.content_type not in ALLOWED_TYPES:
        raise HTTPException(status_code=415, detail=f"Неподдерживаемый тип: {file.content_type}")

    data = await file.read()
    if not data:
        raise HTTPException(status_code=400, detail="Пустой файл")
    if len(data) > settings.max_upload_bytes:
        raise HTTPException(status_code=413, detail="Файл больше допустимого размера")

    try:
        image = Image.open(io.BytesIO(data))
        image.load()
    except (UnidentifiedImageError, OSError) as exc:
        raise HTTPException(status_code=400, detail="Не удалось прочитать изображение") from exc

    image = ImageOps.exif_transpose(image)
    if image.mode not in ("RGB", "RGBA"):
        image = image.convert("RGB")
    elif image.mode == "RGBA":
        background = Image.new("RGB", image.size, (14, 16, 22))
        background.paste(image, mask=image.split()[-1])
        image = background

    size = settings.avatar_size
    image = ImageOps.fit(image, (size, size), method=Image.Resampling.LANCZOS)

    settings.ensure_dirs()
    path = Path(settings.upload_dir) / f"{_safe_name(user)}.webp"
    image.save(path, format="WEBP", quality=85, method=6)

    profile = (await session.execute(select(Profile).where(Profile.user_id == user))).scalar_one_or_none()
    if profile is None:
        profile = Profile(user_id=user)
        session.add(profile)
    profile.avatar_path = str(path)
    profile.avatar_version = (profile.avatar_version or 0) + 1
    await session.commit()
    await session.refresh(profile)

    return ProfileOut(
        user_id=profile.user_id,
        display_name=profile.display_name,
        avatar_url=_avatar_url(profile.user_id, profile.avatar_version),
        avatar_version=profile.avatar_version,
    )


@router.get("/avatar/{user_id}")
async def get_avatar(user_id: str, session: SessionDep) -> FileResponse:
    profile = (await session.execute(select(Profile).where(Profile.user_id == user_id))).scalar_one_or_none()
    if profile is None or not profile.avatar_path or not Path(profile.avatar_path).exists():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Аватар не загружен")
    return FileResponse(profile.avatar_path, media_type="image/webp")


@router.get("/profile", response_model=ProfileOut)
async def get_profile(session: SessionDep, user: UserDep) -> ProfileOut:
    profile = (await session.execute(select(Profile).where(Profile.user_id == user))).scalar_one_or_none()
    if profile is None:
        return ProfileOut(user_id=user, display_name="", avatar_url=None, avatar_version=0)
    has_avatar = bool(profile.avatar_path and Path(profile.avatar_path).exists())
    return ProfileOut(
        user_id=profile.user_id,
        display_name=profile.display_name,
        avatar_url=_avatar_url(profile.user_id, profile.avatar_version) if has_avatar else None,
        avatar_version=profile.avatar_version,
    )
