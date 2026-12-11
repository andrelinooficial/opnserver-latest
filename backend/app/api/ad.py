from __future__ import annotations

import json
import logging
import socket
import threading
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.database import SessionLocal, get_db
from app.core.security import require_active_session, require_opnadmin_session
from app.models.settings import AppSetting, AuditLog
from app.services.auth_service import AUTH_SOCKET_PATH

router = APIRouter(
    prefix="/ad",
    tags=["active-directory"],
    dependencies=[Depends(require_active_session)],
)

logger = logging.getLogger(__name__)
_PROTECTED_OUS_KEY = "ad_protected_ous"
_HIDE_SYSTEM_OBJECTS_KEY = "ad_hide_system_users_groups"
_QUARANTINED_COMPUTER_SPNS_KEY = "ad_quarantined_computer_spns"
_DISABLED_COMPUTER_TRUST_KEY = "ad_disabled_computer_trust_backup"
_LOGON_HOURS_AUTO_DISABLED_KEY = "ad_logon_hours_auto_disabled"
_logon_hours_lock = threading.Lock()


def _ensure_admin_user(session: dict[str, Any]) -> str:
    return require_opnadmin_session(session)


def _load_protected_ous(db: Session) -> set[str]:
    try:
        row = db.query(AppSetting).filter(AppSetting.key == _PROTECTED_OUS_KEY).first()
        if not row or not row.value:
            return set()
        parsed = json.loads(row.value)
        if isinstance(parsed, list):
            return {str(item).strip().lower() for item in parsed if str(item).strip()}
    except Exception as exc:
        logger.warning("Falha ao ler OUs protegidas: %s", exc)
    return set()


def _save_protected_ous(db: Session, protected_ous: set[str]) -> None:
    payload = json.dumps(sorted(protected_ous))
    row = db.query(AppSetting).filter(AppSetting.key == _PROTECTED_OUS_KEY).first()
    if row:
        row.value = payload
    else:
        db.add(AppSetting(key=_PROTECTED_OUS_KEY, value=payload))
    db.commit()


def _load_hide_system_objects(db: Session) -> bool:
    try:
        row = db.query(AppSetting).filter(AppSetting.key == _HIDE_SYSTEM_OBJECTS_KEY).first()
        if not row or row.value is None:
            return True
        return str(row.value).strip().lower() != "false"
    except Exception as exc:
        logger.warning("Falha ao ler preferência de exibição do AD: %s", exc)
    return True


def _save_hide_system_objects(db: Session, hide: bool) -> None:
    payload = "true" if hide else "false"
    row = db.query(AppSetting).filter(AppSetting.key == _HIDE_SYSTEM_OBJECTS_KEY).first()
    if row:
        row.value = payload
    else:
        db.add(AppSetting(key=_HIDE_SYSTEM_OBJECTS_KEY, value=payload))
    db.commit()


def _guess_computer_sam_from_dn(dn: str) -> str:
    """Deriva o sAMAccountName esperado (ex.: desktop01$) a partir do RDN CN=... do computador."""
    first_rdn = dn.split(",", 1)[0].strip()
    if first_rdn.upper().startswith("CN="):
        cn_val = first_rdn[3:].strip().lower()
        if cn_val:
            return cn_val if cn_val.endswith("$") else f"{cn_val}$"
    return ""


def _load_quarantined_computer_spns(db: Session) -> dict[str, list[str]]:
    """Lê do SQLite os SPNs em quarentena de computadores desativados (chave: sAMAccountName$)."""
    try:
        row = db.query(AppSetting).filter(AppSetting.key == _QUARANTINED_COMPUTER_SPNS_KEY).first()
        if not row or not row.value:
            return {}
        parsed = json.loads(row.value)
        if isinstance(parsed, dict):
            result: dict[str, list[str]] = {}
            for key, vals in parsed.items():
                clean_key = str(key).strip().lower()
                if clean_key and isinstance(vals, list):
                    clean_vals = [str(v).strip() for v in vals if str(v).strip()]
                    if clean_vals:
                        result[clean_key] = clean_vals
            return result
    except Exception as exc:
        logger.warning("Falha ao ler SPNs em quarentena no SQLite: %s", exc)
    return {}


def _save_quarantined_computer_spns(db: Session, spn_map: dict[str, list[str]]) -> None:
    """Persiste no SQLite o mapa de SPNs em quarentena por computador."""
    payload = json.dumps(spn_map, sort_keys=True)
    row = db.query(AppSetting).filter(AppSetting.key == _QUARANTINED_COMPUTER_SPNS_KEY).first()
    if row:
        row.value = payload
    else:
        db.add(AppSetting(key=_QUARANTINED_COMPUTER_SPNS_KEY, value=payload))
    db.commit()


def _load_disabled_computer_trust_backups(db: Session) -> dict[str, dict[str, Any]]:
    """Lê do SQLite o backup reversível da chave de confiança de computadores desativados."""
    try:
        row = db.query(AppSetting).filter(AppSetting.key == _DISABLED_COMPUTER_TRUST_KEY).first()
        if not row or not row.value:
            return {}
        parsed = json.loads(row.value)
        if isinstance(parsed, dict):
            result: dict[str, dict[str, Any]] = {}
            for key, val in parsed.items():
                clean_key = str(key).strip().lower()
                if clean_key and isinstance(val, dict):
                    result[clean_key] = val
            return result
    except Exception as exc:
        logger.warning("Falha ao ler backup de confiança de computadores no SQLite: %s", exc)
    return {}


def _save_disabled_computer_trust_backups(db: Session, trust_map: dict[str, dict[str, Any]]) -> None:
    """Persiste no SQLite o backup reversível da chave de confiança por computador."""
    payload = json.dumps(trust_map, sort_keys=True)
    row = db.query(AppSetting).filter(AppSetting.key == _DISABLED_COMPUTER_TRUST_KEY).first()
    if row:
        row.value = payload
    else:
        db.add(AppSetting(key=_DISABLED_COMPUTER_TRUST_KEY, value=payload))
    db.commit()


def _load_logon_hours_auto_disabled(db: Session) -> list[str]:
    """Lê do SQLite a lista de sAMAccountNames desativados automaticamente pelo agendador de logonHours."""
    try:
        row = db.query(AppSetting).filter(AppSetting.key == _LOGON_HOURS_AUTO_DISABLED_KEY).first()
        if not row or not row.value:
            return []
        parsed = json.loads(row.value)
        if isinstance(parsed, list):
            return sorted({str(item).strip().lower() for item in parsed if str(item).strip()})
    except Exception as exc:
        logger.warning("Falha ao ler lista ad_logon_hours_auto_disabled no SQLite: %s", exc)
    return []


def _save_logon_hours_auto_disabled(db: Session, sams: list[str]) -> None:
    """Persiste no SQLite os sAMAccountNames desativados temporariamente por logonHours."""
    clean_sams = sorted({str(item).strip().lower() for item in sams if str(item).strip()})
    payload = json.dumps(clean_sams)
    row = db.query(AppSetting).filter(AppSetting.key == _LOGON_HOURS_AUTO_DISABLED_KEY).first()
    if row:
        row.value = payload
    else:
        db.add(AppSetting(key=_LOGON_HOURS_AUTO_DISABLED_KEY, value=payload))
    db.commit()


def _remove_logon_hours_auto_disabled(db: Session, sam_name: str) -> None:
    """Remove um usuário da lista automática quando o administrador altera o status manualmente."""
    clean_sam = sam_name.strip().lower()
    if not clean_sam:
        return
    with _logon_hours_lock:
        current = _load_logon_hours_auto_disabled(db)
        if clean_sam in current:
            _save_logon_hours_auto_disabled(db, [item for item in current if item != clean_sam])


