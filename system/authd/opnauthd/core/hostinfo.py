"""Leitura de hostname, realm Samba, IP primário e sincronização do /etc/hosts."""

from __future__ import annotations

import ipaddress
import os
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


def _detect_primary_default_iface() -> str | None:
    """Retorna o nome da interface associada à rota IPv4 padrão, se existir."""
    try:
        route_res = runner.run(
            ["ip", "-4", "route", "show", "default"],
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
        )
        for line in (route_res.stdout or "").splitlines():
            tokens = line.split()
            if "dev" in tokens:
                idx = tokens.index("dev")
                if idx + 1 < len(tokens):
                    dev = tokens[idx + 1].strip()
                    if dev and dev != "lo":
                        return dev
    except Exception:
        pass
    return None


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
    """Sincroniza /etc/hosts atomicamente mantendo 127.0.0.1 localhost e IP real + FQDN/hostname."""
    hosts_path = Path("/etc/hosts")
    if not hosts_path.exists():
        return

    short_name = hostname.strip().split(".")[0]
    realm = _read_samba_realm()
    fqdn = f"{short_name}.{realm}" if realm else ""

    lines = hosts_path.read_text(encoding="utf-8", errors="replace").splitlines()
    updated_lines: list[str] = []
    found_127_0_0_1 = False
    found_127_0_1_1 = False

    for line in lines:
        if _HOSTS_MANAGED_TAG in line:
            continue
        stripped = line.strip()
        first_token = stripped.split()[0] if (stripped and not stripped.startswith("#")) else ""
        if first_token == "127.0.0.1":
            found_127_0_0_1 = True
            updated_lines.append(line)
        elif first_token == "127.0.1.1":
            if static_ip:
                # Com IP estático real, evita resolver o próprio hostname para 127.0.1.1 (requisito Samba AD)
                continue
            updated_lines.append(f"127.0.1.1\t{short_name}")
            found_127_0_1_1 = True
        else:
            updated_lines.append(line)

    if not found_127_0_0_1:
        updated_lines.insert(0, "127.0.0.1\tlocalhost")

    if static_ip:
        host_tokens = f"{fqdn} {short_name}" if fqdn else short_name
        updated_lines.append(f"{static_ip}\t{host_tokens}\t{_HOSTS_MANAGED_TAG}")
    elif not found_127_0_1_1:
        updated_lines.append(f"127.0.1.1\t{short_name}")

    raw_content = "\n".join(updated_lines) + "\n"
    tmp_path = hosts_path.parent / ".hosts.opnserver.tmp"
    with open(tmp_path, "w", encoding="utf-8") as fh:
        fh.write(raw_content)
        fh.flush()
        try:
            os.fsync(fh.fileno())
        except OSError:
            pass
    try:
        os.chmod(tmp_path, 0o644)
    except OSError:
        pass
    os.replace(tmp_path, hosts_path)
