"""Handler privilegiado de configuração IPv4 via Netplan com preparo, confirmação e rollback automático."""

from __future__ import annotations

import ipaddress
import json
import os
import re
import secrets
import shutil
import threading
import time
from datetime import datetime, timezone
from pathlib import Path

from opnauthd.core import runner
from opnauthd.core.audit import emit_audit_event
from opnauthd.dispatcher import action
from opnauthd.core.hostinfo import (
    _read_current_short_hostname,
    _sync_etc_hosts,
)



_IFACE_RE = re.compile(r"^[a-zA-Z0-9._-]{1,32}$")


NETPLAN_DIR = Path("/etc/netplan")


NETPLAN_BACKUP_DIR = Path("/var/lib/opnserver/netplan-backup")
PENDING_ROLLBACK_FILE_NAME = "pending.json"


ROLLBACK_TIMEOUT_SECONDS = 120


PREPARE_TIMEOUT_SECONDS = 60


_PENDING_ROLLBACK_LOCK = threading.Lock()


_PENDING_ROLLBACK: dict | None = None


_PREPARED_LOCK = threading.Lock()


_PREPARED_NETWORK: dict | None = None


def _detect_netplan_renderer() -> str:
    """Preserva o renderer existente em /etc/netplan ou prefere systemd-networkd no Ubuntu Server."""
    if NETPLAN_DIR.is_dir():
        for item in sorted(NETPLAN_DIR.iterdir()):
            if (
                not item.is_file()
                or item.suffix not in {".yaml", ".yml"}
                or item.name.startswith("90-opnserver-")
            ):
                continue
            try:
                for line in item.read_text(encoding="utf-8", errors="ignore").splitlines():
                    stripped = line.strip()
                    if stripped.startswith("renderer:"):
                        val = stripped.split(":", 1)[1].strip()
                        if val in {"networkd", "NetworkManager"}:
                            return val
            except OSError:
                continue

    try:
        proc_nd = runner.run(
            ["systemctl", "is-active", "--quiet", "systemd-networkd"],
            timeout=5,
            check=False,
        )
        if proc_nd.returncode == 0:
            return "networkd"
    except Exception:
        pass

    try:
        proc_nm = runner.run(
            ["systemctl", "is-active", "--quiet", "NetworkManager"],
            timeout=5,
            check=False,
        )
        if proc_nm.returncode == 0:
            return "NetworkManager"
    except Exception:
        pass

    return "networkd"


def _backup_netplan_files() -> Path:
    """Faz backup dos arquivos YAML atuais de /etc/netplan/ e de /etc/hosts antes da alteração."""
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    backup_dir = NETPLAN_BACKUP_DIR / stamp
    backup_dir.mkdir(parents=True, exist_ok=True)
    os.chmod(NETPLAN_BACKUP_DIR, 0o700)
    os.chmod(backup_dir, 0o700)
    if NETPLAN_DIR.is_dir():
        for item in NETPLAN_DIR.iterdir():
            if item.is_file() and item.suffix in {".yaml", ".yml"}:
                shutil.copy2(item, backup_dir / item.name)
    hosts_path = Path("/etc/hosts")
    if hosts_path.is_file():
        shutil.copy2(hosts_path, backup_dir / "hosts.bak")
    return backup_dir


def _restore_netplan_files(backup_dir: Path, target_file: Path) -> None:
    """Restaura os arquivos YAML de backup e /etc/hosts em caso de falha ou rollback."""
    if target_file.exists() and not (backup_dir / target_file.name).exists():
        target_file.unlink(missing_ok=True)
    if backup_dir.is_dir():
        for item in backup_dir.iterdir():
            if item.is_file() and item.name != "hosts.bak":
                dest = NETPLAN_DIR / item.name
                shutil.copy2(item, dest)
                os.chmod(dest, 0o600)
        hosts_bak = backup_dir / "hosts.bak"
        if hosts_bak.is_file():
            shutil.copy2(hosts_bak, Path("/etc/hosts"))
            os.chmod("/etc/hosts", 0o644)


def _strip_iface_from_other_netplan_files(iface: str, own_file: Path) -> None:
    """Remove definições antigas da mesma interface em outros YAMLs para evitar conflito de merge."""
    try:
        import yaml  # type: ignore
    except ImportError:
        return

    if not NETPLAN_DIR.is_dir():
        return

    for item in sorted(NETPLAN_DIR.iterdir()):
        if not item.is_file() or item.suffix not in {".yaml", ".yml"} or item == own_file:
            continue
        try:
            data = yaml.safe_load(item.read_text(encoding="utf-8"))
        except Exception:
            continue
        if not isinstance(data, dict):
            continue
        network = data.get("network")
        if not isinstance(network, dict):
            continue
        ethernets = network.get("ethernets")
        if not isinstance(ethernets, dict) or iface not in ethernets:
            continue
        del ethernets[iface]
        if not ethernets:
            del network["ethernets"]
        other_sections = [k for k in network.keys() if k not in {"version", "renderer"}]
        if not other_sections:
            item.unlink(missing_ok=True)
        else:
            item.write_text(
                yaml.safe_dump(data, sort_keys=False, default_flow_style=False),
                encoding="utf-8",
            )
            os.chmod(item, 0o600)


