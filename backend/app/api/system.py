from __future__ import annotations

import json
import platform
import re
import socket
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field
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
from app.core.security import require_active_session
from app.models.settings import AppSetting, AuditLog, UserPreference
from app.services.auth_service import AUTH_SOCKET_PATH

router = APIRouter(
    prefix="/system",
    tags=["system"],
    dependencies=[Depends(require_active_session)],
)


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

    desc_row = db.execute(
        select(AppSetting).where(AppSetting.key == "system.computer_description")
    ).scalar_one_or_none()
    computer_description = desc_row.value if desc_row and desc_row.value else ""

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
        "computerDescription": computer_description,
        "timezone": timezone,
        "ntpEnabled": ntp_enabled,
        "wallpaperUrl": wallpaper_url,
    }


_HOSTNAME_RE = re.compile(r"^[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$")
_ALLOWED_ADMIN_USERS = {"administrator", ".\\administrator"}


def _ensure_system_admin(session: dict[str, Any]) -> str:
    sub = str(session.get("sub") or "").strip().lower()
    if sub not in _ALLOWED_ADMIN_USERS:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Alteração de identidade restrita ao usuário administrator.",
        )
    return str(session.get("sub") or ".\\administrator")


def _record_system_audit(
    db: Session,
    username: str,
    request: Request,
    operation: str,
    target: str,
) -> None:
    client_ip = request.headers.get("x-real-ip") or (
        request.client.host if request.client else None
    )
    db.add(
        AuditLog(
            username=username[:128],
            module="system",
            operation=operation,
            target=target[:255],
            result="success",
            source_ip=client_ip,
        )
    )
    db.commit()


def _apply_linux_hostname(hostname: str) -> None:
    """Solicita ao daemon opnserver-authd a alteração real do hostname no Ubuntu."""
    if not AUTH_SOCKET_PATH.exists():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Serviço opnserver-authd indisponível para aplicar o hostname no Ubuntu.",
        )
    payload = (
        json.dumps({"action": "set_hostname", "hostname": hostname}) + "\n"
    ).encode("utf-8")
    try:
        with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as client:
            client.settimeout(10.0)
            client.connect(str(AUTH_SOCKET_PATH))
            client.sendall(payload)
            chunks: list[bytes] = []
            while True:
                data = client.recv(4096)
                if not data:
                    break
                chunks.append(data)
                if b"\n" in data:
                    break
        raw = b"".join(chunks).split(b"\n", 1)[0]
        resp = json.loads(raw.decode("utf-8"))
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Falha ao comunicar com opnserver-authd para alterar o hostname.",
        ) from exc

    if not isinstance(resp, dict) or not resp.get("ok"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(resp.get("detail") or "Não foi possível alterar o hostname no Ubuntu."),
        )


class ComputerDescriptionPayload(BaseModel):
    description: str = Field(default="", max_length=255)


@router.put("/description")
def update_computer_description(
    payload: ComputerDescriptionPayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    """Salva a descrição do computador no SQLite (estilo Propriedades do Sistema)."""
    actor = _ensure_system_admin(session)
    description = payload.description.strip()

    row = db.execute(
        select(AppSetting).where(AppSetting.key == "system.computer_description")
    ).scalar_one_or_none()
    if row is None:
        db.add(
            AppSetting(
                key="system.computer_description",
                value=description,
                category="system",
                updated_by=actor,
            )
        )
    else:
        row.value = description
        row.updated_by = actor
    db.commit()

    _record_system_audit(
        db, actor, request, "update_computer_description", description or "(vazio)"
    )
    return {"computerDescription": description}


class SystemIdentityUpdatePayload(BaseModel):
    hostname: str = Field(..., min_length=1, max_length=63)
    membershipType: Literal["domain", "workgroup"]
    domainName: str | None = Field(default=None, max_length=255)
    workgroupName: str | None = Field(default=None, max_length=64)


@router.put("/identity")
def update_system_identity(
    payload: SystemIdentityUpdatePayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Altera o hostname real do Ubuntu e prepara associação de grupo/domínio."""
    actor = _ensure_system_admin(session)
    hostname = payload.hostname.strip()
    if not _HOSTNAME_RE.match(hostname):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Nome do computador inválido. Use apenas letras, números e hífen.",
        )

    if payload.membershipType == "domain":
        domain = (payload.domainName or "").strip()
        if not domain or "." not in domain:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Informe um nome de domínio DNS válido (ex.: empresa.local).",
            )
        _apply_linux_hostname(hostname)
        _record_system_audit(db, actor, request, "set_hostname", hostname)
        raise HTTPException(
            status_code=status.HTTP_501_NOT_IMPLEMENTED,
            detail=(
                f"Hostname alterado para '{hostname}', porém o ingresso automático no domínio '{domain}' "
                "aguarda o provisionamento/integração do Samba 4 AD DC."
            ),
        )

    workgroup = (payload.workgroupName or "").strip() or "WORKGROUP"
    _apply_linux_hostname(hostname)
    _record_system_audit(
        db, actor, request, "set_hostname", f"{hostname} ({workgroup})"
    )
    new_hostname, new_fqdn = get_hostname_and_fqdn()
    return {
        "hostname": new_hostname,
        "fqdn": new_fqdn,
        "domainName": workgroup,
        "message": f"Nome do computador alterado para '{new_hostname}' no Ubuntu.",
    }
