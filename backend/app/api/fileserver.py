from __future__ import annotations

import ipaddress
import json
import logging
import re
import socket
from pathlib import Path
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import (
    require_active_session,
    require_opnadmin_session,
    verify_same_origin,
)
from app.models.settings import AuditLog
from app.services.auth_service import AUTH_SOCKET_PATH

router = APIRouter(
    prefix="/fileserver",
    tags=["fileserver"],
    dependencies=[Depends(require_active_session)],
)

logger = logging.getLogger(__name__)

_SHARE_NAME_RE = re.compile(r"^(?:[^\W_])[\w. -]{0,62}\$?$")
_PRINCIPAL_RE = re.compile(r"^[\w.@\\ -]{1,128}$")
_PROTECTED_SHARES = {"global", "sysvol", "netlogon", "ipc$", "print$", "homes", "printers"}
_ALLOWED_ROOTS = ("/srv/shares", "/mnt")
_BLOCKED_PREFIXES = (
    "/etc",
    "/boot",
    "/proc",
    "/sys",
    "/dev",
    "/run",
    "/root",
    "/usr",
    "/bin",
    "/sbin",
    "/lib",
    "/lib64",
    "/var",
    "/opt",
    "/tmp",
    "/home",
)


class CreateSharePayload(BaseModel):
    name: str = Field(..., min_length=1, max_length=64)
    path: str = Field(default="", max_length=255)
    comment: str = Field(default="", max_length=200)
    browseable: bool = True
    readOnly: bool = False
    abe: bool = True
    maxConnections: int | None = Field(default=None, ge=1, le=16777216)


class UpdateSharePayload(BaseModel):
    name: str = Field(..., min_length=1, max_length=64)
    comment: str = Field(default="", max_length=200)
    browseable: bool = True
    readOnly: bool = False
    abe: bool = True
    maxConnections: int | None = Field(default=None, ge=1, le=16777216)


class DeleteSharePayload(BaseModel):
    name: str = Field(..., min_length=1, max_length=64)


class SharePermissionEntry(BaseModel):
    principal: str = Field(..., min_length=1, max_length=128)
    isGroup: bool = False
    access: Literal["full", "change", "read", "deny", "none"] = "read"


class FilesystemAclEntry(BaseModel):
    principal: str = Field(..., min_length=1, max_length=128)
    isGroup: bool = False
    perms: Literal["rwx", "r-x", "r--", "---", "-wx"] = "r-x"


class SetSharePermissionsPayload(BaseModel):
    name: str = Field(..., min_length=1, max_length=64)
    sharePermissions: list[SharePermissionEntry] = Field(default_factory=list, max_length=100)
    filesystemAcls: list[FilesystemAclEntry] | None = Field(default=None, max_length=100)
    recursive: bool = False


class CloseSmbSessionPayload(BaseModel):
    clientIp: str = Field(default="", max_length=64)
    shareName: str = Field(default="", max_length=64)


class SetPathAclsPayload(BaseModel):
    path: str = Field(..., min_length=1, max_length=512)
    acls: list[FilesystemAclEntry] = Field(default_factory=list, max_length=100)
    recursive: bool = False
    inheritanceDisabled: bool = False


def _call_authd(payload: dict[str, Any], timeout_sec: float = 25.0) -> dict[str, Any]:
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


def _record_fileserver_audit(
    db: Session,
    username: str,
    operation: str,
    target: str,
    result: str,
    request: Request,
) -> None:
    try:
        source_ip = request.client.host if request.client else "127.0.0.1"
        db.add(
            AuditLog(
                username=username,
                module="fileserver",
                operation=operation,
                target=target[:255],
                result=result[:255],
                source_ip=source_ip,
            )
        )
        db.commit()
    except Exception as exc:
        db.rollback()
        logger.warning("Falha ao gravar auditoria File Server (%s): %s", operation, exc)


