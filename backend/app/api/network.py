from __future__ import annotations

import ipaddress
import json
from pathlib import Path
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel

from app.core.linux_telemetry import _run_cmd
from app.core.security import require_active_session

router = APIRouter(
    prefix="/network",
    tags=["network"],
    dependencies=[Depends(require_active_session)],
)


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


def _read_dns_servers() -> tuple[str, str]:
    """Lê servidores DNS primário e secundário de /etc/resolv.conf."""
    servers: list[str] = []
    resolv = Path("/etc/resolv.conf")
    if resolv.is_file():
        try:
            for line in resolv.read_text(encoding="utf-8", errors="ignore").splitlines():
                line = line.strip()
                if line.startswith("nameserver"):
                    parts = line.split()
                    if len(parts) >= 2 and parts[1] not in servers:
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
    dns_primary, dns_secondary = _read_dns_servers()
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


@router.put("/interfaces/{interface_name}/ipv4")
def update_interface_ipv4(
    interface_name: str, payload: NetworkIpv4Payload
) -> dict[str, Any]:
    """Endpoint preparado para aplicar configuração IPv4 via Netplan com rollback."""
    raise HTTPException(
        status_code=status.HTTP_501_NOT_IMPLEMENTED,
        detail=(
            f"Configuração IPv4 de '{interface_name}' ({payload.ipAddress or payload.mode}) "
            "preparada na interface. A aplicação no Netplan aguarda helper privilegiado."
        ),
    )
