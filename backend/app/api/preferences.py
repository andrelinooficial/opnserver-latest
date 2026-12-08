from __future__ import annotations

import base64
import re
import uuid
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import get_db
from app.core.security import (
    SESSION_COOKIE_NAME,
    require_active_session,
    verify_session_token,
)
from app.models.settings import AppSetting, AuditLog, UserPreference
from app.schemas.preferences import UserPreferenceOut, UserPreferenceUpdate

router = APIRouter(prefix="/system", tags=["system"])

_WALLPAPER_DATA_RE = re.compile(
    r"^data:image/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=\s]+)$",
    re.IGNORECASE,
)
_SAFE_FILENAME_RE = re.compile(r"^[a-zA-Z0-9._-]+$")
_MAX_WALLPAPER_BYTES = 5 * 1024 * 1024
_MAX_AVATAR_BYTES = 2 * 1024 * 1024
_AVATAR_FORBIDDEN_MARKERS = (b"<script", b"<?php", b"<!doctype html", b"<html")


def _wallpapers_dir() -> Path:
    return settings.opnserver_db_path.parent / "wallpapers"


def _avatars_dir() -> Path:
    return settings.opnserver_db_path.parent / "avatars"


def _normalize_avatar_key(username: str) -> str:
    raw = username.strip()
    if raw.startswith(".\\"):
        raw = raw[2:]
    elif "\\" in raw:
        raw = raw.split("\\", 1)[1]
    elif "@" in raw:
        raw = raw.split("@", 1)[0]
    cleaned = re.sub(r"[^a-zA-Z0-9._-]", "", raw.lower())
    return cleaned or "opnserver"


def _validate_image_magic_bytes(raw_bytes: bytes, ext: str) -> bool:
    """Valida a assinatura binária (magic bytes) e bloqueia marcadores de script."""
    head = raw_bytes[:4096].lower()
    if any(marker in head for marker in _AVATAR_FORBIDDEN_MARKERS):
        return False

    if ext == "png":
        return raw_bytes.startswith(b"\x89PNG\r\n\x1a\n") and b"IHDR" in raw_bytes[:32]
    if ext in ("jpg", "jpeg"):
        return len(raw_bytes) > 16 and raw_bytes.startswith(b"\xff\xd8\xff")
    if ext == "webp":
        return len(raw_bytes) > 16 and raw_bytes[:4] == b"RIFF" and raw_bytes[8:12] == b"WEBP"
    return False


def _resolve_actor_username(request: Request, fallback: str = "opnserver") -> str:
    """Obtém o usuário da sessão assinada quando disponível; caso contrário usa fallback."""
    token = request.cookies.get(SESSION_COOKIE_NAME, "")
    session = verify_session_token(token)
    if session and isinstance(session.get("sub"), str) and session["sub"].strip():
        return session["sub"].strip()
    return fallback.strip() or "opnserver"


def _get_app_setting(db: Session, key: str, default: str) -> str:
    row = db.execute(select(AppSetting).where(AppSetting.key == key)).scalar_one_or_none()
    return row.value if row and row.value else default


def _set_app_setting(
    db: Session, key: str, value: str, category: str, updated_by: str
) -> None:
    row = db.execute(select(AppSetting).where(AppSetting.key == key)).scalar_one_or_none()
    if row is None:
        db.add(
            AppSetting(
                key=key,
                value=value,
                category=category,
                updated_by=updated_by,
            )
        )
    else:
        row.value = value
        row.updated_by = updated_by


@router.get(
    "/preferences",
    response_model=UserPreferenceOut,
    dependencies=[Depends(require_active_session)],
)
def get_preferences(
    request: Request,
    username: str = "opnserver",
    db: Session = Depends(get_db),
) -> UserPreferenceOut:
    """Retorna as preferências visuais do usuário armazenadas no SQLite."""
    actor = _resolve_actor_username(request, username)
    pref = db.execute(
        select(UserPreference).where(UserPreference.ad_username == actor)
    ).scalar_one_or_none()

    default_wp = _get_app_setting(
        db, "ui.default_wallpaper", "/images/wallpapers/bg01.jpg"
    )
    if default_wp == "/images/background.jpg":
        default_wp = "/images/wallpapers/bg01.jpg"

    if pref is None:
        return UserPreferenceOut(
            ad_username=actor,
            wallpaper_url=default_wp,
            theme_mode="light",
            desktop_layout_json=None,
        )

    return UserPreferenceOut(
        ad_username=pref.ad_username,
        wallpaper_url=pref.wallpaper_url,
        theme_mode=pref.theme_mode,
        desktop_layout_json=pref.desktop_layout_json,
    )


