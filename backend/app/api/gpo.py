"""API REST de Gerenciamento de Política de Grupo (GPO / GPMC).

Segue estritamente o padrão arquitetural do OPNServer:
- Autenticação obrigatória (`require_active_session`) em todas as rotas.
- Operações mutantes restritas a `opnadmin` (`require_opnadmin_session`) + proteção CSRF (`verify_same_origin`).
- Comunicação exclusiva com `opnserver-authd` via `call_authd` (backend sem privilégio root).
- Auditoria persistida em SQLite (`AuditLog`, `module="gpo"`).
"""

from __future__ import annotations

import logging
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import (
    require_active_session,
    require_opnadmin_session,
    verify_same_origin,
)
from app.integrations.authd_client import call_authd
from app.models.settings import AuditLog

router = APIRouter(
    prefix="/gpo",
    tags=["gpo"],
    dependencies=[Depends(require_active_session)],
)

logger = logging.getLogger(__name__)

GpoStatusValue = Literal["enabled", "user_disabled", "computer_disabled", "disabled"]


class CreateGpoPayload(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)


class SetGpoStatusPayload(BaseModel):
    status: GpoStatusValue


class SetGpoLinkPayload(BaseModel):
    guid: str = Field(..., min_length=36, max_length=40)
    containerDn: str = Field(..., min_length=3, max_length=512)
    enabled: bool = True
    enforced: bool = False


class DeleteGpoLinkPayload(BaseModel):
    guid: str = Field(..., min_length=36, max_length=40)
    containerDn: str = Field(..., min_length=3, max_length=512)


class ReorderGpoLinksPayload(BaseModel):
    containerDn: str = Field(..., min_length=3, max_length=512)
    orderedGuids: list[str] = Field(..., min_length=1, max_length=100)


class SetOuBlockInheritancePayload(BaseModel):
    containerDn: str = Field(..., min_length=3, max_length=512)
    blockInheritance: bool


class DriveMapPayload(BaseModel):
    letter: str = Field(..., min_length=1, max_length=2)
    path: str = Field(..., min_length=4, max_length=260)
    label: str = Field(default="", max_length=64)
    reconnect: bool = True
    action: Literal["U", "C", "R", "D"] = "U"


class GpoRestrictionsPayload(BaseModel):
    disableCmd: bool = False
    disableRegedit: bool = False
    disableControlPanel: bool = False
    disableTaskManager: bool = False
    blockRemovableStorage: bool = False


class SrpAllowedPathPayload(BaseModel):
    path: str = Field(..., min_length=1, max_length=260)
    description: str = Field(default="", max_length=120)


class GpoAppControlPayload(BaseModel):
    restrictRunEnabled: bool = False
    restrictRunAllowedApps: list[str] = Field(default_factory=list, max_length=100)
    srpEnabled: bool = False
    srpAllowWindowsSystemRoot: bool = True
    srpExcludeLocalAdmins: bool = True
    srpAllowedPaths: list[SrpAllowedPathPayload] = Field(default_factory=list, max_length=100)


class GpoLogonSecurityPayload(BaseModel):
    legalNoticeCaption: str = Field(default="", max_length=128)
    legalNoticeText: str = Field(default="", max_length=1024)
    cachedLogonsCount: int | None = Field(default=None, ge=0, le=50)
    screenLockTimeoutSec: int | None = Field(default=None, ge=60, le=86400)
    wallpaperPath: str = Field(default="", max_length=260)


class GpoNetworkAndUpdatesPayload(BaseModel):
    noAutoRebootWithLoggedOnUsers: bool = False
    proxyEnabled: bool = False
    proxyServer: str = Field(default="", max_length=255)
    proxyOverride: str = Field(default="", max_length=512)


class UpdateGpoPoliciesPayload(BaseModel):
    restrictions: GpoRestrictionsPayload = Field(default_factory=GpoRestrictionsPayload)
    appControl: GpoAppControlPayload = Field(default_factory=GpoAppControlPayload)
    logonSecurity: GpoLogonSecurityPayload = Field(default_factory=GpoLogonSecurityPayload)
    networkAndUpdates: GpoNetworkAndUpdatesPayload = Field(default_factory=GpoNetworkAndUpdatesPayload)
    driveMaps: list[DriveMapPayload] = Field(default_factory=list, max_length=22)


class SetGpoSecurityFilteringPayload(BaseModel):
    trustees: list[str] = Field(..., min_length=1, max_length=32)


