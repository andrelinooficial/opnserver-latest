from __future__ import annotations

import json
import logging
import socket
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import require_active_session, require_opnadmin_session
from app.models.settings import AuditLog
from app.integrations.authd_client import call_authd

router = APIRouter(
    prefix="/roles",
    tags=["roles"],
    dependencies=[Depends(require_active_session)],
)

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


class AdPromotePreviewPayload(BaseModel):
    realm: str = Field(..., min_length=3, max_length=253)
    netbios: str = Field(..., min_length=1, max_length=15)
    dnsBackend: Literal["SAMBA_INTERNAL", "NONE"] = "SAMBA_INTERNAL"
    dnsForwarder: str = Field(default="1.1.1.1", max_length=64)
    functionLevel: Literal["2008_R2", "2012_R2", "2016"] = "2016"


def _call_authd(payload: dict[str, Any], timeout_sec: float = 15.0) -> dict[str, Any]:
    """Envia comando estruturado para o daemon privilegiado opnserver-authd via cliente IPC único."""
    return call_authd(payload, timeout_sec=timeout_sec)


def _ensure_admin_user(session: dict[str, Any]) -> str:
    return require_opnadmin_session(session)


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
            "incompleteRoles": res.get("incompleteRoles", []),
            "adPromoted": bool(res.get("adPromoted", False)),
            "requiresPromotion": bool(res.get("requiresPromotion", False)),
            "smbdActiveWarning": bool(res.get("smbdActiveWarning", False)),
            "activeInstallJobId": str(res.get("activeInstallJobId") or ""),
            "activePromoteJobId": str(res.get("activePromoteJobId") or ""),
            "preflight": res.get("preflight") or {},
            "sambaVersion": str(res.get("sambaVersion") or ""),
            "rolePackages": res.get("rolePackages", {}),
        }
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Erro inesperado em GET /api/roles/status")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Erro interno ao consultar funções: {exc}",
        ) from exc


@router.post("/install/preview")
def preview_roles_install_script(
    payload: InstallRolesPayload,
    session: dict[str, Any] = Depends(require_active_session),
) -> dict[str, Any]:
    """Gera o script fiel aos comandos reais executados pelo opnserver-authd na Etapa 1 (SMB-005)."""
    _ensure_admin_user(session)
    status_res = _call_authd({"action": "get_roles_status"})
    role_packages: dict[str, list[str]] = status_res.get("rolePackages") or {}
    ad_promoted = bool(status_res.get("adPromoted", False))

    unique_pkgs: list[str] = []
    for role_id in payload.roles:
        for pkg in role_packages.get(role_id, []):
            if pkg not in unique_pkgs:
                unique_pkgs.append(pkg)

    lines: list[str] = [
        "# Executado via opnserver-authd (root) no servidor Ubuntu 26.04:",
        "export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=l NEEDRESTART_SUSPEND=1 APT_LISTCHANGES_FRONTEND=none",
        "# 1) Preflight de disco (>= 1024 MB em / e /var) e integridade dpkg",
        "dpkg --audit || dpkg --configure -a",
        "# 2) Atualização resiliente dos índices APT",
        "apt-get -o DPkg::Lock::Timeout=300 -o Acquire::Retries=3 -o Acquire::http::Timeout=30 -o Acquire::https::Timeout=30 update -qq",
    ]
    if "ad-ds" in payload.roles:
        lines.extend(
            [
                "# 3) Preseed não-interativo do krb5-config",
                "debconf-set-selections <<'EOF'",
                "krb5-config krb5-config/default_realm string OPNSERVER.LOCAL",
                "krb5-config krb5-config/kerberos_servers string",
                "krb5-config krb5-config/admin_server string",
                "EOF",
            ]
        )
    lines.extend(
        [
            "# 4) Instalação não-interativa dos pacotes selecionados",
            "apt-get -o DPkg::Lock::Timeout=300 -o Acquire::Retries=3 -o Acquire::http::Timeout=30 -o Acquire::https::Timeout=30 \\",
            "  install -y --no-install-recommends \\",
            "  -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold \\",
            f"  {' '.join(unique_pkgs)}",
        ]
    )
    if "ad-ds" in payload.roles and not ad_promoted:
        lines.extend(
            [
                "# 5) Isolamento preventivo de serviços SMB legados antes da Etapa 2 (Promoção AD DC)",
                "systemctl stop smbd nmbd winbind samba-ad-dc",
                "systemctl disable smbd nmbd winbind samba-ad-dc",
                "systemctl mask smbd nmbd winbind",
                "samba-tool --version",
            ]
        )

    return {
        "roles": payload.roles,
        "packages": unique_pkgs,
        "script": "\n".join(lines),
    }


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
            "logFile": str(res.get("logFile") or ""),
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