@router.put(
    "/preferences",
    response_model=UserPreferenceOut,
    dependencies=[Depends(require_active_session)],
)
def update_preferences(
    payload: UserPreferenceUpdate,
    request: Request,
    username: str = "opnserver",
    db: Session = Depends(get_db),
) -> UserPreferenceOut:
    """Salva as preferências visuais no SQLite e registra auditoria."""
    actor = _resolve_actor_username(request, username)
    pref = db.execute(
        select(UserPreference).where(UserPreference.ad_username == actor)
    ).scalar_one_or_none()

    if pref is None:
        pref = UserPreference(
            ad_username=actor,
            wallpaper_url=payload.wallpaper_url,
            theme_mode=payload.theme_mode,
            desktop_layout_json=payload.desktop_layout_json,
        )
        db.add(pref)
    else:
        pref.wallpaper_url = payload.wallpaper_url
        pref.theme_mode = payload.theme_mode
        pref.desktop_layout_json = payload.desktop_layout_json

    db.add(
        AuditLog(
            username=actor,
            module="system",
            operation="update_preferences",
            target=actor,
            result="success",
            source_ip=request.client.host if request.client else None,
        )
    )
    db.commit()
    db.refresh(pref)

    return UserPreferenceOut(
        ad_username=pref.ad_username,
        wallpaper_url=pref.wallpaper_url,
        theme_mode=pref.theme_mode,
        desktop_layout_json=pref.desktop_layout_json,
    )


@router.get("/appearance")
def get_appearance(
    request: Request,
    username: str = "opnserver",
    db: Session = Depends(get_db),
) -> dict[str, str | bool]:
    """Retorna as preferências visuais da interface armazenadas no SQLite."""
    lock_wp = _get_app_setting(
        db, "ui.lock_wallpaper", "/images/wallpapers/bg02.jpg"
    )
    if lock_wp == "/images/background-lock.jpg":
        lock_wp = "/images/wallpapers/bg02.jpg"

    avatar_key = _normalize_avatar_key(username)
    avatar_url = _get_app_setting(db, f"ui.avatar.{avatar_key}", "")
    admin_avatar_url = _get_app_setting(db, "ui.avatar.opnserver", "")

    language = _get_app_setting(db, "ui.language", "en-US")
    if language not in ("en-US", "pt-BR"):
        language = "en-US"

    token = request.cookies.get(SESSION_COOKIE_NAME, "")
    if verify_session_token(token) is None:
        return {
            "lockWallpaperUrl": lock_wp,
            "avatarUrl": avatar_url,
            "adminAvatarUrl": admin_avatar_url,
            "language": language,
        }

    default_wp = _get_app_setting(
        db, "ui.default_wallpaper", "/images/wallpapers/bg01.jpg"
    )
    if default_wp == "/images/background.jpg":
        default_wp = "/images/wallpapers/bg01.jpg"
    show_watermark = _get_app_setting(db, "ui.show_watermark", "1") != "0"
    start_menu_style = _get_app_setting(db, "ui.start_menu_style", "standard")
    if start_menu_style not in ("standard", "minimal"):
        start_menu_style = "standard"
    return {
        "lockWallpaperUrl": lock_wp,
        "defaultWallpaperUrl": default_wp,
        "showWatermark": show_watermark,
        "startMenuStyle": start_menu_style,
        "avatarUrl": avatar_url,
        "adminAvatarUrl": admin_avatar_url,
        "language": language,
    }


class StartMenuStyleUpdate(BaseModel):
    startMenuStyle: Literal["standard", "minimal"]


@router.put(
    "/appearance/start-menu",
    dependencies=[Depends(require_active_session)],
)
def update_start_menu_style(
    payload: StartMenuStyleUpdate,
    request: Request,
    username: str = "opnserver",
    db: Session = Depends(get_db),
) -> dict[str, str]:
    """Atualiza o estilo do Menu Iniciar (padrão ou minimalista) no SQLite."""
    actor = _resolve_actor_username(request, username)
    _set_app_setting(
        db,
        "ui.start_menu_style",
        payload.startMenuStyle,
        "ui",
        actor,
    )
    db.add(
        AuditLog(
            username=actor,
            module="system",
            operation="update_start_menu_style",
            target="ui.start_menu_style",
            result="success",
            source_ip=request.client.host if request.client else None,
        )
    )
    db.commit()
    return {"startMenuStyle": payload.startMenuStyle}