def reconcile_ad_logon_hours_once(db: Session | None = None) -> None:
    """Reconcilia contas de usuário com logonHours no Samba 4 AD DC (thread-safe)."""
    if not AUTH_SOCKET_PATH.exists():
        return
    with _logon_hours_lock:
        own_session = db is None
        session_db = db if db is not None else SessionLocal()
        try:
            current_auto = _load_logon_hours_auto_disabled(session_db)
            res = _call_authd(
                {
                    "action": "reconcile_ad_logon_hours",
                    "auto_disabled_sams": current_auto,
                },
                timeout_sec=25.0,
            )
            if not res.get("ok") or res.get("skipped"):
                return
            next_auto = [
                str(item).strip().lower()
                for item in (res.get("autoDisabledSams") or [])
                if str(item).strip()
            ]
            if sorted(set(next_auto)) != current_auto:
                _save_logon_hours_auto_disabled(session_db, next_auto)

            for sam in res.get("disabledNow") or []:
                _record_audit_log(
                    session_db,
                    username="system:logonHours",
                    operation="auto_disable_logon_hours",
                    target=str(sam),
                    result="success",
                    source_ip="127.0.0.1",
                )
            for sam in res.get("enabledNow") or []:
                _record_audit_log(
                    session_db,
                    username="system:logonHours",
                    operation="auto_enable_logon_hours",
                    target=str(sam),
                    result="success",
                    source_ip="127.0.0.1",
                )
        except Exception as exc:
            logger.debug("Reconciliação periódica de logonHours ignorada/falhou: %s", exc)
        finally:
            if own_session:
                session_db.close()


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
                module="active-directory",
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


def _is_domain_controllers_ou(dn: str) -> bool:
    return dn.strip().lower().startswith("ou=domain controllers,")


def _annotate_container_protection(nodes: list[dict[str, Any]], protected_set: set[str]) -> None:
    for node in nodes:
        dn = str(node.get("dn") or "").strip()
        is_ou = node.get("kind") in ("ou", "dc") or dn.upper().startswith("OU=")
        if is_ou:
            node["protected"] = _is_domain_controllers_ou(dn) or (dn.lower() in protected_set)
        children = node.get("children")
        if isinstance(children, list) and children:
            _annotate_container_protection(children, protected_set)


class CreateOuPayload(BaseModel):
    name: str = Field(..., min_length=1, max_length=64)
    parentDn: str = Field(default="domain-root", max_length=512)
    protectFromDeletion: bool = True


class OuProtectionPayload(BaseModel):
    dn: str = Field(..., min_length=3, max_length=512)
    protected: bool


class DeleteOuPayload(BaseModel):
    dn: str = Field(..., min_length=3, max_length=512)
    forceSubtree: bool = True


class MoveComputerPayload(BaseModel):
    dn: str = Field(..., min_length=3, max_length=512)
    targetOuDn: str = Field(..., min_length=3, max_length=512)


class DeleteComputerPayload(BaseModel):
    dn: str = Field(..., min_length=3, max_length=512)


class ComputerStatusPayload(BaseModel):
    dn: str = Field(..., min_length=3, max_length=512)
    enabled: bool = True


class ResetComputerPayload(BaseModel):
    dn: str = Field(..., min_length=3, max_length=512)


class UpdateComputerPayload(BaseModel):
    dn: str = Field(..., min_length=3, max_length=512)
    description: str = Field(default="", max_length=256)
    location: str = Field(default="", max_length=128)
    memberOfDns: list[str] | None = None


class DeleteUserPayload(BaseModel):
    dn: str = Field(..., min_length=3, max_length=512)


class UpdateUserPayload(BaseModel):
    dn: str = Field(..., min_length=3, max_length=512)
    firstName: str = Field(default="", max_length=64)
    initials: str = Field(default="", max_length=6)
    lastName: str = Field(default="", max_length=64)
    displayName: str = Field(default="", max_length=128)
    description: str = Field(default="", max_length=256)
    office: str = Field(default="", max_length=128)
    telephone: str = Field(default="", max_length=64)
    email: str = Field(default="", max_length=128)
    webPage: str = Field(default="", max_length=256)
    userLogonName: str = Field(..., min_length=1, max_length=64)
    samAccountName: str = Field(..., min_length=1, max_length=20)
    mustChangePassword: bool = False
    cannotChangePassword: bool = False
    passwordNeverExpires: bool = False
    accountDisabled: bool = False
    unlockAccount: bool = False
    logonHours: list[bool] | None = Field(default=None, min_length=168, max_length=168)
    profilePath: str = Field(default="", max_length=260)
    scriptPath: str = Field(default="", max_length=260)
    homeDirectory: str = Field(default="", max_length=260)
    homeDrive: str = Field(default="", max_length=4)
    memberOfDns: list[str] | None = None
    accountExpiresNever: bool = True
    accountExpiresDate: str = Field(default="", max_length=10)


class UpdateOuPayload(BaseModel):
    dn: str = Field(..., min_length=3, max_length=512)
    name: str = Field(..., min_length=1, max_length=64)
    description: str = Field(default="", max_length=256)


class ResetUserPasswordPayload(BaseModel):
    dn: str = Field(..., min_length=3, max_length=512)
    newPassword: str = Field(..., min_length=1, max_length=128)
    mustChangePassword: bool = False
    unlockAccount: bool = False


class SetUserStatusPayload(BaseModel):
    dn: str = Field(..., min_length=3, max_length=512)
    enabled: bool


class MoveUserPayload(BaseModel):
    dn: str = Field(..., min_length=3, max_length=512)
    targetOuDn: str = Field(..., min_length=3, max_length=512)


class CreateGroupPayload(BaseModel):
    parentDn: str = Field(default="", max_length=512)
    name: str = Field(..., min_length=1, max_length=64)
    samAccountName: str = Field(default="", max_length=64)
    groupScope: str = Field(default="Global", max_length=20)
    groupType: str = Field(default="Security", max_length=20)
    description: str = Field(default="", max_length=256)


class UpdateGroupPayload(BaseModel):
    dn: str = Field(..., min_length=3, max_length=512)
    samAccountName: str = Field(..., min_length=1, max_length=64)
    description: str = Field(default="", max_length=256)
    email: str = Field(default="", max_length=128)
    memberDns: list[str] | None = None
    memberOfDns: list[str] | None = None


class DeleteGroupPayload(BaseModel):
    dn: str = Field(..., min_length=3, max_length=512)


class AdViewPreferencesPayload(BaseModel):
    hideSystemUsersAndGroups: bool = True


class CreateUserPayload(BaseModel):
    parentDn: str = Field(default="", max_length=512)
    firstName: str = Field(default="", max_length=64)
    initials: str = Field(default="", max_length=6)
    lastName: str = Field(default="", max_length=64)
    fullName: str = Field(..., min_length=1, max_length=128)
    userLogonName: str = Field(..., min_length=1, max_length=64)
    samAccountName: str = Field(..., min_length=1, max_length=20)
    password: str = Field(..., min_length=1, max_length=128)
    mustChangePassword: bool = True
    cannotChangePassword: bool = False
    passwordNeverExpires: bool = False
    accountDisabled: bool = False
    templateDn: str = Field(default="", max_length=512)
    office: str = Field(default="", max_length=128)
    description: str = Field(default="", max_length=256)
    profilePath: str = Field(default="", max_length=260)
    scriptPath: str = Field(default="", max_length=260)
    homeDirectory: str = Field(default="", max_length=260)
    homeDrive: str = Field(default="", max_length=4)
    logonHours: list[bool] | None = Field(default=None, min_length=168, max_length=168)
    accountExpiresNever: bool = True
    accountExpiresDate: str = Field(default="", max_length=10)
    memberOfDns: list[str] | None = None


