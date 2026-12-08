from __future__ import annotations

import ipaddress
import json
import re
import socket
from pathlib import Path
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.linux_telemetry import _run_cmd
from app.core.security import require_active_session
from app.models.settings import AuditLog
from app.services.auth_service import AUTH_SOCKET_PATH

router = APIRouter(
    prefix="/network",
    tags=["network"],
    dependencies=[Depends(require_active_session)],
)

_ALLOWED_ADMIN_USERS = {"opnserver", ".\\opnserver"}
_IFACE_RE = re.compile(r"^[a-zA-Z0-9._-]{1,32}$")


def _prefix_to_netmask(prefix_len: int) -> str:
    """Converte prefixo CIDR (ex.: 24) em máscara IPv4 (255.255.255.0)."""
    try:
        net = ipaddress.IPv4Network(f"0.0.0.0/{prefix_len}", strict=False)
        return str(net.netmask)
    except ValueError:
        return ""


def _read_default_gateways() -> dict[str, str]:
    """Lê o gateway padrão por interface via 'ip -j route show default'."""
    gateways: dict[str, str] = {}
    out = _run_cmd(["ip", "-j", "route", "show", "default"])
    if not out:
        return gateways
    try:
        for route in json.loads(out):
            dev = route.get("dev")
            gw = route.get("gateway")
            if dev and gw and dev not in gateways:
                gateways[str(dev)] = str(gw)
    except (json.JSONDecodeError, TypeError):
        pass
    return gateways


def _read_dns_servers(iface_name: str | None = None) -> tuple[str, str]:
    """Lê DNS primário e secundário reais via resolvectl (por interface) ou /etc/resolv.conf."""
    servers: list[str] = []

    if iface_name:
        out = _run_cmd(["resolvectl", "dns", iface_name])
        if out and ":" in out:
            raw_tokens = out.split(":", 1)[1].strip().split()
            for token in raw_tokens:
                try:
                    ip_obj = ipaddress.ip_address(token)
                    if ip_obj.version == 4 and token not in servers:
                        servers.append(token)
                except ValueError:
                    continue

    if not servers:
        resolv = Path("/etc/resolv.conf")
        if resolv.is_file():
            try:
                for line in resolv.read_text(encoding="utf-8", errors="ignore").splitlines():
                    line = line.strip()
                    if line.startswith("nameserver"):
                        parts = line.split()
                        if len(parts) >= 2 and parts[1] != "127.0.0.53" and parts[1] not in servers:
                            servers.append(parts[1])
            except OSError:
                pass

    dns1 = servers[0] if len(servers) > 0 else ""
    dns2 = servers[1] if len(servers) > 1 else ""
    return dns1, dns2


def _read_link_driver(iface_name: str) -> str:
    """Tenta ler o nome do driver de rede em /sys/class/net/<iface>/device/driver."""
    driver_link = Path(f"/sys/class/net/{iface_name}/device/driver")
    try:
        if driver_link.exists():
            return driver_link.resolve().name
    except OSError:
        pass
    return "Linux Network Adapter"


@router.get("/interfaces")
def list_network_interfaces() -> list[dict[str, Any]]:
    """Lista as interfaces de rede reais do Linux com IP, máscara, gateway e DNS."""
    out = _run_cmd(["ip", "-j", "addr"])
    if not out:
        return []

    gateways = _read_default_gateways()
    interfaces: list[dict[str, Any]] = []

    try:
        raw_items = json.loads(out)
    except json.JSONDecodeError:
        return []

    for item in raw_items:
        name = str(item.get("ifname", ""))
        if not name or name == "lo":
            continue

        oper = str(item.get("operstate", "UNKNOWN")).upper()
        flags = item.get("flags", [])
        mac = str(item.get("address", ""))
        ipv4_addrs = [
            addr
            for addr in item.get("addr_info", [])
            if addr.get("family") == "inet" and addr.get("local")
        ]

        primary_addr = ipv4_addrs[0] if ipv4_addrs else None
        ip_address = str(primary_addr["local"]) if primary_addr else ""
        prefix_len = int(primary_addr.get("prefixlen", 24)) if primary_addr else 24
        subnet_mask = _prefix_to_netmask(prefix_len) if primary_addr else ""
        is_dynamic = bool(primary_addr.get("dynamic", False)) if primary_addr else False
        connected = oper == "UP" or ("UP" in flags and bool(ip_address))
        dns_primary, dns_secondary = _read_dns_servers(name)

        interfaces.append(
            {
                "name": name,
                "driver": _read_link_driver(name),
                "macAddress": mac,
                "connected": connected,
                "mode": "dhcp" if is_dynamic else "static",
                "ipAddress": ip_address,
                "subnetMask": subnet_mask,
                "gateway": gateways.get(name, ""),
                "dnsPrimary": dns_primary,
                "dnsSecondary": dns_secondary,
            }
        )

    return interfaces