def _verify_interface_connectivity(
    iface: str, mode: str, expected_ip: str, gateway: str
) -> tuple[bool, str]:
    """Valida se a interface recebeu link/IPv4 e alcança o gateway padrão após netplan apply."""
    time.sleep(1.5)

    carrier_file = Path(f"/sys/class/net/{iface}/carrier")
    try:
        if carrier_file.is_file() and carrier_file.read_text(encoding="utf-8").strip() == "0":
            return False, f"A interface '{iface}' está sem enlace físico (cabo desconectado)."
    except OSError:
        pass

    if mode == "static":
        try:
            addr_proc = runner.run(
                ["ip", "-4", "addr", "show", "dev", iface],
                text=True,
                capture_output=True,
                timeout=10,
                check=False,
            )
            if f"inet {expected_ip}/" not in (addr_proc.stdout or ""):
                return False, f"O endereço {expected_ip} não foi ativado na interface '{iface}'."
        except (runner.TimeoutExpired, OSError):
            return False, f"Tempo esgotado ao verificar o endereço IPv4 na interface '{iface}'."
    else:
        has_dhcp_ip = False
        for _ in range(5):
            try:
                addr_proc = runner.run(
                    ["ip", "-4", "addr", "show", "dev", iface],
                    text=True,
                    capture_output=True,
                    timeout=10,
                    check=False,
                )
                if "inet " in (addr_proc.stdout or ""):
                    has_dhcp_ip = True
                    break
            except (runner.TimeoutExpired, OSError):
                pass
            time.sleep(1.0)
        if not has_dhcp_ip:
            return False, f"Nenhum endereço IPv4 foi obtido via DHCP na interface '{iface}'."

    if mode == "static" and gateway:
        ping_bin = shutil.which("ping") or (
            "/usr/bin/ping"
            if Path("/usr/bin/ping").exists()
            else ("/bin/ping" if Path("/bin/ping").exists() else None)
        )
        if ping_bin:
            gw_ok = False
            for attempt in range(2):
                try:
                    ping_proc = runner.run(
                        [ping_bin, "-n", "-c", "1", "-W", "2", "-I", iface, gateway],
                        text=True,
                        capture_output=True,
                        timeout=5,
                        check=False,
                    )
                    if ping_proc.returncode == 0:
                        gw_ok = True
                        break
                except (runner.TimeoutExpired, OSError):
                    pass
                if attempt == 0:
                    time.sleep(1.0)
            if not gw_ok:
                return False, f"Sem conectividade com o gateway padrão ({gateway}) na interface '{iface}'."

    return True, ""


