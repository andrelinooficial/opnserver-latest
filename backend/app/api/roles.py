from __future__ import annotations

import json
import logging
import socket
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import require_active_session
from app.models.settings import AuditLog
from app.services.auth_service import AUTH_SOCKET_PATH

router = APIRouter(
    prefix="/roles",
    tags=["roles"],
    dependencies=[Depends(require_active_session)],
)

_ALLOWED_ADMIN_USERS = {"opnserver", ".\\opnserver"}
RoleId = Literal["ad-ds", "dns", "fileserver", "dhcp"]
logger = logging.getLogger(__name__)


class InstallRolesPayload(BaseModel):
    roles: list[RoleId] = Field(..., min_length=1)


class AdPromotePayload(BaseModel):
    realm: str = Field(..., min_length=3, max_length=253)
    netbios: str = Field(..., min_length=1, max_length=15)
    adminPassword: str = Field(..., min_length=8, max_length=128)
    dnsBackend: Literal["SAMBA_INTERNAL", "NONE"] = "SAMBA_INTERNAL"
    dnsForwarder: str = Field(default="1.1.1.1", max_length=64)
    functionLevel: Literal["2008_R2", "2012_R2", "2016"] = "2016"


def _call_authd(payload: dict[str, Any], timeout_sec: float = 15.0) -> dict[str, Any]:
    """Envia comando estruturado para o daemon privilegiado opnserver-authd via socket Unix."""
    try:
        with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as sock:
            sock.settimeout(timeout_sec)
            sock.connect(str(AUTH_SOCKET_PATH))
            sock.sendall((json.dumps(payload) + "\n").encode("utf-8"))
            chunks: list[bytes] = []
            while True:
                chunk = sock.recv(8192)
                if not chunk:
                    break
                chunks.append(chunk)
                if b"\n" in chunk:
                    break
        raw = b"".join(chunks).decode("utf-8", errors="replace").strip()
        if not raw:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="Resposta vazia do daemon opnserver-authd.",
            )
        return json.loads(raw)
    except HTTPException:
        raise
    except OSError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Daemon opnserver-authd indisponível: {exc}",
        ) from exc
    except json.JSONDecodeError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Resposta JSON inválida do daemon opnserver-authd.",
        ) from exc


def _ensure_admin_user(session: dict[str, Any]) -> str:
    sub = str(session.get("sub") or "")
    if sub not in _ALLOWED_ADMIN_USERS:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Apenas o administrador local 'opnserver' pode instalar funções do servidor.",
        )
    return sub


def _authd_error_message(res: dict[str, Any], fallback: str) -> str:
    return str(res.get("error") or res.get("detail") or fallback)


def _record_audit_log(
    db: Session,
    *,
    username: str,
    operation: str,
    target: str,
    result: str,
    source_ip: str | None,
) -> None:
    """Registra auditoria sem interromper a operação principal caso o banco esteja indisponível."""
    try:
        db.add(
            AuditLog(
                username=username,
                module="roles",
                operation=operation,
                target=target[:255],
                result=result,
                source_ip=source_ip,
            )
        )
        db.commit()
    except Exception as exc:
        db.rollback()
        logger.warning("Falha ao gravar AuditLog (%s/%s): %s", operation, target, exc)


@router.get("/status")
def get_roles_status() -> dict[str, Any]:
    """Retorna o estado real das funções instaladas no Ubuntu e se o Samba AD DC foi promovido."""
    try:
        res = _call_authd({"action": "get_roles_status"})
        if not res.get("ok"):
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=_authd_error_message(res, "Falha ao consultar status das funções."),
            )
        return {
            "installedRoles": res.get("installedRoles", []),
            "adPromoted": bool(res.get("adPromoted", False)),
            "requiresPromotion": bool(res.get("requiresPromotion", False)),
            "sambaVersion": str(res.get("sambaVersion") or ""),
        }
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Erro inesperado em GET /api/roles/status")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Erro interno ao consultar funções: {exc}",
        ) from exc


