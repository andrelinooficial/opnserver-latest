"""Handler privilegiado de configuração IPv4 via Netplan com preparo, confirmação e rollback automático."""

from __future__ import annotations

import ipaddress
import json
import os
import re
import secrets
import shutil
import socket
import threading
import time
from datetime import datetime, timezone
from pathlib import Path

from opnauthd.core import runner
from opnauthd.core.audit import emit_audit_event
from opnauthd.dispatcher import action
from opnauthd.core.hostinfo import (
    _detect_primary_default_iface,
    _detect_primary_global_ipv4,
    _read_current_short_hostname,
    _read_existing_managed_static_ip,
    _sync_etc_hosts,
)



_IFACE_RE = re.compile(r"^[a-zA-Z0-9._-]{1,32}$")


NETPLAN_DIR = Path("/etc/netplan")


CLOUD_INIT_CFG_DIR = Path("/etc/cloud/cloud.cfg.d")
CLOUD_INIT_DISABLE_FILE = CLOUD_INIT_CFG_DIR / "99-disable-network-config.cfg"
_CLOUD_INIT_BAK_NAME = "cloud-init-network.bak"
_CLOUD_INIT_ABSENT_MARKER = "cloud-init-network.absent"
_NON_NETPLAN_BACKUP_FILES = {"hosts.bak", _CLOUD_INIT_BAK_NAME, _CLOUD_INIT_ABSENT_MARKER}


NETPLAN_BACKUP_DIR = Path("/var/lib/opnserver/netplan-backup")
PENDING_ROLLBACK_FILE_NAME = "pending.json"


ROLLBACK_TIMEOUT_SECONDS = 120


PREPARE_TIMEOUT_SECONDS = 60


_PENDING_ROLLBACK_LOCK = threading.Lock()


_PENDING_ROLLBACK: dict | None = None


_PREPARED_LOCK = threading.Lock()


_PREPARED_NETWORK: dict | None = None


def _is_samba_ad_dc_active() -> bool:
    """Retorna True se o serviço samba-ad-dc estiver ativo neste servidor."""
    try:
        proc = runner.run(
            ["systemctl", "is-active", "--quiet", "samba-ad-dc"],
            timeout=5,
            check=False,
        )
        return proc.returncode == 0
    except Exception:
        return False


def _resolve_hosts_sync_ip(iface: str, mode: str, ip_addr_str: str) -> str | None:
    """Determina o IPv4 primário para /etc/hosts sem deixar uma NIC secundária sobrescrever o IP principal."""
    default_iface = _detect_primary_default_iface()
    if default_iface is None or default_iface == iface:
        if mode == "static" and ip_addr_str:
            return ip_addr_str
        return _detect_primary_global_ipv4()
    # Interface secundária editada: preserva o IP principal do servidor em /etc/hosts
    return _read_existing_managed_static_ip() or _detect_primary_global_ipv4()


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


def _disable_cloud_init_network() -> None:
    """Impede que o cloud-init sobrescreva /etc/netplan no próximo reboot."""
    if not CLOUD_INIT_CFG_DIR.is_dir():
        return
    tmp_path = CLOUD_INIT_DISABLE_FILE.with_suffix(".cfg.tmp")
    content = (
        "# Gerenciado pelo OPNServer: impede que o cloud-init sobrescreva /etc/netplan no reboot\n"
        "network: {config: disabled}\n"
    )
    with open(tmp_path, "w", encoding="utf-8") as fh:
        fh.write(content)
        fh.flush()
        try:
            os.fsync(fh.fileno())
        except OSError:
            pass
    try:
        os.chmod(tmp_path, 0o644)
    except OSError:
        pass
    os.replace(tmp_path, CLOUD_INIT_DISABLE_FILE)


def _backup_netplan_files() -> Path:
    """Faz backup dos arquivos YAML atuais de /etc/netplan/, /etc/hosts e cloud-init antes da alteração."""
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
    if CLOUD_INIT_DISABLE_FILE.is_file():
        shutil.copy2(CLOUD_INIT_DISABLE_FILE, backup_dir / _CLOUD_INIT_BAK_NAME)
    elif CLOUD_INIT_CFG_DIR.is_dir():
        (backup_dir / _CLOUD_INIT_ABSENT_MARKER).write_text("absent\n", encoding="utf-8")
    return backup_dir