def _set_network_ipv4(req: dict) -> tuple[bool, str] | tuple[bool, str, str | None]:
    """Valida e aplica configuração IPv4 persistente no Ubuntu via Netplan."""
    iface = str(req.get("interface", "")).strip()
    if not _IFACE_RE.match(iface) or iface == "lo":
        return False, "Nome de interface inválido."
    if not Path(f"/sys/class/net/{iface}").exists():
        return False, f"Interface de rede '{iface}' não encontrada no sistema."

    mode = str(req.get("mode", "")).strip().lower()
    if mode not in {"dhcp", "static"}:
        return False, "Modo IPv4 inválido. Use 'dhcp' ou 'static'."

    ip_addr_str = str(req.get("ipAddress", "")).strip()
    mask_str = str(req.get("subnetMask", "")).strip()
    gw_str = str(req.get("gateway", "")).strip()
    dns_auto = bool(req.get("dnsAuto", mode == "dhcp"))
    dns_primary = str(req.get("dnsPrimary", "")).strip()
    dns_secondary = str(req.get("dnsSecondary", "")).strip()

    prefix_len = 24
    if mode == "static":
        try:
            ipaddress.IPv4Address(ip_addr_str)
        except ValueError:
            return False, "Endereço IP inválido."
        try:
            net = ipaddress.IPv4Network(f"0.0.0.0/{mask_str}", strict=False)
            if str(net.netmask) != mask_str or net.prefixlen < 1 or net.prefixlen > 32:
                return False, "Máscara de sub-rede inválida."
            prefix_len = net.prefixlen
        except ValueError:
            return False, "Máscara de sub-rede inválida."
        if gw_str:
            try:
                ipaddress.IPv4Address(gw_str)
            except ValueError:
                return False, "Gateway padrão inválido."

    dns_list: list[str] = []
    if not dns_auto:
        for label, dns_val in (("DNS preferencial", dns_primary), ("DNS alternativo", dns_secondary)):
            if dns_val:
                try:
                    ipaddress.IPv4Address(dns_val)
                except ValueError:
                    return False, f"{label} inválido: '{dns_val}'."
                if dns_val not in dns_list:
                    dns_list.append(dns_val)

    renderer = _detect_netplan_renderer()
    lines = [
        "# Gerenciado pelo OPNServer (alteração persistente IPv4)",
        "network:",
        "  version: 2",
        f"  renderer: {renderer}",
        "  ethernets:",
        f"    {iface}:",
    ]

    if mode == "static":
        lines.append("      dhcp4: false")
        lines.append("      addresses:")
        lines.append(f"        - {ip_addr_str}/{prefix_len}")
        if gw_str:
            lines.append("      routes:")
            lines.append("        - to: default")
            lines.append(f"          via: {gw_str}")
        if dns_list:
            lines.append("      nameservers:")
            lines.append(f"        addresses: [{', '.join(dns_list)}]")
    else:
        lines.append("      dhcp4: true")
        lines.append("      dhcp-identifier: mac")
        if not dns_auto and dns_list:
            lines.append("      dhcp4-overrides:")
            lines.append("        use-dns: false")
            lines.append("      nameservers:")
            lines.append(f"        addresses: [{', '.join(dns_list)}]")

    carrier_file = Path(f"/sys/class/net/{iface}/carrier")
    try:
        if carrier_file.is_file() and carrier_file.read_text(encoding="utf-8").strip() == "0":
            return False, f"A interface '{iface}' está sem enlace físico (cabo desconectado). Revise as configurações de rede.", None
    except OSError:
        pass

    if mode == "static":
        try:
            addr_proc = runner.run(
                ["ip", "-4", "addr", "show", "dev", iface],
                text=True,
                capture_output=True,
                timeout=10,
                check=False,
            )
            already_assigned = f"inet {ip_addr_str}/" in (addr_proc.stdout or "")
        except (runner.TimeoutExpired, OSError):
            already_assigned = False

        if not already_assigned:
            ping_bin = shutil.which("ping") or (
                "/usr/bin/ping"
                if Path("/usr/bin/ping").exists()
                else ("/bin/ping" if Path("/bin/ping").exists() else None)
            )
            if ping_bin:
                try:
                    conflict_proc = runner.run(
                        [ping_bin, "-n", "-c", "1", "-W", "1", "-I", iface, ip_addr_str],
                        text=True,
                        capture_output=True,
                        timeout=3,
                        check=False,
                    )
                    if conflict_proc.returncode == 0:
                        conflict_mac = _get_neighbor_mac(ip_addr_str, iface)
                        gw_mac = _get_neighbor_mac(gw_str, iface) if gw_str else ""
                        if conflict_mac and conflict_mac != gw_mac:
                            return (
                                False,
                                f"O endereço IP {ip_addr_str} já está em uso por outro dispositivo na rede (MAC: {conflict_mac}). Revise as configurações de rede.",
                                None,
                            )
                except (runner.TimeoutExpired, OSError):
                    pass

            if gw_str and ping_bin:
                added_temp = False
                cidr = f"{ip_addr_str}/{prefix_len}"
                try:
                    add_proc = runner.run(
                        ["ip", "addr", "add", cidr, "dev", iface],
                        text=True,
                        capture_output=True,
                        timeout=10,
                        check=False,
                    )
                    if add_proc.returncode == 0:
                        added_temp = True
                        time.sleep(0.5)
                        gw_ok = False
                        for attempt in range(2):
                            try:
                                ping_proc = runner.run(
                                    [ping_bin, "-n", "-c", "1", "-W", "2", "-I", ip_addr_str, gw_str],
                                    text=True,
                                    capture_output=True,
                                    timeout=5,
                                    check=False,
                                )
                                if ping_proc.returncode == 0:
                                    gw_ok = True
                                    break
                            except (runner.TimeoutExpired, OSError):
                                pass
                            if attempt == 0:
                                time.sleep(0.8)
                        if not gw_ok:
                            return (
                                False,
                                f"Sem conectividade com o gateway padrão ({gw_str}) usando {cidr}. Revise as configurações de rede.",
                                None,
                            )
                except (runner.TimeoutExpired, OSError):
                    pass
                finally:
                    if added_temp:
                        try:
                            runner.run(
                                ["ip", "addr", "del", cidr, "dev", iface],
                                timeout=10,
                                check=False,
                            )
                        except (runner.TimeoutExpired, OSError):
                            pass

    NETPLAN_DIR.mkdir(parents=True, exist_ok=True)
    target_file = NETPLAN_DIR / f"90-opnserver-{iface}.yaml"
    backup_dir = _backup_netplan_files()

    try:
        _strip_iface_from_other_netplan_files(iface, target_file)
        target_file.write_text("\n".join(lines) + "\n", encoding="utf-8")
        os.chmod(target_file, 0o600)

        gen = runner.run(
            ["netplan", "generate"],
            text=True,
            capture_output=True,
            timeout=15,
            check=False,
        )
        if gen.returncode != 0:
            err = (gen.stderr or gen.stdout or "").strip() or "Falha em netplan generate."
            _restore_netplan_files(backup_dir, target_file)
            return False, f"Configuração Netplan inválida: {err}"

        app = runner.run(
            ["netplan", "apply"],
            text=True,
            capture_output=True,
            timeout=20,
            check=False,
        )
        if app.returncode != 0:
            err = (app.stderr or app.stdout or "").strip() or "Falha em netplan apply."
            _restore_netplan_files(backup_dir, target_file)
            runner.run(["netplan", "apply"], timeout=15, check=False)
            return False, f"Falha ao aplicar rede no Ubuntu: {err}"

        if mode == "dhcp" and renderer == "networkd":
            runner.run(
                ["networkctl", "renew", iface],
                timeout=10,
                check=False,
            )

        current_host = _read_current_short_hostname()
        _sync_etc_hosts(current_host, ip_addr_str if mode == "static" else None)

        conn_ok, conn_err = _verify_interface_connectivity(iface, mode, ip_addr_str, gw_str)
        if not conn_ok:
            _apply_restored_netplan(backup_dir, target_file, iface, renderer)
            return False, f"{conn_err} Configuração anterior restaurada automaticamente.", None
    except Exception as exc:
        _restore_netplan_files(backup_dir, target_file)
        return False, f"Erro ao gravar configuração Netplan: {exc}", None

    token = _schedule_network_rollback(
        iface,
        backup_dir,
        target_file,
        renderer,
        target_ip=ip_addr_str if mode == "static" else "",
    )

    if mode == "static":
        return (
            True,
            f"IPv4 estático ({ip_addr_str}/{prefix_len}) aplicado em '{iface}'. Confirme em até {ROLLBACK_TIMEOUT_SECONDS}s.",
            token,
        )
    return (
        True,
        f"IPv4 em modo DHCP aplicado em '{iface}'. Confirme em até {ROLLBACK_TIMEOUT_SECONDS}s.",
        token,
    )