class NetworkIpv4Payload(BaseModel):
    mode: Literal["dhcp", "static"]
    ipAddress: str = ""
    subnetMask: str = ""
    gateway: str = ""
    dnsAuto: bool = True
    dnsPrimary: str = ""
    dnsSecondary: str = ""


def _ensure_network_admin(session: dict[str, Any]) -> str:
    sub = str(session.get("sub") or "").strip().lower()
    if sub not in _ALLOWED_ADMIN_USERS:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Alteração de rede restrita ao usuário opnserver.",
        )
    return str(session.get("sub") or ".\\opnserver")


def _call_authd(req_body: dict[str, Any], timeout: float = 25.0) -> dict[str, Any]:
    """Comunica com o daemon privilegiado opnserver-authd via socket Unix."""
    if not AUTH_SOCKET_PATH.exists():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Serviço opnserver-authd indisponível para gerenciar a rede no Ubuntu.",
        )

    raw_req = (json.dumps(req_body) + "\n").encode("utf-8")
    try:
        with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as client:
            client.settimeout(timeout)
            client.connect(str(AUTH_SOCKET_PATH))
            client.sendall(raw_req)
            chunks: list[bytes] = []
            while True:
                data = client.recv(4096)
                if not data:
                    break
                chunks.append(data)
                if b"\n" in data:
                    break
        raw_resp = b"".join(chunks).split(b"\n", 1)[0]
        resp = json.loads(raw_resp.decode("utf-8"))
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Falha ao comunicar com opnserver-authd para gerenciar a rede ({type(exc).__name__}).",
        ) from exc

    if not isinstance(resp, dict):
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Resposta inválida do opnserver-authd.",
        )
    return resp


def _apply_netplan_ipv4_via_authd(
    interface_name: str, payload: NetworkIpv4Payload
) -> dict[str, Any]:
    """Envia a configuração IPv4 validada para o daemon privilegiado opnserver-authd."""
    resp = _call_authd(
        {
            "action": "set_network_ipv4",
            "interface": interface_name,
            "mode": payload.mode,
            "ipAddress": payload.ipAddress.strip(),
            "subnetMask": payload.subnetMask.strip(),
            "gateway": payload.gateway.strip(),
            "dnsAuto": payload.dnsAuto,
            "dnsPrimary": payload.dnsPrimary.strip(),
            "dnsSecondary": payload.dnsSecondary.strip(),
        },
        timeout=35.0,
    )

    if not resp.get("ok"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(resp.get("detail") or "Não foi possível aplicar a configuração IPv4."),
        )
    return resp