def _restore_netplan_files(backup_dir: Path, target_file: Path) -> None:
    """Restaura os arquivos YAML de backup, /etc/hosts e cloud-init em caso de falha ou rollback."""
    if target_file.exists() and not (backup_dir / target_file.name).exists():
        target_file.unlink(missing_ok=True)
    if backup_dir.is_dir():
        for item in backup_dir.iterdir():
            if item.is_file() and item.name not in _NON_NETPLAN_BACKUP_FILES:
                dest = NETPLAN_DIR / item.name
                shutil.copy2(item, dest)
                os.chmod(dest, 0o600)
        hosts_bak = backup_dir / "hosts.bak"
        if hosts_bak.is_file():
            shutil.copy2(hosts_bak, Path("/etc/hosts"))
            os.chmod("/etc/hosts", 0o644)
        ci_bak = backup_dir / _CLOUD_INIT_BAK_NAME
        ci_absent = backup_dir / _CLOUD_INIT_ABSENT_MARKER
        if ci_bak.is_file():
            shutil.copy2(ci_bak, CLOUD_INIT_DISABLE_FILE)
            os.chmod(CLOUD_INIT_DISABLE_FILE, 0o644)
        elif ci_absent.is_file():
            CLOUD_INIT_DISABLE_FILE.unlink(missing_ok=True)


def _strip_iface_fallback_text(text: str, iface: str) -> str | None:
    """Fallback em Python puro caso PyYAML não esteja disponível: remove o bloco da interface."""
    lines = text.splitlines()
    out: list[str] = []
    in_ethernets = False
    eth_indent = -1
    skip_indent = -1
    removed = False

    for line in lines:
        stripped = line.strip()
        indent = len(line) - len(line.lstrip(" "))

        if skip_indent >= 0:
            if stripped == "" or stripped.startswith("#"):
                continue
            if indent > skip_indent:
                continue
            skip_indent = -1

        if in_ethernets and stripped and not stripped.startswith("#") and indent <= eth_indent:
            in_ethernets = False
            eth_indent = -1

        if stripped == "ethernets:" and not stripped.startswith("#"):
            in_ethernets = True
            eth_indent = indent
            out.append(line)
            continue

        if in_ethernets and stripped == f"{iface}:":
            skip_indent = indent
            removed = True
            continue

        out.append(line)

    if not removed:
        return None

    # Verifica se restou alguma outra interface dentro de ethernets
    remaining_eth_children = False
    check_eth = False
    check_indent = -1
    for line in out:
        stripped = line.strip()
        if not stripped or stripped.startswith("#"):
            continue
        indent = len(line) - len(line.lstrip(" "))
        if stripped == "ethernets:":
            check_eth = True
            check_indent = indent
            continue
        if check_eth:
            if indent > check_indent:
                remaining_eth_children = True
                break
            check_eth = False

    if not remaining_eth_children:
        return ""
    return "\n".join(out).rstrip() + "\n"


def _strip_iface_from_other_netplan_files(iface: str, own_file: Path) -> None:
    """Remove definições antigas da mesma interface em outros YAMLs para evitar conflito de merge."""
    if not NETPLAN_DIR.is_dir():
        return

    try:
        import yaml  # type: ignore
    except ImportError:
        yaml = None

    for item in sorted(NETPLAN_DIR.iterdir()):
        if not item.is_file() or item.suffix not in {".yaml", ".yml"} or item == own_file:
            continue
        try:
            raw_text = item.read_text(encoding="utf-8")
        except OSError:
            continue

        if yaml is None:
            patched = _strip_iface_fallback_text(raw_text, iface)
            if patched is None:
                continue
            if patched == "":
                item.unlink(missing_ok=True)
            else:
                item.write_text(patched, encoding="utf-8")
                os.chmod(item, 0o600)
            continue

        try:
            data = yaml.safe_load(raw_text)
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