def _call_authd(payload: dict[str, Any], timeout_sec: float = 15.0) -> dict[str, Any]:
    """Envia comando estruturado para o daemon opnserver-authd via socket Unix."""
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


@router.get("/overview")
def get_ad_overview(db: Session = Depends(get_db)) -> dict[str, Any]:
    """Retorna domínio real, NetBIOS e contêineres/OUs do Samba 4 AD DC provisionado."""
    try:
        res = _call_authd({"action": "get_ad_overview"})
        if not res.get("ok"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=str(
                    res.get("error")
                    or res.get("detail")
                    or "Não foi possível consultar o Samba 4 AD DC."
                ),
            )
        containers = res.get("containers", [])
        if isinstance(containers, list):
            protected_set = _load_protected_ous(db)
            _annotate_container_protection(containers, protected_set)
        return {
            "domainName": str(res.get("domainName") or ""),
            "netbiosName": str(res.get("netbiosName") or ""),
            "containers": containers,
            "savestates": res.get("savestates", []),
            "hideSystemUsersAndGroups": _load_hide_system_objects(db),
        }
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Erro inesperado em GET /api/ad/overview")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Erro interno ao consultar Active Directory: {exc}",
        ) from exc


@router.put("/preferences")
@router.post("/preferences")
def save_ad_view_preferences(
    payload: AdViewPreferencesPayload,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Persiste a preferência de exibição (ocultar usuários e grupos do sistema) no SQLite."""
    _ensure_admin_user(session)
    _save_hide_system_objects(db, payload.hideSystemUsersAndGroups)
    return {
        "ok": True,
        "hideSystemUsersAndGroups": payload.hideSystemUsersAndGroups,
    }


@router.get("/groups")
def list_ad_groups() -> list[dict[str, Any]]:
    """Lista todos os grupos do domínio Samba 4 AD DC para seleção em 'Membro de'."""
    try:
        res = _call_authd({"action": "list_ad_groups"}, timeout_sec=20.0)
        if not res.get("ok"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=str(res.get("error") or "Não foi possível listar os grupos do Active Directory."),
            )
        groups = res.get("groups", [])
        return groups if isinstance(groups, list) else []
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Erro inesperado em GET /api/ad/groups")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Erro interno ao consultar grupos do Active Directory: {exc}",
        ) from exc


@router.post("/group")
def create_ad_group(
    payload: CreateGroupPayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Cria um grupo real (Security ou Distribution) no Samba 4 AD DC."""
    try:
        actor = _ensure_admin_user(session)
        clean_parent = payload.parentDn.strip()
        lower_parent = clean_parent.lower()
        if (
            lower_parent.startswith("ou=domain controllers,")
            or lower_parent.startswith("cn=builtin,")
        ):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Não é permitido criar grupos em contêineres críticos do sistema.",
            )

        res = _call_authd(
            {
                "action": "create_ad_group",
                "parentDn": clean_parent,
                "name": payload.name.strip(),
                "samAccountName": payload.samAccountName.strip(),
                "groupScope": payload.groupScope.strip(),
                "groupType": payload.groupType.strip(),
                "description": payload.description.strip(),
            },
            timeout_sec=25.0,
        )
        if not res.get("ok"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=str(
                    res.get("error")
                    or res.get("detail")
                    or "Não foi possível criar o grupo no Active Directory."
                ),
            )

        client_ip = request.headers.get("x-real-ip") or (
            request.client.host if request.client else None
        )
        _record_audit_log(
            db,
            username=actor,
            operation="create_group",
            target=str(res.get("dn") or payload.name),
            result="success",
            source_ip=client_ip,
        )
        return res
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Erro inesperado em POST /api/ad/group")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Erro interno ao criar grupo: {exc}",
        ) from exc


@router.get("/principals")
def list_ad_principals() -> list[dict[str, Any]]:
    """Lista usuários, grupos e computadores do domínio para seleção de membros."""
    try:
        res = _call_authd({"action": "list_ad_principals"}, timeout_sec=20.0)
        if not res.get("ok"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=str(res.get("error") or "Não foi possível listar os objetos do Active Directory."),
            )
        principals = res.get("principals", [])
        return principals if isinstance(principals, list) else []
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Erro inesperado em GET /api/ad/principals")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Erro interno ao consultar objetos do Active Directory: {exc}",
        ) from exc


@router.get("/group/details")
def get_ad_group_details(
    dn: str = Query(..., min_length=3, max_length=512),
) -> dict[str, Any]:
    """Retorna os atributos e membros reais de um grupo do Samba 4 AD DC."""
    try:
        res = _call_authd({"action": "get_ad_group_details", "dn": dn}, timeout_sec=20.0)
        if not res.get("ok"):
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=str(res.get("error") or "Grupo não encontrado no Active Directory."),
            )
        return res
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Erro inesperado em GET /api/ad/group/details")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Erro interno ao consultar detalhes do grupo: {exc}",
        ) from exc


def _execute_update_ad_group(
    payload: UpdateGroupPayload,
    request: Request,
    session: dict[str, Any],
    db: Session,
) -> dict[str, Any]:
    """Atualiza propriedades e membros reais de um grupo no Samba 4 AD DC com auditoria."""
    try:
        actor = _ensure_admin_user(session)
        res = _call_authd(
            {
                "action": "update_ad_group",
                "dn": payload.dn,
                "samAccountName": payload.samAccountName,
                "description": payload.description,
                "email": payload.email,
                "memberDns": payload.memberDns,
                "memberOfDns": payload.memberOfDns,
            },
            timeout_sec=25.0,
        )
        if not res.get("ok"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=str(
                    res.get("error")
                    or res.get("detail")
                    or "Não foi possível atualizar o grupo no Active Directory."
                ),
            )

        client_ip = request.headers.get("x-real-ip") or (
            request.client.host if request.client else None
        )
        _record_audit_log(
            db,
            username=actor,
            operation="update_group",
            target=payload.dn.strip(),
            result="success",
            source_ip=client_ip,
        )
        return res
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Erro inesperado ao atualizar grupo")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Erro interno ao atualizar grupo: {exc}",
        ) from exc