def _get_neighbor_mac(ip_addr: str, iface: str) -> str:
    """Retorna o MAC na tabela ARP/neigh para um IP em uma interface específica."""
    try:
        proc = runner.run(
            ["ip", "-4", "neigh", "show", ip_addr, "dev", iface],
            text=True,
            capture_output=True,
            timeout=5,
            check=False,
        )
        m = re.search(r"\blladdr\s+([0-9a-fA-F:]{17})\b", proc.stdout or "")
        return m.group(1).lower() if m else ""
    except (runner.TimeoutExpired, OSError):
        return ""


def _validate_and_build_netplan(req: dict) -> tuple[bool, str, dict | None]:
    """Valida parâmetros, link físico, conflito de IP e gateway sem alterar o Netplan ativo."""
    iface = str(req.get("interface", "")).strip()
    if not _IFACE_RE.match(iface) or iface == "lo":
        return False, "Nome de interface inválido.", None
    if not Path(f"/sys/class/net/{iface}").exists():
        return False, f"Interface de rede '{iface}' não encontrada no sistema.", None

    mode = str(req.get("mode", "")).strip().lower()
    if mode not in {"dhcp", "static"}:
        return False, "Modo IPv4 inválido. Use 'dhcp' ou 'static'.", None

    ip_addr_str = str(req.get("ipAddress", "")).strip()
    mask_str = str(req.get("subnetMask", "")).strip()
    gw_str = str(req.get("gateway", "")).strip()
    dns_auto = bool(req.get("dnsAuto", mode == "dhcp"))
    dns_primary = str(req.get("dnsPrimary", "")).strip()
    dns_secondary = str(req.get("dnsSecondary", "")).strip()

    prefix_len = 24
    if mode == "static":
        try:
            ipaddress.IPv4Address(ip_addr_str)
        except ValueError:
            return False, "Endereço IP inválido.", None
        try:
            net = ipaddress.IPv4Network(f"0.0.0.0/{mask_str}", strict=False)
            if str(net.netmask) != mask_str or net.prefixlen < 1 or net.prefixlen > 32:
                return False, "Máscara de sub-rede inválida.", None
            prefix_len = net.prefixlen
        except ValueError:
            return False, "Máscara de sub-rede inválida.", None
        if gw_str:
            try:
                ipaddress.IPv4Address(gw_str)
            except ValueError:
                return False, "Gateway padrão inválido.", None

    dns_list: list[str] = []
    if not dns_auto:
        for label, dns_val in (("DNS preferencial", dns_primary), ("DNS alternativo", dns_secondary)):
            if dns_val:
                try:
                    ipaddress.IPv4Address(dns_val)
                except ValueError:
                    return False, f"{label} inválido: '{dns_val}'.", None
                if dns_val not in dns_list:
                    dns_list.append(dns_val)

    carrier_file = Path(f"/sys/class/net/{iface}/carrier")
    try:
        if carrier_file.is_file() and carrier_file.read_text(encoding="utf-8").strip() == "0":
            return False, f"A interface '{iface}' está sem enlace físico (cabo desconectado). Revise as configurações de rede.", None
    except OSError:
        pass

    if mode == "static":
        try:
            addr_proc = runner.run(
                ["ip", "-4", "addr", "show", "dev", iface],
                text=True,
                capture_output=True,
                timeout=10,
                check=False,
            )
            already_assigned = f"inet {ip_addr_str}/" in (addr_proc.stdout or "")
        except (runner.TimeoutExpired, OSError):
            already_assigned = False

        if not already_assigned:
            ping_bin = shutil.which("ping") or (
                "/usr/bin/ping"
                if Path("/usr/bin/ping").exists()
                else ("/bin/ping" if Path("/bin/ping").exists() else None)
            )
            if ping_bin:
                try:
                    conflict_proc = runner.run(
                        [ping_bin, "-n", "-c", "1", "-W", "1", "-I", iface, ip_addr_str],
                        text=True,
                        capture_output=True,
                        timeout=3,
                        check=False,
                    )
                    if conflict_proc.returncode == 0:
                        conflict_mac = _get_neighbor_mac(ip_addr_str, iface)
                        gw_mac = _get_neighbor_mac(gw_str, iface) if gw_str else ""
                        if conflict_mac and conflict_mac != gw_mac:
                            return (
                                False,
                                f"O endereço IP {ip_addr_str} já está em uso por outro dispositivo na rede (MAC: {conflict_mac}). Revise as configurações de rede.",
                                None,
                            )
                except (runner.TimeoutExpired, OSError):
                    pass

            if gw_str and ping_bin:
                added_temp = False
                cidr = f"{ip_addr_str}/{prefix_len}"
                try:
                    add_proc = runner.run(
                        ["ip", "addr", "add", cidr, "dev", iface],
                        text=True,
                        capture_output=True,
                        timeout=10,
                        check=False,
                    )
                    if add_proc.returncode == 0:
                        added_temp = True
                        time.sleep(0.5)
                        gw_ok = False
                        for attempt in range(2):
                            try:
                                ping_proc = runner.run(
                                    [ping_bin, "-n", "-c", "1", "-W", "2", "-I", ip_addr_str, gw_str],
                                    text=True,
                                    capture_output=True,
                                    timeout=5,
                                    check=False,
                                )
                                if ping_proc.returncode == 0:
                                    gw_ok = True
                                    break
                            except (runner.TimeoutExpired, OSError):
                                pass
                            if attempt == 0:
                                time.sleep(0.8)
                        if not gw_ok:
                            return (
                                False,
                                f"Sem conectividade com o gateway padrão ({gw_str}) usando {cidr}. Revise as configurações de rede.",
                                None,
                            )
                except (runner.TimeoutExpired, OSError):
                    pass
                finally:
                    if added_temp:
                        try:
                            runner.run(
                                ["ip", "addr", "del", cidr, "dev", iface],
                                timeout=10,
                                check=False,
                            )
                        except (runner.TimeoutExpired, OSError):
                            pass

    renderer = _detect_netplan_renderer()
    lines = [
        "# Gerenciado pelo OPNServer (alteração persistente IPv4)",
        "network:",
        "  version: 2",
        f"  renderer: {renderer}",
        "  ethernets:",
        f"    {iface}:",
    ]
    if mode == "static":
        lines.append("      dhcp4: false")
        lines.append("      addresses:")
        lines.append(f"        - {ip_addr_str}/{prefix_len}")
        if gw_str:
            lines.append("      routes:")
            lines.append("        - to: default")
            lines.append(f"          via: {gw_str}")
        if dns_list:
            lines.append("      nameservers:")
            lines.append(f"        addresses: [{', '.join(dns_list)}]")
    else:
        lines.append("      dhcp4: true")
        lines.append("      dhcp-identifier: mac")
        if not dns_auto and dns_list:
            lines.append("      dhcp4-overrides:")
            lines.append("        use-dns: false")
            lines.append("      nameservers:")
            lines.append(f"        addresses: [{', '.join(dns_list)}]")

    return True, "", {
        "iface": iface,
        "mode": mode,
        "ip_addr_str": ip_addr_str,
        "mask_str": mask_str,
        "prefix_len": prefix_len,
        "gw_str": gw_str,
        "dns_auto": dns_auto,
        "dns_list": dns_list,
        "renderer": renderer,
        "lines": lines,
        "summary": {
            "interface": iface,
            "mode": mode,
            "ipAddress": ip_addr_str if mode == "static" else "",
            "subnetMask": mask_str if mode == "static" else "",
            "prefixLen": prefix_len if mode == "static" else None,
            "gateway": gw_str if mode == "static" else "",
            "dnsAuto": dns_auto,
            "dnsServers": dns_list,
        },
    }