def _get_pending_rollback_block_message() -> str | None:
    """Retorna mensagem de bloqueio caso exista uma alteração de rede aguardando confirmação."""
    with _PENDING_ROLLBACK_LOCK:
        pending = _PENDING_ROLLBACK
        if not pending:
            return None
        remaining = max(0, int(round(pending["expires_at"] - time.monotonic())))
        if remaining <= 0:
            return None
        iface = str(pending.get("interface") or "rede")
        return (
            f"Já existe uma alteração de rede pendente de confirmação na interface '{iface}' "
            f"({remaining}s restantes). Confirme ou reverta a alteração atual antes de iniciar outra."
        )


def _set_network_ipv4(req: dict) -> tuple[bool, str] | tuple[bool, str, str | None]:
    """Valida e aplica configuração IPv4 persistente no Ubuntu via Netplan (fluxo unificado)."""
    block_msg = _get_pending_rollback_block_message()
    if block_msg:
        return False, block_msg, None

    ok, err, plan = _validate_and_build_netplan(req)
    if not ok or not plan:
        return False, err, None

    NETPLAN_DIR.mkdir(parents=True, exist_ok=True)
    backup_dir = _backup_netplan_files()
    result = _commit_netplan_plan(plan, backup_dir)
    if not result.get("ok"):
        return False, str(result.get("detail") or "Falha ao aplicar configuração de rede."), None
    return (
        True,
        str(result.get("detail") or "Configuração de rede aplicada."),
        str(result.get("confirmToken") or "") or None,
    )


def _validate_static_ipv4_host(ip_addr_str: str, prefix_len: int, gw_str: str) -> str | None:
    """Valida regras estritas de IP unicast, máscara e gateway na mesma sub-rede."""
    try:
        addr = ipaddress.IPv4Address(ip_addr_str)
    except ValueError:
        return "Endereço IP inválido."

    if addr.is_loopback:
        return f"O endereço {ip_addr_str} é de loopback (127.0.0.0/8) e não pode ser atribuído a uma interface física."
    if addr.is_link_local:
        return f"O endereço {ip_addr_str} é reservado para APIPA/link-local (169.254.0.0/16)."
    if addr.is_multicast:
        return f"O endereço {ip_addr_str} é um endereço multicast e não pode ser usado como IP do servidor."
    if addr.is_unspecified or addr.is_reserved:
        return f"O endereço {ip_addr_str} é reservado/inválido para uso em interface de rede."

    target_net = ipaddress.IPv4Network(f"{ip_addr_str}/{prefix_len}", strict=False)
    if prefix_len <= 30:
        if addr == target_net.network_address:
            return f"O endereço {ip_addr_str} é o endereço de rede da sub-rede {target_net}. Escolha um IP de host válido."
        if addr == target_net.broadcast_address:
            return f"O endereço {ip_addr_str} é o endereço de broadcast da sub-rede {target_net}. Escolha um IP de host válido."

    if gw_str:
        try:
            gw_obj = ipaddress.IPv4Address(gw_str)
        except ValueError:
            return "Gateway padrão inválido."
        if gw_obj == addr:
            return "O gateway padrão não pode ser igual ao próprio endereço IP do servidor."
        if gw_obj not in target_net:
            return f"O gateway padrão ({gw_str}) não pertence à sub-rede {target_net}. Revise o IP, máscara e gateway."
        if prefix_len <= 30 and (gw_obj == target_net.network_address or gw_obj == target_net.broadcast_address):
            return f"O gateway padrão ({gw_str}) não pode ser o endereço de rede ou broadcast de {target_net}."

    return None