@router.post("/ad/promote/preview")
def preview_ad_promotion_script(
    payload: AdPromotePreviewPayload,
    session: dict[str, Any] = Depends(require_active_session),
) -> dict[str, Any]:
    """Gera o script fiel aos comandos reais executados na Etapa 2 (AD-010), com senha mascarada."""
    _ensure_admin_user(session)
    realm = payload.realm.strip().upper()
    domain_lower = realm.lower()
    netbios = payload.netbios.strip().upper()
    fwd = (payload.dnsForwarder or "1.1.1.1").strip()
    fn_level = payload.functionLevel

    prov_lines = [
        "samba-tool domain provision \\",
        "  --use-rfc2307 \\",
        f"  --realm={realm} \\",
        f"  --domain={netbios} \\",
        "  --server-role=dc \\",
        f"  --function-level={fn_level} \\",
    ]
    if fn_level != "2008_R2":
        prov_lines.append(f'  --option="ad dc functional level = {fn_level}" \\')
    prov_lines.append(f"  --dns-backend={payload.dnsBackend} \\")
    if payload.dnsBackend == "SAMBA_INTERNAL":
        prov_lines.append(f'  --option="dns forwarder = {fwd}" \\')
    prov_lines.append("  --adminpass='********'")

    lines: list[str] = [
        "# Executado via opnserver-authd (root) no servidor Ubuntu 26.04:",
        "# 1) Snapshot de rollback (/etc/samba/smb.conf, /etc/krb5.conf, /etc/resolv.conf, /etc/hosts)",
        "# 2) Parada e mascaramento dos serviços SMB legados",
        "systemctl stop smbd nmbd winbind samba-ad-dc",
        "systemctl disable smbd nmbd winbind samba-ad-dc",
        "systemctl mask smbd nmbd winbind",
    ]
    if payload.dnsBackend == "SAMBA_INTERNAL":
        lines.extend(
            [
                "# 3) Liberação da porta 53/UDP+TCP (systemd-resolved)",
                "systemctl stop systemd-resolved",
                "systemctl disable systemd-resolved",
            ]
        )
    lines.extend(
        [
            "# 4) Provisionamento da nova floresta Samba 4 AD DC",
            *prov_lines,
            "# 5) Instalação do Kerberos (/etc/krb5.conf) e sincronização de FQDN em /etc/hosts",
            "cp /var/lib/samba/private/krb5.conf /etc/krb5.conf",
        ]
    )
    if payload.dnsBackend == "SAMBA_INTERNAL":
        lines.extend(
            [
                "# 6) Configuração de /etc/resolv.conf apontando para 127.0.0.1 (Samba Internal DNS)",
                f"printf 'search {domain_lower}\\nnameserver 127.0.0.1\\n' > /etc/resolv.conf",
            ]
        )
    lines.extend(
        [
            "# 7) Ativação do serviço samba-ad-dc e verificação ativa pós-promoção",
            "systemctl unmask samba-ad-dc",
            "systemctl enable --now samba-ad-dc",
            "samba-tool domain info 127.0.0.1",
            f"host -t SRV _ldap._tcp.{domain_lower} 127.0.0.1",
            f"host -t SRV _kerberos._udp.{domain_lower} 127.0.0.1",
            f"host -t A {domain_lower} 127.0.0.1",
            "# 8) Ajuste de ACLs POSIX na pasta SYSVOL",
            "samba-tool ntacl sysvolreset",
            "setfacl -R -m g:3000000:rwx -d -m g:3000000:rwx /var/lib/samba/sysvol",
        ]
    )

    return {
        "realm": realm,
        "netbios": netbios,
        "script": "\n".join(lines),
    }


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
            "logFile": str(res.get("logFile") or ""),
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
