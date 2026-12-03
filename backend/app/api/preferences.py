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
from app.core.security import SESSION_COOKIE_NAME, verify_session_token
from app.models.settings import AppSetting, AuditLog, UserPreference
from app.schemas.preferences import UserPreferenceOut, UserPreferenceUpdate

router = APIRouter(prefix="/system", tags=["system"])

_WALLPAPER_DATA_RE = re.compile(
    r"^data:image/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=\s]+)$",
    re.IGNORECASE,
)
_SAFE_FILENAME_RE = re.compile(r"^[a-zA-Z0-9._-]+$")
_MAX_WALLPAPER_BYTES = 5 * 1024 * 1024


def _wallpapers_dir() -> Path:
    return settings.opnserver_db_path.parent / "wallpapers"


def _resolve_actor_username(request: Request, fallback: str = "Administrator") -> str:
    """Obtém o usuário da sessão assinada quando disponível; caso contrário usa fallback."""
    token = request.cookies.get(SESSION_COOKIE_NAME, "")
    session = verify_session_token(token)
    if session and isinstance(session.get("sub"), str) and session["sub"].strip():
        return session["sub"].strip()
    return fallback.strip() or "Administrator"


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


@router.get("/preferences", response_model=UserPreferenceOut)
def get_preferences(
    request: Request,
    username: str = "Administrator",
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


@router.put("/preferences", response_model=UserPreferenceOut)
def update_preferences(
    payload: UserPreferenceUpdate,
    request: Request,
    username: str = "Administrator",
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
def get_appearance(db: Session = Depends(get_db)) -> dict[str, str]:
    """Retorna os papéis de parede globais (tela de logon e padrão da área de trabalho)."""
    lock_wp = _get_app_setting(
        db, "ui.lock_wallpaper", "/images/wallpapers/bg02.jpg"
    )
    if lock_wp == "/images/background-lock.jpg":
        lock_wp = "/images/wallpapers/bg02.jpg"
    default_wp = _get_app_setting(
        db, "ui.default_wallpaper", "/images/wallpapers/bg01.jpg"
    )
    if default_wp == "/images/background.jpg":
        default_wp = "/images/wallpapers/bg01.jpg"
    return {
        "lockWallpaperUrl": lock_wp,
        "defaultWallpaperUrl": default_wp,
    }


class LockWallpaperUpdate(BaseModel):
    wallpaper_url: str = Field(min_length=1, max_length=255)


@router.put("/appearance/lock-wallpaper")
def update_lock_wallpaper(
    payload: LockWallpaperUpdate,
    request: Request,
    username: str = "Administrator",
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


@router.post("/wallpapers/upload")
def upload_wallpaper(
    payload: WallpaperUploadPayload,
    request: Request,
    username: str = "Administrator",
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


@router.get("/wallpapers/{filename}")
def get_uploaded_wallpaper(filename: str) -> FileResponse:
    """Serve uma imagem de papel de parede armazenada em /var/lib/opnserver/wallpapers/."""
    if not _SAFE_FILENAME_RE.match(filename):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Nome de arquivo inválido.",
        )
    file_path = _wallpapers_dir() / filename
    if not file_path.is_file():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Papel de parede não encontrado.",
        )
    return FileResponse(file_path)
