from __future__ import annotations

import platform
from typing import Any

from fastapi import APIRouter, Depends
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.linux_telemetry import (
    get_cpu_metrics,
    get_hostname_and_fqdn,
    get_linux_disks,
    get_memory_metrics,
    get_os_version,
    get_timezone_and_ntp,
)
from app.models.settings import AppSetting, UserPreference

router = APIRouter(prefix="/system", tags=["system"])


@router.get("/info")
def get_system_info(db: Session = Depends(get_db)) -> dict[str, Any]:
    """Retorna informações reais do servidor Linux combinadas com o estado no SQLite."""
    hostname, fqdn = get_hostname_and_fqdn()
    os_version = get_os_version()
    cpu = get_cpu_metrics()
    memory = get_memory_metrics()
    disks = get_linux_disks()
    timezone, ntp_enabled = get_timezone_and_ntp()

    root_disk = next((d for d in disks if d["mountpoint"] == "/"), disks[0] if disks else None)
    if root_disk:
        storage_summary = (
            f"{root_disk['freeGb']:.1f} GB livres de "
            f"{root_disk['totalGb']:.1f} GB ({root_disk['filesystem']})"
        )
    else:
        storage_summary = "Indisponível"

    domain_name = "WORKGROUP"
    try:
        row = db.execute(
            text("SELECT domain_name FROM provisioning_state WHERE id = 1")
        ).first()
        if row and row[0]:
            domain_name = str(row[0])
    except Exception:
        pass

    wallpaper_url = "/images/wallpapers/bg01.jpg"
    pref = db.execute(
        select(UserPreference).where(UserPreference.ad_username == "Administrator")
    ).scalar_one_or_none()
    if pref and pref.wallpaper_url:
        wallpaper_url = pref.wallpaper_url
    else:
        default_wp = db.execute(
            select(AppSetting).where(AppSetting.key == "ui.default_wallpaper")
        ).scalar_one_or_none()
        if default_wp and default_wp.value:
            wallpaper_url = default_wp.value

    return {
        "opnserverVersion": "0.2.0-alpha",
        "osVersion": os_version,
        "architecture": platform.machine() or "x86_64",
        "processor": cpu["model"],
        "memoryTotalGb": memory["totalGb"],
        "storageSummary": storage_summary,
        "hostname": hostname,
        "fqdn": fqdn,
        "domainName": domain_name,
        "timezone": timezone,
        "ntpEnabled": ntp_enabled,
        "wallpaperUrl": wallpaper_url,
    }