@router.put("/group")
def update_ad_group(
    payload: UpdateGroupPayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Atualiza propriedades e membros de um grupo no Samba 4 AD DC."""
    return _execute_update_ad_group(payload, request, session, db)


@router.post("/group/update")
def update_ad_group_post(
    payload: UpdateGroupPayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Atualiza propriedades e membros de um grupo via POST."""
    return _execute_update_ad_group(payload, request, session, db)


def _execute_delete_ad_group(
    payload: DeleteGroupPayload,
    request: Request,
    session: dict[str, Any],
    db: Session,
) -> dict[str, Any]:
    """Executa exclusão segura de um grupo real no Samba 4 AD DC."""
    try:
        actor = _ensure_admin_user(session)
        clean_dn = payload.dn.strip()
        lower_dn = clean_dn.lower()

        protected_prefixes = (
            "cn=domain admins,",
            "cn=enterprise admins,",
            "cn=schema admins,",
            "cn=domain users,",
            "cn=domain computers,",
            "cn=domain controllers,",
            "cn=domain guests,",
            "cn=administrators,",
            "cn=dnsadmins,",
            "cn=dnsupdateproxy,",
        )
        if (
            lower_dn.startswith(protected_prefixes)
            or ",cn=builtin," in lower_dn
            or ",ou=domain controllers," in lower_dn
        ):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Este grupo é protegido pelo Active Directory e não pode ser excluído.",
            )

        res = _call_authd({"action": "delete_ad_group", "dn": clean_dn}, timeout_sec=25.0)
        if not res.get("ok"):
            err_detail = str(
                res.get("error")
                or res.get("detail")
                or "Não foi possível excluir o grupo no Active Directory."
            )
            err_status = (
                status.HTTP_403_FORBIDDEN
                if "protegid" in err_detail.lower()
                or "não é permitido" in err_detail.lower()
                or "grupo primário" in err_detail.lower()
                else status.HTTP_400_BAD_REQUEST
            )
            raise HTTPException(status_code=err_status, detail=err_detail)

        client_ip = request.headers.get("x-real-ip") or (
            request.client.host if request.client else None
        )
        _record_audit_log(
            db,
            username=actor,
            operation="delete_group",
            target=clean_dn,
            result="success",
            source_ip=client_ip,
        )

        return {
            "ok": True,
            "deletedDn": str(res.get("deletedDn") or clean_dn),
            "name": str(res.get("name") or ""),
            "samAccountName": str(res.get("samAccountName") or ""),
        }
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Erro inesperado ao excluir grupo")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Erro interno ao excluir grupo: {exc}",
        ) from exc


@router.delete("/group")
def delete_ad_group(
    payload: DeleteGroupPayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Exclui um grupo real do Samba 4 AD DC."""
    return _execute_delete_ad_group(payload, request, session, db)


@router.post("/group/delete")
def delete_ad_group_post(
    payload: DeleteGroupPayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Exclui um grupo via POST (compatível com proxies sem corpo em DELETE)."""
    return _execute_delete_ad_group(payload, request, session, db)


@router.get("/objects")
def get_ad_objects(
    dn: str = Query(..., min_length=1, max_length=512),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    """Lista os objetos reais (usuários, grupos, computadores, OUs) do contêiner informado."""
    try:
        res = _call_authd({"action": "get_ad_objects", "dn": dn})
        if not res.get("ok"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=str(
                    res.get("error")
                    or res.get("detail")
                    or "Não foi possível listar objetos do Active Directory."
                ),
            )
        objects = res.get("objects", [])
        if isinstance(objects, list):
            protected_set = _load_protected_ous(db)
            auto_disabled_set = set(_load_logon_hours_auto_disabled(db))
            for item in objects:
                if item.get("type") == "Unidade Organizacional":
                    item_dn = str(item.get("dn") or "").strip()
                    item["protected"] = _is_domain_controllers_ou(item_dn) or (
                        item_dn.lower() in protected_set
                    )
                elif item.get("type") == "Usuário" and item.get("enabled") is False:
                    item_sam = str(item.get("samAccountName") or "").strip().lower()
                    item["autoDisabledByLogonHours"] = bool(
                        item_sam and item_sam in auto_disabled_set
                    )
            return objects
        return []
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Erro inesperado em GET /api/ad/objects")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Erro interno ao listar objetos do Active Directory: {exc}",
        ) from exc


@router.post("/ou")
def create_ad_ou(
    payload: CreateOuPayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Cria uma Unidade Organizacional real na raiz do domínio ou dentro de outra OU."""
    try:
        actor = _ensure_admin_user(session)
        res = _call_authd(
            {
                "action": "create_ad_ou",
                "name": payload.name,
                "parentDn": payload.parentDn,
                "protectFromDeletion": payload.protectFromDeletion,
            }
        )
        if not res.get("ok"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=str(
                    res.get("error")
                    or res.get("detail")
                    or "Não foi possível criar a Unidade Organizacional."
                ),
            )

        created_dn = str(res.get("dn") or "").strip()
        if created_dn and payload.protectFromDeletion:
            protected_set = _load_protected_ous(db)
            protected_set.add(created_dn.lower())
            _save_protected_ous(db, protected_set)

        client_ip = request.headers.get("x-real-ip") or (
            request.client.host if request.client else None
        )
        _record_audit_log(
            db,
            username=actor,
            operation="create_ou",
            target=created_dn or payload.name,
            result="success",
            source_ip=client_ip,
        )

        return {
            "ok": True,
            "dn": created_dn,
            "name": str(res.get("name") or payload.name),
            "protected": payload.protectFromDeletion,
        }
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Erro inesperado em POST /api/ad/ou")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Erro interno ao criar Unidade Organizacional: {exc}",
        ) from exc


@router.patch("/ou/protection")
def set_ad_ou_protection(
    payload: OuProtectionPayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Ativa ou desativa a proteção contra exclusão acidental de uma Unidade Organizacional."""
    try:
        actor = _ensure_admin_user(session)
        clean_dn = payload.dn.strip()
        if not clean_dn.upper().startswith("OU="):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="A proteção contra exclusão aplica-se apenas a Unidades Organizacionais (OU=...).",
            )
        if _is_domain_controllers_ou(clean_dn) and not payload.protected:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="A proteção da OU crítica 'Domain Controllers' não pode ser removida.",
            )

        protected_set = _load_protected_ous(db)
        norm_dn = clean_dn.lower()
        if payload.protected:
            protected_set.add(norm_dn)
        else:
            protected_set.discard(norm_dn)
        _save_protected_ous(db, protected_set)

        client_ip = request.headers.get("x-real-ip") or (
            request.client.host if request.client else None
        )
        _record_audit_log(
            db,
            username=actor,
            operation="protect_ou" if payload.protected else "unprotect_ou",
            target=clean_dn,
            result="success",
            source_ip=client_ip,
        )
        return {"ok": True, "dn": clean_dn, "protected": payload.protected}
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Erro inesperado em PATCH /api/ad/ou/protection")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Erro interno ao atualizar proteção da OU: {exc}",
        ) from exc


def _execute_delete_ad_ou(
    payload: DeleteOuPayload,
    request: Request,
    session: dict[str, Any],
    db: Session,
) -> dict[str, Any]:
    """Executa a exclusão segura de uma Unidade Organizacional após checar permissões e proteção."""
    try:
        actor = _ensure_admin_user(session)
        clean_dn = payload.dn.strip()
        norm_dn = clean_dn.lower()
        if not clean_dn.upper().startswith("OU="):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Apenas Unidades Organizacionais (OU=...) podem ser excluídas por este recurso.",
            )
        if _is_domain_controllers_ou(clean_dn):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="A OU crítica 'Domain Controllers' não pode ser excluída.",
            )

        protected_set = _load_protected_ous(db)
        blocking = [
            p for p in protected_set if p == norm_dn or p.endswith(f",{norm_dn}")
        ]
        if blocking:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=(
                    "Esta Unidade Organizacional (ou uma sub-OU interna) está protegida contra exclusão acidental. "
                    "Desproteja a OU antes de confirmar a exclusão."
                ),
            )

        res = _call_authd(
            {
                "action": "delete_ad_ou",
                "dn": clean_dn,
                "forceSubtree": payload.forceSubtree,
            },
            timeout_sec=35.0,
        )
        if not res.get("ok"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=str(
                    res.get("error")
                    or res.get("detail")
                    or "Não foi possível excluir a Unidade Organizacional."
                ),
            )

        remaining = {
            p for p in protected_set if p != norm_dn and not p.endswith(f",{norm_dn}")
        }
        if len(remaining) != len(protected_set):
            _save_protected_ous(db, remaining)

        client_ip = request.headers.get("x-real-ip") or (
            request.client.host if request.client else None
        )
        _record_audit_log(
            db,
            username=actor,
            operation="delete_ou",
            target=clean_dn,
            result="success",
            source_ip=client_ip,
        )

        return {"ok": True, "deletedDn": clean_dn}
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Erro inesperado ao excluir OU")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Erro interno ao excluir Unidade Organizacional: {exc}",
        ) from exc