@router.post("/install")
def start_roles_install(
    payload: InstallRolesPayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Inicia a instalação controlada de pacotes das funções selecionadas no Ubuntu."""
    try:
        actor = _ensure_admin_user(session)
        res = _call_authd({"action": "start_install_roles", "roles": payload.roles})
        if not res.get("ok"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=_authd_error_message(res, "Não foi possível iniciar a instalação."),
            )

        client_ip = request.headers.get("x-real-ip") or (
            request.client.host if request.client else None
        )
        _record_audit_log(
            db,
            username=actor,
            operation="install",
            target=",".join(payload.roles),
            result="started",
            source_ip=client_ip,
        )

        return {
            "jobId": res.get("jobId"),
            "alreadyRunning": bool(res.get("alreadyRunning", False)),
        }
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Erro inesperado em POST /api/roles/install")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Erro interno ao iniciar instalação: {exc}",
        ) from exc


@router.get("/install/status/{job_id}")
def get_roles_install_status(job_id: str) -> dict[str, Any]:
    """Retorna o progresso atual da instalação de funções iniciada via /roles/install."""
    try:
        res = _call_authd({"action": "get_install_roles_status", "jobId": job_id})
        if not res.get("ok"):
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=_authd_error_message(res, "Job de instalação não encontrado."),
            )
        return {
            "jobId": res.get("jobId"),
            "roles": res.get("roles", []),
            "status": res.get("status"),
            "percent": res.get("percent", 0),
            "currentStep": res.get("currentStep", ""),
            "logs": res.get("logs", []),
            "requiresPromotion": bool(res.get("requiresPromotion", False)),
            "installedRoles": res.get("installedRoles", []),
            "error": res.get("error"),
        }
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Erro inesperado em GET /api/roles/install/status/%s", job_id)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Erro interno ao consultar progresso da instalação: {exc}",
        ) from exc


@router.get("/ad/prereqs")
def check_ad_prerequisites() -> dict[str, Any]:
    """Verifica pré-requisitos do sistema para promoção a Controlador de Domínio."""
    try:
        res = _call_authd({"action": "check_ad_prereqs"})
        if not res.get("ok"):
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=_authd_error_message(res, "Falha ao verificar pré-requisitos."),
            )
        return {
            "passed": bool(res.get("passed", False)),
            "hostname": str(res.get("hostname") or ""),
            "primaryIp": str(res.get("primaryIp") or ""),
            "checks": res.get("checks", []),
        }
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Erro inesperado em GET /api/roles/ad/prereqs")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Erro interno ao verificar pré-requisitos: {exc}",
        ) from exc


@router.post("/ad/promote")
def start_ad_promotion(
    payload: AdPromotePayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Inicia a promoção do servidor para Samba 4 AD DC (nova floresta)."""
    try:
        actor = _ensure_admin_user(session)
        res = _call_authd(
            {
                "action": "start_promote_ad",
                "realm": payload.realm,
                "netbios": payload.netbios,
                "adminPassword": payload.adminPassword,
                "dnsBackend": payload.dnsBackend,
                "dnsForwarder": payload.dnsForwarder,
                "functionLevel": payload.functionLevel,
            }
        )
        if not res.get("ok"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=_authd_error_message(res, "Não foi possível iniciar a promoção AD DC."),
            )

        client_ip = request.headers.get("x-real-ip") or (
            request.client.host if request.client else None
        )
        _record_audit_log(
            db,
            username=actor,
            operation="promote_ad_dc",
            target=payload.realm.strip().upper(),
            result="started",
            source_ip=client_ip,
        )

        return {
            "jobId": res.get("jobId"),
            "alreadyRunning": bool(res.get("alreadyRunning", False)),
        }
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Erro inesperado em POST /api/roles/ad/promote")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Erro interno ao iniciar promoção AD DC: {exc}",
        ) from exc


@router.get("/ad/promote/status/{job_id}")
def get_ad_promotion_status(job_id: str) -> dict[str, Any]:
    """Retorna o progresso atual da promoção para Samba 4 AD DC."""
    try:
        res = _call_authd({"action": "get_promote_ad_status", "jobId": job_id})
        if not res.get("ok"):
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=_authd_error_message(res, "Job de promoção não encontrado."),
            )
        return {
            "jobId": res.get("jobId"),
            "realm": res.get("realm", ""),
            "netbios": res.get("netbios", ""),
            "status": res.get("status"),
            "percent": res.get("percent", 0),
            "currentStep": res.get("currentStep", ""),
            "logs": res.get("logs", []),
            "error": res.get("error"),
        }
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Erro inesperado em GET /api/roles/ad/promote/status/%s", job_id)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Erro interno ao consultar progresso da promoção AD DC: {exc}",
        ) from exc