def _detect_ipv4_conflict(iface: str, ip_addr_str: str, gw_str: str) -> str | None:
    """Detecta conflito de IP na LAN usando ARP DAD (arping -D) com fallback para ICMP ping."""
    arping_bin = shutil.which("arping") or (
        "/usr/bin/arping"
        if Path("/usr/bin/arping").exists()
        else ("/usr/sbin/arping" if Path("/usr/sbin/arping").exists() else None)
    )
    if arping_bin:
        try:
            arp_proc = runner.run(
                [arping_bin, "-D", "-I", iface, "-c", "2", "-w", "2", ip_addr_str],
                text=True,
                capture_output=True,
                timeout=6,
                check=False,
            )
            out = (arp_proc.stdout or "") + "\n" + (arp_proc.stderr or "")
            if arp_proc.returncode == 1 and ("reply from" in out.lower() or "received" in out.lower()):
                mac_match = re.search(r"\[([0-9a-fA-F:]{17})\]", out)
                mac_hint = f" (MAC: {mac_match.group(1).lower()})" if mac_match else ""
                return (
                    f"Conflito ARP detectado: o endereço IP {ip_addr_str} já está em uso "
                    f"por outro dispositivo na rede{mac_hint}. Revise as configurações de rede."
                )
            return None
        except (runner.TimeoutExpired, OSError):
            pass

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
                        f"O endereço IP {ip_addr_str} já está em uso por outro dispositivo na rede "
                        f"(MAC: {conflict_mac}). Revise as configurações de rede."
                    )
        except (runner.TimeoutExpired, OSError):
            pass
    return None