@router.delete("/ou")
def delete_ad_ou(
    payload: DeleteOuPayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Exclui uma Unidade Organizacional real do Samba 4 AD DC se não estiver protegida."""
    return _execute_delete_ad_ou(payload, request, session, db)


@router.post("/ou/delete")
def delete_ad_ou_post(
    payload: DeleteOuPayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Exclui uma Unidade Organizacional via POST (compatível com proxies que restringem corpo em DELETE)."""
    return _execute_delete_ad_ou(payload, request, session, db)


@router.post("/computer/move")
def move_ad_computer(
    payload: MoveComputerPayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Move um computador real do Samba 4 AD DC para uma Unidade Organizacional (OU)."""
    try:
        actor = _ensure_admin_user(session)
        res = _call_authd(
            {
                "action": "move_ad_computer",
                "dn": payload.dn,
                "targetOuDn": payload.targetOuDn,
            },
            timeout_sec=25.0,
        )
        if not res.get("ok"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=str(
                    res.get("error")
                    or res.get("detail")
                    or "Não foi possível mover o computador para a Unidade Organizacional."
                ),
            )

        client_ip = request.headers.get("x-real-ip") or (
            request.client.host if request.client else None
        )
        _record_audit_log(
            db,
            username=actor,
            operation="move_computer",
            target=f"{payload.dn} -> {payload.targetOuDn}",
            result="success",
            source_ip=client_ip,
        )

        return {
            "ok": True,
            "oldDn": str(res.get("oldDn") or payload.dn),
            "newDn": str(res.get("newDn") or ""),
            "targetOuDn": str(res.get("targetOuDn") or payload.targetOuDn),
        }
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Erro inesperado em POST /api/ad/computer/move")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Erro interno ao mover computador: {exc}",
        ) from exc


def _execute_delete_ad_computer(
    payload: DeleteComputerPayload,
    request: Request,
    session: dict[str, Any],
    db: Session,
) -> dict[str, Any]:
    """Executa exclusão segura de um computador real no Samba 4 AD DC."""
    try:
        actor = _ensure_admin_user(session)
        clean_dn = payload.dn.strip()
        if ",ou=domain controllers," in clean_dn.lower():
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Não é permitido excluir um Controlador de Domínio (Domain Controller).",
            )

        res = _call_authd(
            {"action": "delete_ad_computer", "dn": clean_dn},
            timeout_sec=25.0,
        )
        if not res.get("ok"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=str(
                    res.get("error")
                    or res.get("detail")
                    or "Não foi possível excluir o computador no Active Directory."
                ),
            )

        quarantined = _load_quarantined_computer_spns(db)
        trust_backups = _load_disabled_computer_trust_backups(db)
        sam_guess = _guess_computer_sam_from_dn(clean_dn)
        removed_any = False
        removed_trust_any = False
        for key in (sam_guess, clean_dn.lower()):
            if key and key in quarantined:
                quarantined.pop(key, None)
                removed_any = True
            if key and key in trust_backups:
                trust_backups.pop(key, None)
                removed_trust_any = True
        if removed_any:
            _save_quarantined_computer_spns(db, quarantined)
        if removed_trust_any:
            _save_disabled_computer_trust_backups(db, trust_backups)

        client_ip = request.headers.get("x-real-ip") or (
            request.client.host if request.client else None
        )
        _record_audit_log(
            db,
            username=actor,
            operation="delete_computer",
            target=clean_dn,
            result="success",
            source_ip=client_ip,
        )

        return {
            "ok": True,
            "deletedDn": str(res.get("deletedDn") or clean_dn),
            "name": str(res.get("name") or ""),
        }
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Erro inesperado ao excluir computador")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Erro interno ao excluir computador: {exc}",
        ) from exc


@router.delete("/computer")
def delete_ad_computer(
    payload: DeleteComputerPayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Exclui uma conta de computador real do Samba 4 AD DC."""
    return _execute_delete_ad_computer(payload, request, session, db)


@router.post("/computer/delete")
def delete_ad_computer_post(
    payload: DeleteComputerPayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Exclui uma conta de computador via POST (compatível com proxies sem corpo em DELETE)."""
    return _execute_delete_ad_computer(payload, request, session, db)


def _raise_computer_authd_error(res: dict[str, Any], default_msg: str) -> None:
    detail = str(res.get("error") or res.get("detail") or default_msg)
    status_code = (
        status.HTTP_403_FORBIDDEN
        if "controlador de domínio" in detail.lower() or "domain controller" in detail.lower()
        else status.HTTP_400_BAD_REQUEST
    )
    raise HTTPException(status_code=status_code, detail=detail)


@router.post("/computer/status")
def set_ad_computer_status(
    payload: ComputerStatusPayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Ativa ou desativa uma conta de computador real no Samba 4 AD DC (bloqueia Domain Controllers)."""
    try:
        actor = _ensure_admin_user(session)
        clean_dn = payload.dn.strip()
        if ",ou=domain controllers," in clean_dn.lower():
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Não é permitido ativar ou desativar um Controlador de Domínio (Domain Controller).",
            )

        quarantined = _load_quarantined_computer_spns(db)
        trust_backups = _load_disabled_computer_trust_backups(db)
        sam_guess = _guess_computer_sam_from_dn(clean_dn)
        authd_payload: dict[str, Any] = {
            "action": "set_ad_computer_status",
            "dn": clean_dn,
            "enabled": payload.enabled,
        }
        if payload.enabled:
            saved_trust = trust_backups.get(sam_guess) or trust_backups.get(clean_dn.lower())
            if saved_trust:
                authd_payload["restore_trust"] = saved_trust
            saved_spns = quarantined.get(sam_guess) or quarantined.get(clean_dn.lower()) or []
            if saved_spns:
                authd_payload["restore_spns"] = saved_spns

        res = _call_authd(authd_payload, timeout_sec=20.0)
        if not res.get("ok"):
            _raise_computer_authd_error(res, "Não foi possível alterar o estado da conta de computador.")

        sam_key = str(res.get("samAccountName") or "").strip().lower() or sam_guess
        if not payload.enabled:
            trust_backup = res.get("trustBackup")
            if isinstance(trust_backup, dict) and trust_backup.get("unicodePwdB64") and sam_key:
                trust_backups[sam_key] = trust_backup
                _save_disabled_computer_trust_backups(db, trust_backups)
        else:
            changed_spn = False
            changed_trust = False
            for key in (sam_key, sam_guess, clean_dn.lower()):
                if key and key in quarantined:
                    quarantined.pop(key, None)
                    changed_spn = True
                if key and key in trust_backups:
                    trust_backups.pop(key, None)
                    changed_trust = True
            if changed_spn:
                _save_quarantined_computer_spns(db, quarantined)
            if changed_trust:
                _save_disabled_computer_trust_backups(db, trust_backups)

        client_ip = request.headers.get("x-real-ip") or (
            request.client.host if request.client else None
        )
        _record_audit_log(
            db,
            username=actor,
            operation="enable_computer" if payload.enabled else "disable_computer",
            target=clean_dn,
            result="success",
            source_ip=client_ip,
        )

        return {
            "ok": True,
            "dn": str(res.get("dn") or clean_dn),
            "name": str(res.get("name") or ""),
            "samAccountName": str(res.get("samAccountName") or ""),
            "enabled": bool(res.get("enabled", payload.enabled)),
        }
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Erro inesperado ao alterar status do computador")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Erro interno ao alterar status do computador: {exc}",
        ) from exc


@router.post("/computer/reset")
def reset_ad_computer_account(
    payload: ResetComputerPayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Redefine a senha de máquina da conta de computador no Samba 4 AD DC."""
    try:
        actor = _ensure_admin_user(session)
        clean_dn = payload.dn.strip()
        if ",ou=domain controllers," in clean_dn.lower():
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Não é permitido redefinir a conta de um Controlador de Domínio (Domain Controller).",
            )

        res = _call_authd(
            {"action": "reset_ad_computer_account", "dn": clean_dn},
            timeout_sec=25.0,
        )
        if not res.get("ok"):
            _raise_computer_authd_error(res, "Não foi possível redefinir a conta de computador.")

        client_ip = request.headers.get("x-real-ip") or (
            request.client.host if request.client else None
        )
        _record_audit_log(
            db,
            username=actor,
            operation="reset_computer",
            target=clean_dn,
            result="success",
            source_ip=client_ip,
        )

        return {
            "ok": True,
            "dn": str(res.get("dn") or clean_dn),
            "name": str(res.get("name") or ""),
            "samAccountName": str(res.get("samAccountName") or ""),
        }
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Erro inesperado ao redefinir conta de computador")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Erro interno ao redefinir conta de computador: {exc}",
        ) from exc


@router.get("/computer/details")
def get_ad_computer_details(
    dn: str = Query(..., min_length=3, max_length=512),
    session: dict[str, Any] = Depends(require_active_session),
) -> dict[str, Any]:
    """Retorna os atributos completos de um computador no Samba 4 AD DC."""
    try:
        _ensure_admin_user(session)
        res = _call_authd(
            {"action": "get_ad_computer_details", "dn": dn.strip()},
            timeout_sec=15.0,
        )
        if not res.get("ok"):
            _raise_computer_authd_error(res, "Não foi possível carregar as propriedades do computador.")
        return {"ok": True, "computer": res.get("computer")}
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Erro inesperado ao ler propriedades do computador")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Erro interno ao consultar propriedades do computador: {exc}",
        ) from exc


def _execute_update_ad_computer(
    payload: UpdateComputerPayload,
    request: Request,
    session: dict[str, Any],
    db: Session,
) -> dict[str, Any]:
    """Executa atualização segura de propriedades e grupos de um computador no Samba 4 AD DC."""
    try:
        actor = _ensure_admin_user(session)
        clean_dn = payload.dn.strip()
        authd_req: dict[str, Any] = {
            "action": "update_ad_computer",
            "dn": clean_dn,
            "description": payload.description.strip(),
            "location": payload.location.strip(),
        }
        if payload.memberOfDns is not None:
            if ",ou=domain controllers," in clean_dn.lower():
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Não é permitido alterar os grupos de um Controlador de Domínio (Domain Controller).",
                )
            authd_req["memberOfDns"] = [item.strip() for item in payload.memberOfDns if item.strip()]

        res = _call_authd(authd_req, timeout_sec=25.0)
        if not res.get("ok"):
            _raise_computer_authd_error(res, "Não foi possível atualizar as propriedades do computador.")

        client_ip = request.headers.get("x-real-ip") or (
            request.client.host if request.client else None
        )
        _record_audit_log(
            db,
            username=actor,
            operation="update_computer",
            target=clean_dn,
            result="success",
            source_ip=client_ip,
        )

        return {
            "ok": True,
            "dn": str(res.get("dn") or clean_dn),
            "name": str(res.get("name") or ""),
            "samAccountName": str(res.get("samAccountName") or ""),
        }
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Erro inesperado ao atualizar computador")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Erro interno ao atualizar computador: {exc}",
        ) from exc


@router.put("/computer")
def update_ad_computer(
    payload: UpdateComputerPayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Atualiza descrição, localização e participação em grupos de um computador."""
    return _execute_update_ad_computer(payload, request, session, db)


@router.post("/computer/update")
def update_ad_computer_post(
    payload: UpdateComputerPayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Atualiza propriedades do computador via POST."""
    return _execute_update_ad_computer(payload, request, session, db)


@router.post("/user")
def create_ad_user(
    payload: CreateUserPayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Cria um usuário real no Samba 4 AD DC em uma OU ou na pasta padrão Users."""
    try:
        actor = _ensure_admin_user(session)
        clean_tpl = payload.templateDn.strip()
        if clean_tpl:
            lower_tpl = clean_tpl.lower()
            if (
                lower_tpl.startswith("cn=administrator,")
                or lower_tpl.startswith("cn=guest,")
                or lower_tpl.startswith("cn=krbtgt,")
                or ",cn=builtin," in lower_tpl
                or ",ou=domain controllers," in lower_tpl
            ):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Não é permitido copiar uma conta interna ou protegida como modelo.",
                )

        res = _call_authd(
            {
                "action": "create_ad_user",
                "parentDn": payload.parentDn,
                "firstName": payload.firstName,
                "initials": payload.initials,
                "lastName": payload.lastName,
                "fullName": payload.fullName,
                "userLogonName": payload.userLogonName,
                "samAccountName": payload.samAccountName,
                "password": payload.password,
                "mustChangePassword": payload.mustChangePassword,
                "cannotChangePassword": payload.cannotChangePassword,
                "passwordNeverExpires": payload.passwordNeverExpires,
                "accountDisabled": payload.accountDisabled,
                "templateDn": clean_tpl,
                "office": payload.office,
                "description": payload.description,
                "profilePath": payload.profilePath,
                "scriptPath": payload.scriptPath,
                "homeDirectory": payload.homeDirectory,
                "homeDrive": payload.homeDrive,
                "logonHours": payload.logonHours,
                "accountExpiresNever": payload.accountExpiresNever,
                "accountExpiresDate": payload.accountExpiresDate,
                "memberOfDns": payload.memberOfDns,
            },
            timeout_sec=25.0,
        )
        if not res.get("ok"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=str(
                    res.get("error")
                    or res.get("detail")
                    or "Não foi possível criar o usuário no Active Directory."
                ),
            )

        client_ip = request.headers.get("x-real-ip") or (
            request.client.host if request.client else None
        )
        _record_audit_log(
            db,
            username=actor,
            operation="copy_user" if clean_tpl else "create_user",
            target=str(res.get("dn") or payload.samAccountName),
            result="success",
            source_ip=client_ip,
        )

        return {
            "ok": True,
            "dn": str(res.get("dn") or ""),
            "samAccountName": str(res.get("samAccountName") or payload.samAccountName),
            "fullName": str(res.get("fullName") or payload.fullName),
            "upn": str(res.get("upn") or ""),
            "parentDn": str(res.get("parentDn") or payload.parentDn),
        }
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Erro inesperado em POST /api/ad/user")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Erro interno ao criar usuário: {exc}",
        ) from exc


def _execute_delete_ad_user(
    payload: DeleteUserPayload,
    request: Request,
    session: dict[str, Any],
    db: Session,
) -> dict[str, Any]:
    """Executa exclusão segura de um usuário real no Samba 4 AD DC."""
    try:
        actor = _ensure_admin_user(session)
        clean_dn = payload.dn.strip()
        lower_dn = clean_dn.lower()

        if (
            lower_dn.startswith("cn=administrator,")
            or lower_dn.startswith("cn=guest,")
            or lower_dn.startswith("cn=krbtgt,")
            or ",cn=builtin," in lower_dn
            or ",ou=domain controllers," in lower_dn
        ):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Esta conta é protegida pelo Active Directory e não pode ser excluída.",
            )

        res = _call_authd(
            {"action": "delete_ad_user", "dn": clean_dn},
            timeout_sec=25.0,
        )
        if not res.get("ok"):
            err_detail = str(
                res.get("error")
                or res.get("detail")
                or "Não foi possível excluir o usuário no Active Directory."
            )
            err_status = (
                status.HTTP_403_FORBIDDEN
                if "protegid" in err_detail.lower() or "não é permitido" in err_detail.lower()
                else status.HTTP_400_BAD_REQUEST
            )
            raise HTTPException(status_code=err_status, detail=err_detail)

        client_ip = request.headers.get("x-real-ip") or (
            request.client.host if request.client else None
        )
        _record_audit_log(
            db,
            username=actor,
            operation="delete_user",
            target=clean_dn,
            result="success",
            source_ip=client_ip,
        )

        return {
            "ok": True,
            "deletedDn": str(res.get("deletedDn") or clean_dn),
            "name": str(res.get("name") or ""),
            "samAccountName": str(res.get("samAccountName") or ""),
        }
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Erro inesperado ao excluir usuário")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Erro interno ao excluir usuário: {exc}",
        ) from exc