class WatermarkUpdate(BaseModel):
    showWatermark: bool


@router.put(
    "/appearance/watermark",
    dependencies=[Depends(require_active_session)],
)
def update_watermark_setting(
    payload: WatermarkUpdate,
    request: Request,
    username: str = "opnserver",
    db: Session = Depends(get_db),
) -> dict[str, bool]:
    """Ativa ou desativa a marca d'água do OPNServer na área de trabalho."""
    actor = _resolve_actor_username(request, username)
    _set_app_setting(
        db,
        "ui.show_watermark",
        "1" if payload.showWatermark else "0",
        "ui",
        actor,
    )
    db.add(
        AuditLog(
            username=actor,
            module="system",
            operation="update_watermark",
            target="ui.show_watermark",
            result="success",
            source_ip=request.client.host if request.client else None,
        )
    )
    db.commit()
    return {"showWatermark": payload.showWatermark}


class LanguageUpdate(BaseModel):
    language: Literal["en-US", "pt-BR"]


@router.put(
    "/appearance/language",
    dependencies=[Depends(require_active_session)],
)
def update_language_setting(
    payload: LanguageUpdate,
    request: Request,
    username: str = "opnserver",
    db: Session = Depends(get_db),
) -> dict[str, str]:
    """Define o idioma global da interface do OPNServer (en-US padrão ou pt-BR)."""
    actor = _resolve_actor_username(request, username)
    _set_app_setting(
        db,
        "ui.language",
        payload.language,
        "ui",
        actor,
    )
    db.add(
        AuditLog(
            username=actor,
            module="system",
            operation="update_language",
            target=f"ui.language={payload.language}",
            result="success",
            source_ip=request.client.host if request.client else None,
        )
    )
    db.commit()
    return {"language": payload.language}


class LockWallpaperUpdate(BaseModel):
    wallpaper_url: str = Field(min_length=1, max_length=255)


@router.put(
    "/appearance/lock-wallpaper",
    dependencies=[Depends(require_active_session)],
)
def update_lock_wallpaper(
    payload: LockWallpaperUpdate,
    request: Request,
    username: str = "opnserver",
    db: Session = Depends(get_db),
) -> dict[str, str]:
    """Atualiza permanentemente o papel de parede da tela de logon no SQLite."""
    actor = _resolve_actor_username(request, username)
    _set_app_setting(db, "ui.lock_wallpaper", payload.wallpaper_url, "ui", actor)
    db.add(
        AuditLog(
            username=actor,
            module="system",
            operation="update_lock_wallpaper",
            target="ui.lock_wallpaper",
            result="success",
            source_ip=request.client.host if request.client else None,
        )
    )
    db.commit()
    return {"lockWallpaperUrl": payload.wallpaper_url}


class WallpaperUploadPayload(BaseModel):
    target: Literal["desktop", "lock"]
    filename: str = Field(min_length=1, max_length=128)
    dataUrl: str = Field(min_length=32)


@router.post(
    "/wallpapers/upload",
    dependencies=[Depends(require_active_session)],
)
def upload_wallpaper(
    payload: WallpaperUploadPayload,
    request: Request,
    username: str = "opnserver",
    db: Session = Depends(get_db),
) -> dict[str, str]:
    """Salva uma imagem enviada em /var/lib/opnserver/wallpapers/ e persiste no SQLite."""
    match = _WALLPAPER_DATA_RE.match(payload.dataUrl.strip())
    if not match:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Formato de imagem inválido. Utilize JPG, PNG ou WEBP.",
        )

    ext = match.group(1).lower()
    if ext == "jpeg":
        ext = "jpg"

    try:
        raw_bytes = base64.b64decode(match.group(2), validate=True)
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Conteúdo base64 da imagem inválido.",
        ) from exc

    if len(raw_bytes) > _MAX_WALLPAPER_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="A imagem excede o limite máximo de 5 MB.",
        )

    wp_dir = _wallpapers_dir()
    wp_dir.mkdir(parents=True, exist_ok=True)
    stored_name = f"{payload.target}_{uuid.uuid4().hex[:12]}.{ext}"
    (wp_dir / stored_name).write_bytes(raw_bytes)

    public_url = f"/api/system/wallpapers/{stored_name}"
    actor = _resolve_actor_username(request, username)

    if payload.target == "desktop":
        pref = db.execute(
            select(UserPreference).where(UserPreference.ad_username == actor)
        ).scalar_one_or_none()
        if pref is None:
            db.add(
                UserPreference(
                    ad_username=actor,
                    wallpaper_url=public_url,
                    theme_mode="light",
                    desktop_layout_json=None,
                )
            )
        else:
            pref.wallpaper_url = public_url
    else:
        _set_app_setting(db, "ui.lock_wallpaper", public_url, "ui", actor)

    db.add(
        AuditLog(
            username=actor,
            module="system",
            operation=f"upload_{payload.target}_wallpaper",
            target=stored_name,
            result="success",
            source_ip=request.client.host if request.client else None,
        )
    )
    db.commit()

    return {"url": public_url, "target": payload.target}