def _prepare_network_ipv4(req: dict) -> dict:
    """Passo 2 e 3: Salva backup e valida toda a rede SEM aplicar o Netplan ainda."""
    global _PREPARED_NETWORK
    ok, err, plan = _validate_and_build_netplan(req)
    if not ok or not plan:
        return {"ok": False, "detail": err}

    NETPLAN_DIR.mkdir(parents=True, exist_ok=True)
    backup_dir = _backup_netplan_files()
    token = secrets.token_hex(16)
    with _PREPARED_LOCK:
        _PREPARED_NETWORK = {
            "token": token,
            "expires_at": time.monotonic() + PREPARE_TIMEOUT_SECONDS,
            "backup_dir": backup_dir,
            "plan": plan,
        }
    return {
        "ok": True,
        "prepareToken": token,
        "timeoutSeconds": PREPARE_TIMEOUT_SECONDS,
        "detail": "Validação de rede concluída com sucesso. Confirme para aplicar.",
        "summary": plan["summary"],
    }


def _apply_prepared_network_ipv4(token: str) -> dict:
    """Passo 5: Aplica a configuração validada, atualiza /etc/hosts e inicia rollback de segurança."""
    global _PREPARED_NETWORK
    with _PREPARED_LOCK:
        prepared = _PREPARED_NETWORK
        if not prepared or prepared.get("token") != token:
            return {"ok": False, "detail": "Sessão de alteração de rede expirada ou inválida. Valide novamente."}
        if time.monotonic() > float(prepared.get("expires_at", 0)):
            _PREPARED_NETWORK = None
            return {"ok": False, "detail": "Tempo de confirmação (60s) esgotado antes da aplicação. Nenhuma alteração foi feita."}
        _PREPARED_NETWORK = None

    plan = prepared["plan"]
    backup_dir: Path = prepared["backup_dir"]
    iface: str = plan["iface"]
    mode: str = plan["mode"]
    ip_addr_str: str = plan["ip_addr_str"]
    prefix_len: int = plan["prefix_len"]
    renderer: str = plan["renderer"]
    lines: list[str] = plan["lines"]
    target_file = NETPLAN_DIR / f"90-opnserver-{iface}.yaml"

    try:
        _strip_iface_from_other_netplan_files(iface, target_file)
        target_file.write_text("\n".join(lines) + "\n", encoding="utf-8")
        os.chmod(target_file, 0o600)

        gen = runner.run(["netplan", "generate"], text=True, capture_output=True, timeout=15, check=False)
        if gen.returncode != 0:
            err = (gen.stderr or gen.stdout or "").strip() or "Falha em netplan generate."
            _restore_netplan_files(backup_dir, target_file)
            return {"ok": False, "detail": f"Configuração Netplan inválida: {err}"}

        app = runner.run(["netplan", "apply"], text=True, capture_output=True, timeout=20, check=False)
        if app.returncode != 0:
            err = (app.stderr or app.stdout or "").strip() or "Falha em netplan apply."
            _restore_netplan_files(backup_dir, target_file)
            runner.run(["netplan", "apply"], timeout=15, check=False)
            return {"ok": False, "detail": f"Falha ao aplicar rede no Ubuntu: {err}"}

        if mode == "dhcp" and renderer == "networkd":
            runner.run(["networkctl", "renew", iface], timeout=10, check=False)

        current_host = _read_current_short_hostname()
        _sync_etc_hosts(current_host, ip_addr_str if mode == "static" else None)
    except Exception as exc:
        _restore_netplan_files(backup_dir, target_file)
        return {"ok": False, "detail": f"Erro ao aplicar configuração Netplan: {exc}"}

    target_ip = ip_addr_str if mode == "static" else ""
    msg = (
        f"IPv4 estático ({ip_addr_str}/{prefix_len}) aplicado e mantido em '{iface}'."
        if mode == "static"
        else f"IPv4 em modo DHCP aplicado e mantido em '{iface}'."
    )
    return {
        "ok": True,
        "detail": msg,
        "confirmToken": "",
        "rollbackTimeoutSeconds": 0,
        "targetIp": target_ip,
    }