@router.delete("/user")
def delete_ad_user(
    payload: DeleteUserPayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Exclui uma conta de usuário real do Samba 4 AD DC."""
    return _execute_delete_ad_user(payload, request, session, db)


@router.post("/user/delete")
def delete_ad_user_post(
    payload: DeleteUserPayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Exclui uma conta de usuário via POST (compatível com proxies sem corpo em DELETE)."""
    return _execute_delete_ad_user(payload, request, session, db)


@router.get("/user/details")
def get_ad_user_details(
    dn: str = Query(..., min_length=3, max_length=512),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Retorna os atributos reais das abas Geral e Conta de um usuário do Samba 4 AD DC."""
    try:
        res = _call_authd({"action": "get_ad_user_details", "dn": dn}, timeout_sec=20.0)
        if not res.get("ok"):
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=str(res.get("error") or "Usuário não encontrado no Active Directory."),
            )
        sam_lower = str(res.get("samAccountName") or "").strip().lower()
        auto_disabled_set = set(_load_logon_hours_auto_disabled(db))
        res["autoDisabledByLogonHours"] = bool(
            res.get("accountDisabled") and sam_lower and sam_lower in auto_disabled_set
        )
        return res
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Erro inesperado em GET /api/ad/user/details")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Erro interno ao consultar detalhes do usuário: {exc}",
        ) from exc


def _execute_update_ad_user(
    payload: UpdateUserPayload,
    request: Request,
    session: dict[str, Any],
    db: Session,
) -> dict[str, Any]:
    """Atualiza atributos reais de um usuário no Samba 4 AD DC e registra auditoria."""
    try:
        actor = _ensure_admin_user(session)
        res = _call_authd(
            {
                "action": "update_ad_user",
                "dn": payload.dn,
                "firstName": payload.firstName,
                "initials": payload.initials,
                "lastName": payload.lastName,
                "displayName": payload.displayName,
                "description": payload.description,
                "office": payload.office,
                "telephone": payload.telephone,
                "email": payload.email,
                "webPage": payload.webPage,
                "userLogonName": payload.userLogonName,
                "samAccountName": payload.samAccountName,
                "mustChangePassword": payload.mustChangePassword,
                "cannotChangePassword": payload.cannotChangePassword,
                "passwordNeverExpires": payload.passwordNeverExpires,
                "accountDisabled": payload.accountDisabled,
                "unlockAccount": payload.unlockAccount,
                "logonHours": payload.logonHours,
                "profilePath": payload.profilePath,
                "scriptPath": payload.scriptPath,
                "homeDirectory": payload.homeDirectory,
                "homeDrive": payload.homeDrive,
                "memberOfDns": payload.memberOfDns,
                "accountExpiresNever": payload.accountExpiresNever,
                "accountExpiresDate": payload.accountExpiresDate,
            },
            timeout_sec=25.0,
        )
        if not res.get("ok"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=str(
                    res.get("error")
                    or res.get("detail")
                    or "Não foi possível atualizar o usuário no Active Directory."
                ),
            )

        client_ip = request.headers.get("x-real-ip") or (
            request.client.host if request.client else None
        )
        _record_audit_log(
            db,
            username=actor,
            operation="update_user",
            target=payload.dn.strip(),
            result="success",
            source_ip=client_ip,
        )
        sam_lower = payload.samAccountName.strip().lower()
        was_auto_disabled = sam_lower in _load_logon_hours_auto_disabled(db)
        if payload.accountDisabled:
            _remove_logon_hours_auto_disabled(db, payload.samAccountName)
        elif payload.logonHours is not None or was_auto_disabled:
            reconcile_ad_logon_hours_once(db)
        return res
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Erro inesperado ao atualizar usuário")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Erro interno ao atualizar usuário: {exc}",
        ) from exc


@router.put("/user")
def update_ad_user(
    payload: UpdateUserPayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Atualiza propriedades reais de um usuário no Samba 4 AD DC."""
    return _execute_update_ad_user(payload, request, session, db)


@router.post("/user/update")
def update_ad_user_post(
    payload: UpdateUserPayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Atualiza propriedades de um usuário via POST."""
    return _execute_update_ad_user(payload, request, session, db)


@router.get("/ou/details")
def get_ad_ou_details(
    dn: str = Query(..., min_length=3, max_length=512),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Retorna os atributos reais de uma Unidade Organizacional no Samba 4 AD DC."""
    try:
        res = _call_authd({"action": "get_ad_ou_details", "dn": dn}, timeout_sec=20.0)
        if not res.get("ok"):
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=str(res.get("error") or "Unidade Organizacional não encontrada."),
            )
        protected_set = _load_protected_ous(db)
        norm_dn = str(res.get("dn") or dn).strip().lower()
        res["protected"] = _is_domain_controllers_ou(norm_dn) or (norm_dn in protected_set)
        return res
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Erro inesperado em GET /api/ad/ou/details")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Erro interno ao consultar Unidade Organizacional: {exc}",
        ) from exc


def _execute_update_ad_ou(
    payload: UpdateOuPayload,
    request: Request,
    session: dict[str, Any],
    db: Session,
) -> dict[str, Any]:
    """Renomeia (apenas a OU clicada) e/ou atualiza descrição de uma OU real no Samba 4 AD DC."""
    try:
        actor = _ensure_admin_user(session)
        clean_dn = payload.dn.strip()
        res = _call_authd(
            {
                "action": "update_ad_ou",
                "dn": clean_dn,
                "name": payload.name.strip(),
                "description": payload.description.strip(),
            },
            timeout_sec=25.0,
        )
        if not res.get("ok"):
            err_detail = str(
                res.get("error")
                or res.get("detail")
                or "Não foi possível atualizar a Unidade Organizacional."
            )
            err_status = (
                status.HTTP_403_FORBIDDEN
                if "domain controllers" in err_detail.lower() or "não é permitido" in err_detail.lower()
                else status.HTTP_400_BAD_REQUEST
            )
            raise HTTPException(status_code=err_status, detail=err_detail)

        old_dn = str(res.get("oldDn") or clean_dn).strip()
        new_dn = str(res.get("newDn") or old_dn).strip()
        if old_dn.lower() != new_dn.lower():
            protected_set = _load_protected_ous(db)
            old_lower = old_dn.lower()
            new_lower = new_dn.lower()
            updated_protected: set[str] = set()
            changed = False
            for item in protected_set:
                if item == old_lower:
                    updated_protected.add(new_lower)
                    changed = True
                elif item.endswith(f",{old_lower}"):
                    prefix = item[: -len(old_lower)]
                    updated_protected.add(f"{prefix}{new_lower}")
                    changed = True
                else:
                    updated_protected.add(item)
            if changed:
                _save_protected_ous(db, updated_protected)

        client_ip = request.headers.get("x-real-ip") or (
            request.client.host if request.client else None
        )
        _record_audit_log(
            db,
            username=actor,
            operation="update_ou",
            target=f"{old_dn} -> {new_dn}" if old_dn.lower() != new_dn.lower() else new_dn,
            result="success",
            source_ip=client_ip,
        )
        return res
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Erro inesperado ao atualizar OU")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Erro interno ao atualizar Unidade Organizacional: {exc}",
        ) from exc


