"""Leitura de hostname, realm Samba, IP primário e sincronização do /etc/hosts."""

from __future__ import annotations

import ipaddress
import socket
from pathlib import Path

from opnauthd.core import runner



_HOSTS_MANAGED_TAG = "# OPNSERVER-MANAGED"


def _read_current_short_hostname() -> str:
    """Lê o hostname curto atual do servidor Linux."""
    raw = ""
    try:
        raw = socket.gethostname()
    except Exception:
        pass
    if not raw and Path("/etc/hostname").is_file():
        raw = Path("/etc/hostname").read_text(encoding="utf-8", errors="ignore").strip()
    return (raw or "opnserver").strip().split(".")[0]


def _read_samba_realm() -> str:
    """Lê o realm DNS do Samba em /etc/samba/smb.conf, se configurado."""
    smb_conf = Path("/etc/samba/smb.conf")
    if not smb_conf.is_file():
        return ""
    try:
        for line in smb_conf.read_text(encoding="utf-8", errors="ignore").splitlines():
            stripped = line.strip()
            if stripped.lower().startswith("realm") and "=" in stripped:
                val = stripped.split("=", 1)[1].strip().lower()
                if "." in val:
                    return val
    except OSError:
        pass
    return ""


def _detect_primary_global_ipv4() -> str | None:
    """Detecta o IPv4 global principal do servidor (preferindo rota padrão, depois interfaces globais)."""
    try:
        route_res = runner.run(
            ["ip", "-4", "route", "get", "1.1.1.1"],
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
        )
        tokens = route_res.stdout.split()
        if "src" in tokens:
            idx = tokens.index("src")
            if idx + 1 < len(tokens):
                cand = tokens[idx + 1].strip()
                addr = ipaddress.IPv4Address(cand)
                if not addr.is_loopback:
                    return cand
    except Exception:
        pass

    try:
        ip_res = runner.run(
            ["ip", "-4", "-o", "addr", "show", "scope", "global"],
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
        )
        for line in ip_res.stdout.splitlines():
            parts = line.split()
            if "inet" in parts:
                idx = parts.index("inet")
                if idx + 1 < len(parts):
                    cand = parts[idx + 1].split("/")[0].strip()
                    try:
                        addr = ipaddress.IPv4Address(cand)
                        if not addr.is_loopback:
                            return cand
                    except ValueError:
                        continue
    except Exception:
        pass
    return None


def _read_existing_managed_static_ip() -> str | None:
    """Retorna o IPv4 estático atualmente registrado na linha gerenciada de /etc/hosts."""
    hosts_path = Path("/etc/hosts")
    if not hosts_path.is_file():
        return None
    try:
        for line in hosts_path.read_text(encoding="utf-8", errors="replace").splitlines():
            if _HOSTS_MANAGED_TAG in line:
                parts = line.strip().split()
                if parts:
                    try:
                        ipaddress.IPv4Address(parts[0])
                        return parts[0]
                    except ValueError:
                        continue
    except OSError:
        pass
    return None


def _sync_etc_hosts(hostname: str, static_ip: str | None) -> None:
    """Sincroniza /etc/hosts mantendo o IP real + FQDN/hostname para requisitos do Samba 4 AD DC."""
    hosts_path = Path("/etc/hosts")
    if not hosts_path.exists():
        return

    short_name = hostname.strip().split(".")[0]
    realm = _read_samba_realm()
    fqdn = f"{short_name}.{realm}" if realm else ""

    lines = hosts_path.read_text(encoding="utf-8", errors="replace").splitlines()
    updated_lines: list[str] = []
    found_127_0_1_1 = False

    for line in lines:
        if _HOSTS_MANAGED_TAG in line:
            continue
        stripped = line.strip()
        is_127_0_1_1 = bool(
            stripped and not stripped.startswith("#") and stripped.split()[0] == "127.0.1.1"
        )
        if is_127_0_1_1:
            if static_ip:
                # Com IP estático real, evita resolver o próprio hostname para 127.0.1.1 (requisito Samba AD)
                continue
            updated_lines.append(f"127.0.1.1\t{short_name}")
            found_127_0_1_1 = True
        else:
            updated_lines.append(line)

    if static_ip:
        host_tokens = f"{fqdn} {short_name}" if fqdn else short_name
        updated_lines.append(f"{static_ip}\t{host_tokens}\t{_HOSTS_MANAGED_TAG}")
    elif not found_127_0_1_1:
        updated_lines.append(f"127.0.1.1\t{short_name}")

    hosts_path.write_text("\n".join(updated_lines) + "\n", encoding="utf-8")
