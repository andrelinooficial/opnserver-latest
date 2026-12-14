from __future__ import annotations

import ipaddress
import json
import logging
import re
import socket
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
from app.models.settings import AuditLog
from app.services.auth_service import AUTH_SOCKET_PATH

router = APIRouter(
    prefix="/dns",
    tags=["dns"],
    dependencies=[Depends(require_active_session)],
)

logger = logging.getLogger(__name__)

DnsMutableType = Literal["A", "CNAME", "PTR", "MX", "TXT"]
DnsZoneKind = Literal["forward", "reverse"]

_ZONE_NAME_RE = re.compile(
    r"^(?=.{1,253}$)(?:[a-zA-Z0-9_](?:[a-zA-Z0-9_-]{0,61}[a-zA-Z0-9_])?\.)+"
    r"[a-zA-Z0-9-]{2,63}$"
)
_REVERSE_ZONE_RE = re.compile(r"^(?:\d{1,3}\.){1,3}in-addr\.arpa$", re.IGNORECASE)
_RECORD_NAME_RE = re.compile(
    r"^(?:@|\*|(?:[a-zA-Z0-9_*](?:[a-zA-Z0-9_*-]{0,61}[a-zA-Z0-9_*])?"
    r"(?:\.[a-zA-Z0-9_*](?:[a-zA-Z0-9_*-]{0,61}[a-zA-Z0-9_*])?)*))$"
)
_FQDN_TARGET_RE = re.compile(
    r"^(?=.{1,253}$)[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?"
    r"(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*\.?$"
)
_AD_CRITICAL_PREFIXES = ("_ldap.", "_kerberos.", "_kpasswd.", "_gc.", "_msdcs.", "gc._msdcs")


class CreateDnsZonePayload(BaseModel):
    name: str = Field(..., min_length=3, max_length=253)
    kind: DnsZoneKind = "forward"


class DeleteDnsZonePayload(BaseModel):
    name: str = Field(..., min_length=3, max_length=253)


class CreateDnsRecordPayload(BaseModel):
    zone: str = Field(..., min_length=3, max_length=253)
    name: str = Field(default="@", max_length=253)
    type: DnsMutableType
    data: str = Field(..., min_length=1, max_length=255)
    priority: int | None = Field(default=None, ge=0, le=65535)
    createPtr: bool = False


class UpdateDnsRecordPayload(BaseModel):
    zone: str = Field(..., min_length=3, max_length=253)
    name: str = Field(default="@", max_length=253)
    type: DnsMutableType
    oldData: str = Field(..., min_length=1, max_length=255)
    newData: str = Field(..., min_length=1, max_length=255)
    oldPriority: int | None = Field(default=None, ge=0, le=65535)
    newPriority: int | None = Field(default=None, ge=0, le=65535)


class DeleteDnsRecordPayload(BaseModel):
    zone: str = Field(..., min_length=3, max_length=253)
    name: str = Field(default="@", max_length=253)
    type: DnsMutableType
    data: str = Field(..., min_length=1, max_length=255)
    priority: int | None = Field(default=None, ge=0, le=65535)


class UpdateForwardersPayload(BaseModel):
    forwarders: list[str] = Field(default_factory=list, max_length=6)


class DnsLookupPayload(BaseModel):
    query: str = Field(..., min_length=1, max_length=253)
    recordType: Literal["A", "CNAME", "PTR", "MX", "TXT", "NS", "SRV"] = "A"


def _call_authd(payload: dict[str, Any], timeout_sec: float = 20.0) -> dict[str, Any]:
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


def _record_dns_audit(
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
                module="dns",
                operation=operation,
                target=target[:255],
                result=result[:255],
                source_ip=source_ip,
            )
        )
        db.commit()
    except Exception as exc:
        db.rollback()
        logger.warning("Falha ao gravar auditoria DNS (%s): %s", operation, exc)


def _validate_zone_name(raw_zone: str) -> str:
    zone = raw_zone.strip().rstrip(".").lower()
    if not zone or zone.startswith("-") or any(ch in zone for ch in ("\r", "\n", "\0", " ", ";", "|", "&")):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Nome de zona DNS inválido.")
    if zone.endswith(".in-addr.arpa"):
        if not _REVERSE_ZONE_RE.match(zone):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Nome de zona reversa inválido. Use o padrão ex.: 1.168.192.in-addr.arpa.",
            )
        for oct_str in zone.replace(".in-addr.arpa", "").split("."):
            if not (0 <= int(oct_str) <= 255):
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Octeto inválido na zona reversa.")
        return zone
    if not _ZONE_NAME_RE.match(zone):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Nome de zona DNS inválido.")
    return zone