@router.put("/ou")
def update_ad_ou(
    payload: UpdateOuPayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Atualiza nome/descrição de uma Unidade Organizacional no Samba 4 AD DC."""
    return _execute_update_ad_ou(payload, request, session, db)


@router.post("/ou/update")
def update_ad_ou_post(
    payload: UpdateOuPayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Atualiza nome/descrição de uma Unidade Organizacional via POST."""
    return _execute_update_ad_ou(payload, request, session, db)


@router.post("/user/reset-password")
def reset_ad_user_password(
    payload: ResetUserPasswordPayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Redefine a senha de um usuário real no Samba 4 AD DC com auditoria."""
    try:
        actor = _ensure_admin_user(session)
        clean_dn = payload.dn.strip()
        lower_dn = clean_dn.lower()

        if (
            lower_dn.startswith("cn=krbtgt,")
            or lower_dn.startswith("cn=guest,")
            or ",cn=builtin," in lower_dn
            or ",ou=domain controllers," in lower_dn
        ):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Esta conta protegida não pode ter a senha redefinida por esta interface.",
            )

        res = _call_authd(
            {
                "action": "reset_ad_user_password",
                "dn": clean_dn,
                "newPassword": payload.newPassword,
                "mustChangePassword": payload.mustChangePassword,
                "unlockAccount": payload.unlockAccount,
            },
            timeout_sec=25.0,
        )
        if not res.get("ok"):
            err_detail = str(
                res.get("error")
                or res.get("detail")
                or "Não foi possível redefinir a senha do usuário no Active Directory."
            )
            err_status = (
                status.HTTP_403_FORBIDDEN
                if "protegid" in err_detail.lower() or "não é permitido" in err_detail.lower()
                else status.HTTP_400_BAD_REQUEST
            )
            raise HTTPException(status_code=err_status, detail=err_detail)

        client_ip = request.headers.get("x-real-ip") or (
            request.client.host if request.client else None
        )
        _record_audit_log(
            db,
            username=actor,
            operation="reset_user_password",
            target=clean_dn,
            result="success",
            source_ip=client_ip,
        )

        return {
            "ok": True,
            "dn": str(res.get("dn") or clean_dn),
            "samAccountName": str(res.get("samAccountName") or ""),
            "name": str(res.get("name") or ""),
        }
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Erro inesperado em POST /api/ad/user/reset-password")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Erro interno ao redefinir senha do usuário: {exc}",
        ) from exc


@router.post("/user/status")
def set_ad_user_status(
    payload: SetUserStatusPayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Ativa ou desativa rapidamente uma conta de usuário real no Samba 4 AD DC."""
    try:
        actor = _ensure_admin_user(session)
        clean_dn = payload.dn.strip()
        lower_dn = clean_dn.lower()

        if (
            (not payload.enabled and lower_dn.startswith("cn=administrator,"))
            or lower_dn.startswith("cn=krbtgt,")
            or ",cn=builtin," in lower_dn
            or ",ou=domain controllers," in lower_dn
        ):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Esta conta protegida não pode ter o status alterado por esta operação.",
            )

        res = _call_authd(
            {
                "action": "set_ad_user_status",
                "dn": clean_dn,
                "enabled": payload.enabled,
            },
            timeout_sec=20.0,
        )
        if not res.get("ok"):
            err_detail = str(
                res.get("error")
                or res.get("detail")
                or "Não foi possível alterar o status da conta do usuário."
            )
            err_status = (
                status.HTTP_403_FORBIDDEN
                if "protegid" in err_detail.lower()
                or "não é permitido" in err_detail.lower()
                or "administrator" in err_detail.lower()
                else status.HTTP_400_BAD_REQUEST
            )
            raise HTTPException(status_code=err_status, detail=err_detail)

        client_ip = request.headers.get("x-real-ip") or (
            request.client.host if request.client else None
        )
        _record_audit_log(
            db,
            username=actor,
            operation="enable_user" if payload.enabled else "disable_user",
            target=clean_dn,
            result="success",
            source_ip=client_ip,
        )

        _remove_logon_hours_auto_disabled(db, str(res.get("samAccountName") or ""))

        return {
            "ok": True,
            "dn": str(res.get("dn") or clean_dn),
            "samAccountName": str(res.get("samAccountName") or ""),
            "name": str(res.get("name") or ""),
            "enabled": bool(res.get("enabled", payload.enabled)),
        }
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Erro inesperado em POST /api/ad/user/status")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Erro interno ao alterar status do usuário: {exc}",
        ) from exc