def _cancel_prepared_network_ipv4(token: str) -> dict:
    """Descarta o plano preparado sem tocar no Netplan ativo."""
    global _PREPARED_NETWORK
    with _PREPARED_LOCK:
        if _PREPARED_NETWORK and (not token or _PREPARED_NETWORK.get("token") == token):
            _PREPARED_NETWORK = None
    return {"ok": True, "detail": "Alteração cancelada. Nenhuma configuração de rede foi modificada."}


def _apply_restored_netplan(backup_dir: Path, target_file: Path, iface: str, renderer: str) -> None:
    """Restaura os arquivos Netplan de backup e reaplica na interface."""
    _restore_netplan_files(backup_dir, target_file)
    runner.run(["netplan", "apply"], timeout=20, check=False)
    if renderer == "networkd":
        runner.run(["networkctl", "renew", iface], timeout=10, check=False)


def _pending_rollback_file() -> Path:
    """Retorna o caminho do arquivo de persistência do rollback pendente."""
    return NETPLAN_BACKUP_DIR / PENDING_ROLLBACK_FILE_NAME


def _persist_pending_rollback(
    *,
    token: str,
    iface: str,
    backup_dir: Path,
    target_file: Path,
    renderer: str,
    target_ip: str,
    expires_at_epoch: float,
) -> None:
    """Persiste atomicamente o estado do rollback em disco (0600) para sobreviver a restarts."""
    NETPLAN_BACKUP_DIR.mkdir(parents=True, exist_ok=True)
    path = _pending_rollback_file()
    tmp_path = path.with_suffix(".json.tmp")
    payload = {
        "token": token,
        "interface": iface,
        "backup_dir": str(backup_dir),
        "target_file": str(target_file),
        "renderer": renderer,
        "target_ip": target_ip,
        "expires_at_epoch": expires_at_epoch,
    }
    raw = json.dumps(payload, ensure_ascii=False, indent=2) + "\n"
    with open(tmp_path, "w", encoding="utf-8") as fh:
        fh.write(raw)
        fh.flush()
        try:
            os.fsync(fh.fileno())
        except OSError:
            pass
    try:
        os.chmod(tmp_path, 0o600)
    except OSError:
        pass
    os.replace(tmp_path, path)