def _probe_dns_servers(dns_list: list[str]) -> list[str]:
    """Testa conectividade básica (UDP/TCP porta 53, timeout 2s) dos servidores DNS informados."""
    unreachable: list[str] = []
    # Consulta DNS padrão mínima (ID=0x1234, RD=1, QDCOUNT=1, QNAME='.', QTYPE=NS, QCLASS=IN)
    dns_query = b"\x12\x34\x01\x00\x00\x01\x00\x00\x00\x00\x00\x00\x00\x00\x02\x00\x01"
    for dns_ip in dns_list:
        ok = False
        try:
            with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
                sock.settimeout(2.0)
                sock.sendto(dns_query, (dns_ip, 53))
                data, _ = sock.recvfrom(512)
                if len(data) >= 12:
                    ok = True
        except OSError:
            pass
        if not ok:
            try:
                with socket.create_connection((dns_ip, 53), timeout=1.5):
                    ok = True
            except OSError:
                pass
        if not ok:
            unreachable.append(dns_ip)
    return unreachable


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
            net = ipaddress.IPv4Network(f"0.0.0.0/{mask_str}", strict=False)
            if str(net.netmask) != mask_str or net.prefixlen < 1 or net.prefixlen > 32:
                return False, "Máscara de sub-rede inválida.", None
            prefix_len = net.prefixlen
        except ValueError:
            return False, "Máscara de sub-rede inválida.", None
        host_err = _validate_static_ipv4_host(ip_addr_str, prefix_len, gw_str)
        if host_err:
            return False, host_err, None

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
            conflict_err = _detect_ipv4_conflict(iface, ip_addr_str, gw_str)
            if conflict_err:
                return False, conflict_err, None

            ping_bin = shutil.which("ping") or (
                "/usr/bin/ping"
                if Path("/usr/bin/ping").exists()
                else ("/bin/ping" if Path("/bin/ping").exists() else None)
            )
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

    dns_warnings: list[str] = []
    if not dns_auto and dns_list:
        unreachable_dns = _probe_dns_servers(dns_list)
        if unreachable_dns:
            dns_warnings.append(
                f"Atenção: servidor(es) DNS não responderam na porta 53 ({', '.join(unreachable_dns)})."
            )

    return True, "", {
        "iface": iface,
        "mode": mode,
        "ip_addr_str": ip_addr_str,
        "mask_str": mask_str,
        "prefix_len": prefix_len,
        "gw_str": gw_str,
        "dns_auto": dns_auto,
        "dns_list": dns_list,
        "dns_warnings": dns_warnings,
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
    block_msg = _get_pending_rollback_block_message()
    if block_msg:
        return {"ok": False, "detail": block_msg}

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
    warnings_parts: list[str] = list(plan.get("dns_warnings") or [])
    if _is_samba_ad_dc_active():
        warnings_parts.append(
            "Este servidor opera como Samba AD DC — ao confirmar o novo IP, o DNS interno do domínio será sincronizado automaticamente."
        )
    if warnings_parts:
        detail_msg = "Validação concluída com avisos: " + " ".join(warnings_parts)
    else:
        detail_msg = "Validação de rede concluída com sucesso. Confirme para aplicar."
    return {
        "ok": True,
        "prepareToken": token,
        "timeoutSeconds": PREPARE_TIMEOUT_SECONDS,
        "detail": detail_msg,
        "summary": plan["summary"],
    }


def _commit_netplan_plan(plan: dict, backup_dir: Path) -> dict:
    """Aplica plano Netplan validado, sincroniza /etc/hosts, valida conectividade e agenda rollback."""
    iface: str = plan["iface"]
    mode: str = plan["mode"]
    ip_addr_str: str = plan["ip_addr_str"]
    prefix_len: int = plan["prefix_len"]
    gw_str: str = plan["gw_str"]
    renderer: str = plan["renderer"]
    lines: list[str] = plan["lines"]
    target_file = NETPLAN_DIR / f"90-opnserver-{iface}.yaml"

    try:
        _strip_iface_from_other_netplan_files(iface, target_file)
        _disable_cloud_init_network()
        target_file.write_text("\n".join(lines) + "\n", encoding="utf-8")
        os.chmod(target_file, 0o600)

        gen = runner.run(["netplan", "generate"], text=True, capture_output=True, timeout=15, check=False)
        if gen.returncode != 0:
            err = (gen.stderr or gen.stdout or "").strip() or "Falha em netplan generate."
            _apply_restored_netplan(backup_dir, target_file, iface, renderer)
            return {"ok": False, "detail": f"Configuração Netplan inválida: {err}. Configuração anterior restaurada."}

        app = runner.run(["netplan", "apply"], text=True, capture_output=True, timeout=20, check=False)
        if app.returncode != 0:
            err = (app.stderr or app.stdout or "").strip() or "Falha em netplan apply."
            _apply_restored_netplan(backup_dir, target_file, iface, renderer)
            return {"ok": False, "detail": f"Falha ao aplicar rede no Ubuntu: {err}. Configuração anterior restaurada."}

        if mode == "dhcp" and renderer == "networkd":
            runner.run(["networkctl", "renew", iface], timeout=10, check=False)

        current_host = _read_current_short_hostname()
        _sync_etc_hosts(current_host, _resolve_hosts_sync_ip(iface, mode, ip_addr_str))

        conn_ok, conn_err = _verify_interface_connectivity(iface, mode, ip_addr_str, gw_str)
        if not conn_ok:
            _apply_restored_netplan(backup_dir, target_file, iface, renderer)
            return {
                "ok": False,
                "detail": f"{conn_err} Configuração anterior restaurada automaticamente.",
            }
    except Exception as exc:
        _apply_restored_netplan(backup_dir, target_file, iface, renderer)
        return {"ok": False, "detail": f"Erro ao aplicar configuração Netplan: {exc}. Configuração anterior restaurada."}

    target_ip = ip_addr_str if mode == "static" else ""
    confirm_token = _schedule_network_rollback(
        iface,
        backup_dir,
        target_file,
        renderer,
        target_ip=target_ip,
    )
    msg = (
        f"IPv4 estático ({ip_addr_str}/{prefix_len}) aplicado em '{iface}'. Confirme em até {ROLLBACK_TIMEOUT_SECONDS}s."
        if mode == "static"
        else f"IPv4 em modo DHCP aplicado em '{iface}'. Confirme em até {ROLLBACK_TIMEOUT_SECONDS}s."
    )
    return {
        "ok": True,
        "detail": msg,
        "confirmToken": confirm_token,
        "rollbackTimeoutSeconds": ROLLBACK_TIMEOUT_SECONDS,
        "targetIp": target_ip,
    }


def _apply_prepared_network_ipv4(token: str) -> dict:
    """Passo 5: Aplica a configuração validada, atualiza /etc/hosts e inicia rollback de segurança."""
    global _PREPARED_NETWORK
    block_msg = _get_pending_rollback_block_message()
    if block_msg:
        return {"ok": False, "detail": block_msg}

    with _PREPARED_LOCK:
        prepared = _PREPARED_NETWORK
        if not prepared or prepared.get("token") != token:
            return {"ok": False, "detail": "Sessão de alteração de rede expirada ou inválida. Valide novamente."}
        if time.monotonic() > float(prepared.get("expires_at", 0)):
            _PREPARED_NETWORK = None
            return {"ok": False, "detail": "Tempo de confirmação (60s) esgotado antes da aplicação. Nenhuma alteração foi feita."}
        _PREPARED_NETWORK = None

    return _commit_netplan_plan(prepared["plan"], prepared["backup_dir"])


def _cancel_prepared_network_ipv4(token: str) -> dict:
    """Descarta o plano preparado sem tocar no Netplan ativo."""
    global _PREPARED_NETWORK
    with _PREPARED_LOCK:
        if _PREPARED_NETWORK and (not token or _PREPARED_NETWORK.get("token") == token):
            _PREPARED_NETWORK = None
    return {"ok": True, "detail": "Alteração cancelada. Nenhuma configuração de rede foi modificada."}


def _apply_restored_netplan(backup_dir: Path, target_file: Path, iface: str, renderer: str) -> None:
    """Restaura os arquivos Netplan de backup e reaplica na interface (estático ou DHCP)."""
    _restore_netplan_files(backup_dir, target_file)
    app = runner.run(["netplan", "apply"], timeout=20, check=False)
    if renderer == "networkd":
        runner.run(["networkctl", "reconfigure", iface], timeout=10, check=False)
        runner.run(["networkctl", "renew", iface], timeout=10, check=False)
        if app.returncode != 0:
            runner.run(["systemctl", "restart", "systemd-networkd"], timeout=15, check=False)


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


def _refresh_self_signed_tls_san(new_ip: str) -> None:
    """Atualiza o SAN do certificado autoassinado padrão do OPNServer após confirmação de novo IP."""
    ssl_dir = Path("/etc/nginx/ssl")
    cert_path = ssl_dir / "opnserver.crt"
    key_path = ssl_dir / "opnserver.key"
    if not (cert_path.is_file() and key_path.is_file()):
        return
    if not shutil.which("openssl"):
        return

    # Preserva certificados customizados/CA corporativa: só regenera se for autoassinado CN=OPNServer
    info = runner.run(
        ["openssl", "x509", "-in", str(cert_path), "-noout", "-issuer", "-subject"],
        text=True,
        capture_output=True,
        timeout=5,
        check=False,
    )
    if info.returncode != 0:
        return
    lines = [ln.strip() for ln in (info.stdout or "").splitlines() if ln.strip()]
    issuer = next((ln.split("=", 1)[1].strip() for ln in lines if ln.startswith("issuer=")), "")
    subject = next((ln.split("=", 1)[1].strip() for ln in lines if ln.startswith("subject=")), "")
    if not issuer or issuer != subject or "OPNServer" not in subject:
        return

    san = runner.run(
        ["openssl", "x509", "-in", str(cert_path), "-noout", "-ext", "subjectAltName"],
        text=True,
        capture_output=True,
        timeout=5,
        check=False,
    )
    if san.returncode == 0 and f"IP Address:{new_ip}" in (san.stdout or ""):
        return

    tmp_cert = ssl_dir / "opnserver.crt.tmp"
    tmp_key = ssl_dir / "opnserver.key.tmp"
    gen = runner.run(
        [
            "openssl",
            "req",
            "-x509",
            "-nodes",
            "-days",
            "825",
            "-newkey",
            "rsa:3072",
            "-keyout",
            str(tmp_key),
            "-out",
            str(tmp_cert),
            "-subj",
            "/CN=OPNServer",
            "-addext",
            f"subjectAltName=IP:{new_ip},DNS:localhost",
        ],
        text=True,
        capture_output=True,
        timeout=20,
        check=False,
    )
    if gen.returncode != 0:
        tmp_cert.unlink(missing_ok=True)
        tmp_key.unlink(missing_ok=True)
        return

    os.chmod(tmp_key, 0o600)
    os.chmod(tmp_cert, 0o644)
    os.replace(tmp_key, key_path)
    os.replace(tmp_cert, cert_path)

    test_nginx = runner.run(["nginx", "-t"], text=True, capture_output=True, timeout=10, check=False)
    if test_nginx.returncode == 0:
        runner.run(["systemctl", "reload", "nginx"], timeout=10, check=False)


def _sync_ufw_lan_subnet(iface: str) -> None:
    """Garante regras UFW da sub-rede LAN atualizada quando o firewall UFW estiver ativo."""
    if not shutil.which("ufw"):
        return
    status_proc = runner.run(["ufw", "status"], text=True, capture_output=True, timeout=5, check=False)
    if status_proc.returncode != 0 or "Status: active" not in (status_proc.stdout or ""):
        return

    addr_proc = runner.run(
        ["ip", "-4", "-o", "addr", "show", "dev", iface, "scope", "global"],
        text=True,
        capture_output=True,
        timeout=5,
        check=False,
    )
    cidr_token = ""
    for line in (addr_proc.stdout or "").splitlines():
        parts = line.split()
        if "inet" in parts:
            idx = parts.index("inet")
            if idx + 1 < len(parts):
                cidr_token = parts[idx + 1].strip()
                break
    if not cidr_token:
        return

    try:
        lan_cidr = str(ipaddress.ip_interface(cidr_token).network)
    except ValueError:
        return

    lan_ports = (
        ("53", "tcp", "OPNServer Samba DNS TCP"),
        ("53", "udp", "OPNServer Samba DNS UDP"),
        ("88", "tcp", "OPNServer Kerberos TCP"),
        ("88", "udp", "OPNServer Kerberos UDP"),
        ("123", "udp", "OPNServer NTP/W32Time"),
        ("135", "tcp", "OPNServer RPC Endpoint Mapper"),
        ("137", "udp", "OPNServer NetBIOS Name"),
        ("138", "udp", "OPNServer NetBIOS Datagram"),
        ("139", "tcp", "OPNServer NetBIOS Session"),
        ("389", "tcp", "OPNServer LDAP TCP"),
        ("389", "udp", "OPNServer CLDAP UDP"),
        ("445", "tcp", "OPNServer SMB/CIFS"),
        ("464", "tcp", "OPNServer Kerberos kpasswd TCP"),
        ("464", "udp", "OPNServer Kerberos kpasswd UDP"),
        ("636", "tcp", "OPNServer LDAPS"),
        ("3268", "tcp", "OPNServer Global Catalog"),
        ("3269", "tcp", "OPNServer Global Catalog SSL"),
        ("49152:65535", "tcp", "OPNServer AD RPC Dynamic"),
        ("67", "udp", "OPNServer Kea DHCPv4"),
    )
    for port, proto, comment in lan_ports:
        runner.run(
            ["ufw", "allow", "in", "on", iface, "from", lan_cidr, "to", "any", "port", port, "proto", proto, "comment", comment],
            timeout=5,
            check=False,
        )


def _run_post_confirm_tasks(iface: str, target_ip: str) -> None:
    """Executa tarefas pós-confirmação (Samba DNS, SAN TLS e UFW) fora do caminho síncrono da resposta HTTP."""
    time.sleep(1.0)
    if _is_samba_ad_dc_active() and shutil.which("samba_dnsupdate"):
        try:
            runner.run(["samba_dnsupdate", "--all-names"], timeout=20, check=False)
        except Exception:
            pass
    if target_ip:
        try:
            _refresh_self_signed_tls_san(target_ip)
        except Exception:
            pass
    if iface:
        try:
            _sync_ufw_lan_subnet(iface)
        except Exception:
            pass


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
        target_ip = str(pending.get("target_ip") or "")
        _PENDING_ROLLBACK = None
    _clear_persisted_rollback()
    threading.Thread(
        target=_run_post_confirm_tasks,
        args=(iface, target_ip),
        name="opnauthd-net-post-confirm",
        daemon=True,
    ).start()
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