class AvatarUploadPayload(BaseModel):
    filename: str = Field(min_length=1, max_length=128)
    dataUrl: str = Field(min_length=16, max_length=4_000_000)


@router.post(
    "/avatar/upload",
    dependencies=[Depends(require_active_session)],
)
def upload_avatar(
    payload: AvatarUploadPayload,
    request: Request,
    username: str = "opnserver",
    db: Session = Depends(get_db),
) -> dict[str, str]:
    """Valida assinatura binária, tamanho e salva foto de perfil com nome seguro."""
    match = _WALLPAPER_DATA_RE.match(payload.dataUrl.strip())
    if not match:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Formato de imagem inválido. Utilize apenas PNG, JPG ou WEBP.",
        )

    ext = match.group(1).lower()
    if ext == "jpeg":
        ext = "jpg"

    try:
        raw_bytes = base64.b64decode(match.group(2), validate=True)
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Conteúdo base64 da imagem inválido.",
        ) from exc

    if len(raw_bytes) > _MAX_AVATAR_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="A foto de perfil excede o limite máximo de 2 MB.",
        )

    if not _validate_image_magic_bytes(raw_bytes, ext):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Arquivo rejeitado: assinatura binária não corresponde a uma imagem PNG, JPG ou WEBP válida.",
        )

    actor = _resolve_actor_username(request, username)
    avatar_key = _normalize_avatar_key(actor)
    avatars_dir = _avatars_dir().resolve()
    avatars_dir.mkdir(parents=True, exist_ok=True)

    previous_url = _get_app_setting(db, f"ui.avatar.{avatar_key}", "")
    if previous_url.startswith("/api/system/avatar/"):
        old_name = previous_url.rsplit("/", 1)[-1]
        if _SAFE_FILENAME_RE.match(old_name):
            old_path = (avatars_dir / old_name).resolve()
            if old_path.parent == avatars_dir and old_path.is_file():
                old_path.unlink(missing_ok=True)

    stored_name = f"avatar_{avatar_key}_{uuid.uuid4().hex[:12]}.{ext}"
    (avatars_dir / stored_name).write_bytes(raw_bytes)
    public_url = f"/api/system/avatar/{stored_name}"

    _set_app_setting(db, f"ui.avatar.{avatar_key}", public_url, "ui", actor)
    db.add(
        AuditLog(
            username=actor,
            module="system",
            operation="upload_avatar",
            target=stored_name,
            result="success",
            source_ip=request.client.host if request.client else None,
        )
    )
    db.commit()
    return {"avatarUrl": public_url}


@router.delete(
    "/avatar",
    dependencies=[Depends(require_active_session)],
)
def delete_avatar(
    request: Request,
    username: str = "opnserver",
    db: Session = Depends(get_db),
) -> dict[str, str]:
    """Remove a foto de perfil personalizada do usuário atual."""
    actor = _resolve_actor_username(request, username)
    avatar_key = _normalize_avatar_key(actor)
    avatars_dir = _avatars_dir().resolve()

    previous_url = _get_app_setting(db, f"ui.avatar.{avatar_key}", "")
    if previous_url.startswith("/api/system/avatar/"):
        old_name = previous_url.rsplit("/", 1)[-1]
        if _SAFE_FILENAME_RE.match(old_name):
            old_path = (avatars_dir / old_name).resolve()
            if old_path.parent == avatars_dir and old_path.is_file():
                old_path.unlink(missing_ok=True)

    _set_app_setting(db, f"ui.avatar.{avatar_key}", "", "ui", actor)
    db.add(
        AuditLog(
            username=actor,
            module="system",
            operation="delete_avatar",
            target=avatar_key,
            result="success",
            source_ip=request.client.host if request.client else None,
        )
    )
    db.commit()
    return {"avatarUrl": ""}