class UpdateDomainPasswordPolicyPayload(BaseModel):
    complexity: Literal["on", "off"] | None = None
    minPwdLength: int | None = Field(default=None, ge=0, le=128)
    historyLength: int | None = Field(default=None, ge=0, le=24)
    minPwdAge: int | None = Field(default=None, ge=0, le=998)
    maxPwdAge: int | None = Field(default=None, ge=0, le=999)
    accountLockoutThreshold: int | None = Field(default=None, ge=0, le=999)
    accountLockoutDuration: int | None = Field(default=None, ge=0, le=99999)
    resetAccountLockoutAfter: int | None = Field(default=None, ge=0, le=99999)


def _call_authd(payload: dict[str, Any], timeout_sec: float = 25.0) -> dict[str, Any]:
    return call_authd(payload, timeout_sec=timeout_sec)


def _raise_if_authd_error(res: dict[str, Any], fallback: str) -> None:
    if res.get("ok"):
        return
    code = int(res.get("status_code") or status.HTTP_400_BAD_REQUEST)
    if code not in (400, 403, 404, 409, 500):
        code = status.HTTP_400_BAD_REQUEST
    detail = str(res.get("error") or res.get("detail") or fallback)
    raise HTTPException(status_code=code, detail=detail)


def _client_ip(request: Request) -> str | None:
    return request.headers.get("x-real-ip") or (request.client.host if request.client else None)


def _record_audit_log(
    db: Session,
    *,
    username: str,
    operation: str,
    target: str,
    result: str,
    source_ip: str | None,
) -> None:
    try:
        db.add(
            AuditLog(
                username=username,
                module="gpo",
                operation=operation,
                target=target[:255],
                result=result,
                source_ip=source_ip,
            )
        )
        db.commit()
    except Exception as exc:
        db.rollback()
        logger.warning("Falha ao gravar AuditLog (gpo/%s/%s): %s", operation, target, exc)


@router.get("/overview")
def get_gpo_overview() -> dict[str, Any]:
    """Retorna árvore real do domínio (Domínio, OUs, vínculos gPLink, herança) e todas as GPOs."""
    res = _call_authd({"action": "get_gpo_overview"})
    _raise_if_authd_error(res, "Falha ao consultar visão geral de Política de Grupo.")
    return res


@router.get("/items/{guid}")
def get_gpo_details(guid: str) -> dict[str, Any]:
    """Retorna metadados, vínculos e diretivas decodificadas (Registry.pol + Drives.xml) da GPO."""
    res = _call_authd({"action": "get_gpo_details", "guid": guid})
    _raise_if_authd_error(res, "Falha ao consultar detalhes da GPO.")
    return res