@router.post("/user/move")
def move_ad_user(
    payload: MoveUserPayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Move um usuário real do Samba 4 AD DC para uma OU ou para a pasta padrão Users."""
    try:
        actor = _ensure_admin_user(session)
        clean_dn = payload.dn.strip()
        lower_dn = clean_dn.lower()
        if (
            lower_dn.startswith("cn=administrator,")
            or lower_dn.startswith("cn=guest,")
            or lower_dn.startswith("cn=krbtgt,")
            or ",cn=builtin," in lower_dn
            or ",ou=domain controllers," in lower_dn
        ):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Esta conta protegida não pode ser movida.",
            )

        res = _call_authd(
            {
                "action": "move_ad_user",
                "dn": clean_dn,
                "targetOuDn": payload.targetOuDn.strip(),
            },
            timeout_sec=25.0,
        )
        if not res.get("ok"):
            err_detail = str(
                res.get("error")
                or res.get("detail")
                or "Não foi possível mover o usuário para o destino informado."
            )
            err_status = (
                status.HTTP_403_FORBIDDEN
                if "protegid" in err_detail.lower() or "não é permitido" in err_detail.lower()
                else status.HTTP_400_BAD_REQUEST
            )
            raise HTTPException(status_code=err_status, detail=err_detail)

        client_ip = request.headers.get("x-real-ip") or (
            request.client.host if request.client else None
        )
        _record_audit_log(
            db,
            username=actor,
            operation="move_user",
            target=f"{clean_dn} -> {payload.targetOuDn.strip()}",
            result="success",
            source_ip=client_ip,
        )

        return {
            "ok": True,
            "oldDn": str(res.get("oldDn") or clean_dn),
            "newDn": str(res.get("newDn") or ""),
            "targetOuDn": str(res.get("targetOuDn") or payload.targetOuDn),
        }
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Erro inesperado em POST /api/ad/user/move")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Erro interno ao mover usuário: {exc}",
        ) from exc