def _clear_persisted_rollback() -> None:
    """Remove o arquivo de rollback pendente após confirmação ou conclusão da reversão."""
    try:
        _pending_rollback_file().unlink(missing_ok=True)
    except OSError:
        pass


def _execute_auto_rollback(token: str) -> None:
    """Executado pelo timer caso o administrador não confirme a nova rede."""
    with _PENDING_ROLLBACK_LOCK:
        pending = _PENDING_ROLLBACK
        if not pending or pending.get("token") != token:
            return
        globals()["_PENDING_ROLLBACK"] = None

    _apply_restored_netplan(
        pending["backup_dir"],
        pending["target_file"],
        pending["interface"],
        pending["renderer"],
    )
    _clear_persisted_rollback()
    emit_audit_event(
        event="network_rollback_auto_executed",
        action="rollback_network_ipv4",
        domain="network",
        mutating=True,
        peer_uid=0,
        peer_pid=os.getpid(),
        ok=True,
        target=f"interface={pending['interface']}",
        detail="Rollback automático executado após expiração da janela de confirmação.",
    )


def _schedule_network_rollback(
    iface: str,
    backup_dir: Path,
    target_file: Path,
    renderer: str,
    target_ip: str = "",
    *,
    timeout_seconds: float | None = None,
    existing_token: str | None = None,
) -> str:
    """Agenda rollback automático da rede e persiste o estado em disco."""
    global _PENDING_ROLLBACK
    delay = float(ROLLBACK_TIMEOUT_SECONDS if timeout_seconds is None else max(1.0, timeout_seconds))
    token = existing_token or secrets.token_hex(16)
    expires_at_epoch = time.time() + delay
    timer = threading.Timer(delay, _execute_auto_rollback, args=(token,))
    timer.daemon = True

    # Persiste antes de ativar o timer para garantir recuperação mesmo em crash imediato
    _persist_pending_rollback(
        token=token,
        iface=iface,
        backup_dir=backup_dir,
        target_file=target_file,
        renderer=renderer,
        target_ip=target_ip,
        expires_at_epoch=expires_at_epoch,
    )

    with _PENDING_ROLLBACK_LOCK:
        if _PENDING_ROLLBACK and isinstance(_PENDING_ROLLBACK.get("timer"), threading.Timer):
            _PENDING_ROLLBACK["timer"].cancel()
        _PENDING_ROLLBACK = {
            "token": token,
            "interface": iface,
            "backup_dir": backup_dir,
            "target_file": target_file,
            "renderer": renderer,
            "target_ip": target_ip,
            "expires_at": time.monotonic() + delay,
            "expires_at_epoch": expires_at_epoch,
            "timer": timer,
        }
    timer.start()
    return token


def recover_pending_network_rollback() -> str:
    """Recupera rollback de rede pendente salvo em disco após reinício do daemon.

    Retorna:
    - ``"none"`` se não houver rollback pendente;
    - ``"reverted"`` se o prazo já expirou e a rede anterior foi restaurada imediatamente;
    - ``"rescheduled"`` se o prazo ainda está vigente e o timer foi reagendado;
    - ``"invalid"`` se o arquivo estiver corrompido (removido com log de auditoria).
    """
    path = _pending_rollback_file()
    if not path.is_file():
        return "none"

    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        token = str(data["token"]).strip()
        iface = str(data["interface"]).strip()
        backup_dir = Path(str(data["backup_dir"]))
        target_file = Path(str(data["target_file"]))
        renderer = str(data["renderer"]).strip()
        target_ip = str(data.get("target_ip") or "")
        expires_at_epoch = float(data["expires_at_epoch"])
        if not token or not iface:
            raise ValueError("Campos obrigatórios ausentes em pending.json")
    except Exception as exc:
        _clear_persisted_rollback()
        emit_audit_event(
            event="network_rollback_pending_corrupt",
            action="recover_pending_network_rollback",
            domain="network",
            mutating=True,
            peer_uid=0,
            peer_pid=os.getpid(),
            ok=False,
            detail=f"Arquivo pending.json inválido removido: {exc}",
        )
        return "invalid"

    remaining = expires_at_epoch - time.time()
    if remaining <= 0:
        _apply_restored_netplan(backup_dir, target_file, iface, renderer)
        _clear_persisted_rollback()
        emit_audit_event(
            event="network_rollback_recovered_expired",
            action="recover_pending_network_rollback",
            domain="network",
            mutating=True,
            peer_uid=0,
            peer_pid=os.getpid(),
            ok=True,
            target=f"interface={iface}",
            detail="Rollback pendente vencido após reinício do daemon foi restaurado imediatamente.",
        )
        return "reverted"

    _schedule_network_rollback(
        iface=iface,
        backup_dir=backup_dir,
        target_file=target_file,
        renderer=renderer,
        target_ip=target_ip,
        timeout_seconds=remaining,
        existing_token=token,
    )
    emit_audit_event(
        event="network_rollback_recovered_rescheduled",
        action="recover_pending_network_rollback",
        domain="network",
        mutating=True,
        peer_uid=0,
        peer_pid=os.getpid(),
        ok=True,
        target=f"interface={iface}",
        detail=f"Rollback pendente reagendado após reinício ({int(round(remaining))}s restantes).",
    )
    return "rescheduled"


