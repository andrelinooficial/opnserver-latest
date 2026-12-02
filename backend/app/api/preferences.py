from fastapi import APIRouter, Depends, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.settings import AuditLog, UserPreference
from app.schemas.preferences import UserPreferenceOut, UserPreferenceUpdate

router = APIRouter(prefix="/system/preferences", tags=["system"])


@router.get("", response_model=UserPreferenceOut)
def get_preferences(
    username: str = "Administrator",
    db: Session = Depends(get_db),
) -> UserPreferenceOut:
    """Retorna as preferências visuais do usuário armazenadas no SQLite."""
    pref = db.execute(
        select(UserPreference).where(UserPreference.ad_username == username)
    ).scalar_one_or_none()

    if pref is None:
        return UserPreferenceOut(
            ad_username=username,
            wallpaper_url="/images/background.jpg",
            theme_mode="light",
            desktop_layout_json=None,
        )

    return UserPreferenceOut(
        ad_username=pref.ad_username,
        wallpaper_url=pref.wallpaper_url,
        theme_mode=pref.theme_mode,
        desktop_layout_json=pref.desktop_layout_json,
    )


@router.put("", response_model=UserPreferenceOut)
def update_preferences(
    payload: UserPreferenceUpdate,
    request: Request,
    username: str = "Administrator",
    db: Session = Depends(get_db),
) -> UserPreferenceOut:
    """Salva as preferências visuais no SQLite e registra auditoria."""
    pref = db.execute(
        select(UserPreference).where(UserPreference.ad_username == username)
    ).scalar_one_or_none()

    if pref is None:
        pref = UserPreference(
            ad_username=username,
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
            username=username,
            module="system",
            operation="update_preferences",
            target=username,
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