def _validate_share_name(raw_name: str, check_protected: bool = True) -> str:
    name = raw_name.strip()
    if not name or any(ch in name for ch in ("\r", "\n", "\0", "[", "]", "/", "\\", ";", "|", "&", "`")):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Nome de compartilhamento inválido.")
    if not _SHARE_NAME_RE.match(name):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                "Nome de compartilhamento deve iniciar com letra ou número, ter até 64 caracteres "
                "e usar apenas letras, números, espaços, '.', '_' ou '-' (opcional '$' no final)."
            ),
        )
    if check_protected and name.lower() in _PROTECTED_SHARES:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"O compartilhamento '{name}' é reservado ao sistema/Active Directory e está protegido.",
        )
    return name


def _validate_share_path(raw_path: str) -> str:
    clean = raw_path.strip()
    if not clean:
        return ""
    if any(ch in clean for ch in ("\r", "\n", "\0", ";", "|", "&", "`")):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Caminho de compartilhamento inválido.")
    if ".." in Path(clean).parts:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Path traversal ('..') não é permitido.")

    normalized = clean.replace("\\", "/")
    if normalized == "/" or any(normalized == p or normalized.startswith(f"{p}/") for p in _BLOCKED_PREFIXES):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Diretórios críticos do sistema operacional e /home não podem ser compartilhados.",
        )
    if normalized in _ALLOWED_ROOTS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Informe uma subpasta dentro de /srv/shares (ou /mnt), não a raiz inteira.",
        )
    if not any(normalized.startswith(f"{root}/") for root in _ALLOWED_ROOTS):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Compartilhamentos são permitidos apenas dentro de /srv/shares/* ou /mnt/*.",
        )
    return normalized


def _raise_for_authd_error(res: dict[str, Any], default_msg: str) -> None:
    if res.get("ok"):
        return
    code = int(res.get("status_code") or 0)
    err = str(res.get("error") or default_msg)
    if code == 403:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=err)
    raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=err)


@router.get("/shares")
def list_shares(
    session: dict[str, Any] = Depends(require_active_session),
) -> dict[str, Any]:
    require_opnadmin_session(session)
    res = _call_authd({"action": "list_smb_shares"})
    _raise_for_authd_error(res, "Falha ao listar compartilhamentos SMB.")
    return res


@router.get("/folders")
def list_authorized_folders(
    path: str = Query(default="/srv/shares", max_length=255),
    session: dict[str, Any] = Depends(require_active_session),
) -> dict[str, Any]:
    require_opnadmin_session(session)
    clean = path.strip() or "/srv/shares"
    if ".." in Path(clean).parts or not (
        clean == "/srv/shares"
        or clean.startswith("/srv/shares/")
        or clean == "/mnt"
        or clean.startswith("/mnt/")
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Navegação permitida apenas em /srv/shares ou /mnt.",
        )
    res = _call_authd({"action": "list_smb_folders", "path": clean})
    _raise_for_authd_error(res, "Falha ao listar pastas autorizadas.")
    return res


@router.post("/shares")
def create_share(
    payload: CreateSharePayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    verify_same_origin(request)
    admin_user = require_opnadmin_session(session)
    clean_name = _validate_share_name(payload.name, check_protected=True)
    clean_path = _validate_share_path(payload.path)

    res = _call_authd(
        {
            "action": "create_smb_share",
            "name": clean_name,
            "path": clean_path,
            "comment": payload.comment,
            "browseable": payload.browseable,
            "readOnly": payload.readOnly,
            "abe": payload.abe,
            "maxConnections": payload.maxConnections,
        }
    )
    if not res.get("ok"):
        _record_fileserver_audit(db, admin_user, "create_share", clean_name, f"error: {res.get('error')}", request)
        _raise_for_authd_error(res, "Falha ao criar compartilhamento SMB.")

    _record_fileserver_audit(db, admin_user, "create_share", f"{clean_name} -> {res.get('path')}", "success", request)
    return res


def _execute_update_share(
    payload: UpdateSharePayload,
    request: Request,
    session: dict[str, Any],
    db: Session,
) -> dict[str, Any]:
    verify_same_origin(request)
    admin_user = require_opnadmin_session(session)
    clean_name = _validate_share_name(payload.name, check_protected=True)

    res = _call_authd(
        {
            "action": "update_smb_share",
            "name": clean_name,
            "comment": payload.comment,
            "browseable": payload.browseable,
            "readOnly": payload.readOnly,
            "abe": payload.abe,
            "maxConnections": payload.maxConnections,
        }
    )
    if not res.get("ok"):
        _record_fileserver_audit(db, admin_user, "update_share", clean_name, f"error: {res.get('error')}", request)
        _raise_for_authd_error(res, "Falha ao atualizar compartilhamento SMB.")

    _record_fileserver_audit(db, admin_user, "update_share", clean_name, "success", request)
    return res


@router.put("/shares")
def update_share(
    payload: UpdateSharePayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return _execute_update_share(payload, request, session, db)


@router.post("/shares/update")
def update_share_post(
    payload: UpdateSharePayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return _execute_update_share(payload, request, session, db)


def _execute_delete_share(
    raw_name: str,
    request: Request,
    session: dict[str, Any],
    db: Session,
) -> dict[str, Any]:
    verify_same_origin(request)
    admin_user = require_opnadmin_session(session)
    clean_name = _validate_share_name(raw_name, check_protected=True)

    res = _call_authd({"action": "delete_smb_share", "name": clean_name})
    if not res.get("ok"):
        _record_fileserver_audit(db, admin_user, "delete_share", clean_name, f"denied/error: {res.get('error')}", request)
        _raise_for_authd_error(res, "Falha ao remover compartilhamento SMB.")

    _record_fileserver_audit(db, admin_user, "delete_share", clean_name, "success", request)
    return {"ok": True, "name": clean_name}


@router.delete("/shares/{share_name}")
def delete_share(
    share_name: str,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return _execute_delete_share(share_name, request, session, db)


@router.post("/shares/delete")
def delete_share_post(
    payload: DeleteSharePayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return _execute_delete_share(payload.name, request, session, db)


@router.get("/permissions")
def get_share_permissions(
    name: str = Query(..., min_length=1, max_length=64),
    session: dict[str, Any] = Depends(require_active_session),
) -> dict[str, Any]:
    require_opnadmin_session(session)
    clean_name = _validate_share_name(name, check_protected=True)
    res = _call_authd({"action": "get_smb_share_permissions", "name": clean_name})
    _raise_for_authd_error(res, "Falha ao consultar permissões do compartilhamento.")
    return res


@router.post("/permissions")
def set_share_permissions(
    payload: SetSharePermissionsPayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    verify_same_origin(request)
    admin_user = require_opnadmin_session(session)
    clean_name = _validate_share_name(payload.name, check_protected=True)

    for entry in payload.sharePermissions:
        if not _PRINCIPAL_RE.match(entry.principal.strip()):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Principal inválido: {entry.principal}")
    if payload.filesystemAcls is not None:
        for entry in payload.filesystemAcls:
            if not _PRINCIPAL_RE.match(entry.principal.strip()):
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Principal ACL inválido: {entry.principal}")

    res = _call_authd(
        {
            "action": "set_smb_share_permissions",
            "name": clean_name,
            "sharePermissions": [e.model_dump() for e in payload.sharePermissions],
            "filesystemAcls": [e.model_dump() for e in payload.filesystemAcls] if payload.filesystemAcls is not None else None,
            "recursive": payload.recursive,
        },
        timeout_sec=35.0,
    )
    if not res.get("ok"):
        _record_fileserver_audit(
            db, admin_user, "set_share_permissions", clean_name, f"error: {res.get('error')}", request
        )
        _raise_for_authd_error(res, "Falha ao aplicar permissões no compartilhamento.")

    _record_fileserver_audit(
        db,
        admin_user,
        "set_share_permissions",
        clean_name,
        f"success (smb={len(payload.sharePermissions)}, acl={len(payload.filesystemAcls or [])}, recursive={payload.recursive})",
        request,
    )
    return res


@router.get("/sessions")
def get_smb_sessions(
    session: dict[str, Any] = Depends(require_active_session),
) -> dict[str, Any]:
    require_opnadmin_session(session)
    res = _call_authd({"action": "get_smb_sessions"})
    _raise_for_authd_error(res, "Falha ao consultar sessões SMB.")
    return res


@router.post("/sessions/close")
def close_smb_session(
    payload: CloseSmbSessionPayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    verify_same_origin(request)
    admin_user = require_opnadmin_session(session)

    clean_ip = payload.clientIp.strip()
    clean_share = payload.shareName.strip()
    if clean_ip:
        try:
            ipaddress.ip_address(clean_ip)
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Endereço IP inválido.") from exc
    if clean_share:
        clean_share = _validate_share_name(clean_share, check_protected=True)
    if not clean_ip and not clean_share:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Informe clientIp ou shareName.")

    res = _call_authd({"action": "close_smb_session", "clientIp": clean_ip, "shareName": clean_share})
    target = clean_ip or clean_share
    if not res.get("ok"):
        _record_fileserver_audit(db, admin_user, "close_smb_session", target, f"error: {res.get('error')}", request)
        _raise_for_authd_error(res, "Falha ao encerrar sessão SMB.")

    _record_fileserver_audit(db, admin_user, "close_smb_session", target, "success", request)
    return res


@router.get("/path-acls")
def get_path_acls(
    path: str = Query(..., min_length=1, max_length=512),
    session: dict[str, Any] = Depends(require_active_session),
) -> dict[str, Any]:
    require_opnadmin_session(session)
    clean = path.strip()
    if ".." in Path(clean).parts or any(ch in clean for ch in ("\r", "\n", "\0")):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Caminho inválido.")
    res = _call_authd({"action": "get_path_acls", "path": clean})
    _raise_for_authd_error(res, "Falha ao consultar ACLs do caminho.")
    return res


@router.post("/path-acls")
def set_path_acls(
    payload: SetPathAclsPayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    verify_same_origin(request)
    admin_user = require_opnadmin_session(session)
    clean = payload.path.strip()
    if ".." in Path(clean).parts or any(ch in clean for ch in ("\r", "\n", "\0")):
        _record_fileserver_audit(db, admin_user, "set_path_acls", clean, "blocked: invalid path characters", request)
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Caminho inválido.")

    resolved_target = Path(clean).resolve(strict=False)
    allowed_roots = (Path("/srv/shares"), Path("/var/lib/samba/sysvol"))
    if not any(resolved_target != root and resolved_target.is_relative_to(root) for root in allowed_roots):
        _record_fileserver_audit(db, admin_user, "set_path_acls", clean, "blocked: path outside allowed ACL subtrees", request)
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Edição de ACLs permitida apenas em subpastas/arquivos dentro de /srv/shares/ ou /var/lib/samba/sysvol/.",
        )
    for entry in payload.acls:
        clean_p = entry.principal.strip()
        if not _PRINCIPAL_RE.match(clean_p):
            _record_fileserver_audit(db, admin_user, "set_path_acls", clean, f"blocked: invalid principal {entry.principal}", request)
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Principal ACL inválido: {entry.principal}")
        if clean_p.lower() in {"opnadmin", "apiopnserver", "root"} and entry.perms != "rwx":
            _record_fileserver_audit(db, admin_user, "set_path_acls", clean, f"blocked: protected system principal {clean_p} ({entry.perms})", request)
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Não é permitido reduzir ou negar permissões do grupo/usuário administrativo do sistema '{clean_p}'.",
            )

    res = _call_authd(
        {
            "action": "set_path_acls",
            "path": str(resolved_target),
            "acls": [e.model_dump() for e in payload.acls],
            "recursive": payload.recursive,
            "inheritanceDisabled": payload.inheritanceDisabled,
        },
        timeout_sec=35.0,
    )
    if not res.get("ok"):
        _record_fileserver_audit(db, admin_user, "set_path_acls", str(resolved_target), f"error: {res.get('error')}", request)
        _raise_for_authd_error(res, "Falha ao aplicar ACLs no caminho.")

    acl_summary = ", ".join(
        f"{'g:' if e.isGroup else 'u:'}{e.principal.strip()}={e.perms}" for e in payload.acls[:20]
    )
    if len(payload.acls) > 20:
        acl_summary += f", ... (+{len(payload.acls) - 20})"
    _record_fileserver_audit(
        db,
        admin_user,
        "set_path_acls",
        str(resolved_target),
        f"success (recursive={payload.recursive}, entries=[{acl_summary}])",
        request,
    )
    return res