def _validate_record_name(raw_name: str, zone: str) -> str:
    name = raw_name.strip() or "@"
    if name.startswith("-") or any(ch in name for ch in ("\r", "\n", "\0", " ", ";", "|", "&", "$", "`")):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Nome de registro DNS inválido.")
    if len(name) > 253 or not _RECORD_NAME_RE.match(name):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Formato de nome de registro DNS inválido.")
    lower_name = name.lower()
    if zone.startswith("_msdcs.") or lower_name in {"_ldap", "_kerberos", "_kpasswd", "_gc", "_msdcs"} or lower_name.startswith(_AD_CRITICAL_PREFIXES):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Nomes reservados da infraestrutura do Active Directory são protegidos.",
        )
    if zone.endswith(".in-addr.arpa") and name != "@":
        parts = name.split(".")
        if not all(part.isdigit() and 0 <= int(part) <= 255 for part in parts):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Em zonas reversas, o nome do PTR deve conter apenas octetos numéricos (0-255).",
            )
    return name


def _validate_record_data(rec_type: DnsMutableType, zone: str, name: str, raw_data: str) -> str:
    data = raw_data.strip()
    if not data or any(ch in data for ch in ("\r", "\n", "\0")):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Valor/destino do registro DNS inválido.")

    if rec_type == "A":
        try:
            ip_obj = ipaddress.IPv4Address(data)
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Endereço IPv4 inválido para registro A.") from exc
        if ip_obj.is_unspecified or ip_obj.is_multicast or ip_obj.is_loopback:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Endereço IPv4 não permitido (loopback, multicast ou 0.0.0.0).",
            )
        return str(ip_obj)

    if rec_type == "CNAME":
        if name == "@":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Não é permitido criar registro CNAME na raiz (@) da zona.",
            )
        if data.startswith("-") or not _FQDN_TARGET_RE.match(data):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Destino FQDN inválido para CNAME.")
        return data.rstrip(".")

    if rec_type == "PTR":
        if not zone.endswith(".in-addr.arpa"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Registros PTR devem pertencer a uma Zona de Pesquisa Inversa (in-addr.arpa).",
            )
        if name == "@":
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Informe o octeto do host para o PTR.")
        if data.startswith("-") or not _FQDN_TARGET_RE.match(data):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Hostname FQDN inválido para PTR.")
        return data.rstrip(".")

    if rec_type == "MX":
        if data.startswith("-") or not _FQDN_TARGET_RE.match(data):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Servidor FQDN inválido para MX.")
        return data.rstrip(".")

    if rec_type == "TXT":
        clean_txt = data.strip('"').strip()
        if not clean_txt or len(clean_txt) > 255:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Registro TXT deve ter entre 1 e 255 caracteres.",
            )
        return clean_txt

    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Tipo de registro não permitido.")


def _raise_for_authd_error(res: dict[str, Any], default_msg: str) -> None:
    if res.get("ok"):
        return
    code = int(res.get("status_code") or 0)
    err = str(res.get("error") or default_msg)
    if code == 403:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=err)
    raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=err)


@router.get("/overview")
def get_dns_overview(
    session: dict[str, Any] = Depends(require_active_session),
) -> dict[str, Any]:
    require_opnadmin_session(session)
    res = _call_authd({"action": "get_dns_overview"})
    if not res.get("ok"):
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(res.get("error") or "Falha ao consultar Samba Internal DNS."),
        )
    return res


@router.get("/zones/{zone_name}/records")
def get_dns_zone_records(
    zone_name: str,
    session: dict[str, Any] = Depends(require_active_session),
) -> list[dict[str, Any]]:
    require_opnadmin_session(session)
    clean_zone = _validate_zone_name(zone_name)
    res = _call_authd({"action": "list_dns_records", "zone": clean_zone}, timeout_sec=25.0)
    _raise_for_authd_error(res, f"Falha ao listar registros da zona {clean_zone}.")
    return list(res.get("records") or [])