def _validate_ipv4_payload(interface_name: str, payload: NetworkIpv4Payload) -> str:
    """Valida interface, IPv4, máscara, gateway e DNS antes de acionar o opnserver-authd."""
    iface = interface_name.strip()
    if not _IFACE_RE.match(iface) or iface == "lo":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Nome de interface inválido.",
        )

    if payload.mode == "static":
        try:
            ipaddress.IPv4Address(payload.ipAddress.strip())
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Endereço IPv4 inválido.",
            ) from exc
        try:
            net = ipaddress.IPv4Network(f"0.0.0.0/{payload.subnetMask.strip()}", strict=False)
            if str(net.netmask) != payload.subnetMask.strip() or net.prefixlen < 1 or net.prefixlen > 32:
                raise ValueError("invalid mask")
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Máscara de sub-rede IPv4 inválida.",
            ) from exc
        if payload.gateway.strip():
            try:
                ipaddress.IPv4Address(payload.gateway.strip())
            except ValueError as exc:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Gateway padrão IPv4 inválido.",
                ) from exc

    if not payload.dnsAuto:
        for label, dns_val in (
            ("Servidor DNS preferencial", payload.dnsPrimary.strip()),
            ("Servidor DNS alternativo", payload.dnsSecondary.strip()),
        ):
            if dns_val:
                try:
                    ipaddress.IPv4Address(dns_val)
                except ValueError as exc:
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail=f"{label} inválido.",
                    ) from exc
    return iface


@router.post("/interfaces/{interface_name}/ipv4/prepare")
def prepare_interface_ipv4(
    interface_name: str,
    payload: NetworkIpv4Payload,
    session: dict[str, Any] = Depends(require_active_session),
) -> dict[str, Any]:
    """Salva backup e valida conectividade da nova rede SEM aplicar Netplan ainda."""
    _ensure_network_admin(session)
    iface = _validate_ipv4_payload(interface_name, payload)

    resp = _call_authd(
        {
            "action": "prepare_network_ipv4",
            "interface": iface,
            "mode": payload.mode,
            "ipAddress": payload.ipAddress.strip(),
            "subnetMask": payload.subnetMask.strip(),
            "gateway": payload.gateway.strip(),
            "dnsAuto": payload.dnsAuto,
            "dnsPrimary": payload.dnsPrimary.strip(),
            "dnsSecondary": payload.dnsSecondary.strip(),
        },
        timeout=35.0,
    )
    if not resp.get("ok"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(resp.get("detail") or "Não foi possível validar a configuração de rede."),
        )

    return {
        "ok": True,
        "prepareToken": str(resp.get("prepareToken") or ""),
        "timeoutSeconds": int(resp.get("timeoutSeconds") or 60),
        "detail": str(resp.get("detail") or "Validação de rede concluída."),
        "summary": resp.get("summary") or {},
    }


class NetworkPrepareTokenPayload(BaseModel):
    prepareToken: str = ""