def _confirm_network_ipv4(token: str) -> tuple[bool, str]:
    """Confirma a configuração de rede pendente e cancela o rollback automático."""
    global _PENDING_ROLLBACK
    with _PENDING_ROLLBACK_LOCK:
        pending = _PENDING_ROLLBACK
        if not pending:
            return False, "O tempo de confirmação expirou e a rede foi revertida para a configuração anterior."
        if token and pending.get("token") != token:
            return False, "Token de confirmação inválido ou substituído por outra alteração."
        timer = pending.get("timer")
        if isinstance(timer, threading.Timer):
            timer.cancel()
        iface = str(pending.get("interface", ""))
        _PENDING_ROLLBACK = None
    _clear_persisted_rollback()
    return True, f"Configurações de rede da interface '{iface}' mantidas com sucesso."


def _rollback_network_ipv4(token: str) -> tuple[bool, str]:
    """Reverte imediatamente para a configuração de rede anterior."""
    global _PENDING_ROLLBACK
    with _PENDING_ROLLBACK_LOCK:
        pending = _PENDING_ROLLBACK
        if not pending:
            return False, "Nenhuma alteração pendente para reverter."
        if token and pending.get("token") != token:
            return False, "Token de reversão inválido ou expirado."
        timer = pending.get("timer")
        if isinstance(timer, threading.Timer):
            timer.cancel()
        _PENDING_ROLLBACK = None

    _apply_restored_netplan(
        pending["backup_dir"],
        pending["target_file"],
        pending["interface"],
        pending["renderer"],
    )
    _clear_persisted_rollback()
    return True, f"Configuração anterior restaurada na interface '{pending['interface']}'."


def _get_network_rollback_status() -> dict:
    """Retorna o estado atual de confirmação pendente, se houver."""
    with _PENDING_ROLLBACK_LOCK:
        pending = _PENDING_ROLLBACK
        if not pending:
            return {"ok": True, "pending": False}
        remaining = max(0, int(round(pending["expires_at"] - time.monotonic())))
        return {
            "ok": True,
            "pending": True,
            "interface": pending["interface"],
            "confirmToken": pending["token"],
            "targetIp": str(pending.get("target_ip") or ""),
            "remainingSeconds": remaining,
        }



# ---------------------------------------------------------------------------
# Registro de ações — Rede / Netplan IPv4
# ---------------------------------------------------------------------------


@action("set_network_ipv4", domain="network", mutating=True)
def handle_set_network_ipv4(req: dict) -> dict:
    res = _set_network_ipv4(req)
    if len(res) == 3:
        ok, msg, token = res
        return {
            "ok": ok,
            "detail": msg,
            "rollbackTimeoutSeconds": ROLLBACK_TIMEOUT_SECONDS if ok else 0,
            "confirmToken": token or "",
        }
    ok, msg = res
    return {"ok": ok, "detail": msg, "rollbackTimeoutSeconds": 0, "confirmToken": ""}


@action("confirm_network_ipv4", domain="network", mutating=True)
def handle_confirm_network_ipv4(req: dict) -> dict:
    token = str(req.get("confirmToken", "")).strip()
    ok, msg = _confirm_network_ipv4(token)
    return {"ok": ok, "detail": msg}


@action("rollback_network_ipv4", domain="network", mutating=True)
def handle_rollback_network_ipv4(req: dict) -> dict:
    token = str(req.get("confirmToken", "")).strip()
    ok, msg = _rollback_network_ipv4(token)
    return {"ok": ok, "detail": msg}


@action("network_rollback_status", domain="network", mutating=False)
def handle_network_rollback_status(_req: dict) -> dict:
    return _get_network_rollback_status()


@action("prepare_network_ipv4", domain="network", mutating=True)
def handle_prepare_network_ipv4(req: dict) -> dict:
    return _prepare_network_ipv4(req)


@action("apply_prepared_network_ipv4", domain="network", mutating=True)
def handle_apply_prepared_network_ipv4(req: dict) -> dict:
    token = str(req.get("prepareToken", "")).strip()
    return _apply_prepared_network_ipv4(token)


@action("cancel_prepared_network_ipv4", domain="network", mutating=True)
def handle_cancel_prepared_network_ipv4(req: dict) -> dict:
    token = str(req.get("prepareToken", "")).strip()
    return _cancel_prepared_network_ipv4(token)