@router.post("/items")
def create_gpo(
    payload: CreateGpoPayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Cria uma nova GPO no Active Directory."""
    verify_same_origin(request)
    actor = require_opnadmin_session(session)
    res = _call_authd({"action": "create_gpo", "name": payload.name})
    _raise_if_authd_error(res, "Falha ao criar GPO.")
    _record_audit_log(db, username=actor, operation="create_gpo", target=payload.name, result="success", source_ip=_client_ip(request))
    return res


@router.delete("/items/{guid}")
def delete_gpo(
    guid: str,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Exclui uma GPO e remove vínculos residuais (bloqueado para GPOs padrão do AD)."""
    verify_same_origin(request)
    actor = require_opnadmin_session(session)
    res = _call_authd({"action": "delete_gpo", "guid": guid})
    _raise_if_authd_error(res, "Falha ao excluir GPO.")
    _record_audit_log(db, username=actor, operation="delete_gpo", target=guid, result="success", source_ip=_client_ip(request))
    return res


@router.put("/items/{guid}/status")
def set_gpo_status(
    guid: str,
    payload: SetGpoStatusPayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Altera o status (flags) da GPO."""
    verify_same_origin(request)
    actor = require_opnadmin_session(session)
    res = _call_authd({"action": "set_gpo_status", "guid": guid, "status": payload.status})
    _raise_if_authd_error(res, "Falha ao alterar status da GPO.")
    _record_audit_log(db, username=actor, operation="set_gpo_status", target=f"{guid}:{payload.status}", result="success", source_ip=_client_ip(request))
    return res


@router.put("/items/{guid}/policies")
def update_gpo_policies(
    guid: str,
    payload: UpdateGpoPoliciesPayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Atualiza as diretivas PME da GPO no SYSVOL e sincroniza versionNumber + CSE no sam.ldb."""
    verify_same_origin(request)
    actor = require_opnadmin_session(session)
    res = _call_authd({"action": "update_gpo_policies", "guid": guid, "policies": payload.model_dump()})
    _raise_if_authd_error(res, "Falha ao salvar diretivas da GPO.")
    _record_audit_log(db, username=actor, operation="update_gpo_policies", target=guid, result="success", source_ip=_client_ip(request))
    return res


@router.put("/items/{guid}/security-filtering")
def set_gpo_security_filtering(
    guid: str,
    payload: SetGpoSecurityFilteringPayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Atualiza a Filtragem de Segurança da GPO preservando leitura de Domain Computers (MS16-072)."""
    verify_same_origin(request)
    actor = require_opnadmin_session(session)
    res = _call_authd({"action": "set_gpo_security_filtering", "guid": guid, "trustees": payload.trustees})
    _raise_if_authd_error(res, "Falha ao atualizar Filtragem de Segurança da GPO.")
    _record_audit_log(
        db,
        username=actor,
        operation="set_gpo_security_filtering",
        target=f"{guid}:{','.join(payload.trustees)}",
        result="success",
        source_ip=_client_ip(request),
    )
    return res


@router.post("/links")
def set_gpo_link(
    payload: SetGpoLinkPayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Vincula uma GPO ao Domínio ou OU (ou atualiza flags Enabled/Enforced)."""
    verify_same_origin(request)
    actor = require_opnadmin_session(session)
    res = _call_authd({"action": "set_gpo_link", **payload.model_dump()})
    _raise_if_authd_error(res, "Falha ao vincular GPO.")
    _record_audit_log(db, username=actor, operation="set_gpo_link", target=f"{payload.guid}->{payload.containerDn}", result="success", source_ip=_client_ip(request))
    return res


@router.delete("/links")
def delete_gpo_link(
    payload: DeleteGpoLinkPayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Remove o vínculo de uma GPO em um Domínio/OU sem apagar a GPO."""
    verify_same_origin(request)
    actor = require_opnadmin_session(session)
    res = _call_authd({"action": "delete_gpo_link", **payload.model_dump()})
    _raise_if_authd_error(res, "Falha ao desvincular GPO.")
    _record_audit_log(db, username=actor, operation="delete_gpo_link", target=f"{payload.guid}<-{payload.containerDn}", result="success", source_ip=_client_ip(request))
    return res


@router.put("/links/reorder")
def reorder_gpo_links(
    payload: ReorderGpoLinksPayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Reordena a precedência dos vínculos de GPO em um Domínio ou OU."""
    verify_same_origin(request)
    actor = require_opnadmin_session(session)
    res = _call_authd({"action": "reorder_gpo_links", **payload.model_dump()})
    _raise_if_authd_error(res, "Falha ao reordenar vínculos de GPO.")
    _record_audit_log(db, username=actor, operation="reorder_gpo_links", target=payload.containerDn, result="success", source_ip=_client_ip(request))
    return res


@router.put("/inheritance")
def set_ou_block_inheritance(
    payload: SetOuBlockInheritancePayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Ativa ou desativa Bloquear Herança (gPOptions) em uma Unidade Organizacional."""
    verify_same_origin(request)
    actor = require_opnadmin_session(session)
    res = _call_authd({"action": "set_ou_block_inheritance", **payload.model_dump()})
    _raise_if_authd_error(res, "Falha ao atualizar herança da OU.")
    _record_audit_log(db, username=actor, operation="set_ou_block_inheritance", target=f"{payload.containerDn}:{payload.blockInheritance}", result="success", source_ip=_client_ip(request))
    return res


@router.get("/password-policy")
def get_domain_password_policy() -> dict[str, Any]:
    """Consulta a política de senhas e bloqueio de conta do domínio (samba-tool domain passwordsettings)."""
    res = _call_authd({"action": "get_domain_password_policy"})
    _raise_if_authd_error(res, "Falha ao consultar política de senhas do domínio.")
    return res


@router.put("/password-policy")
def update_domain_password_policy(
    payload: UpdateDomainPasswordPolicyPayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Atualiza a política de senhas e bloqueio de conta do domínio."""
    verify_same_origin(request)
    actor = require_opnadmin_session(session)
    body = {k: v for k, v in payload.model_dump().items() if v is not None}
    res = _call_authd({"action": "update_domain_password_policy", **body})
    _raise_if_authd_error(res, "Falha ao atualizar política de senhas do domínio.")
    _record_audit_log(db, username=actor, operation="update_domain_password_policy", target="domain_password_policy", result="success", source_ip=_client_ip(request))
    return res