@router.post("/zones")
def create_dns_zone(
    payload: CreateDnsZonePayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    verify_same_origin(request)
    admin_user = require_opnadmin_session(session)
    clean_zone = _validate_zone_name(payload.name)
    if payload.kind == "reverse" and not clean_zone.endswith(".in-addr.arpa"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Zonas de pesquisa inversa devem terminar com '.in-addr.arpa'.",
        )
    if payload.kind == "forward" and clean_zone.endswith(".in-addr.arpa"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Zonas de pesquisa direta não podem usar sufixo '.in-addr.arpa'.",
        )

    res = _call_authd({"action": "create_dns_zone", "name": clean_zone, "kind": payload.kind})
    if not res.get("ok"):
        _record_dns_audit(db, admin_user, "create_dns_zone", clean_zone, f"error: {res.get('error')}", request)
        _raise_for_authd_error(res, "Falha ao criar zona DNS.")
    _record_dns_audit(db, admin_user, "create_dns_zone", clean_zone, f"success ({payload.kind})", request)
    return dict(res.get("zone") or {})


def _execute_delete_dns_zone(
    raw_zone: str,
    request: Request,
    session: dict[str, Any],
    db: Session,
) -> dict[str, Any]:
    verify_same_origin(request)
    admin_user = require_opnadmin_session(session)
    clean_zone = _validate_zone_name(raw_zone)
    res = _call_authd({"action": "delete_dns_zone", "name": clean_zone})
    if not res.get("ok"):
        _record_dns_audit(db, admin_user, "delete_dns_zone", clean_zone, f"denied/error: {res.get('error')}", request)
        _raise_for_authd_error(res, "Falha ao excluir zona DNS.")
    _record_dns_audit(db, admin_user, "delete_dns_zone", clean_zone, "success", request)
    return {"ok": True, "zone": clean_zone}


@router.delete("/zones/{zone_name}")
def delete_dns_zone(
    zone_name: str,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return _execute_delete_dns_zone(zone_name, request, session, db)


@router.post("/zones/delete")
def delete_dns_zone_post(
    payload: DeleteDnsZonePayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return _execute_delete_dns_zone(payload.name, request, session, db)


@router.post("/records")
def create_dns_record(
    payload: CreateDnsRecordPayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    verify_same_origin(request)
    admin_user = require_opnadmin_session(session)
    clean_zone = _validate_zone_name(payload.zone)
    clean_name = _validate_record_name(payload.name, clean_zone)
    clean_data = _validate_record_data(payload.type, clean_zone, clean_name, payload.data)

    res = _call_authd(
        {
            "action": "create_dns_record",
            "zone": clean_zone,
            "name": clean_name,
            "type": payload.type,
            "data": clean_data,
            "priority": payload.priority,
            "createPtr": bool(payload.createPtr),
        }
    )
    target = f"{clean_zone}:{clean_name} ({payload.type})"
    if not res.get("ok"):
        _record_dns_audit(db, admin_user, "create_dns_record", target, f"error: {res.get('error')}", request)
        _raise_for_authd_error(res, "Falha ao criar registro DNS.")

    _record_dns_audit(
        db,
        admin_user,
        "create_dns_record",
        target,
        f"success -> {clean_data}" + (" +PTR" if res.get("ptrCreated") else ""),
        request,
    )
    return {
        "record": res.get("record"),
        "ptrCreated": bool(res.get("ptrCreated")),
        "ptrMessage": str(res.get("ptrMessage") or ""),
    }


def _execute_update_dns_record(
    payload: UpdateDnsRecordPayload,
    request: Request,
    session: dict[str, Any],
    db: Session,
) -> dict[str, Any]:
    verify_same_origin(request)
    admin_user = require_opnadmin_session(session)
    clean_zone = _validate_zone_name(payload.zone)
    clean_name = _validate_record_name(payload.name, clean_zone)
    clean_old_data = _validate_record_data(payload.type, clean_zone, clean_name, payload.oldData)
    clean_new_data = _validate_record_data(payload.type, clean_zone, clean_name, payload.newData)

    res = _call_authd(
        {
            "action": "update_dns_record",
            "zone": clean_zone,
            "name": clean_name,
            "type": payload.type,
            "oldData": clean_old_data,
            "newData": clean_new_data,
            "oldPriority": payload.oldPriority,
            "newPriority": payload.newPriority,
        }
    )
    target = f"{clean_zone}:{clean_name} ({payload.type})"
    if not res.get("ok"):
        _record_dns_audit(db, admin_user, "update_dns_record", target, f"error: {res.get('error')}", request)
        _raise_for_authd_error(res, "Falha ao atualizar registro DNS.")

    _record_dns_audit(db, admin_user, "update_dns_record", target, f"success -> {clean_new_data}", request)
    return dict(res.get("record") or {})


@router.put("/records")
def update_dns_record(
    payload: UpdateDnsRecordPayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return _execute_update_dns_record(payload, request, session, db)


@router.post("/records/update")
def update_dns_record_post(
    payload: UpdateDnsRecordPayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return _execute_update_dns_record(payload, request, session, db)


def _execute_delete_dns_record(
    payload: DeleteDnsRecordPayload,
    request: Request,
    session: dict[str, Any],
    db: Session,
) -> dict[str, Any]:
    verify_same_origin(request)
    admin_user = require_opnadmin_session(session)
    clean_zone = _validate_zone_name(payload.zone)
    clean_name = _validate_record_name(payload.name, clean_zone)
    clean_data = _validate_record_data(payload.type, clean_zone, clean_name, payload.data)

    res = _call_authd(
        {
            "action": "delete_dns_record",
            "zone": clean_zone,
            "name": clean_name,
            "type": payload.type,
            "data": clean_data,
            "priority": payload.priority,
        }
    )
    target = f"{clean_zone}:{clean_name} ({payload.type})"
    if not res.get("ok"):
        _record_dns_audit(db, admin_user, "delete_dns_record", target, f"denied/error: {res.get('error')}", request)
        _raise_for_authd_error(res, "Falha ao excluir registro DNS.")

    _record_dns_audit(db, admin_user, "delete_dns_record", target, "success", request)
    return {"ok": True}


@router.delete("/records")
def delete_dns_record(
    payload: DeleteDnsRecordPayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return _execute_delete_dns_record(payload, request, session, db)


@router.post("/records/delete")
def delete_dns_record_post(
    payload: DeleteDnsRecordPayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return _execute_delete_dns_record(payload, request, session, db)


@router.get("/forwarders")
def get_dns_forwarders(
    session: dict[str, Any] = Depends(require_active_session),
) -> dict[str, Any]:
    require_opnadmin_session(session)
    res = _call_authd({"action": "get_dns_forwarders"})
    _raise_for_authd_error(res, "Falha ao consultar encaminhadores DNS.")
    return {"forwarders": list(res.get("forwarders") or [])}


def _execute_update_forwarders(
    payload: UpdateForwardersPayload,
    request: Request,
    session: dict[str, Any],
    db: Session,
) -> dict[str, Any]:
    verify_same_origin(request)
    admin_user = require_opnadmin_session(session)
    clean_ips: list[str] = []
    for raw_ip in payload.forwarders:
        item = raw_ip.strip()
        if not item:
            continue
        try:
            ip_obj = ipaddress.ip_address(item)
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Endereço IP inválido para encaminhador DNS: {item}",
            ) from exc
        if ip_obj.is_unspecified or ip_obj.is_multicast:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Endereço IP não permitido como encaminhador DNS: {item}",
            )
        ip_str = str(ip_obj)
        if ip_str not in clean_ips:
            clean_ips.append(ip_str)

    res = _call_authd({"action": "update_dns_forwarders", "forwarders": clean_ips}, timeout_sec=30.0)
    target = ", ".join(clean_ips) if clean_ips else "(nenhum)"
    if not res.get("ok"):
        _record_dns_audit(db, admin_user, "update_dns_forwarders", target, f"error: {res.get('error')}", request)
        _raise_for_authd_error(res, "Falha ao atualizar encaminhadores DNS.")

    _record_dns_audit(db, admin_user, "update_dns_forwarders", target, "success", request)
    return {"ok": True, "forwarders": list(res.get("forwarders") or [])}


@router.put("/forwarders")
def update_dns_forwarders(
    payload: UpdateForwardersPayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return _execute_update_forwarders(payload, request, session, db)


@router.post("/forwarders/update")
def update_dns_forwarders_post(
    payload: UpdateForwardersPayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return _execute_update_forwarders(payload, request, session, db)


@router.post("/lookup")
def test_dns_lookup(
    payload: DnsLookupPayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    verify_same_origin(request)
    admin_user = require_opnadmin_session(session)
    query = payload.query.strip()
    if query.startswith("-") or any(ch in query for ch in ("\r", "\n", "\0", " ", ";", "|", "&", "$", "`")):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Consulta DNS inválida.")

    res = _call_authd(
        {
            "action": "dns_lookup_test",
            "query": query,
            "recordType": payload.recordType,
        }
    )
    if not res.get("ok"):
        _record_dns_audit(db, admin_user, "dns_lookup_test", query, f"error: {res.get('error')}", request)
        _raise_for_authd_error(res, "Falha ao executar teste de resolução DNS.")

    _record_dns_audit(db, admin_user, "dns_lookup_test", query, "success", request)
    return {
        "query": res.get("query"),
        "recordType": res.get("recordType"),
        "answers": list(res.get("answers") or []),
    }