@router.get("/avatar/{filename}")
def get_uploaded_avatar(filename: str) -> FileResponse:
    """Serve uma foto de perfil armazenada com cabeçalho nosniff."""
    if not _SAFE_FILENAME_RE.match(filename):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Nome de arquivo inválido.",
        )
    avatars_dir = _avatars_dir().resolve()
    file_path = (avatars_dir / filename).resolve()
    if file_path.parent != avatars_dir or not file_path.is_file():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Foto de perfil não encontrada.",
        )
    return FileResponse(
        file_path,
        headers={
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "public, max-age=300",
        },
    )


@router.get("/wallpapers/{filename}")
def get_uploaded_wallpaper(
    filename: str,
    request: Request,
    db: Session = Depends(get_db),
) -> FileResponse:
    """Serve uma imagem de papel de parede; sem sessão libera apenas a da tela de bloqueio."""
    if not _SAFE_FILENAME_RE.match(filename):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Nome de arquivo inválido.",
        )

    token = request.cookies.get(SESSION_COOKIE_NAME, "")
    if verify_session_token(token) is None:
        lock_wp = _get_app_setting(
            db, "ui.lock_wallpaper", "/images/wallpapers/bg02.jpg"
        )
        if lock_wp != f"/api/system/wallpapers/{filename}":
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Sessão ausente ou expirada. Faça login novamente.",
            )

    file_path = _wallpapers_dir() / filename
    if not file_path.is_file():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Papel de parede não encontrado.",
        )
    return FileResponse(
        file_path,
        headers={"X-Content-Type-Options": "nosniff"},
    )


_PROTECTED_SYSTEM_WALLPAPERS = {
    "bg01.jpg",
    "bg02.jpg",
    "bg03.jpg",
    "bg04.jpg",
    "bg05.jpg",
    "bg06.jpg",
    "background.jpg",
    "background-lock.jpg",
    "logon.jpg",
}


@router.get(
    "/wallpapers",
    dependencies=[Depends(require_active_session)],
)
def list_uploaded_wallpapers() -> list[dict[str, str]]:
    """Lista apenas imagens personalizadas enviadas em /var/lib/opnserver/wallpapers/."""
    wp_dir = _wallpapers_dir()
    if not wp_dir.is_dir():
        return []
    items: list[dict[str, str]] = []
    for entry in sorted(wp_dir.iterdir(), key=lambda p: p.stat().st_mtime, reverse=True):
        if entry.is_file() and _SAFE_FILENAME_RE.match(entry.name):
            items.append(
                {
                    "filename": entry.name,
                    "url": f"/api/system/wallpapers/{entry.name}",
                }
            )
    return items


@router.delete(
    "/wallpapers/{filename}",
    dependencies=[Depends(require_active_session)],
)
def delete_uploaded_wallpaper(
    filename: str,
    request: Request,
    username: str = "opnserver",
    db: Session = Depends(get_db),
) -> dict[str, str]:
    """Exclui uma imagem personalizada enviada; bloqueia qualquer imagem padrão do sistema."""
    if not _SAFE_FILENAME_RE.match(filename):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Nome de arquivo inválido.",
        )

    if filename.lower() in _PROTECTED_SYSTEM_WALLPAPERS:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Imagens padrão do sistema não podem ser excluídas.",
        )

    wp_dir = _wallpapers_dir().resolve()
    target = (wp_dir / filename).resolve()
    if target.parent != wp_dir:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Caminho de exclusão não autorizado.",
        )

    if not target.is_file():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Imagem personalizada não encontrada.",
        )

    target.unlink()

    deleted_url = f"/api/system/wallpapers/{filename}"
    default_desktop = "/images/wallpapers/bg01.jpg"
    default_lock = "/images/wallpapers/bg02.jpg"
    actor = _resolve_actor_username(request, username)

    prefs_using = (
        db.execute(
            select(UserPreference).where(UserPreference.wallpaper_url == deleted_url)
        )
        .scalars()
        .all()
    )
    for pref in prefs_using:
        pref.wallpaper_url = default_desktop

    lock_setting = db.execute(
        select(AppSetting).where(AppSetting.key == "ui.lock_wallpaper")
    ).scalar_one_or_none()
    if lock_setting and lock_setting.value == deleted_url:
        lock_setting.value = default_lock
        lock_setting.updated_by = actor

    db.add(
        AuditLog(
            username=actor,
            module="system",
            operation="delete_wallpaper",
            target=filename,
            result="success",
            source_ip=request.client.host if request.client else None,
        )
    )
    db.commit()

    return {
        "deleted": filename,
        "deletedUrl": deleted_url,
        "desktopFallbackUrl": default_desktop,
        "lockFallbackUrl": default_lock,
    }