@router.post("/ipv4/apply-prepared")
def apply_prepared_ipv4_configuration(
    payload: NetworkPrepareTokenPayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Aplica configuração IPv4 previamente validada, atualiza /etc/hosts e inicia rollback de segurança."""
    actor = _ensure_network_admin(session)
    resp = _call_authd(
        {
            "action": "apply_prepared_network_ipv4",
            "prepareToken": payload.prepareToken.strip(),
        },
        timeout=35.0,
    )
    if not resp.get("ok"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(resp.get("detail") or "Não foi possível aplicar a configuração preparada."),
        )

    client_ip = request.headers.get("x-real-ip") or (
        request.client.host if request.client else None
    )
    target_ip = str(resp.get("targetIp") or "")
    db.add(
        AuditLog(
            username=actor[:128],
            module="network",
            operation="set_ipv4",
            target=(target_ip or "dhcp")[:255],
            result="success",
            source_ip=client_ip,
        )
    )
    db.commit()
    return {
        "ok": True,
        "detail": str(resp.get("detail") or "Configuração de rede aplicada."),
        "confirmToken": str(resp.get("confirmToken") or ""),
        "rollbackTimeoutSeconds": int(resp.get("rollbackTimeoutSeconds") or 0),
        "targetIp": target_ip,
    }


@router.post("/ipv4/cancel-prepared")
def cancel_prepared_ipv4_configuration(
    payload: NetworkPrepareTokenPayload,
    session: dict[str, Any] = Depends(require_active_session),
) -> dict[str, Any]:
    """Cancela o plano de rede validado sem alterar o Netplan ativo."""
    _ensure_network_admin(session)
    resp = _call_authd(
        {
            "action": "cancel_prepared_network_ipv4",
            "prepareToken": payload.prepareToken.strip(),
        },
        timeout=10.0,
    )
    return {"ok": bool(resp.get("ok", True)), "detail": str(resp.get("detail") or "Cancelado.")}


@router.put("/interfaces/{interface_name}/ipv4")
def update_interface_ipv4(
    interface_name: str,
    payload: NetworkIpv4Payload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Aplica configuração IPv4 persistente na interface Linux via Netplan (opnserver-authd)."""
    actor = _ensure_network_admin(session)
    iface = _validate_ipv4_payload(interface_name, payload)

    authd_resp = _apply_netplan_ipv4_via_authd(iface, payload)
    detail = str(authd_resp.get("detail") or f"Configuração IPv4 aplicada em '{iface}'.")
    rollback_seconds = int(authd_resp.get("rollbackTimeoutSeconds") or 0)
    confirm_token = str(authd_resp.get("confirmToken") or "")

    client_ip = request.headers.get("x-real-ip") or (
        request.client.host if request.client else None
    )
    target_summary = (
        f"{iface}: {payload.ipAddress.strip()}/{payload.subnetMask.strip()}"
        if payload.mode == "static"
        else f"{iface}: dhcp"
    )
    db.add(
        AuditLog(
            username=actor[:128],
            module="network",
            operation="set_ipv4",
            target=target_summary[:255],
            result="success",
            source_ip=client_ip,
        )
    )
    db.commit()

    return {
        "ok": True,
        "rollbackTimeoutSeconds": rollback_seconds,
        "confirmToken": confirm_token,
        "detail": detail,
    }


class NetworkConfirmPayload(BaseModel):
    confirmToken: str = ""


@router.get("/ipv4/pending")
def get_pending_ipv4_confirmation() -> dict[str, Any]:
    """Consulta se há alteração IPv4 aguardando confirmação antes do rollback automático."""
    if not AUTH_SOCKET_PATH.exists():
        return {"pending": False}
    try:
        resp = _call_authd({"action": "network_rollback_status"}, timeout=5.0)
        return {
            "pending": bool(resp.get("pending", False)),
            "interface": str(resp.get("interface") or ""),
            "confirmToken": str(resp.get("confirmToken") or ""),
            "targetIp": str(resp.get("targetIp") or ""),
            "remainingSeconds": int(resp.get("remainingSeconds") or 0),
        }
    except HTTPException:
        return {"pending": False}


@router.post("/ipv4/confirm")
def confirm_ipv4_configuration(
    payload: NetworkConfirmPayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Confirma e mantém a configuração IPv4 aplicada, cancelando o rollback automático."""
    actor = _ensure_network_admin(session)
    resp = _call_authd(
        {
            "action": "confirm_network_ipv4",
            "confirmToken": payload.confirmToken.strip(),
        },
        timeout=10.0,
    )
    if not resp.get("ok"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(resp.get("detail") or "Não foi possível confirmar a alteração."),
        )

    client_ip = request.headers.get("x-real-ip") or (
        request.client.host if request.client else None
    )
    db.add(
        AuditLog(
            username=actor[:128],
            module="network",
            operation="confirm_ipv4",
            target="network-ipv4",
            result="success",
            source_ip=client_ip,
        )
    )
    db.commit()
    return {"ok": True, "detail": str(resp.get("detail") or "Alterações de rede mantidas.")}


@router.post("/ipv4/rollback")
def rollback_ipv4_configuration(
    payload: NetworkConfirmPayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Reverte imediatamente para a configuração de rede anterior."""
    actor = _ensure_network_admin(session)
    resp = _call_authd(
        {
            "action": "rollback_network_ipv4",
            "confirmToken": payload.confirmToken.strip(),
        },
        timeout=25.0,
    )
    if not resp.get("ok"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(resp.get("detail") or "Não foi possível reverter a configuração."),
        )

    client_ip = request.headers.get("x-real-ip") or (
        request.client.host if request.client else None
    )
    db.add(
        AuditLog(
            username=actor[:128],
            module="network",
            operation="rollback_ipv4",
            target="network-ipv4",
            result="success",
            source_ip=client_ip,
        )
    )
    db.commit()
    return {"ok": True, "detail": str(resp.get("detail") or "Configuração anterior restaurada.")}
