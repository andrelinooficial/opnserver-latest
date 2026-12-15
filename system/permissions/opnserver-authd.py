#!/usr/bin/env python3
"""Daemon mínimo e restrito de autenticação PAM local do OPNServer.

Escuta exclusivamente no socket Unix /run/opnserver-auth/auth.sock (0660 root:dbopnserver)
para que o backend FastAPI (apiopnserver, sem root e com NoNewPrivileges=yes) possa
validar e alterar a senha apenas da conta local autorizada (`opnserver`).
"""

from __future__ import annotations

import base64
import ctypes
import base64
import ctypes.util
import fcntl
import grp
import ipaddress
import json
import os
import pty
import pwd
import re
import secrets
import shutil
import signal
import socket
import struct
import subprocess
import sys
import termios
import threading
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

SOCKET_PATH = Path(os.environ.get("OPNSERVER_AUTH_SOCKET", "/run/opnserver-auth/auth.sock"))
SOCKET_GROUP = os.environ.get("OPNSERVER_AUTH_GROUP", "dbopnserver")
ALLOWED_LOCAL_USER = "opnserver"
ALLOWED_LOCAL_GROUP = "opnadmin"
DISALLOWED_SHELLS = {"/usr/sbin/nologin", "/sbin/nologin", "/bin/false", "/usr/bin/false"}
_LOCAL_USERNAME_RE = re.compile(r"^[a-z_][a-z0-9_-]{0,31}$")
_BLOCKED_LOCAL_ACCOUNTS = {
    "root",
    "apiopnserver",
    "dbopnserver",
    "www-data",
    "nobody",
    "systemd-network",
    "systemd-resolve",
    "daemon",
    "bin",
    "sys",
    "sync",
    "games",
    "man",
    "lp",
    "mail",
    "news",
    "uucp",
    "proxy",
    "backup",
    "list",
    "irc",
    "_apt",
    "sshd",
    "messagebus",
    "polkitd",
}
_HOSTNAME_RE = re.compile(r"^[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$")
_IFACE_RE = re.compile(r"^[a-zA-Z0-9._-]{1,32}$")
NETPLAN_DIR = Path("/etc/netplan")
NETPLAN_BACKUP_DIR = Path("/var/lib/opnserver/netplan-backup")
ROLLBACK_TIMEOUT_SECONDS = 120
PREPARE_TIMEOUT_SECONDS = 60

_PENDING_ROLLBACK_LOCK = threading.Lock()
_PENDING_ROLLBACK: dict | None = None
_PREPARED_LOCK = threading.Lock()
_PREPARED_NETWORK: dict | None = None


class _PamHandle(ctypes.Structure):
    pass


class _PamMessage(ctypes.Structure):
    _fields_ = [
        ("msg_style", ctypes.c_int),
        ("msg", ctypes.c_char_p),
    ]


class _PamResponse(ctypes.Structure):
    _fields_ = [
        ("resp", ctypes.c_char_p),
        ("resp_retcode", ctypes.c_int),
    ]


_CONV_FUNC = ctypes.CFUNCTYPE(
    ctypes.c_int,
    ctypes.c_int,
    ctypes.POINTER(ctypes.POINTER(_PamMessage)),
    ctypes.POINTER(ctypes.POINTER(_PamResponse)),
    ctypes.c_void_p,
)


class _PamConv(ctypes.Structure):
    _fields_ = [
        ("conv", _CONV_FUNC),
        ("appdata_ptr", ctypes.c_void_p),
    ]


def _load_pam_and_libc():
    libpam_path = ctypes.util.find_library("pam") or "libpam.so.0"
    libc_path = ctypes.util.find_library("c") or "libc.so.6"
    libpam = ctypes.CDLL(libpam_path)
    libc = ctypes.CDLL(libc_path)

    libc.calloc.restype = ctypes.c_void_p
    libc.calloc.argtypes = [ctypes.c_size_t, ctypes.c_size_t]
    libc.strdup.restype = ctypes.c_void_p
    libc.strdup.argtypes = [ctypes.c_char_p]

    libpam.pam_start.argtypes = [
        ctypes.c_char_p,
        ctypes.c_char_p,
        ctypes.POINTER(_PamConv),
        ctypes.POINTER(ctypes.POINTER(_PamHandle)),
    ]
    libpam.pam_start.restype = ctypes.c_int

    libpam.pam_authenticate.argtypes = [ctypes.POINTER(_PamHandle), ctypes.c_int]
    libpam.pam_authenticate.restype = ctypes.c_int

    libpam.pam_acct_mgmt.argtypes = [ctypes.POINTER(_PamHandle), ctypes.c_int]
    libpam.pam_acct_mgmt.restype = ctypes.c_int

    libpam.pam_end.argtypes = [ctypes.POINTER(_PamHandle), ctypes.c_int]
    libpam.pam_end.restype = ctypes.c_int

    return libpam, libc


_LIBPAM, _LIBC = _load_pam_and_libc()


def _is_local_passwd_user(clean_username: str) -> bool:
    """Garante que a conta existe localmente em /etc/passwd (impede contas externas via NSS/winbind)."""
    try:
        with open("/etc/passwd", "r", encoding="utf-8", errors="ignore") as fh:
            for line in fh:
                if line.startswith(f"{clean_username}:"):
                    return True
    except OSError:
        return False
    return False


def _resolve_eligible_account(username: str) -> pwd.struct_passwd | None:
    """Defesa em profundidade: aceita apenas usuários locais do Ubuntu (/etc/passwd) no grupo `opnadmin`, UID >= 1000 e shell válido."""
    clean_user = username.strip().lower()
    if clean_user.startswith(".\\"):
        clean_user = clean_user[2:].strip()
    if not clean_user or not _LOCAL_USERNAME_RE.fullmatch(clean_user):
        return None
    if clean_user in _BLOCKED_LOCAL_ACCOUNTS:
        return None
    if not _is_local_passwd_user(clean_user):
        return None
    try:
        pw = pwd.getpwnam(clean_user)
        opnadmin_grp = grp.getgrnam(ALLOWED_LOCAL_GROUP)
    except KeyError:
        return None
    if pw.pw_uid == 0 or pw.pw_uid < 1000:
        return None
    if pw.pw_shell in DISALLOWED_SHELLS:
        return None
    if pw.pw_gid != opnadmin_grp.gr_gid and pw.pw_name not in opnadmin_grp.gr_mem:
        return None
    return pw


def _validate_eligible_account(username: str) -> bool:
    return _resolve_eligible_account(username) is not None


def _verify_pam_password(username: str, password: str) -> bool:
    pw = _resolve_eligible_account(username)
    if pw is None or not password:
        return False

    pw_bytes = password.encode("utf-8")

    @_CONV_FUNC
    def _conv(num_msg, msg_ptr, resp_ptr, _appdata):
        if num_msg <= 0:
            return 19  # PAM_CONV_ERR
        resp_array_ptr = _LIBC.calloc(num_msg, ctypes.sizeof(_PamResponse))
        if not resp_array_ptr:
            return 12  # PAM_BUF_ERR
        resp_array = ctypes.cast(resp_array_ptr, ctypes.POINTER(_PamResponse))
        for i in range(num_msg):
            style = msg_ptr[i].contents.msg_style
            if style in (1, 2):  # PAM_PROMPT_ECHO_OFF / PAM_PROMPT_ECHO_ON
                resp_array[i].resp = _LIBC.strdup(pw_bytes)
                resp_array[i].resp_retcode = 0
        resp_ptr[0] = resp_array
        return 0

    pamh = ctypes.POINTER(_PamHandle)()
    conv = _PamConv(_conv, None)
    pam_service = b"opnserver" if os.path.isfile("/etc/pam.d/opnserver") else b"login"
    rc = _LIBPAM.pam_start(pam_service, pw.pw_name.encode("utf-8"), ctypes.byref(conv), ctypes.byref(pamh))
    if rc != 0:
        return False
    try:
        auth_rc = _LIBPAM.pam_authenticate(pamh, 0)
        if auth_rc != 0:
            return False
        acct_rc = _LIBPAM.pam_acct_mgmt(pamh, 0)
        return acct_rc == 0
    finally:
        _LIBPAM.pam_end(pamh, rc)


def _change_local_password(username: str, current_password: str, new_password: str) -> tuple[bool, str]:
    pw = _resolve_eligible_account(username)
    if pw is None:
        return False, "Conta não autorizada."
    if not _verify_pam_password(pw.pw_name, current_password):
        return False, "Senha atual incorreta."
    if not new_password or "\n" in new_password or "\r" in new_password or "\x00" in new_password:
        return False, "Nova senha contém caracteres inválidos."

    proc = subprocess.run(
        ["/usr/sbin/chpasswd"],
        input=f"{pw.pw_name}:{new_password}\n",
        text=True,
        capture_output=True,
        timeout=10,
        check=False,
    )
    if proc.returncode != 0:
        return False, "Falha ao atualizar senha no sistema."
    return True, "Senha atualizada com sucesso."


def _open_pty_session(username: str, cols: int, rows: int) -> tuple[dict, int | None]:
    """Abre um PTY interativo rebaixando privilégios para o usuário local autorizado."""
    pw = _resolve_eligible_account(username)
    if pw is None:
        return {"ok": False, "detail": "Conta não autorizada para terminal."}, None
    safe_cols = max(10, min(300, int(cols)))
    safe_rows = max(5, min(120, int(rows)))

    master_fd, slave_fd = pty.openpty()
    try:
        winsize = struct.pack("HHHH", safe_rows, safe_cols, 0, 0)
        fcntl.ioctl(slave_fd, termios.TIOCSWINSZ, winsize)
    except OSError:
        pass

    pid = os.fork()
    if pid == 0:
        try:
            os.close(master_fd)
            os.setsid()
            fcntl.ioctl(slave_fd, termios.TIOCSCTTY, 0)
            os.dup2(slave_fd, 0)
            os.dup2(slave_fd, 1)
            os.dup2(slave_fd, 2)
            if slave_fd > 2:
                os.close(slave_fd)

            os.initgroups(pw.pw_name, pw.pw_gid)
            os.setgid(pw.pw_gid)
            os.setuid(pw.pw_uid)

            if os.getuid() == 0 or os.geteuid() == 0 or os.getuid() != pw.pw_uid:
                os._exit(1)

            clean_env = {
                "HOME": pw.pw_dir,
                "USER": pw.pw_name,
                "LOGNAME": pw.pw_name,
                "SHELL": pw.pw_shell,
                "TERM": "xterm-256color",
                "LANG": "C.UTF-8",
                "PATH": "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
            }
            target_cwd = pw.pw_dir if os.path.isdir(pw.pw_dir) else "/"
            os.chdir(target_cwd)
            os.execve(pw.pw_shell, [pw.pw_shell, "-i", "-l"], clean_env)
        except Exception:
            os._exit(1)

    os.close(slave_fd)
    return {
        "ok": True,
        "pid": pid,
        "username": pw.pw_name,
        "home": pw.pw_dir,
        "shell": pw.pw_shell,
    }, master_fd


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
        route_res = subprocess.run(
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
        ip_res = subprocess.run(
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


def _set_system_hostname(new_hostname: str) -> tuple[bool, str]:
    """Altera o hostname real do Ubuntu via hostnamectl e sincroniza /etc/hosts."""
    cleaned = new_hostname.strip()
    if not _HOSTNAME_RE.match(cleaned):
        return False, "Hostname inválido. Use apenas letras, números e hífen (1 a 63 caracteres)."

    if os.path.exists("/usr/bin/hostnamectl") or os.path.exists("/bin/hostnamectl"):
        proc = subprocess.run(
            ["hostnamectl", "set-hostname", cleaned],
            text=True,
            capture_output=True,
            timeout=10,
            check=False,
        )
        if proc.returncode != 0:
            err = (proc.stderr or proc.stdout or "").strip()
            return False, err or "Falha ao executar hostnamectl set-hostname."
    else:
        Path("/etc/hostname").write_text(f"{cleaned}\n", encoding="utf-8")
        subprocess.run(["hostname", cleaned], check=False, timeout=5)

    current_static_ip = _read_existing_managed_static_ip() or _detect_primary_global_ipv4()
    _sync_etc_hosts(cleaned, current_static_ip)

    return True, f"Hostname alterado para '{cleaned}'."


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
        proc_nd = subprocess.run(
            ["systemctl", "is-active", "--quiet", "systemd-networkd"],
            timeout=5,
            check=False,
        )
        if proc_nd.returncode == 0:
            return "networkd"
    except Exception:
        pass

    try:
        proc_nm = subprocess.run(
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
            addr_proc = subprocess.run(
                ["ip", "-4", "addr", "show", "dev", iface],
                text=True,
                capture_output=True,
                timeout=10,
                check=False,
            )
            if f"inet {expected_ip}/" not in (addr_proc.stdout or ""):
                return False, f"O endereço {expected_ip} não foi ativado na interface '{iface}'."
        except (subprocess.TimeoutExpired, OSError):
            return False, f"Tempo esgotado ao verificar o endereço IPv4 na interface '{iface}'."
    else:
        has_dhcp_ip = False
        for _ in range(5):
            try:
                addr_proc = subprocess.run(
                    ["ip", "-4", "addr", "show", "dev", iface],
                    text=True,
                    capture_output=True,
                    timeout=10,
                    check=False,
                )
                if "inet " in (addr_proc.stdout or ""):
                    has_dhcp_ip = True
                    break
            except (subprocess.TimeoutExpired, OSError):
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
                    ping_proc = subprocess.run(
                        [ping_bin, "-n", "-c", "1", "-W", "2", "-I", iface, gateway],
                        text=True,
                        capture_output=True,
                        timeout=5,
                        check=False,
                    )
                    if ping_proc.returncode == 0:
                        gw_ok = True
                        break
                except (subprocess.TimeoutExpired, OSError):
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
            addr_proc = subprocess.run(
                ["ip", "-4", "addr", "show", "dev", iface],
                text=True,
                capture_output=True,
                timeout=10,
                check=False,
            )
            already_assigned = f"inet {ip_addr_str}/" in (addr_proc.stdout or "")
        except (subprocess.TimeoutExpired, OSError):
            already_assigned = False

        if not already_assigned:
            ping_bin = shutil.which("ping") or (
                "/usr/bin/ping"
                if Path("/usr/bin/ping").exists()
                else ("/bin/ping" if Path("/bin/ping").exists() else None)
            )
            if ping_bin:
                try:
                    conflict_proc = subprocess.run(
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
                except (subprocess.TimeoutExpired, OSError):
                    pass

            if gw_str and ping_bin:
                added_temp = False
                cidr = f"{ip_addr_str}/{prefix_len}"
                try:
                    add_proc = subprocess.run(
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
                                ping_proc = subprocess.run(
                                    [ping_bin, "-n", "-c", "1", "-W", "2", "-I", ip_addr_str, gw_str],
                                    text=True,
                                    capture_output=True,
                                    timeout=5,
                                    check=False,
                                )
                                if ping_proc.returncode == 0:
                                    gw_ok = True
                                    break
                            except (subprocess.TimeoutExpired, OSError):
                                pass
                            if attempt == 0:
                                time.sleep(0.8)
                        if not gw_ok:
                            return (
                                False,
                                f"Sem conectividade com o gateway padrão ({gw_str}) usando {cidr}. Revise as configurações de rede.",
                                None,
                            )
                except (subprocess.TimeoutExpired, OSError):
                    pass
                finally:
                    if added_temp:
                        try:
                            subprocess.run(
                                ["ip", "addr", "del", cidr, "dev", iface],
                                timeout=10,
                                check=False,
                            )
                        except (subprocess.TimeoutExpired, OSError):
                            pass

    NETPLAN_DIR.mkdir(parents=True, exist_ok=True)
    target_file = NETPLAN_DIR / f"90-opnserver-{iface}.yaml"
    backup_dir = _backup_netplan_files()

    try:
        _strip_iface_from_other_netplan_files(iface, target_file)
        target_file.write_text("\n".join(lines) + "\n", encoding="utf-8")
        os.chmod(target_file, 0o600)

        gen = subprocess.run(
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

        app = subprocess.run(
            ["netplan", "apply"],
            text=True,
            capture_output=True,
            timeout=20,
            check=False,
        )
        if app.returncode != 0:
            err = (app.stderr or app.stdout or "").strip() or "Falha em netplan apply."
            _restore_netplan_files(backup_dir, target_file)
            subprocess.run(["netplan", "apply"], timeout=15, check=False)
            return False, f"Falha ao aplicar rede no Ubuntu: {err}"

        if mode == "dhcp" and renderer == "networkd":
            subprocess.run(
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
        proc = subprocess.run(
            ["ip", "-4", "neigh", "show", ip_addr, "dev", iface],
            text=True,
            capture_output=True,
            timeout=5,
            check=False,
        )
        m = re.search(r"\blladdr\s+([0-9a-fA-F:]{17})\b", proc.stdout or "")
        return m.group(1).lower() if m else ""
    except (subprocess.TimeoutExpired, OSError):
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
            addr_proc = subprocess.run(
                ["ip", "-4", "addr", "show", "dev", iface],
                text=True,
                capture_output=True,
                timeout=10,
                check=False,
            )
            already_assigned = f"inet {ip_addr_str}/" in (addr_proc.stdout or "")
        except (subprocess.TimeoutExpired, OSError):
            already_assigned = False

        if not already_assigned:
            ping_bin = shutil.which("ping") or (
                "/usr/bin/ping"
                if Path("/usr/bin/ping").exists()
                else ("/bin/ping" if Path("/bin/ping").exists() else None)
            )
            if ping_bin:
                try:
                    conflict_proc = subprocess.run(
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
                except (subprocess.TimeoutExpired, OSError):
                    pass

            if gw_str and ping_bin:
                added_temp = False
                cidr = f"{ip_addr_str}/{prefix_len}"
                try:
                    add_proc = subprocess.run(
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
                                ping_proc = subprocess.run(
                                    [ping_bin, "-n", "-c", "1", "-W", "2", "-I", ip_addr_str, gw_str],
                                    text=True,
                                    capture_output=True,
                                    timeout=5,
                                    check=False,
                                )
                                if ping_proc.returncode == 0:
                                    gw_ok = True
                                    break
                            except (subprocess.TimeoutExpired, OSError):
                                pass
                            if attempt == 0:
                                time.sleep(0.8)
                        if not gw_ok:
                            return (
                                False,
                                f"Sem conectividade com o gateway padrão ({gw_str}) usando {cidr}. Revise as configurações de rede.",
                                None,
                            )
                except (subprocess.TimeoutExpired, OSError):
                    pass
                finally:
                    if added_temp:
                        try:
                            subprocess.run(
                                ["ip", "addr", "del", cidr, "dev", iface],
                                timeout=10,
                                check=False,
                            )
                        except (subprocess.TimeoutExpired, OSError):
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

        gen = subprocess.run(["netplan", "generate"], text=True, capture_output=True, timeout=15, check=False)
        if gen.returncode != 0:
            err = (gen.stderr or gen.stdout or "").strip() or "Falha em netplan generate."
            _restore_netplan_files(backup_dir, target_file)
            return {"ok": False, "detail": f"Configuração Netplan inválida: {err}"}

        app = subprocess.run(["netplan", "apply"], text=True, capture_output=True, timeout=20, check=False)
        if app.returncode != 0:
            err = (app.stderr or app.stdout or "").strip() or "Falha em netplan apply."
            _restore_netplan_files(backup_dir, target_file)
            subprocess.run(["netplan", "apply"], timeout=15, check=False)
            return {"ok": False, "detail": f"Falha ao aplicar rede no Ubuntu: {err}"}

        if mode == "dhcp" and renderer == "networkd":
            subprocess.run(["networkctl", "renew", iface], timeout=10, check=False)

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
    subprocess.run(["netplan", "apply"], timeout=20, check=False)
    if renderer == "networkd":
        subprocess.run(["networkctl", "renew", iface], timeout=10, check=False)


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


def _schedule_network_rollback(
    iface: str,
    backup_dir: Path,
    target_file: Path,
    renderer: str,
    target_ip: str = "",
) -> str:
    """Agenda rollback automático da rede se não houver confirmação no prazo."""
    global _PENDING_ROLLBACK
    token = secrets.token_hex(16)
    timer = threading.Timer(ROLLBACK_TIMEOUT_SECONDS, _execute_auto_rollback, args=(token,))
    timer.daemon = True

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
            "expires_at": time.monotonic() + ROLLBACK_TIMEOUT_SECONDS,
            "timer": timer,
        }
    timer.start()
    return token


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


_ROLE_PACKAGES: dict[str, list[str]] = {
    "ad-ds": [
        "samba",
        "samba-ad-dc",
        "samba-ad-provision",
        "samba-dsdb-modules",
        "samba-vfs-modules",
        "winbind",
        "libpam-winbind",
        "libnss-winbind",
        "krb5-user",
        "krb5-config",
        "ldb-tools",
        "acl",
        "attr",
        "bind9-dnsutils",
    ],
    "dns": ["bind9-dnsutils", "samba-ad-dc"],
    "fileserver": ["samba", "samba-vfs-modules", "acl", "attr"],
    "dhcp": ["kea-dhcp4-server"],
}
_ROLE_JOBS_LOCK = threading.Lock()
_ROLE_JOBS: dict[str, dict[str, object]] = {}
_AD_PROMOTE_LOCK = threading.Lock()
_AD_PROMOTE_JOBS: dict[str, dict[str, object]] = {}
_FQDN_RE = re.compile(r"^[a-z0-9-]+(\.[a-z0-9-]+)+$")
_NETBIOS_RE = re.compile(r"^[A-Z0-9-]{1,15}$")


def _resolve_samba_tool() -> str | None:
    """Localiza o binário samba-tool mesmo quando /usr/sbin não está no PATH."""
    found = shutil.which("samba-tool")
    if found:
        return found
    for candidate in ("/usr/sbin/samba-tool", "/usr/bin/samba-tool", "/usr/local/sbin/samba-tool"):
        if Path(candidate).is_file():
            return candidate
    return None


def _is_package_installed(pkg: str) -> bool:
    """Verifica via dpkg-query se um pacote Debian/Ubuntu está instalado."""
    candidates = [pkg]
    if pkg == "bind9-dnsutils":
        candidates.append("dnsutils")
    elif pkg == "dnsutils":
        candidates.append("bind9-dnsutils")

    for candidate in candidates:
        try:
            res = subprocess.run(
                ["dpkg-query", "-W", "-f=${Status}", candidate],
                capture_output=True,
                text=True,
                timeout=5,
                check=False,
            )
            if res.returncode == 0 and "install ok installed" in res.stdout:
                return True
        except Exception:
            pass
    return False


def _get_roles_status() -> dict[str, object]:
    """Retorna as roles realmente instaladas no Ubuntu e o estado de promoção do Samba AD DC."""
    installed_roles: list[str] = []
    samba_tool_bin = _resolve_samba_tool()
    for role_id, pkgs in _ROLE_PACKAGES.items():
        if all(_is_package_installed(pkg) for pkg in pkgs):
            installed_roles.append(role_id)

    if "ad-ds" not in installed_roles and _is_package_installed("samba-ad-dc") and bool(samba_tool_bin):
        installed_roles.append("ad-ds")

    sam_ldb = Path("/var/lib/samba/private/sam.ldb")
    ad_promoted = sam_ldb.exists()
    samba_version = ""
    if samba_tool_bin:
        try:
            ver = subprocess.run(
                [samba_tool_bin, "--version"],
                capture_output=True,
                text=True,
                timeout=5,
                check=False,
            )
            if ver.returncode == 0:
                samba_version = ver.stdout.strip()
        except Exception:
            pass

    return {
        "ok": True,
        "installedRoles": installed_roles,
        "adPromoted": ad_promoted,
        "requiresPromotion": ("ad-ds" in installed_roles) and (not ad_promoted),
        "sambaVersion": samba_version,
    }


def _append_role_job_log(
    job_id: str,
    line: str,
    percent: int | None = None,
    step: str | None = None,
) -> None:
    clean = line.strip()
    with _ROLE_JOBS_LOCK:
        job = _ROLE_JOBS.get(job_id)
        if not job:
            return
        if clean:
            logs = job["logs"]
            if isinstance(logs, list):
                logs.append(clean)
                if len(logs) > 200:
                    del logs[:-200]
        if percent is not None:
            job["percent"] = percent
        if step is not None:
            job["currentStep"] = step


def _run_install_roles_job(job_id: str, roles: list[str]) -> None:
    """Executa apt-get update/install não-interativo e prepara o Ubuntu para a Etapa 2."""
    env = os.environ.copy()
    env["PATH"] = "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
    env["DEBIAN_FRONTEND"] = "noninteractive"
    env["NEEDRESTART_MODE"] = "a"
    env["APT_LISTCHANGES_FRONTEND"] = "none"

    packages: list[str] = []
    for role_id in roles:
        for pkg in _ROLE_PACKAGES.get(role_id, []):
            if pkg not in packages:
                packages.append(pkg)

    try:
        _append_role_job_log(job_id, "Atualizando índices de pacotes (apt-get update)...", 10, "apt-update")
        upd = subprocess.run(
            ["apt-get", "-o", "DPkg::Lock::Timeout=120", "update", "-qq"],
            env=env,
            capture_output=True,
            text=True,
            timeout=180,
            check=False,
        )
        if upd.returncode != 0:
            raise RuntimeError(upd.stderr.strip() or "Falha ao executar apt-get update.")

        if "ad-ds" in roles and shutil.which("debconf-set-selections"):
            _append_role_job_log(job_id, "Configurando respostas não-interativas do krb5-config...", 20, "preseed")
            preseed = (
                "krb5-config krb5-config/default_realm string OPNSERVER.LOCAL\n"
                "krb5-config krb5-config/kerberos_servers string\n"
                "krb5-config krb5-config/admin_server string\n"
            )
            subprocess.run(
                ["debconf-set-selections"],
                input=preseed,
                text=True,
                env=env,
                capture_output=True,
                timeout=15,
                check=False,
            )

        _append_role_job_log(
            job_id,
            f"Instalando pacotes ({len(packages)} pacotes): {', '.join(packages)}",
            25,
            "apt-install",
        )
        proc = subprocess.Popen(
            [
                "apt-get",
                "-o",
                "DPkg::Lock::Timeout=120",
                "install",
                "-y",
                "--no-install-recommends",
                "-o",
                "Dpkg::Options::=--force-confdef",
                "-o",
                "Dpkg::Options::=--force-confold",
                *packages,
            ],
            env=env,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            bufsize=1,
        )
        pct = 25
        if proc.stdout is not None:
            for raw_line in proc.stdout:
                _append_role_job_log(job_id, raw_line)
                if pct < 82:
                    pct = min(82, pct + 1)
                    _append_role_job_log(job_id, "", pct)
        ret = proc.wait(timeout=900)
        if ret != 0:
            raise RuntimeError(f"apt-get install retornou código {ret}.")

        _append_role_job_log(job_id, "Validando binários instalados e isolando serviços padrão...", 90, "post-install")
        missing_pkgs = [pkg for pkg in packages if not _is_package_installed(pkg)]
        if missing_pkgs:
            raise RuntimeError(
                f"Pacotes não foram instalados corretamente pelo apt-get: {', '.join(missing_pkgs)}"
            )

        if "ad-ds" in roles and not Path("/var/lib/samba/private/sam.ldb").exists():
            for svc in ("smbd", "nmbd", "winbind", "samba-ad-dc"):
                subprocess.run(
                    ["systemctl", "stop", svc],
                    capture_output=True,
                    timeout=15,
                    check=False,
                )
                subprocess.run(
                    ["systemctl", "disable", svc],
                    capture_output=True,
                    timeout=15,
                    check=False,
                )
            _append_role_job_log(
                job_id,
                "Serviços smbd/nmbd/winbind mantidos parados para evitar conflito antes da promoção AD DC.",
                95,
            )

        samba_tool_bin = _resolve_samba_tool()
        if "ad-ds" in roles and not samba_tool_bin:
            raise RuntimeError("Binário 'samba-tool' não encontrado após a instalação dos pacotes.")

        if samba_tool_bin:
            ver_check = subprocess.run(
                [samba_tool_bin, "--version"],
                env=env,
                capture_output=True,
                text=True,
                timeout=10,
                check=False,
            )
            if ver_check.returncode == 0:
                _append_role_job_log(job_id, f"Samba AD DC pronto ({ver_check.stdout.strip()}).", 98)

        status_snap = _get_roles_status()
        with _ROLE_JOBS_LOCK:
            job = _ROLE_JOBS.get(job_id)
            if job:
                job["status"] = "completed"
                job["percent"] = 100
                job["currentStep"] = "completed"
                job["requiresPromotion"] = bool(status_snap.get("requiresPromotion", False))
                job["installedRoles"] = status_snap.get("installedRoles", [])
    except Exception as exc:
        _append_role_job_log(job_id, f"[ERRO] {exc}", None, "error")
        with _ROLE_JOBS_LOCK:
            job = _ROLE_JOBS.get(job_id)
            if job:
                job["status"] = "error"
                job["error"] = str(exc)


def _start_install_roles(raw_roles: object) -> dict[str, object]:
    """Valida e inicia a instalação assíncrona das funções selecionadas."""
    if not isinstance(raw_roles, list) or len(raw_roles) == 0:
        return {"ok": False, "error": "Selecione ao menos uma função válida."}

    roles: list[str] = []
    for item in raw_roles:
        role_id = str(item).strip()
        if role_id not in _ROLE_PACKAGES:
            return {"ok": False, "error": f"Função não suportada: {role_id}"}
        if role_id not in roles:
            roles.append(role_id)

    with _ROLE_JOBS_LOCK:
        for existing_id, existing_job in _ROLE_JOBS.items():
            if existing_job.get("status") == "running":
                return {"ok": True, "jobId": existing_id, "alreadyRunning": True}

        job_id = secrets.token_hex(12)
        _ROLE_JOBS[job_id] = {
            "jobId": job_id,
            "roles": roles,
            "status": "running",
            "percent": 5,
            "currentStep": "starting",
            "logs": [f"Iniciando instalação das funções: {', '.join(roles)}"],
            "requiresPromotion": False,
            "installedRoles": [],
            "error": None,
        }

    worker = threading.Thread(
        target=_run_install_roles_job,
        args=(job_id, roles),
        daemon=True,
    )
    worker.start()
    return {"ok": True, "jobId": job_id}


def _get_install_roles_status(job_id: str) -> dict[str, object]:
    """Retorna o estado atual de um job de instalação de funções."""
    with _ROLE_JOBS_LOCK:
        job = _ROLE_JOBS.get(job_id)
        if not job:
            return {"ok": False, "error": "Job de instalação não encontrado."}
        return {
            "ok": True,
            "jobId": job["jobId"],
            "roles": list(job["roles"]) if isinstance(job["roles"], list) else [],
            "status": job["status"],
            "percent": job["percent"],
            "currentStep": job["currentStep"],
            "logs": list(job["logs"]) if isinstance(job["logs"], list) else [],
            "requiresPromotion": bool(job.get("requiresPromotion", False)),
            "installedRoles": list(job["installedRoles"]) if isinstance(job.get("installedRoles"), list) else [],
            "error": job.get("error"),
        }


def _check_ad_prereqs() -> dict[str, object]:
    """Verifica pré-requisitos reais do Ubuntu antes de promover a Samba 4 AD DC."""
    checks: list[dict[str, object]] = []
    has_samba_tool = bool(_resolve_samba_tool())
    has_ad_pkg = _is_package_installed("samba-ad-dc")
    checks.append(
        {
            "id": "packages",
            "ok": has_samba_tool and has_ad_pkg,
            "message": "Samba 4 AD DC binaries installed (samba-tool / samba-ad-dc)"
            if (has_samba_tool and has_ad_pkg)
            else "Samba 4 AD DC packages not installed. Complete Stage 1 first.",
        }
    )

    already_promoted = Path("/var/lib/samba/private/sam.ldb").exists()
    checks.append(
        {
            "id": "not_promoted",
            "ok": not already_promoted,
            "message": "No existing Samba AD DC database found"
            if not already_promoted
            else "Server is already promoted (/var/lib/samba/private/sam.ldb exists).",
        }
    )

    host = socket.gethostname().strip()
    host_ok = bool(host and _HOSTNAME_RE.match(host.split(".")[0]))
    checks.append(
        {
            "id": "hostname",
            "ok": host_ok,
            "message": f"Valid server hostname: {host}" if host_ok else f"Invalid hostname: {host}",
        }
    )

    primary_ip = _detect_primary_global_ipv4() or ""
    checks.append(
        {
            "id": "ipv4",
            "ok": bool(primary_ip),
            "message": f"Global IPv4 address detected: {primary_ip}"
            if primary_ip
            else "No global IPv4 address detected on network interfaces.",
        }
    )

    passed = all(bool(c["ok"]) for c in checks)
    return {
        "ok": True,
        "passed": passed,
        "hostname": host,
        "primaryIp": primary_ip,
        "checks": checks,
    }


def _append_promote_log(
    job_id: str,
    line: str,
    percent: int | None = None,
    step: str | None = None,
) -> None:
    clean = line.strip()
    with _AD_PROMOTE_LOCK:
        job = _AD_PROMOTE_JOBS.get(job_id)
        if not job:
            return
        if clean:
            logs = job["logs"]
            if isinstance(logs, list):
                logs.append(clean)
                if len(logs) > 200:
                    del logs[:-200]
        if percent is not None:
            job["percent"] = percent
        if step is not None:
            job["currentStep"] = step


def _run_promote_ad_job(
    job_id: str,
    realm: str,
    netbios: str,
    admin_password: str,
    dns_backend: str,
    dns_forwarder: str,
    function_level: str = "2016",
) -> None:
    """Executa a promoção real do servidor para Samba 4 AD DC."""
    try:
        _append_promote_log(job_id, "Parando serviços Samba legados e preparando smb.conf...", 10, "prepare")
        for svc in ("smbd", "nmbd", "winbind", "samba-ad-dc"):
            subprocess.run(["systemctl", "stop", svc], capture_output=True, timeout=15, check=False)
            if svc != "samba-ad-dc":
                subprocess.run(["systemctl", "disable", svc], capture_output=True, timeout=15, check=False)
                subprocess.run(["systemctl", "mask", svc], capture_output=True, timeout=15, check=False)

        smb_conf = Path("/etc/samba/smb.conf")
        if smb_conf.exists():
            backup = Path("/etc/samba/smb.conf.pre-ad.bak")
            shutil.copy2(smb_conf, backup)
            smb_conf.unlink()
            _append_promote_log(job_id, f"Backup de smb.conf salvo em {backup}.")

        if dns_backend == "SAMBA_INTERNAL":
            _append_promote_log(job_id, "Liberando porta 53 (desabilitando DNSStubListener do systemd-resolved)...", 25, "dns-stub")
            resolved_dir = Path("/etc/systemd/resolved.conf.d")
            resolved_dir.mkdir(parents=True, exist_ok=True)
            (resolved_dir / "99-opnserver-ad.conf").write_text(
                "[Resolve]\nDNSStubListener=no\n",
                encoding="utf-8",
            )
            subprocess.run(["systemctl", "restart", "systemd-resolved"], capture_output=True, timeout=20, check=False)

        schema_ldif = Path("/usr/share/samba/setup/ad-schema/AD_DS_Attributes_Windows_Server_v1903.ldf")
        if (not _is_package_installed("samba-ad-provision")) or (not schema_ldif.exists()):
            _append_promote_log(
                job_id,
                "Instalando pacote obrigatório de esquema AD (samba-ad-provision)...",
                35,
                "ad-provision-pkg",
            )
            apt_env = os.environ.copy()
            apt_env["PATH"] = "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
            apt_env["DEBIAN_FRONTEND"] = "noninteractive"
            apt_env["NEEDRESTART_MODE"] = "a"
            apt_env["APT_LISTCHANGES_FRONTEND"] = "none"
            subprocess.run(
                ["apt-get", "-o", "DPkg::Lock::Timeout=120", "update", "-qq"],
                env=apt_env,
                capture_output=True,
                text=True,
                timeout=120,
                check=False,
            )
            pkg_res = subprocess.run(
                [
                    "apt-get",
                    "-o",
                    "DPkg::Lock::Timeout=120",
                    "install",
                    "-y",
                    "--no-install-recommends",
                    "samba-ad-provision",
                ],
                env=apt_env,
                capture_output=True,
                text=True,
                timeout=300,
                check=False,
            )
            if pkg_res.returncode != 0 or not schema_ldif.exists():
                raise RuntimeError(
                    (pkg_res.stderr or pkg_res.stdout or "").strip()
                    or "Falha ao instalar o pacote obrigatório samba-ad-provision."
                )

        _append_promote_log(
            job_id,
            f"Provisionando domínio AD DC: realm={realm.upper()}, netbios={netbios}, level={function_level}, dns={dns_backend}...",
            45,
            "provision",
        )
        samba_tool_bin = _resolve_samba_tool() or "samba-tool"
        cmd = [
            samba_tool_bin,
            "domain",
            "provision",
            "--use-rfc2307",
            f"--realm={realm.upper()}",
            f"--domain={netbios}",
            "--server-role=dc",
            f"--function-level={function_level}",
            f"--dns-backend={dns_backend}",
            f"--adminpass={admin_password}",
        ]
        if function_level in ("2012_R2", "2016"):
            cmd.append(f"--option=ad dc functional level = {function_level}")
        if dns_backend == "SAMBA_INTERNAL" and dns_forwarder:
            cmd.append(f"--option=dns forwarder = {dns_forwarder}")

        prov = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            timeout=300,
            check=False,
        )
        for line in (prov.stdout or "").splitlines():
            _append_promote_log(job_id, line)
        for line in (prov.stderr or "").splitlines():
            _append_promote_log(job_id, line)
        if prov.returncode != 0:
            # Limpa artefatos parciais de provisionamento para permitir nova tentativa limpa pela UI
            for partial_file in ("sam.ldb", "secrets.ldb", "share.ldb", "privilege.ldb", "idmap.ldb"):
                p_path = Path("/var/lib/samba/private") / partial_file
                if p_path.exists():
                    try:
                        p_path.unlink()
                    except OSError:
                        pass
            sam_d = Path("/var/lib/samba/private/sam.ldb.d")
            if sam_d.is_dir():
                shutil.rmtree(sam_d, ignore_errors=True)

            combined_lines = [
                ln.strip()
                for ln in ((prov.stderr or "") + "\n" + (prov.stdout or "")).splitlines()
                if ln.strip()
            ]
            error_lines = [
                ln
                for ln in combined_lines
                if "ERROR" in ln or "Exception" in ln or "ProvisioningError" in ln
            ]
            tail_lines = combined_lines[-12:]
            summary_lines = error_lines if error_lines else tail_lines
            err_out = "\n".join(summary_lines)
            raise RuntimeError(err_out or f"samba-tool domain provision falhou (código {prov.returncode}).")

        _append_promote_log(job_id, "Configurando /etc/krb5.conf e /etc/resolv.conf...", 75, "krb5-dns")
        krb5_src = Path("/var/lib/samba/private/krb5.conf")
        if krb5_src.exists():
            shutil.copy2(krb5_src, Path("/etc/krb5.conf"))
            os.chmod("/etc/krb5.conf", 0o644)

        resolv_path = Path("/etc/resolv.conf")
        if resolv_path.is_symlink() or resolv_path.exists():
            try:
                resolv_path.unlink()
            except OSError:
                pass
        resolv_lines = [f"search {realm.lower()}", "nameserver 127.0.0.1"]
        for fwd_ip in dns_forwarder.split():
            resolv_lines.append(f"nameserver {fwd_ip}")
        resolv_path.write_text("\n".join(resolv_lines) + "\n", encoding="utf-8")

        _append_promote_log(job_id, "Habilitando e iniciando serviço samba-ad-dc...", 88, "start-service")
        subprocess.run(["systemctl", "unmask", "samba-ad-dc"], capture_output=True, timeout=15, check=False)
        subprocess.run(["systemctl", "enable", "samba-ad-dc"], capture_output=True, timeout=15, check=False)
        start_res = subprocess.run(
            ["systemctl", "start", "samba-ad-dc"],
            capture_output=True,
            text=True,
            timeout=60,
            check=False,
        )
        if start_res.returncode != 0:
            raise RuntimeError(start_res.stderr.strip() or "Falha ao iniciar samba-ad-dc.service.")

        _append_promote_log(job_id, "Validando Samba 4 AD DC em execução...", 95, "verify")
        info_res = subprocess.run(
            [samba_tool_bin, "domain", "info", "127.0.0.1"],
            capture_output=True,
            text=True,
            timeout=15,
            check=False,
        )
        for line in (info_res.stdout or "").splitlines():
            _append_promote_log(job_id, line)

        with _AD_PROMOTE_LOCK:
            job = _AD_PROMOTE_JOBS.get(job_id)
            if job:
                job["status"] = "completed"
                job["percent"] = 100
                job["currentStep"] = "completed"
    except Exception as exc:
        _append_promote_log(job_id, f"[ERRO] {exc}", None, "error")
        with _AD_PROMOTE_LOCK:
            job = _AD_PROMOTE_JOBS.get(job_id)
            if job:
                job["status"] = "error"
                job["error"] = str(exc)


def _start_promote_ad(req: dict[str, object]) -> dict[str, object]:
    """Valida parâmetros e inicia a promoção do servidor para Samba 4 AD DC."""
    realm = str(req.get("realm", "")).strip().lower()
    netbios = str(req.get("netbios", "")).strip().upper()
    admin_password = str(req.get("adminPassword", ""))
    dns_backend = str(req.get("dnsBackend", "SAMBA_INTERNAL")).strip().upper()
    raw_forwarder = str(req.get("dnsForwarder", "1.1.1.1")).strip()
    function_level = str(req.get("functionLevel", "2016")).strip()

    if not _FQDN_RE.match(realm):
        return {"ok": False, "error": "Nome de domínio raiz (FQDN) inválido."}
    if not _NETBIOS_RE.match(netbios):
        return {"ok": False, "error": "Nome NetBIOS inválido (1-15 caracteres A-Z, 0-9, -)."}
    if len(admin_password) < 8:
        return {"ok": False, "error": "A senha de administrador/DSRM deve ter ao menos 8 caracteres."}
    if dns_backend not in ("SAMBA_INTERNAL", "NONE"):
        return {"ok": False, "error": "Backend DNS inválido."}
    if function_level not in ("2008_R2", "2012_R2", "2016"):
        return {"ok": False, "error": "Nível funcional inválido (use 2008_R2, 2012_R2 ou 2016)."}

    forwarder_list: list[str] = []
    if raw_forwarder:
        for token in re.split(r"[\s,;]+", raw_forwarder):
            ip_tok = token.strip()
            if not ip_tok:
                continue
            try:
                ipaddress.IPv4Address(ip_tok)
            except ValueError:
                return {"ok": False, "error": f"IP do encaminhador DNS inválido: {ip_tok}"}
            if ip_tok not in forwarder_list:
                forwarder_list.append(ip_tok)
        if len(forwarder_list) > 2:
            return {"ok": False, "error": "Informe no máximo 2 IPs de encaminhador DNS."}
    dns_forwarder = " ".join(forwarder_list)

    if Path("/var/lib/samba/private/sam.ldb").exists():
        return {"ok": False, "error": "Este servidor já foi promovido a Controlador de Domínio."}

    with _AD_PROMOTE_LOCK:
        for existing_id, existing_job in _AD_PROMOTE_JOBS.items():
            if existing_job.get("status") == "running":
                return {"ok": True, "jobId": existing_id, "alreadyRunning": True}

        job_id = secrets.token_hex(12)
        _AD_PROMOTE_JOBS[job_id] = {
            "jobId": job_id,
            "realm": realm.upper(),
            "netbios": netbios,
            "status": "running",
            "percent": 5,
            "currentStep": "starting",
            "logs": [f"Iniciando promoção para Controlador de Domínio ({realm.upper()})..."],
            "error": None,
        }

    worker = threading.Thread(
        target=_run_promote_ad_job,
        args=(job_id, realm, netbios, admin_password, dns_backend, dns_forwarder, function_level),
        daemon=True,
    )
    worker.start()
    return {"ok": True, "jobId": job_id}


def _get_promote_ad_status(job_id: str) -> dict[str, object]:
    """Retorna o progresso atual da promoção AD DC."""
    with _AD_PROMOTE_LOCK:
        job = _AD_PROMOTE_JOBS.get(job_id)
        if not job:
            return {"ok": False, "error": "Job de promoção não encontrado."}
        return {
            "ok": True,
            "jobId": job["jobId"],
            "realm": job["realm"],
            "netbios": job["netbios"],
            "status": job["status"],
            "percent": job["percent"],
            "currentStep": job["currentStep"],
            "logs": list(job["logs"]) if isinstance(job["logs"], list) else [],
            "error": job.get("error"),
        }


def _handle_request(raw_data: bytes) -> tuple[dict, int | None]:
    try:
        req = json.loads(raw_data.decode("utf-8"))
    except Exception:
        return {"ok": False, "error": "Payload inválido."}, None

    if not isinstance(req, dict):
        return {"ok": False, "error": "Payload inválido."}, None

    action = str(req.get("action", "")).strip()
    username = str(req.get("username", "")).strip()

    if action == "verify":
        password = str(req.get("password", ""))
        ok = _verify_pam_password(username, password)
        return {"ok": ok}, None

    if action == "passwd":
        current_password = str(req.get("currentPassword", ""))
        new_password = str(req.get("newPassword", ""))
        ok, msg = _change_local_password(username, current_password, new_password)
        return {"ok": ok, "detail": msg}, None

    if action == "open_pty":
        cols = req.get("cols", 100)
        rows = req.get("rows", 28)
        return _open_pty_session(username, cols, rows)

    if action == "set_hostname":
        new_hostname = str(req.get("hostname", ""))
        ok, msg = _set_system_hostname(new_hostname)
        return {"ok": ok, "detail": msg}, None

    if action == "set_network_ipv4":
        res = _set_network_ipv4(req)
        if len(res) == 3:
            ok, msg, token = res
            return {
                "ok": ok,
                "detail": msg,
                "rollbackTimeoutSeconds": ROLLBACK_TIMEOUT_SECONDS if ok else 0,
                "confirmToken": token or "",
            }, None
        ok, msg = res
        return {"ok": ok, "detail": msg, "rollbackTimeoutSeconds": 0, "confirmToken": ""}, None

    if action == "confirm_network_ipv4":
        token = str(req.get("confirmToken", "")).strip()
        ok, msg = _confirm_network_ipv4(token)
        return {"ok": ok, "detail": msg}, None

    if action == "rollback_network_ipv4":
        token = str(req.get("confirmToken", "")).strip()
        ok, msg = _rollback_network_ipv4(token)
        return {"ok": ok, "detail": msg}, None

    if action == "network_rollback_status":
        return _get_network_rollback_status(), None

    if action == "prepare_network_ipv4":
        return _prepare_network_ipv4(req), None

    if action == "apply_prepared_network_ipv4":
        token = str(req.get("prepareToken", "")).strip()
        return _apply_prepared_network_ipv4(token), None

    if action == "cancel_prepared_network_ipv4":
        token = str(req.get("prepareToken", "")).strip()
        return _cancel_prepared_network_ipv4(token), None

    if action == "get_roles_status":
        return _get_roles_status(), None

    if action == "start_install_roles":
        return _start_install_roles(req.get("roles")), None

    if action == "get_install_roles_status":
        job_id = str(req.get("jobId", "")).strip()
        return _get_install_roles_status(job_id), None

    if action == "check_ad_prereqs":
        return _check_ad_prereqs(), None

    if action == "start_promote_ad":
        return _start_promote_ad(req), None

    if action == "get_promote_ad_status":
        job_id = str(req.get("jobId", "")).strip()
        return _get_promote_ad_status(job_id), None

    if action == "get_ad_overview":
        return _get_ad_overview(), None

    if action == "get_ad_objects":
        dn = str(req.get("dn", "")).strip()
        return _get_ad_objects(dn), None

    if action == "create_ad_ou":
        return _create_ad_ou(
            str(req.get("name", "")),
            str(req.get("parentDn", "")),
            str(req.get("description", "")),
        ), None

    if action == "delete_ad_ou":
        return _delete_ad_ou(
            str(req.get("dn", "")),
            bool(req.get("forceSubtree", True)),
        ), None

    if action == "move_ad_computer":
        return _move_ad_computer(
            str(req.get("dn", "")),
            str(req.get("targetOuDn", "")),
        ), None

    if action == "delete_ad_computer":
        return _delete_ad_computer(
            str(req.get("dn", "")),
        ), None

    if action == "delete_ad_user":
        return _delete_ad_user(
            str(req.get("dn", "")),
        ), None

    if action == "get_ad_user_details":
        return _get_ad_user_details(
            str(req.get("dn", "")),
        ), None

    if action == "update_ad_user":
        return _update_ad_user(req), None

    if action == "get_ad_ou_details":
        return _get_ad_ou_details(
            str(req.get("dn", "")),
        ), None

    if action == "update_ad_ou":
        return _update_ad_ou(
            raw_dn=str(req.get("dn", "")),
            raw_name=str(req.get("name", "")),
            raw_description=str(req.get("description", "")),
        ), None

    if action == "reset_ad_user_password":
        return _reset_ad_user_password(
            raw_dn=str(req.get("dn", "")),
            new_password=str(req.get("newPassword", "")),
            must_change_password=bool(req.get("mustChangePassword", False)),
            unlock_account=bool(req.get("unlockAccount", False)),
        ), None

    if action == "set_ad_user_status":
        return _set_ad_user_status(
            raw_dn=str(req.get("dn", "")),
            enabled=bool(req.get("enabled", True)),
        ), None

    if action == "reconcile_ad_logon_hours":
        return _reconcile_ad_logon_hours(
            req.get("auto_disabled_sams") if isinstance(req.get("auto_disabled_sams"), list) else []
        ), None

    if action == "move_ad_user":
        return _move_ad_user(
            str(req.get("dn", "")),
            str(req.get("targetOuDn", "")),
        ), None

    if action == "list_ad_groups":
        return _list_ad_groups(), None

    if action == "create_ad_group":
        return _create_ad_group(
            raw_parent_dn=str(req.get("parentDn", "")),
            name=str(req.get("name", "")),
            sam_account_name=str(req.get("samAccountName", "")),
            group_scope=str(req.get("groupScope", "Global")),
            group_type=str(req.get("groupType", "Security")),
            description=str(req.get("description", "")),
        ), None

    if action == "list_ad_principals":
        return _list_ad_principals(), None

    if action == "get_ad_group_details":
        return _get_ad_group_details(str(req.get("dn", ""))), None

    if action == "update_ad_group":
        return _update_ad_group(req), None

    if action == "delete_ad_group":
        return _delete_ad_group(str(req.get("dn", ""))), None

    if action == "set_ad_computer_status":
        return _set_ad_computer_status(
            raw_dn=str(req.get("dn", "")),
            enabled=bool(req.get("enabled", True)),
            restore_trust=req.get("restore_trust") if isinstance(req.get("restore_trust"), dict) else None,
            restore_spns=req.get("restore_spns") if isinstance(req.get("restore_spns"), list) else None,
        ), None

    if action == "reset_ad_computer_account":
        return _reset_ad_computer_account(str(req.get("dn", ""))), None

    if action == "get_ad_computer_details":
        return _get_ad_computer_details(str(req.get("dn", ""))), None

    if action == "update_ad_computer":
        return _update_ad_computer(req), None

    if action == "create_ad_user":
        return _create_ad_user(
            raw_parent_dn=str(req.get("parentDn", "")),
            first_name=str(req.get("firstName", "")),
            initials=str(req.get("initials", "")),
            last_name=str(req.get("lastName", "")),
            full_name=str(req.get("fullName", "")),
            user_logon_name=str(req.get("userLogonName", "")),
            sam_account_name=str(req.get("samAccountName", "")),
            password=str(req.get("password", "")),
            must_change_password=bool(req.get("mustChangePassword", True)),
            cannot_change_password=bool(req.get("cannotChangePassword", False)),
            password_never_expires=bool(req.get("passwordNeverExpires", False)),
            account_disabled=bool(req.get("accountDisabled", False)),
            template_dn=str(req.get("templateDn", "")),
            office=str(req.get("office", "")),
            description=str(req.get("description", "")),
            profile_path=str(req.get("profilePath", "")),
            script_path=str(req.get("scriptPath", "")),
            home_directory=str(req.get("homeDirectory", "")),
            home_drive=str(req.get("homeDrive", "")),
            logon_hours=req.get("logonHours") if isinstance(req.get("logonHours"), list) else None,
            account_expires_never=bool(req.get("accountExpiresNever", True)),
            account_expires_date=str(req.get("accountExpiresDate", "")),
            member_of_dns=req.get("memberOfDns") if isinstance(req.get("memberOfDns"), list) else None,
        ), None

    if action == "get_dns_overview":
        return _get_dns_overview(), None

    if action == "list_dns_records":
        return _list_dns_records(str(req.get("zone", ""))), None

    if action == "create_dns_zone":
        return _create_dns_zone(
            raw_name=str(req.get("name", "")),
            raw_kind=str(req.get("kind", "forward")),
        ), None

    if action == "delete_dns_zone":
        return _delete_dns_zone(str(req.get("name", ""))), None

    if action == "create_dns_record":
        return _create_dns_record(
            raw_zone=str(req.get("zone", "")),
            raw_name=str(req.get("name", "")),
            raw_type=str(req.get("type", "")),
            raw_data=str(req.get("data", "")),
            priority=req.get("priority"),
            create_ptr=bool(req.get("createPtr", False)),
        ), None

    if action == "update_dns_record":
        return _update_dns_record(
            raw_zone=str(req.get("zone", "")),
            raw_name=str(req.get("name", "")),
            raw_type=str(req.get("type", "")),
            raw_old_data=str(req.get("oldData", "")),
            raw_new_data=str(req.get("newData", "")),
            old_priority=req.get("oldPriority"),
            new_priority=req.get("newPriority"),
        ), None

    if action == "delete_dns_record":
        return _delete_dns_record(
            raw_zone=str(req.get("zone", "")),
            raw_name=str(req.get("name", "")),
            raw_type=str(req.get("type", "")),
            raw_data=str(req.get("data", "")),
            priority=req.get("priority"),
        ), None

    if action == "get_dns_forwarders":
        return _get_dns_forwarders(), None

    if action == "update_dns_forwarders":
        forwarders = req.get("forwarders")
        return _update_dns_forwarders(forwarders if isinstance(forwarders, list) else []), None

    if action == "dns_lookup_test":
        return _dns_lookup_test(
            raw_query=str(req.get("query", "")),
            raw_type=str(req.get("recordType", "A")),
        ), None

    if action == "list_smb_shares":
        return _list_smb_shares(), None

    if action == "list_smb_folders":
        return _list_smb_folders(str(req.get("path", "/srv/shares"))), None

    if action == "create_smb_share":
        return _create_smb_share(req), None

    if action == "update_smb_share":
        return _update_smb_share(req), None

    if action == "delete_smb_share":
        return _delete_smb_share(str(req.get("name", ""))), None

    if action == "get_smb_share_permissions":
        return _get_smb_share_permissions(str(req.get("name", ""))), None

    if action == "set_smb_share_permissions":
        return _set_smb_share_permissions(req), None

    if action == "get_smb_sessions":
        return _get_smb_sessions(), None

    if action == "close_smb_session":
        return _close_smb_session(
            client_ip=str(req.get("clientIp", "")),
            share_name=str(req.get("shareName", "")),
        ), None

    if action == "get_path_acls":
        return _get_path_acls(str(req.get("path", ""))), None

    if action == "set_path_acls":
        return _set_path_acls(req), None

    return {"ok": False, "error": "Ação não suportada."}, None


def _parse_ldif_entries(raw: str) -> list[dict[str, list[str]]]:
    """Converte saída LDIF do ldbsearch em lista de dicionários com chaves em minúsculo."""
    unfolded: list[str] = []
    for line in raw.splitlines():
        if line.startswith(" ") and unfolded:
            unfolded[-1] += line[1:]
        else:
            unfolded.append(line)

    entries: list[dict[str, list[str]]] = []
    current: dict[str, list[str]] = {}
    for line in unfolded:
        if not line.strip():
            if current and "dn" in current:
                entries.append(current)
            current = {}
            continue
        if line.startswith("#") or line.startswith("ref:"):
            continue
        if ":: " in line:
            key, b64_val = line.split(":: ", 1)
            try:
                val = base64.b64decode(b64_val.strip()).decode("utf-8", errors="replace")
            except Exception:
                val = b64_val.strip()
            current.setdefault(key.strip().lower(), []).append(val)
        elif ": " in line:
            key, val = line.split(": ", 1)
            current.setdefault(key.strip().lower(), []).append(val)
    if current and "dn" in current:
        entries.append(current)
    return entries


def _run_ldbsearch(args: list[str]) -> list[dict[str, list[str]]]:
    """Executa ldbsearch contra /var/lib/samba/private/sam.ldb."""
    sam_ldb = Path("/var/lib/samba/private/sam.ldb")
    if not sam_ldb.exists():
        raise RuntimeError("Samba 4 AD DC ainda não foi promovido neste servidor.")
    ldb_bin = shutil.which("ldbsearch") or "/usr/bin/ldbsearch"
    if not Path(ldb_bin).is_file():
        raise RuntimeError("Utilitário 'ldbsearch' (ldb-tools) não encontrado no servidor.")
    res = subprocess.run(
        [ldb_bin, "-H", str(sam_ldb), *args],
        capture_output=True,
        text=True,
        timeout=15,
        check=False,
    )
    if res.returncode != 0:
        raise RuntimeError(res.stderr.strip() or f"ldbsearch falhou com código {res.returncode}.")
    return _parse_ldif_entries(res.stdout)


def _ldif_attr(attr: str, value: str) -> str:
    """Formata um par atributo/valor em LDIF (usa base64 quando há caracteres não-ASCII ou especiais)."""
    is_safe_ascii = (
        bool(value)
        and all(32 <= ord(ch) <= 126 for ch in value)
        and value[0] not in (" ", ":", "<")
        and not value.endswith(" ")
    )
    if is_safe_ascii:
        return f"{attr}: {value}"
    encoded = base64.b64encode(value.encode("utf-8")).decode("ascii")
    return f"{attr}:: {encoded}"


def _run_ldbmodify(ldif_text: str) -> None:
    """Executa ldbmodify contra /var/lib/samba/private/sam.ldb usando entrada LDIF via stdin."""
    sam_ldb = Path("/var/lib/samba/private/sam.ldb")
    if not sam_ldb.exists():
        raise RuntimeError("Samba 4 AD DC ainda não foi promovido neste servidor.")
    ldb_bin = shutil.which("ldbmodify") or "/usr/bin/ldbmodify"
    if not Path(ldb_bin).is_file():
        raise RuntimeError("Utilitário 'ldbmodify' (ldb-tools) não encontrado no servidor.")
    res = subprocess.run(
        [ldb_bin, "-H", str(sam_ldb)],
        input=ldif_text,
        capture_output=True,
        text=True,
        timeout=15,
        check=False,
    )
    if res.returncode != 0:
        err_msg = (res.stderr or res.stdout or "").strip()
        raise RuntimeError(err_msg or f"ldbmodify falhou com código {res.returncode}.")


def _get_ad_domain_info() -> tuple[str, str, str]:
    """Retorna (domainName, netbiosName, baseDn) reais do Samba 4 AD DC provisionado."""
    base_dn = ""
    domain_entries = _run_ldbsearch(["(objectClass=domainDNS)", "dn", "name"])
    if domain_entries:
        base_dn = (domain_entries[0].get("dn") or [""])[0].strip()

    if not base_dn:
        base_entries = _run_ldbsearch(["-s", "base", "(objectClass=*)", "defaultNamingContext"])
        if base_entries:
            vals = base_entries[0].get("defaultnamingcontext", [])
            if vals:
                base_dn = vals[0].strip()

    domain_name = ""
    netbios_name = ""
    smb_conf = Path("/etc/samba/smb.conf")
    if smb_conf.exists():
        for line in smb_conf.read_text(encoding="utf-8", errors="replace").splitlines():
            stripped = line.strip()
            if "=" not in stripped or stripped.startswith(("#", ";", "[")):
                continue
            k, v = [x.strip() for x in stripped.split("=", 1)]
            if k.lower() == "realm" and v:
                domain_name = v.lower()
            elif k.lower() == "workgroup" and v:
                netbios_name = v.upper()

    if not base_dn and domain_name:
        base_dn = ",".join(f"DC={part}" for part in domain_name.split(".") if part)

    if not base_dn:
        raise RuntimeError("Não foi possível identificar o domínio base (domainDNS) em sam.ldb.")

    dc_parts = [
        part.split("=", 1)[1].strip()
        for part in base_dn.split(",")
        if part.strip().upper().startswith("DC=") and "=" in part
    ]
    if not domain_name:
        domain_name = ".".join(dc_parts).lower() if dc_parts else base_dn
    if not netbios_name:
        netbios_name = dc_parts[0].upper() if dc_parts else "OPNSERVER"

    return domain_name, netbios_name, base_dn


def _get_ad_overview() -> dict[str, object]:
    """Consulta a árvore real de contêineres e OUs do Samba 4 AD DC."""
    try:
        domain_name, netbios_name, base_dn = _get_ad_domain_info()
        entries = _run_ldbsearch(
            [
                "-b",
                base_dn,
                "-s",
                "one",
                "(|(objectClass=container)(objectClass=organizationalUnit)(objectClass=builtinDomain))",
                "dn",
                "cn",
                "ou",
                "name",
                "objectClass",
            ]
        )
        priority_order = {
            "builtin": 0,
            "computers": 1,
            "domain controllers": 2,
            "foreignsecurityprincipals": 3,
            "managed service accounts": 4,
            "users": 5,
        }
        containers: list[dict[str, object]] = []
        ou_nodes_by_dn: dict[str, dict[str, object]] = {}
        for entry in entries:
            dn = (entry.get("dn") or [""])[0].strip()
            if not dn or dn.lower() == base_dn.lower():
                continue
            name = (
                (entry.get("name") or [""])[0]
                or (entry.get("ou") or [""])[0]
                or (entry.get("cn") or [""])[0]
                or dn.split(",", 1)[0]
            ).strip()
            classes = {c.lower() for c in entry.get("objectclass", [])}
            if "builtindomain" in classes or name.lower() == "builtin":
                kind = "builtin"
            elif dn.upper().startswith("OU=DOMAIN CONTROLLERS,"):
                kind = "dc"
            elif "organizationalunit" in classes:
                kind = "ou"
            else:
                kind = "container"
            node: dict[str, object] = {"dn": dn, "name": name, "kind": kind, "children": []}
            containers.append(node)
            if kind in ("ou", "dc"):
                ou_nodes_by_dn[dn.lower()] = node

        # Popula recursivamente OUs filhas (OU=... dentro de outra OU=...)
        all_ous = _run_ldbsearch(
            ["-b", base_dn, "-s", "sub", "(objectClass=organizationalUnit)", "dn", "ou", "name"]
        )
        for entry in all_ous:
            dn = (entry.get("dn") or [""])[0].strip()
            if not dn or dn.lower() == base_dn.lower() or dn.lower() in ou_nodes_by_dn:
                continue
            name = (
                (entry.get("name") or [""])[0]
                or (entry.get("ou") or [""])[0]
                or dn.split(",", 1)[0]
            ).strip()
            ou_nodes_by_dn[dn.lower()] = {"dn": dn, "name": name, "kind": "ou", "children": []}

        for dn_lower, node in ou_nodes_by_dn.items():
            if "," not in dn_lower:
                continue
            parent_dn_lower = dn_lower.split(",", 1)[1].strip()
            if parent_dn_lower != base_dn.lower() and parent_dn_lower in ou_nodes_by_dn:
                parent_children = ou_nodes_by_dn[parent_dn_lower].get("children")
                if isinstance(parent_children, list):
                    parent_children.append(node)

        def _sort_children(node_list: list[dict[str, object]]) -> None:
            for n in node_list:
                ch = n.get("children")
                if isinstance(ch, list) and ch:
                    ch.sort(key=lambda item: str(item.get("name", "")).lower())
                    _sort_children(ch)

        _sort_children(containers)
        containers.sort(key=lambda c: (priority_order.get(str(c["name"]).lower(), 50), str(c["name"]).lower()))
        return {
            "ok": True,
            "domainName": domain_name,
            "netbiosName": netbios_name,
            "baseDn": base_dn,
            "containers": containers,
            "savestates": [],
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _get_ad_objects(raw_dn: str) -> dict[str, object]:
    """Lista objetos reais (usuários, grupos, computadores, OUs) de um contêiner AD."""
    try:
        _, _, base_dn = _get_ad_domain_info()
        clean_dn = raw_dn.strip()
        if not clean_dn or clean_dn == "domain-root":
            target_dn = base_dn
        elif "DC=" not in clean_dn.upper():
            target_dn = f"{clean_dn},{base_dn}"
        else:
            target_dn = clean_dn

        if not target_dn.lower().endswith(base_dn.lower()):
            return {"ok": False, "error": "Distinguished Name fora do domínio configurado."}

        entries = _run_ldbsearch(
            [
                "-b",
                target_dn,
                "-s",
                "one",
                "(objectClass=*)",
                "dn",
                "cn",
                "ou",
                "name",
                "sAMAccountName",
                "objectClass",
                "description",
                "userAccountControl",
                "dNSHostName",
            ]
        )

        type_rank = {
            "Unidade Organizacional": 0,
            "Contêiner": 1,
            "Usuário": 2,
            "Grupo de Segurança": 3,
            "Computador": 4,
        }
        objects: list[dict[str, object]] = []
        for entry in entries:
            dn = (entry.get("dn") or [""])[0].strip()
            if not dn or dn.lower() == target_dn.lower():
                continue
            classes = {c.lower() for c in entry.get("objectclass", [])}
            if "computer" in classes:
                obj_type = "Computador"
            elif "person" in classes or "user" in classes:
                obj_type = "Usuário"
            elif "group" in classes:
                obj_type = "Grupo de Segurança"
            elif "organizationalunit" in classes:
                obj_type = "Unidade Organizacional"
            else:
                obj_type = "Contêiner"

            name = (
                (entry.get("cn") or [""])[0]
                or (entry.get("ou") or [""])[0]
                or (entry.get("name") or [""])[0]
                or (entry.get("samaccountname") or [""])[0]
                or dn.split(",", 1)[0]
            ).strip()

            description = (entry.get("description") or [""])[0].strip()
            if not description and obj_type == "Computador":
                description = (entry.get("dnshostname") or [""])[0].strip()

            sam_val = (entry.get("samaccountname") or [""])[0].strip()
            item: dict[str, object] = {
                "dn": dn,
                "name": name,
                "type": obj_type,
                "description": description,
            }
            if sam_val:
                item["samAccountName"] = sam_val
            uac_vals = entry.get("useraccountcontrol") or []
            if uac_vals:
                try:
                    uac = int(uac_vals[0])
                    item["enabled"] = (uac & 2) == 0
                except ValueError:
                    pass
            objects.append(item)

        objects.sort(key=lambda o: (type_rank.get(str(o["type"]), 9), str(o["name"]).lower()))
        return {"ok": True, "objects": objects}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


_OU_INVALID_CHARS_RE = re.compile(r'[,=\\/"<>#;+\x00-\x1f]')


def _create_ad_ou(raw_name: str, raw_parent_dn: str, raw_description: str = "") -> dict[str, object]:
    """Cria uma Unidade Organizacional real no Samba 4 AD DC (apenas na raiz ou dentro de outra OU)."""
    try:
        _, _, base_dn = _get_ad_domain_info()
        ou_name = raw_name.strip()
        if not ou_name or len(ou_name) > 64:
            return {"ok": False, "error": "Nome da Unidade Organizacional inválido (1 a 64 caracteres)."}
        if _OU_INVALID_CHARS_RE.search(ou_name):
            return {
                "ok": False,
                "error": "O nome da OU não pode conter os caracteres , = \\ / \" < > # ; +",
            }

        clean_parent = raw_parent_dn.strip()
        if not clean_parent or clean_parent == "domain-root":
            target_parent = base_dn
        else:
            if not clean_parent.upper().startswith("OU="):
                return {
                    "ok": False,
                    "error": "Unidades Organizacionais só podem ser criadas na raiz da floresta ou dentro de outra OU (nunca em contêineres padrão como Users/Computers/Builtin).",
                }
            if not clean_parent.lower().endswith(f",{base_dn.lower()}"):
                return {"ok": False, "error": "OU pai fora do domínio provisionado."}
            target_parent = clean_parent

        samba_tool_bin = _resolve_samba_tool()
        if not samba_tool_bin:
            return {"ok": False, "error": "Binário 'samba-tool' não encontrado no servidor."}

        new_ou_dn = f"OU={ou_name},{target_parent}"
        cmd = [samba_tool_bin, "ou", "create", new_ou_dn]
        desc = raw_description.strip()
        if desc:
            cmd.append(f"--description={desc[:255]}")

        res = subprocess.run(cmd, capture_output=True, text=True, timeout=20, check=False)
        if res.returncode != 0:
            err_msg = (res.stderr or res.stdout or "").strip()
            return {"ok": False, "error": err_msg or f"samba-tool ou create falhou (código {res.returncode})."}

        return {"ok": True, "dn": new_ou_dn, "name": ou_name}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _delete_ad_ou(raw_dn: str, force_subtree: bool = True) -> dict[str, object]:
    """Exclui uma OU real no Samba 4 AD DC (inclusive com sub-OUs e objetos internos)."""
    try:
        _, _, base_dn = _get_ad_domain_info()
        clean_dn = raw_dn.strip()
        if not clean_dn.upper().startswith("OU=") or not clean_dn.lower().endswith(f",{base_dn.lower()}"):
            return {
                "ok": False,
                "error": "Apenas Unidades Organizacionais (OU=...) dentro do domínio provisionado podem ser excluídas.",
            }

        if clean_dn.lower() == f"ou=domain controllers,{base_dn.lower()}":
            return {
                "ok": False,
                "error": "A OU crítica 'Domain Controllers' não pode ser excluída.",
            }

        existing = _run_ldbsearch(["-b", clean_dn, "-s", "base", "(objectClass=organizationalUnit)", "dn"])
        if not existing:
            return {"ok": False, "error": "Unidade Organizacional não encontrada no Samba 4 AD DC."}

        samba_tool_bin = _resolve_samba_tool()
        if samba_tool_bin:
            cmd = [samba_tool_bin, "ou", "delete", clean_dn]
            if force_subtree:
                cmd.append("--force-subtree-delete")
            res = subprocess.run(cmd, capture_output=True, text=True, timeout=30, check=False)
            if res.returncode == 0:
                return {"ok": True, "deletedDn": clean_dn}
            # Se --force-subtree-delete não for suportado ou falhar por filhos, faz fallback bottom-up com ldbdel
            err_text = (res.stderr or res.stdout or "").strip()
            if not force_subtree:
                return {"ok": False, "error": err_text or f"samba-tool ou delete falhou (código {res.returncode})."}

        ldbdel_bin = shutil.which("ldbdel") or "/usr/bin/ldbdel"
        if not Path(ldbdel_bin).is_file():
            return {"ok": False, "error": "Utilitário 'ldbdel' não encontrado para remoção recursiva da OU."}

        descendants = _run_ldbsearch(["-b", clean_dn, "-s", "sub", "(objectClass=*)", "dn"])
        dns_to_delete = [
            (entry.get("dn") or [""])[0].strip()
            for entry in descendants
            if (entry.get("dn") or [""])[0].strip()
        ]
        # Ordena do mais profundo para a raiz da OU para remover filhos antes dos pais
        dns_to_delete.sort(key=lambda d: len(d.split(",")), reverse=True)
        for target_dn in dns_to_delete:
            del_res = subprocess.run(
                [ldbdel_bin, "-H", "/var/lib/samba/private/sam.ldb", target_dn],
                capture_output=True,
                text=True,
                timeout=15,
                check=False,
            )
            if del_res.returncode != 0:
                err_out = (del_res.stderr or del_res.stdout or "").strip()
                return {
                    "ok": False,
                    "error": err_out or f"Falha ao remover objeto '{target_dn}' durante exclusão da OU.",
                }

        return {"ok": True, "deletedDn": clean_dn}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _move_ad_computer(raw_dn: str, raw_target_ou_dn: str) -> dict[str, object]:
    """Move um computador real no Samba 4 AD DC para uma Unidade Organizacional (OU)."""
    try:
        _, _, base_dn = _get_ad_domain_info()
        clean_dn = raw_dn.strip()
        target_ou = raw_target_ou_dn.strip()

        if not clean_dn or not clean_dn.lower().endswith(f",{base_dn.lower()}"):
            return {"ok": False, "error": "Distinguished Name do computador fora do domínio."}
        is_valid_ou = target_ou.upper().startswith("OU=")
        is_default_computers = target_ou.lower() == f"cn=computers,{base_dn.lower()}"
        if (not is_valid_ou and not is_default_computers) or not target_ou.lower().endswith(f",{base_dn.lower()}"):
            return {
                "ok": False,
                "error": "O destino deve ser uma Unidade Organizacional (OU=...) ou a pasta padrão Computers.",
            }
        if target_ou.lower() == f"ou=domain controllers,{base_dn.lower()}":
            return {
                "ok": False,
                "error": "Não é permitido mover estações diretamente para a OU crítica 'Domain Controllers'.",
            }

        comp_entries = _run_ldbsearch(
            ["-b", clean_dn, "-s", "base", "(objectClass=computer)", "dn", "cn", "sAMAccountName"]
        )
        if not comp_entries:
            return {"ok": False, "error": "Computador não encontrado no Samba 4 AD DC."}

        ou_entries = _run_ldbsearch(
            ["-b", target_ou, "-s", "base", "(|(objectClass=organizationalUnit)(objectClass=container))", "dn"]
        )
        if not ou_entries:
            return {"ok": False, "error": "Contêiner ou Unidade Organizacional de destino não encontrada."}

        current_parent = clean_dn.split(",", 1)[1].strip() if "," in clean_dn else ""
        if current_parent.lower() == target_ou.lower():
            return {"ok": False, "error": "O computador já está nesta Unidade Organizacional."}

        rdn = clean_dn.split(",", 1)[0].strip()
        new_dn = f"{rdn},{target_ou}"
        comp_cn = (
            (comp_entries[0].get("cn") or [""])[0]
            or (comp_entries[0].get("samaccountname") or [""])[0].rstrip("$")
        ).strip()

        samba_tool_bin = _resolve_samba_tool()
        if samba_tool_bin and comp_cn:
            res = subprocess.run(
                [samba_tool_bin, "computer", "move", comp_cn, target_ou],
                capture_output=True,
                text=True,
                timeout=20,
                check=False,
            )
            if res.returncode == 0:
                return {"ok": True, "oldDn": clean_dn, "newDn": new_dn, "targetOuDn": target_ou}

        ldbrename_bin = shutil.which("ldbrename") or "/usr/bin/ldbrename"
        if not Path(ldbrename_bin).is_file():
            return {"ok": False, "error": "Falha ao mover computador: samba-tool/ldbrename indisponível."}

        ren_res = subprocess.run(
            [ldbrename_bin, "-H", "/var/lib/samba/private/sam.ldb", clean_dn, new_dn],
            capture_output=True,
            text=True,
            timeout=20,
            check=False,
        )
        if ren_res.returncode != 0:
            err_msg = (ren_res.stderr or ren_res.stdout or "").strip()
            return {"ok": False, "error": err_msg or f"ldbrename falhou com código {ren_res.returncode}."}

        return {"ok": True, "oldDn": clean_dn, "newDn": new_dn, "targetOuDn": target_ou}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _delete_ad_computer(raw_dn: str) -> dict[str, object]:
    """Exclui uma conta de computador real no Samba 4 AD DC (bloqueando Domain Controllers)."""
    try:
        _, _, base_dn = _get_ad_domain_info()
        clean_dn = raw_dn.strip()

        if not clean_dn or not clean_dn.lower().endswith(f",{base_dn.lower()}"):
            return {"ok": False, "error": "Distinguished Name do computador fora do domínio."}

        if f",ou=domain controllers,{base_dn.lower()}" in clean_dn.lower():
            return {
                "ok": False,
                "error": "Não é permitido excluir um Controlador de Domínio (Domain Controller).",
            }

        comp_entries = _run_ldbsearch(
            [
                "-b",
                clean_dn,
                "-s",
                "base",
                "(objectClass=computer)",
                "dn",
                "cn",
                "sAMAccountName",
                "userAccountControl",
                "serverReferenceBL",
            ]
        )
        if not comp_entries:
            return {"ok": False, "error": "Computador não encontrado no Samba 4 AD DC."}

        entry = comp_entries[0]
        comp_cn = (entry.get("cn") or [""])[0].strip()
        comp_sam = (entry.get("samaccountname") or [""])[0].strip()
        uac_raw = (entry.get("useraccountcontrol") or ["0"])[0].strip()
        try:
            uac = int(uac_raw)
        except ValueError:
            uac = 0

        # ADS_UF_SERVER_TRUST_ACCOUNT (0x2000) ou serverReferenceBL indicam um Domain Controller
        if (uac & 0x2000) != 0 or bool(entry.get("serverreferencebl")):
            return {
                "ok": False,
                "error": "Não é permitido excluir um Controlador de Domínio (Domain Controller).",
            }

        samba_tool_bin = _resolve_samba_tool()
        target_name = comp_sam or comp_cn
        if samba_tool_bin and target_name:
            res = subprocess.run(
                [samba_tool_bin, "computer", "delete", target_name],
                capture_output=True,
                text=True,
                timeout=20,
                check=False,
            )
            if res.returncode == 0:
                return {"ok": True, "deletedDn": clean_dn, "name": comp_cn or target_name}

        # Fallback com ldbdel (bottom-up para remover eventuais subobjetos como serviceConnectionPoint)
        ldbdel_bin = shutil.which("ldbdel") or "/usr/bin/ldbdel"
        if not Path(ldbdel_bin).is_file():
            return {
                "ok": False,
                "error": "Falha ao excluir computador: samba-tool/ldbdel indisponível.",
            }

        descendants = _run_ldbsearch(["-b", clean_dn, "-s", "sub", "(objectClass=*)", "dn"])
        dns_to_delete = [
            (item.get("dn") or [""])[0].strip()
            for item in descendants
            if (item.get("dn") or [""])[0].strip()
        ]
        dns_to_delete.sort(key=lambda d: len(d.split(",")), reverse=True)
        for target_dn in dns_to_delete:
            del_res = subprocess.run(
                [ldbdel_bin, "-H", "/var/lib/samba/private/sam.ldb", target_dn],
                capture_output=True,
                text=True,
                timeout=15,
                check=False,
            )
            if del_res.returncode != 0:
                err_msg = (del_res.stderr or del_res.stdout or "").strip()
                return {
                    "ok": False,
                    "error": err_msg or f"ldbdel falhou ao remover '{target_dn}' (código {del_res.returncode}).",
                }

        return {"ok": True, "deletedDn": clean_dn, "name": comp_cn or target_name}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _delete_ad_user(raw_dn: str) -> dict[str, object]:
    """Exclui uma conta de usuário real no Samba 4 AD DC (bloqueando contas críticas do sistema)."""
    try:
        _, _, base_dn = _get_ad_domain_info()
        clean_dn = raw_dn.strip()
        lower_dn = clean_dn.lower()

        if not clean_dn or not lower_dn.endswith(f",{base_dn.lower()}"):
            return {"ok": False, "error": "Distinguished Name do usuário fora do domínio."}

        if f",ou=domain controllers,{base_dn.lower()}" in lower_dn or f",cn=builtin,{base_dn.lower()}" in lower_dn:
            return {
                "ok": False,
                "error": "Não é permitido excluir contas internas ou de Controladores de Domínio.",
            }

        user_entries = _run_ldbsearch(
            [
                "-b",
                clean_dn,
                "-s",
                "base",
                "(&(objectClass=user)(!(objectClass=computer)))",
                "dn",
                "cn",
                "sAMAccountName",
                "isCriticalSystemObject",
            ]
        )
        if not user_entries:
            return {"ok": False, "error": "Usuário não encontrado no Samba 4 AD DC."}

        entry = user_entries[0]
        user_cn = (entry.get("cn") or [""])[0].strip()
        user_sam = (entry.get("samaccountname") or [""])[0].strip()
        is_critical = (entry.get("iscriticalsystemobject") or [""])[0].strip().upper() == "TRUE"

        protected_accounts = {"administrator", "guest", "krbtgt"}
        if (
            is_critical
            or user_sam.lower() in protected_accounts
            or user_cn.lower() in protected_accounts
            or user_sam.lower().startswith("dns-")
        ):
            return {
                "ok": False,
                "error": f"A conta '{user_sam or user_cn}' é protegida pelo sistema e não pode ser excluída.",
            }

        samba_tool_bin = _resolve_samba_tool()
        target_name = user_sam or user_cn
        if samba_tool_bin and target_name:
            res = subprocess.run(
                [samba_tool_bin, "user", "delete", target_name],
                capture_output=True,
                text=True,
                timeout=20,
                check=False,
            )
            if res.returncode == 0:
                return {
                    "ok": True,
                    "deletedDn": clean_dn,
                    "name": user_cn or target_name,
                    "samAccountName": user_sam,
                }
            tool_err = (res.stderr or res.stdout or "").strip()
        else:
            tool_err = ""

        # Fallback com ldbdel (bottom-up) caso o samba-tool não esteja disponível ou haja subobjetos
        ldbdel_bin = shutil.which("ldbdel") or "/usr/bin/ldbdel"
        if not Path(ldbdel_bin).is_file():
            return {
                "ok": False,
                "error": tool_err or "Falha ao excluir usuário: samba-tool/ldbdel indisponível.",
            }

        descendants = _run_ldbsearch(["-b", clean_dn, "-s", "sub", "(objectClass=*)", "dn"])
        dns_to_delete = [
            (item.get("dn") or [""])[0].strip()
            for item in descendants
            if (item.get("dn") or [""])[0].strip()
        ]
        dns_to_delete.sort(key=lambda d: len(d.split(",")), reverse=True)
        for target_dn in dns_to_delete:
            del_res = subprocess.run(
                [ldbdel_bin, "-H", "/var/lib/samba/private/sam.ldb", target_dn],
                capture_output=True,
                text=True,
                timeout=15,
                check=False,
            )
            if del_res.returncode != 0:
                err_msg = (del_res.stderr or del_res.stdout or "").strip()
                return {
                    "ok": False,
                    "error": err_msg or tool_err or f"ldbdel falhou ao remover '{target_dn}' (código {del_res.returncode}).",
                }

        return {
            "ok": True,
            "deletedDn": clean_dn,
            "name": user_cn or target_name,
            "samAccountName": user_sam,
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _create_ad_user(
    *,
    raw_parent_dn: str,
    first_name: str,
    initials: str,
    last_name: str,
    full_name: str,
    user_logon_name: str,
    sam_account_name: str,
    password: str,
    must_change_password: bool,
    cannot_change_password: bool,
    password_never_expires: bool,
    account_disabled: bool,
    template_dn: str = "",
    office: str = "",
    description: str = "",
    profile_path: str = "",
    script_path: str = "",
    home_directory: str = "",
    home_drive: str = "",
    logon_hours: list[object] | None = None,
    account_expires_never: bool = True,
    account_expires_date: str = "",
    member_of_dns: list[object] | None = None,
) -> dict[str, object]:
    """Cria um usuário real no Samba 4 AD DC em uma OU ou no contêiner padrão Users."""
    try:
        domain_name, _, base_dn = _get_ad_domain_info()
        clean_template_dn = template_dn.strip()
        if clean_template_dn:
            lower_tpl = clean_template_dn.lower()
            if (
                not lower_tpl.endswith(f",{base_dn.lower()}")
                or lower_tpl.startswith("cn=administrator,")
                or lower_tpl.startswith("cn=guest,")
                or lower_tpl.startswith("cn=krbtgt,")
                or ",cn=builtin," in lower_tpl
                or ",ou=domain controllers," in lower_tpl
            ):
                return {
                    "ok": False,
                    "error": "Não é permitido utilizar esta conta protegida como modelo de cópia.",
                }
            tpl_entries = _run_ldbsearch(
                [
                    "-b",
                    clean_template_dn,
                    "-s",
                    "base",
                    "(&(objectClass=user)(!(objectClass=computer)))",
                    "dn",
                    "sAMAccountName",
                    "isCriticalSystemObject",
                ]
            )
            if not tpl_entries:
                return {"ok": False, "error": "Usuário modelo informado não foi encontrado no Samba 4 AD DC."}
            tpl_entry = tpl_entries[0]
            tpl_sam = (tpl_entry.get("samaccountname") or [""])[0].strip().lower()
            tpl_critical = (tpl_entry.get("iscriticalsystemobject") or [""])[0].strip().upper() == "TRUE"
            if tpl_critical or tpl_sam in {"administrator", "guest", "krbtgt"} or tpl_sam.startswith("dns-"):
                return {
                    "ok": False,
                    "error": "Não é permitido utilizar esta conta crítica do sistema como modelo de cópia.",
                }
        clean_parent = raw_parent_dn.strip()
        if not clean_parent or clean_parent == "domain-root":
            target_parent = f"CN=Users,{base_dn}"
        else:
            is_valid_ou = clean_parent.upper().startswith("OU=")
            is_users_container = clean_parent.lower() == f"cn=users,{base_dn.lower()}"
            if (not is_valid_ou and not is_users_container) or not clean_parent.lower().endswith(f",{base_dn.lower()}"):
                return {
                    "ok": False,
                    "error": "Usuários só podem ser criados em Unidades Organizacionais (OU) ou na pasta padrão Users.",
                }
            target_parent = clean_parent

        if target_parent.lower() == f"ou=domain controllers,{base_dn.lower()}":
            return {
                "ok": False,
                "error": "Não é permitido criar contas de usuário comuns dentro da OU crítica 'Domain Controllers'.",
            }

        parent_entries = _run_ldbsearch(
            ["-b", target_parent, "-s", "base", "(|(objectClass=organizationalUnit)(objectClass=container))", "dn"]
        )
        if not parent_entries:
            return {"ok": False, "error": "Unidade Organizacional ou contêiner Users de destino não encontrado."}

        sam = sam_account_name.strip()
        if not re.match(r"^[a-zA-Z0-9][a-zA-Z0-9._-]{0,19}$", sam):
            return {
                "ok": False,
                "error": "O nome de logon (pré-Windows 2000) deve iniciar com letra ou número e ter até 20 caracteres ('.', '_' ou '-').",
            }

        logon = user_logon_name.strip() or sam
        if not re.match(r"^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$", logon):
            return {"ok": False, "error": "Nome de logon do usuário inválido (use apenas letras, números, '.', '_' ou '-')."}

        if not password or "\x00" in password or "\n" in password or "\r" in password:
            return {"ok": False, "error": "Senha inválida."}

        if must_change_password and cannot_change_password:
            return {
                "ok": False,
                "error": "As opções 'O usuário deve alterar a senha no próximo logon' e 'O usuário não pode alterar a senha' são incompatíveis.",
            }

        existing_user = _run_ldbsearch(
            ["-b", base_dn, "-s", "sub", f"(sAMAccountName={sam})", "dn"]
        )
        if existing_user:
            return {"ok": False, "error": f"Já existe uma conta com o logon '{sam}' no domínio."}

        target_upn = f"{logon}@{domain_name}"
        existing_upn = _run_ldbsearch(
            ["-b", base_dn, "-s", "sub", f"(userPrincipalName={target_upn})", "dn"]
        )
        if existing_upn:
            return {"ok": False, "error": f"Já existe uma conta com o UPN '{target_upn}' no domínio."}

        samba_tool_bin = _resolve_samba_tool()
        if not samba_tool_bin:
            return {"ok": False, "error": "Binário 'samba-tool' não encontrado no servidor."}

        suffix = f",{base_dn}"
        relative_ou = (
            target_parent[: -len(suffix)]
            if target_parent.lower().endswith(suffix.lower())
            else target_parent
        )

        clean_first = first_name.strip()
        clean_initials = initials.strip()[:6]
        clean_last = last_name.strip()
        clean_full = full_name.strip() or " ".join(p for p in (clean_first, clean_last) if p) or sam

        # `samba-tool user create` não aceita `--upn` (e `--initials` varia por versão),
        # portanto esses atributos são aplicados via `ldbmodify` logo após a criação.
        cmd = [
            samba_tool_bin,
            "user",
            "create",
            sam,
            password,
        ]
        if relative_ou and relative_ou.lower() != "cn=users":
            cmd.append(f"--userou={relative_ou}")
        if clean_first:
            cmd.append(f"--given-name={clean_first}")
        elif clean_full and not clean_last:
            cmd.append(f"--given-name={clean_full}")
        if clean_last:
            cmd.append(f"--surname={clean_last}")

        if must_change_password and not cannot_change_password and not password_never_expires:
            cmd.append("--must-change-at-next-login")

        res = subprocess.run(cmd, capture_output=True, text=True, timeout=25, check=False)
        if res.returncode != 0:
            err_msg = (res.stderr or res.stdout or "").strip()
            return {
                "ok": False,
                "error": _format_samba_password_error(
                    err_msg, f"samba-tool user create falhou (código {res.returncode})."
                ),
            }

        created_entries = _run_ldbsearch(
            [
                "-b",
                target_parent,
                "-s",
                "one",
                f"(sAMAccountName={sam})",
                "dn",
                "cn",
                "userPrincipalName",
                "displayName",
                "initials",
            ]
        )
        created_dn = (
            (created_entries[0].get("dn") or [""])[0]
            if created_entries
            else f"CN={clean_full},{target_parent}"
        )

        # Ajusta atributos não suportados diretamente pelo `samba-tool user create`
        # (como userPrincipalName customizado, displayName e initials).
        if created_entries:
            entry = created_entries[0]
            ldif_ops: list[str] = []
            current_upn = (entry.get("userprincipalname") or [""])[0]
            if current_upn.lower() != target_upn.lower():
                ldif_ops.append(f"replace: userPrincipalName\n{_ldif_attr('userPrincipalName', target_upn)}")
            current_display = (entry.get("displayname") or [""])[0]
            if clean_full and current_display != clean_full:
                ldif_ops.append(f"replace: displayName\n{_ldif_attr('displayName', clean_full)}")
            current_initials = (entry.get("initials") or [""])[0]
            if clean_initials and current_initials != clean_initials:
                ldif_ops.append(f"replace: initials\n{_ldif_attr('initials', clean_initials)}")

            if ldif_ops:
                ldif_body = "\n-\n".join(ldif_ops)
                ldif_payload = f"{_ldif_attr('dn', created_dn)}\nchangetype: modify\n{ldif_body}\n"
                _run_ldbmodify(ldif_payload)

        if cannot_change_password:
            # No AD/Samba, "User cannot change password" é aplicado via ACEs de negação (Deny)
            # do direito estendido User-Change-Password (ab721a53-1e2f-11d0-9819-00aa0040529b)
            # para Everyone (WD) e Principal Self (PS) no nTSecurityDescriptor do usuário.
            change_pwd_guid = "ab721a53-1e2f-11d0-9819-00aa0040529b"
            for trustee in ("WD", "PS"):
                acl_res = subprocess.run(
                    [
                        samba_tool_bin,
                        "dsacl",
                        "set",
                        "-H",
                        "/var/lib/samba/private/sam.ldb",
                        "--action=deny",
                        f"--objectdn={created_dn}",
                        f"--sddl=(OD;;CR;{change_pwd_guid};;{trustee})",
                    ],
                    capture_output=True,
                    text=True,
                    timeout=15,
                    check=False,
                )
                if acl_res.returncode != 0:
                    err_msg = (acl_res.stderr or acl_res.stdout or "").strip()
                    return {
                        "ok": False,
                        "error": err_msg
                        or f"Usuário criado, mas falhou ao aplicar restrição 'O usuário não pode alterar a senha' ({trustee}, código {acl_res.returncode}).",
                    }

        if password_never_expires:
            exp_res = subprocess.run(
                [samba_tool_bin, "user", "setexpiry", sam, "--noexpiry"],
                capture_output=True,
                text=True,
                timeout=15,
                check=False,
            )
            if exp_res.returncode != 0:
                err_msg = (exp_res.stderr or exp_res.stdout or "").strip()
                return {
                    "ok": False,
                    "error": err_msg or f"Usuário criado, mas falhou ao definir senha que nunca expira (código {exp_res.returncode}).",
                }

        if account_disabled:
            dis_res = subprocess.run(
                [samba_tool_bin, "user", "disable", sam],
                capture_output=True,
                text=True,
                timeout=15,
                check=False,
            )
            if dis_res.returncode != 0:
                err_msg = (dis_res.stderr or dis_res.stdout or "").strip()
                return {
                    "ok": False,
                    "error": err_msg or f"Usuário criado, mas falhou ao desabilitar a conta (código {dis_res.returncode}).",
                }

        # Aplica atributos opcionais herdados de modelo (Copiar Usuário...)
        extra_ldif_ops: list[str] = []

        def _expand_tpl_username(val: str) -> str:
            return re.sub(r"%username%", sam, val, flags=re.IGNORECASE)

        def _has_unsafe_tpl_path(val: str) -> bool:
            if any(ord(c) < 32 for c in val):
                return True
            if any(ch in val for ch in ('"', "<", ">", "|", "*", "?")):
                return True
            return any(p == ".." for p in re.split(r"[\\/]+", val))

        clean_office = office.strip()
        clean_desc = description.strip()
        clean_profile = _expand_tpl_username(profile_path.strip())
        clean_script = _expand_tpl_username(script_path.strip())
        clean_home_dir = _expand_tpl_username(home_directory.strip())
        clean_home_drive = home_drive.strip().upper() if clean_home_dir else ""

        if clean_office:
            extra_ldif_ops.append(f"replace: physicalDeliveryOfficeName\n{_ldif_attr('physicalDeliveryOfficeName', clean_office)}")
        if clean_desc:
            extra_ldif_ops.append(f"replace: description\n{_ldif_attr('description', clean_desc)}")
        if clean_profile and not _has_unsafe_tpl_path(clean_profile) and re.match(r"^\\\\[^\\]+\\[^\\]+", clean_profile):
            extra_ldif_ops.append(f"replace: profilePath\n{_ldif_attr('profilePath', clean_profile)}")
        if (
            clean_script
            and not _has_unsafe_tpl_path(clean_script)
            and not clean_script.startswith(("\\", "/"))
            and ":" not in clean_script
        ):
            extra_ldif_ops.append(f"replace: scriptPath\n{_ldif_attr('scriptPath', clean_script)}")
        if clean_home_dir and not _has_unsafe_tpl_path(clean_home_dir):
            if clean_home_drive and re.match(r"^[D-Z]:$", clean_home_drive) and re.match(r"^\\\\[^\\]+\\[^\\]+", clean_home_dir):
                extra_ldif_ops.append(f"replace: homeDrive\n{_ldif_attr('homeDrive', clean_home_drive)}")
                extra_ldif_ops.append(f"replace: homeDirectory\n{_ldif_attr('homeDirectory', clean_home_dir)}")
            elif not clean_home_drive and (re.match(r"^\\\\[^\\]+\\[^\\]+", clean_home_dir) or re.match(r"^[A-Za-z]:\\", clean_home_dir)):
                extra_ldif_ops.append(f"replace: homeDirectory\n{_ldif_attr('homeDirectory', clean_home_dir)}")

        if isinstance(logon_hours, list) and len(logon_hours) == 168:
            lh_bools = [bool(x) for x in logon_hours]
            if not all(lh_bools):
                lh_bytes = _encode_logon_hours(lh_bools)
                lh_b64 = base64.b64encode(lh_bytes).decode("ascii")
                extra_ldif_ops.append(f"replace: logonHours\nlogonHours:: {lh_b64}")

        clean_exp_date = account_expires_date.strip()
        if not account_expires_never and re.match(r"^\d{4}-\d{2}-\d{2}$", clean_exp_date):
            try:
                parsed_day = datetime.strptime(clean_exp_date, "%Y-%m-%d")
                local_tz = datetime.now().astimezone().tzinfo
                end_of_day_utc = (
                    (parsed_day + timedelta(days=1))
                    .replace(hour=0, minute=0, second=0, microsecond=0, tzinfo=local_tz)
                    .astimezone(timezone.utc)
                )
                target_ft = int((end_of_day_utc.timestamp() + 11644473600) * 10_000_000)
                extra_ldif_ops.append(f"replace: accountExpires\naccountExpires: {target_ft}")
            except ValueError:
                pass

        if extra_ldif_ops:
            extra_body = "\n-\n".join(extra_ldif_ops)
            _run_ldbmodify(f"{_ldif_attr('dn', created_dn)}\nchangetype: modify\n{extra_body}\n")

        if isinstance(member_of_dns, list) and member_of_dns:
            seen_groups: set[str] = set()
            for raw_g in member_of_dns:
                g_dn = str(raw_g).strip()
                if not g_dn or not g_dn.lower().endswith(f",{base_dn.lower()}"):
                    continue
                if g_dn.lower() in seen_groups:
                    continue
                seen_groups.add(g_dn.lower())
                grp_sam = _resolve_group_sam_by_dn(g_dn)
                if not grp_sam:
                    continue
                add_res = subprocess.run(
                    [samba_tool_bin, "group", "addmembers", grp_sam, sam],
                    capture_output=True,
                    text=True,
                    timeout=15,
                    check=False,
                )
                if add_res.returncode != 0:
                    err_msg = (add_res.stderr or add_res.stdout or "").strip()
                    return {
                        "ok": False,
                        "error": err_msg or f"Usuário criado, mas falhou ao adicionar ao grupo '{grp_sam}'.",
                    }

        return {
            "ok": True,
            "dn": created_dn,
            "samAccountName": sam,
            "fullName": clean_full,
            "upn": target_upn,
            "parentDn": target_parent,
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _format_samba_password_error(raw_err: str, fallback: str) -> str:
    """Traduz erros brutos de política de senha do Samba AD (0000052D / check_password_restrictions)."""
    lower = raw_err.lower()
    if "0000052d" in lower or "check_password_restrictions" in lower or "password does not meet" in lower:
        return (
            "A senha informada foi rejeitada pela política de complexidade do Samba 4 AD DC "
            "(utilize ao menos 7 caracteres combinando maiúsculas, minúsculas, números ou símbolos, "
            "sem repetir o nome ou logon do usuário)."
        )
    return raw_err or fallback


def _has_cannot_change_password_acl(samba_tool_bin: str | None, user_dn: str) -> bool:
    """Verifica via `samba-tool dsacl get` se há ACE Deny para User-Change-Password."""
    if not samba_tool_bin:
        return False
    res = subprocess.run(
        [
            samba_tool_bin,
            "dsacl",
            "get",
            "-H",
            "/var/lib/samba/private/sam.ldb",
            f"--objectdn={user_dn}",
        ],
        capture_output=True,
        text=True,
        timeout=15,
        check=False,
    )
    if res.returncode != 0:
        return False
    sddl_out = (res.stdout or "").lower()
    guid = "ab721a53-1e2f-11d0-9819-00aa0040529b"
    return (
        f"(od;;cr;{guid};;wd)" in sddl_out
        or f"(od;;cr;{guid};;ps)" in sddl_out
        or f"(od;;cr;{guid};;s-1-1-0)" in sddl_out
        or f"(od;;cr;{guid};;s-1-5-10)" in sddl_out
    )


def _local_utc_offset_hours() -> int:
    """Retorna o deslocamento UTC atual do servidor em horas inteiras (ex.: -3 para America/Sao_Paulo)."""
    offset = datetime.now().astimezone().utcoffset()
    return int(round(offset.total_seconds() / 3600)) if offset else 0


def _read_user_logon_hours_raw(clean_dn: str) -> bytes | None:
    """Lê os 21 bytes brutos do atributo binário logonHours sem passar por decodificação UTF-8."""
    sam_ldb = Path("/var/lib/samba/private/sam.ldb")
    if not sam_ldb.exists():
        return None
    ldb_bin = shutil.which("ldbsearch") or "/usr/bin/ldbsearch"
    if not Path(ldb_bin).is_file():
        return None
    res = subprocess.run(
        [ldb_bin, "-H", str(sam_ldb), "-b", clean_dn, "-s", "base", "(objectClass=user)", "logonHours"],
        capture_output=True,
        text=True,
        timeout=15,
        check=False,
    )
    if res.returncode != 0:
        return None
    unfolded: list[str] = []
    for line in res.stdout.splitlines():
        if line.startswith(" ") and unfolded:
            unfolded[-1] += line[1:]
        else:
            unfolded.append(line)
    for line in unfolded:
        if line.lower().startswith("logonhours:: "):
            b64_val = line.split(":: ", 1)[1].strip()
            try:
                raw = base64.b64decode(b64_val)
                if len(raw) == 21:
                    return raw
            except Exception:
                return None
    return None


def _decode_logon_hours(raw_bytes: bytes | None) -> list[bool]:
    """Converte 21 bytes UTC (SAMPR_LOGON_HOURS) em 168 booleanos no horário local (Dom 00h..Sáb 23h)."""
    if raw_bytes is None or len(raw_bytes) != 21:
        return [True] * 168
    offset_hours = _local_utc_offset_hours()
    result: list[bool] = []
    for local_idx in range(168):
        utc_idx = (local_idx - offset_hours) % 168
        allowed = bool(raw_bytes[utc_idx // 8] & (1 << (utc_idx % 8)))
        result.append(allowed)
    return result


def _encode_logon_hours(hours: list[bool]) -> bytes:
    """Converte 168 booleanos em horário local para 21 bytes UTC no formato logonHours do AD/Samba."""
    offset_hours = _local_utc_offset_hours()
    buf = bytearray(21)
    for local_idx in range(168):
        if hours[local_idx]:
            utc_idx = (local_idx - offset_hours) % 168
            buf[utc_idx // 8] |= 1 << (utc_idx % 8)
    return bytes(buf)


def _reconcile_ad_logon_hours(raw_auto_disabled_sams: list[object]) -> dict[str, object]:
    """Reconcilia contas de usuário com logonHours no sam.ldb desativando/reativando conforme horário local."""
    try:
        sam_ldb = Path("/var/lib/samba/private/sam.ldb")
        if not sam_ldb.exists():
            return {
                "ok": True,
                "skipped": True,
                "autoDisabledSams": [],
                "disabledNow": [],
                "enabledNow": [],
            }

        samba_tool_bin = _resolve_samba_tool()
        if not samba_tool_bin:
            return {"ok": False, "error": "Utilitário samba-tool indisponível."}

        _, _, base_dn = _get_ad_domain_info()
        now_local = datetime.now().astimezone()
        ad_day = (now_local.weekday() + 1) % 7  # 0=Dom .. 6=Sáb
        local_idx = ad_day * 24 + now_local.hour

        auto_disabled_set = {
            str(item or "").strip().lower()
            for item in raw_auto_disabled_sams
            if str(item or "").strip()
        }
        next_auto_disabled: set[str] = set()
        disabled_now: list[str] = []
        enabled_now: list[str] = []
        seen_sams: set[str] = set()

        entries = _run_ldbsearch(
            [
                "-b",
                base_dn,
                "-s",
                "sub",
                "(&(objectClass=user)(!(objectClass=computer))(logonHours=*))",
                "dn",
                "cn",
                "sAMAccountName",
                "userAccountControl",
                "isCriticalSystemObject",
            ]
        )

        for entry in entries:
            dn = (entry.get("dn") or [""])[0].strip()
            sam = (entry.get("samaccountname") or [""])[0].strip()
            cn = (entry.get("cn") or [""])[0].strip()
            if not dn or not sam:
                continue

            sam_low = sam.lower()
            seen_sams.add(sam_low)
            lower_dn = dn.lower()
            is_critical = (entry.get("iscriticalsystemobject") or [""])[0].strip().upper() == "TRUE"
            if (
                is_critical
                or sam_low in {"administrator", "guest", "krbtgt"}
                or cn.lower() in {"administrator", "guest", "krbtgt"}
                or sam_low.startswith("dns-")
                or f",cn=builtin,{base_dn.lower()}" in lower_dn
                or f",ou=domain controllers,{base_dn.lower()}" in lower_dn
            ):
                continue

            raw_lh = _read_user_logon_hours_raw(dn)
            hours_bool = _decode_logon_hours(raw_lh)
            is_allowed_now = bool(hours_bool[local_idx])

            uac_raw = (entry.get("useraccountcontrol") or ["512"])[0].strip()
            try:
                uac = int(uac_raw)
            except ValueError:
                uac = 512
            is_enabled = (uac & 0x2) == 0

            if not is_allowed_now:
                if is_enabled:
                    res = subprocess.run(
                        [samba_tool_bin, "user", "disable", sam],
                        capture_output=True,
                        text=True,
                        timeout=15,
                        check=False,
                    )
                    if res.returncode == 0:
                        next_auto_disabled.add(sam_low)
                        disabled_now.append(sam)
                elif sam_low in auto_disabled_set:
                    next_auto_disabled.add(sam_low)
            else:
                if not is_enabled and sam_low in auto_disabled_set:
                    res = subprocess.run(
                        [samba_tool_bin, "user", "enable", sam],
                        capture_output=True,
                        text=True,
                        timeout=15,
                        check=False,
                    )
                    if res.returncode == 0:
                        enabled_now.append(sam)
                    else:
                        next_auto_disabled.add(sam_low)

        # Se um usuário marcado no agendador teve logonHours removido (24/7 liberado), reativa automaticamente
        for orphan_sam in sorted(auto_disabled_set - seen_sams):
            orphan_entries = _run_ldbsearch(
                [
                    "-b",
                    base_dn,
                    "-s",
                    "sub",
                    f"(&(objectClass=user)(!(objectClass=computer))(sAMAccountName={_ldap_escape(orphan_sam)}))",
                    "dn",
                    "userAccountControl",
                ]
            )
            if not orphan_entries:
                continue
            uac_raw = (orphan_entries[0].get("useraccountcontrol") or ["512"])[0].strip()
            try:
                uac = int(uac_raw)
            except ValueError:
                uac = 512
            if (uac & 0x2) != 0:
                res = subprocess.run(
                    [samba_tool_bin, "user", "enable", orphan_sam],
                    capture_output=True,
                    text=True,
                    timeout=15,
                    check=False,
                )
                if res.returncode == 0:
                    enabled_now.append(orphan_sam)
                else:
                    next_auto_disabled.add(orphan_sam)

        return {
            "ok": True,
            "skipped": False,
            "autoDisabledSams": sorted(next_auto_disabled),
            "disabledNow": disabled_now,
            "enabledNow": enabled_now,
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _get_ad_user_details(raw_dn: str) -> dict[str, object]:
    """Lê atributos detalhados de um usuário real no Samba 4 AD DC."""
    try:
        domain_name, netbios_name, base_dn = _get_ad_domain_info()
        clean_dn = raw_dn.strip()
        if not clean_dn or not clean_dn.lower().endswith(f",{base_dn.lower()}"):
            return {"ok": False, "error": "Distinguished Name do usuário fora do domínio."}

        entries = _run_ldbsearch(
            [
                "-b",
                clean_dn,
                "-s",
                "base",
                "(&(objectClass=user)(!(objectClass=computer)))",
                "dn",
                "cn",
                "givenName",
                "initials",
                "sn",
                "displayName",
                "description",
                "physicalDeliveryOfficeName",
                "telephoneNumber",
                "mail",
                "wWWHomePage",
                "userPrincipalName",
                "sAMAccountName",
                "userAccountControl",
                "pwdLastSet",
                "lockoutTime",
                "profilePath",
                "scriptPath",
                "homeDirectory",
                "homeDrive",
                "memberOf",
                "primaryGroupID",
                "accountExpires",
            ]
        )
        if not entries:
            return {"ok": False, "error": "Usuário não encontrado no Samba 4 AD DC."}

        entry = entries[0]
        cn_val = (entry.get("cn") or [""])[0].strip()
        sam = (entry.get("samaccountname") or [""])[0].strip()
        upn = (entry.get("userprincipalname") or [""])[0].strip()
        logon_prefix = upn.split("@", 1)[0] if "@" in upn else (upn or sam)
        upn_suffix = upn.split("@", 1)[1] if "@" in upn else domain_name

        uac_raw = (entry.get("useraccountcontrol") or ["0"])[0].strip()
        try:
            uac = int(uac_raw)
        except ValueError:
            uac = 0

        pwd_last_set = (entry.get("pwdlastset") or [""])[0].strip()
        lockout_raw = (entry.get("lockouttime") or ["0"])[0].strip()
        try:
            lockout_time = int(lockout_raw)
        except ValueError:
            lockout_time = 0

        samba_tool_bin = _resolve_samba_tool()
        cannot_change = _has_cannot_change_password_acl(samba_tool_bin, clean_dn)
        logon_hours = _decode_logon_hours(_read_user_logon_hours_raw(clean_dn))

        primary_gid = (entry.get("primarygroupid") or ["513"])[0].strip()
        primary_group = _resolve_primary_group(base_dn, primary_gid)

        acct_exp_raw = (entry.get("accountexpires") or ["0"])[0].strip()
        try:
            acct_exp_val = int(acct_exp_raw)
        except ValueError:
            acct_exp_val = 0
        if acct_exp_val <= 0 or acct_exp_val >= 9223372036854775807:
            acct_exp_never = True
            acct_exp_date = ""
        else:
            unix_ts = (acct_exp_val / 10_000_000) - 11644473600
            local_dt = datetime.fromtimestamp(unix_ts, tz=timezone.utc).astimezone()
            if local_dt.hour == 0 and local_dt.minute == 0 and local_dt.second == 0:
                acct_exp_date = (local_dt - timedelta(days=1)).strftime("%Y-%m-%d")
            else:
                acct_exp_date = local_dt.strftime("%Y-%m-%d")
            acct_exp_never = False
        member_of_groups: list[dict[str, object]] = []
        if primary_group:
            member_of_groups.append(
                {
                    "dn": primary_group["dn"],
                    "name": primary_group["name"],
                    "isPrimary": True,
                }
            )
        for grp_dn in entry.get("memberof") or []:
            clean_grp_dn = grp_dn.strip()
            if not clean_grp_dn:
                continue
            if primary_group and clean_grp_dn.lower() == primary_group["dn"].lower():
                continue
            grp_name = clean_grp_dn.split(",", 1)[0]
            if grp_name.upper().startswith("CN="):
                grp_name = grp_name[3:]
            member_of_groups.append(
                {
                    "dn": clean_grp_dn,
                    "name": grp_name,
                    "isPrimary": False,
                }
            )

        return {
            "ok": True,
            "dn": clean_dn,
            "cn": cn_val,
            "domainName": upn_suffix,
            "netbiosName": netbios_name,
            "firstName": (entry.get("givenname") or [""])[0],
            "initials": (entry.get("initials") or [""])[0],
            "lastName": (entry.get("sn") or [""])[0],
            "displayName": (entry.get("displayname") or [""])[0] or cn_val,
            "description": (entry.get("description") or [""])[0],
            "office": (entry.get("physicaldeliveryofficename") or [""])[0],
            "telephone": (entry.get("telephonenumber") or [""])[0],
            "email": (entry.get("mail") or [""])[0],
            "webPage": (entry.get("wwwhomepage") or [""])[0],
            "userLogonName": logon_prefix,
            "samAccountName": sam,
            "mustChangePassword": pwd_last_set == "0",
            "cannotChangePassword": cannot_change,
            "passwordNeverExpires": (uac & 0x10000) != 0,
            "accountDisabled": (uac & 0x2) != 0,
            "isLockedOut": lockout_time > 0 or (uac & 0x10) != 0,
            "logonHours": logon_hours,
            "profilePath": (entry.get("profilepath") or [""])[0],
            "scriptPath": (entry.get("scriptpath") or [""])[0],
            "homeDirectory": (entry.get("homedirectory") or [""])[0],
            "homeDrive": (entry.get("homedrive") or [""])[0],
            "primaryGroupName": primary_group["name"] if primary_group else "Domain Users",
            "memberOfGroups": member_of_groups,
            "accountExpiresNever": acct_exp_never,
            "accountExpiresDate": acct_exp_date,
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _update_ad_user(req: dict[str, object]) -> dict[str, object]:
    """Atualiza atributos das abas Geral e Conta de um usuário real no Samba 4 AD DC."""
    try:
        domain_name, _, base_dn = _get_ad_domain_info()
        clean_dn = str(req.get("dn", "")).strip()
        if not clean_dn or not clean_dn.lower().endswith(f",{base_dn.lower()}"):
            return {"ok": False, "error": "Distinguished Name do usuário fora do domínio."}

        entries = _run_ldbsearch(
            [
                "-b",
                clean_dn,
                "-s",
                "base",
                "(&(objectClass=user)(!(objectClass=computer)))",
                "dn",
                "cn",
                "givenName",
                "initials",
                "sn",
                "displayName",
                "description",
                "physicalDeliveryOfficeName",
                "telephoneNumber",
                "mail",
                "wWWHomePage",
                "userPrincipalName",
                "sAMAccountName",
                "userAccountControl",
                "pwdLastSet",
                "lockoutTime",
                "profilePath",
                "scriptPath",
                "homeDirectory",
                "homeDrive",
                "memberOf",
                "primaryGroupID",
                "accountExpires",
            ]
        )
        if not entries:
            return {"ok": False, "error": "Usuário não encontrado no Samba 4 AD DC."}

        entry = entries[0]
        current_sam = (entry.get("samaccountname") or [""])[0].strip()
        current_upn = (entry.get("userprincipalname") or [""])[0].strip()
        current_uac_raw = (entry.get("useraccountcontrol") or ["512"])[0].strip()
        try:
            current_uac = int(current_uac_raw)
        except ValueError:
            current_uac = 512
        current_pwd_last_set = (entry.get("pwdlastset") or [""])[0].strip()

        new_sam = str(req.get("samAccountName", current_sam)).strip()
        if not re.match(r"^[a-zA-Z0-9][a-zA-Z0-9._-]{0,19}$", new_sam):
            return {
                "ok": False,
                "error": "O nome de logon (pré-Windows 2000) deve iniciar com letra ou número e ter até 20 caracteres ('.', '_' ou '-').",
            }

        is_protected_sam = current_sam.lower() in {"administrator", "guest", "krbtgt"}
        if is_protected_sam and new_sam.lower() != current_sam.lower():
            return {
                "ok": False,
                "error": f"Não é permitido alterar o logon da conta protegida '{current_sam}'.",
            }

        new_logon = str(req.get("userLogonName", "")).strip() or new_sam
        if not re.match(r"^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$", new_logon):
            return {"ok": False, "error": "Nome de logon do usuário inválido (use apenas letras, números, '.', '_' ou '-')."}

        upn_domain = current_upn.split("@", 1)[1] if "@" in current_upn else domain_name
        new_upn = f"{new_logon}@{upn_domain}"

        if new_sam.lower() != current_sam.lower():
            dup_sam = _run_ldbsearch(["-b", base_dn, "-s", "sub", f"(sAMAccountName={new_sam})", "dn"])
            if dup_sam and (dup_sam[0].get("dn") or [""])[0].strip().lower() != clean_dn.lower():
                return {"ok": False, "error": f"Já existe uma conta com o logon '{new_sam}' no domínio."}

        if new_upn.lower() != current_upn.lower():
            dup_upn = _run_ldbsearch(["-b", base_dn, "-s", "sub", f"(userPrincipalName={new_upn})", "dn"])
            if dup_upn and (dup_upn[0].get("dn") or [""])[0].strip().lower() != clean_dn.lower():
                return {"ok": False, "error": f"Já existe uma conta com o UPN '{new_upn}' no domínio."}

        must_change = bool(req.get("mustChangePassword", False))
        cannot_change = bool(req.get("cannotChangePassword", False))
        pwd_never_expires = bool(req.get("passwordNeverExpires", False))
        account_disabled = bool(req.get("accountDisabled", False))
        unlock_account = bool(req.get("unlockAccount", False))

        if must_change and (cannot_change or pwd_never_expires):
            return {
                "ok": False,
                "error": "A opção 'O usuário deve alterar a senha no próximo logon' não pode ser combinada com 'Não pode alterar a senha' ou 'A senha nunca expira'.",
            }

        if current_sam.lower() == "administrator" and account_disabled:
            return {
                "ok": False,
                "error": "Não é permitido desabilitar a conta interna Administrator.",
            }

        raw_profile_path = str(req.get("profilePath", "")).strip()
        raw_script_path = str(req.get("scriptPath", "")).strip()
        raw_home_dir = str(req.get("homeDirectory", "")).strip()
        raw_home_drive = str(req.get("homeDrive", "")).strip().upper()

        # Expansão de %username% igual ao comportamento nativo do Windows Server ADUC
        def _expand_username(val: str) -> str:
            return re.sub(r"%username%", new_sam, val, flags=re.IGNORECASE)

        profile_path = _expand_username(raw_profile_path)
        script_path = _expand_username(raw_script_path)
        home_dir = _expand_username(raw_home_dir)
        home_drive = raw_home_drive

        def _has_unsafe_path_chars(val: str) -> bool:
            if any(ord(c) < 32 for c in val):
                return True
            if any(ch in val for ch in ('"', "<", ">", "|", "*", "?")):
                return True
            parts = re.split(r"[\\/]+", val)
            return any(p == ".." for p in parts)

        if profile_path:
            if _has_unsafe_path_chars(profile_path) or not re.match(r"^\\\\[^\\]+\\[^\\]+", profile_path):
                return {
                    "ok": False,
                    "error": "Caminho do perfil inválido. Utilize um caminho UNC válido (ex.: \\\\servidor\\perfis\\usuario).",
                }

        if script_path:
            if (
                _has_unsafe_path_chars(script_path)
                or script_path.startswith(("\\", "/"))
                or ":" in script_path
            ):
                return {
                    "ok": False,
                    "error": "Script de logon inválido. Informe apenas o caminho relativo ao compartilhamento NETLOGON (ex.: logon.bat).",
                }

        if not home_dir:
            home_drive = ""
        else:
            if _has_unsafe_path_chars(home_dir):
                return {"ok": False, "error": "Caminho da pasta base inválido."}
            if home_drive:
                if not re.match(r"^[D-Z]:$", home_drive):
                    return {"ok": False, "error": "Unidade de rede inválida para pasta base (use D: até Z:)."}
                if not re.match(r"^\\\\[^\\]+\\[^\\]+", home_dir):
                    return {
                        "ok": False,
                        "error": "Ao conectar uma unidade de rede na pasta base, informe um caminho UNC válido (ex.: \\\\servidor\\home\\usuario).",
                    }
            else:
                is_unc = bool(re.match(r"^\\\\[^\\]+\\[^\\]+", home_dir))
                is_win_local = bool(re.match(r"^[A-Za-z]:\\", home_dir))
                if not is_unc and not is_win_local:
                    return {
                        "ok": False,
                        "error": "Caminho local da pasta base inválido (ex.: C:\\Dados ou \\\\servidor\\pasta).",
                    }

        attr_map = [
            ("givenName", "givenname", str(req.get("firstName", "")).strip()),
            ("initials", "initials", str(req.get("initials", "")).strip()[:6]),
            ("sn", "sn", str(req.get("lastName", "")).strip()),
            ("displayName", "displayname", str(req.get("displayName", "")).strip()),
            ("description", "description", str(req.get("description", "")).strip()),
            ("physicalDeliveryOfficeName", "physicaldeliveryofficename", str(req.get("office", "")).strip()),
            ("telephoneNumber", "telephonenumber", str(req.get("telephone", "")).strip()),
            ("mail", "mail", str(req.get("email", "")).strip()),
            ("wWWHomePage", "wwwhomepage", str(req.get("webPage", "")).strip()),
            ("userPrincipalName", "userprincipalname", new_upn),
            ("sAMAccountName", "samaccountname", new_sam),
            ("profilePath", "profilepath", profile_path),
            ("scriptPath", "scriptpath", script_path),
            ("homeDirectory", "homedirectory", home_dir),
            ("homeDrive", "homedrive", home_drive),
        ]

        ldif_ops: list[str] = []
        for ldap_attr, entry_key, new_val in attr_map:
            old_val = (entry.get(entry_key) or [""])[0]
            if new_val == old_val:
                continue
            if new_val:
                ldif_ops.append(f"replace: {ldap_attr}\n{_ldif_attr(ldap_attr, new_val)}")
            elif old_val:
                ldif_ops.append(f"delete: {ldap_attr}")

        # Atualiza flags de userAccountControl (DONT_EXPIRE_PASSWD 0x10000 e ACCOUNTDISABLE 0x2)
        new_uac = current_uac
        if pwd_never_expires:
            new_uac |= 0x10000
        else:
            new_uac &= ~0x10000

        if account_disabled:
            new_uac |= 0x2
        else:
            new_uac &= ~0x2

        if new_uac != current_uac:
            ldif_ops.append(f"replace: userAccountControl\nuserAccountControl: {new_uac}")

        # Atualiza pwdLastSet conforme "O usuário deve alterar a senha no próximo logon"
        if must_change and current_pwd_last_set != "0":
            ldif_ops.append("replace: pwdLastSet\npwdLastSet: 0")
        elif not must_change and current_pwd_last_set == "0":
            ldif_ops.append("replace: pwdLastSet\npwdLastSet: -1")

        if unlock_account:
            ldif_ops.append("replace: lockoutTime\nlockoutTime: 0")

        acct_exp_never = bool(req.get("accountExpiresNever", True))
        acct_exp_date = str(req.get("accountExpiresDate", "")).strip()
        current_exp_raw = (entry.get("accountexpires") or ["0"])[0].strip()
        try:
            current_exp_int = int(current_exp_raw)
        except ValueError:
            current_exp_int = 0

        if not acct_exp_never:
            if is_protected_sam or current_sam.lower().startswith("dns-"):
                return {
                    "ok": False,
                    "error": f"Não é permitido definir data de vencimento para a conta protegida '{current_sam}'.",
                }
            if not re.match(r"^\d{4}-\d{2}-\d{2}$", acct_exp_date):
                return {"ok": False, "error": "Data de vencimento da conta inválida (use AAAA-MM-DD)."}
            try:
                parsed_day = datetime.strptime(acct_exp_date, "%Y-%m-%d")
            except ValueError:
                return {"ok": False, "error": "Data de vencimento da conta inválida."}
            local_tz = datetime.now().astimezone().tzinfo
            end_of_day_local = (parsed_day + timedelta(days=1)).replace(
                hour=0, minute=0, second=0, microsecond=0, tzinfo=local_tz
            )
            end_of_day_utc = end_of_day_local.astimezone(timezone.utc)
            target_filetime = int((end_of_day_utc.timestamp() + 11644473600) * 10_000_000)
            if current_exp_int != target_filetime:
                ldif_ops.append(f"replace: accountExpires\naccountExpires: {target_filetime}")
        else:
            if current_exp_int not in (0, 9223372036854775807):
                ldif_ops.append("replace: accountExpires\naccountExpires: 0")

        raw_logon_hours = req.get("logonHours")
        if isinstance(raw_logon_hours, list) and len(raw_logon_hours) == 168:
            hours_bool = [bool(item) for item in raw_logon_hours]
            cur_lh_bytes = _read_user_logon_hours_raw(clean_dn)
            if all(hours_bool):
                if cur_lh_bytes is not None:
                    ldif_ops.append("delete: logonHours")
            else:
                new_lh_bytes = _encode_logon_hours(hours_bool)
                if cur_lh_bytes != new_lh_bytes:
                    lh_b64 = base64.b64encode(new_lh_bytes).decode("ascii")
                    ldif_ops.append(f"replace: logonHours\nlogonHours:: {lh_b64}")

        if ldif_ops:
            ldif_body = "\n-\n".join(ldif_ops)
            ldif_payload = f"{_ldif_attr('dn', clean_dn)}\nchangetype: modify\n{ldif_body}\n"
            _run_ldbmodify(ldif_payload)

        # Atualiza ACL de "O usuário não pode alterar a senha" se houve mudança
        samba_tool_bin = _resolve_samba_tool()
        if samba_tool_bin:
            currently_cannot = _has_cannot_change_password_acl(samba_tool_bin, clean_dn)
            change_pwd_guid = "ab721a53-1e2f-11d0-9819-00aa0040529b"
            if cannot_change and not currently_cannot:
                for trustee in ("WD", "PS"):
                    acl_res = subprocess.run(
                        [
                            samba_tool_bin,
                            "dsacl",
                            "set",
                            "-H",
                            "/var/lib/samba/private/sam.ldb",
                            "--action=deny",
                            f"--objectdn={clean_dn}",
                            f"--sddl=(OD;;CR;{change_pwd_guid};;{trustee})",
                        ],
                        capture_output=True,
                        text=True,
                        timeout=15,
                        check=False,
                    )
                    if acl_res.returncode != 0:
                        err_msg = (acl_res.stderr or acl_res.stdout or "").strip()
                        return {
                            "ok": False,
                            "error": err_msg or f"Falha ao aplicar restrição de alteração de senha ({trustee}).",
                        }
            elif not cannot_change and currently_cannot:
                for trustee in ("WD", "PS"):
                    subprocess.run(
                        [
                            samba_tool_bin,
                            "dsacl",
                            "delete",
                            "-H",
                            "/var/lib/samba/private/sam.ldb",
                            f"--objectdn={clean_dn}",
                            f"--sddl=(OD;;CR;{change_pwd_guid};;{trustee})",
                        ],
                        capture_output=True,
                        text=True,
                        timeout=15,
                        check=False,
                    )

        # Atualiza participação em grupos (Membro de) se fornecido
        raw_member_of_dns = req.get("memberOfDns")
        if isinstance(raw_member_of_dns, list):
            if not samba_tool_bin:
                return {"ok": False, "error": "Binário 'samba-tool' não encontrado para atualizar grupos."}
            primary_gid = (entry.get("primarygroupid") or ["513"])[0].strip()
            primary_group = _resolve_primary_group(base_dn, primary_gid)
            primary_dn_lower = primary_group["dn"].lower() if primary_group else ""

            current_group_dns = {
                g.strip().lower(): g.strip()
                for g in (entry.get("memberof") or [])
                if g.strip() and g.strip().lower() != primary_dn_lower
            }
            desired_group_dns: dict[str, str] = {}
            for raw_g in raw_member_of_dns:
                g_dn = str(raw_g).strip()
                if not g_dn or not g_dn.lower().endswith(f",{base_dn.lower()}"):
                    continue
                if g_dn.lower() == primary_dn_lower:
                    continue
                desired_group_dns[g_dn.lower()] = g_dn

            to_add = [dn for k, dn in desired_group_dns.items() if k not in current_group_dns]
            to_remove = [dn for k, dn in current_group_dns.items() if k not in desired_group_dns]

            for grp_dn in to_add:
                grp_sam = _resolve_group_sam_by_dn(grp_dn)
                if not grp_sam:
                    return {"ok": False, "error": f"Grupo '{grp_dn}' não encontrado no Samba 4 AD DC."}
                add_res = subprocess.run(
                    [samba_tool_bin, "group", "addmembers", grp_sam, new_sam],
                    capture_output=True,
                    text=True,
                    timeout=15,
                    check=False,
                )
                if add_res.returncode != 0:
                    err_msg = (add_res.stderr or add_res.stdout or "").strip()
                    return {"ok": False, "error": err_msg or f"Falha ao adicionar usuário ao grupo '{grp_sam}'."}

            for grp_dn in to_remove:
                grp_sam = _resolve_group_sam_by_dn(grp_dn)
                if not grp_sam:
                    continue
                rem_res = subprocess.run(
                    [samba_tool_bin, "group", "removemembers", grp_sam, new_sam],
                    capture_output=True,
                    text=True,
                    timeout=15,
                    check=False,
                )
                if rem_res.returncode != 0:
                    err_msg = (rem_res.stderr or rem_res.stdout or "").strip()
                    return {"ok": False, "error": err_msg or f"Falha ao remover usuário do grupo '{grp_sam}'."}

        return _get_ad_user_details(clean_dn)
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _get_ad_ou_details(raw_dn: str) -> dict[str, object]:
    """Lê atributos reais (name/ou e description) de uma Unidade Organizacional no Samba 4 AD DC."""
    try:
        _, _, base_dn = _get_ad_domain_info()
        clean_dn = raw_dn.strip()
        if (
            not clean_dn
            or not clean_dn.upper().startswith("OU=")
            or not clean_dn.lower().endswith(f",{base_dn.lower()}")
        ):
            return {"ok": False, "error": "Distinguished Name da Unidade Organizacional inválido."}

        entries = _run_ldbsearch(
            [
                "-b",
                clean_dn,
                "-s",
                "base",
                "(objectClass=organizationalUnit)",
                "dn",
                "ou",
                "name",
                "description",
            ]
        )
        if not entries:
            return {"ok": False, "error": "Unidade Organizacional não encontrada no Samba 4 AD DC."}

        entry = entries[0]
        ou_name = (entry.get("ou") or entry.get("name") or [""])[0].strip()
        description = (entry.get("description") or [""])[0]
        is_dc_ou = clean_dn.lower() == f"ou=domain controllers,{base_dn.lower()}"

        return {
            "ok": True,
            "dn": clean_dn,
            "name": ou_name,
            "description": description,
            "isDomainControllers": is_dc_ou,
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _update_ad_ou(*, raw_dn: str, raw_name: str, raw_description: str) -> dict[str, object]:
    """Renomeia (apenas a OU clicada) e/ou atualiza a descrição de uma OU real no Samba 4 AD DC."""
    try:
        _, _, base_dn = _get_ad_domain_info()
        clean_dn = raw_dn.strip()
        if (
            not clean_dn
            or not clean_dn.upper().startswith("OU=")
            or not clean_dn.lower().endswith(f",{base_dn.lower()}")
        ):
            return {"ok": False, "error": "Distinguished Name da Unidade Organizacional inválido."}

        entries = _run_ldbsearch(
            [
                "-b",
                clean_dn,
                "-s",
                "base",
                "(objectClass=organizationalUnit)",
                "dn",
                "ou",
                "name",
                "description",
            ]
        )
        if not entries:
            return {"ok": False, "error": "Unidade Organizacional não encontrada no Samba 4 AD DC."}

        entry = entries[0]
        current_name = (entry.get("ou") or entry.get("name") or [""])[0].strip()
        current_desc = (entry.get("description") or [""])[0]
        is_dc_ou = clean_dn.lower() == f"ou=domain controllers,{base_dn.lower()}"

        new_name = raw_name.strip()
        if not new_name:
            return {"ok": False, "error": "Informe o nome da Unidade Organizacional."}
        if len(new_name) > 64 or any(c in new_name for c in ',=+<>;"/\\') or any(ord(c) < 32 for c in new_name):
            return {"ok": False, "error": "Nome de Unidade Organizacional inválido."}

        if is_dc_ou and new_name.lower() != current_name.lower():
            return {
                "ok": False,
                "error": "Não é permitido renomear a Unidade Organizacional crítica 'Domain Controllers'.",
            }

        new_desc = raw_description.strip()
        target_dn = clean_dn

        # 1. Atualiza descrição se alterada
        if new_desc != current_desc:
            if new_desc:
                op_line = f"replace: description\n{_ldif_attr('description', new_desc)}"
            else:
                op_line = "delete: description"
            _run_ldbmodify(f"{_ldif_attr('dn', clean_dn)}\nchangetype: modify\n{op_line}\n")

        # 2. Renomeia apenas a OU clicada (sem alterar nomes das sub-OUs/objetos internos)
        if new_name != current_name:
            if "," not in clean_dn:
                return {"ok": False, "error": "Não foi possível determinar o contêiner pai da OU."}
            parent_dn = clean_dn.split(",", 1)[1]
            candidate_dn = f"OU={new_name},{parent_dn}"

            existing = _run_ldbsearch(["-b", parent_dn, "-s", "one", f"(ou={new_name})", "dn"])
            if existing and (existing[0].get("dn") or [""])[0].strip().lower() != clean_dn.lower():
                return {
                    "ok": False,
                    "error": f"Já existe uma Unidade Organizacional chamada '{new_name}' neste local.",
                }

            ldbrename_bin = shutil.which("ldbrename") or "/usr/bin/ldbrename"
            if not Path(ldbrename_bin).is_file():
                return {"ok": False, "error": "Utilitário 'ldbrename' (ldb-tools) não encontrado no servidor."}

            ren_res = subprocess.run(
                [ldbrename_bin, "-H", "/var/lib/samba/private/sam.ldb", clean_dn, candidate_dn],
                capture_output=True,
                text=True,
                timeout=20,
                check=False,
            )
            if ren_res.returncode != 0:
                err_msg = (ren_res.stderr or ren_res.stdout or "").strip()
                return {
                    "ok": False,
                    "error": err_msg or f"ldbrename falhou ao renomear OU (código {ren_res.returncode}).",
                }
            target_dn = candidate_dn

        details = _get_ad_ou_details(target_dn)
        if not details.get("ok"):
            return details
        details["oldDn"] = clean_dn
        details["newDn"] = target_dn
        return details
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _reset_ad_user_password(
    *,
    raw_dn: str,
    new_password: str,
    must_change_password: bool,
    unlock_account: bool,
) -> dict[str, object]:
    """Redefine a senha de um usuário real no Samba 4 AD DC com validações de segurança."""
    try:
        _, _, base_dn = _get_ad_domain_info()
        clean_dn = raw_dn.strip()
        lower_dn = clean_dn.lower()

        if not clean_dn or not lower_dn.endswith(f",{base_dn.lower()}"):
            return {"ok": False, "error": "Distinguished Name do usuário fora do domínio."}

        if f",ou=domain controllers,{base_dn.lower()}" in lower_dn or f",cn=builtin,{base_dn.lower()}" in lower_dn:
            return {
                "ok": False,
                "error": "Não é permitido redefinir a senha de contas internas ou de Controladores de Domínio.",
            }

        if not new_password or "\x00" in new_password or "\n" in new_password or "\r" in new_password:
            return {"ok": False, "error": "Nova senha inválida."}

        entries = _run_ldbsearch(
            [
                "-b",
                clean_dn,
                "-s",
                "base",
                "(&(objectClass=user)(!(objectClass=computer)))",
                "dn",
                "cn",
                "sAMAccountName",
                "userAccountControl",
            ]
        )
        if not entries:
            return {"ok": False, "error": "Usuário não encontrado no Samba 4 AD DC."}

        entry = entries[0]
        user_cn = (entry.get("cn") or [""])[0].strip()
        user_sam = (entry.get("samaccountname") or [""])[0].strip()
        uac_raw = (entry.get("useraccountcontrol") or ["0"])[0].strip()
        try:
            uac = int(uac_raw)
        except ValueError:
            uac = 0

        if (
            user_sam.lower() in {"krbtgt", "guest"}
            or user_cn.lower() in {"krbtgt", "guest"}
            or user_sam.lower().startswith("dns-")
        ):
            return {
                "ok": False,
                "error": f"A conta protegida '{user_sam or user_cn}' não pode ter a senha redefinida por esta interface.",
            }

        samba_tool_bin = _resolve_samba_tool()
        if not samba_tool_bin:
            return {"ok": False, "error": "Binário 'samba-tool' não encontrado no servidor."}

        if must_change_password:
            if (uac & 0x10000) != 0:
                return {
                    "ok": False,
                    "error": "Não é possível exigir troca de senha no próximo logon porque a opção 'A senha nunca expira' está ativa nesta conta.",
                }
            if _has_cannot_change_password_acl(samba_tool_bin, clean_dn):
                return {
                    "ok": False,
                    "error": "Não é possível exigir troca de senha no próximo logon porque a opção 'O usuário não pode alterar a senha' está ativa nesta conta.",
                }

        target_name = user_sam or user_cn
        cmd = [
            samba_tool_bin,
            "user",
            "setpassword",
            target_name,
            f"--newpassword={new_password}",
        ]
        if must_change_password:
            cmd.append("--must-change-at-next-login")

        res = subprocess.run(cmd, capture_output=True, text=True, timeout=20, check=False)
        if res.returncode != 0:
            err_msg = (res.stderr or res.stdout or "").strip()
            return {
                "ok": False,
                "error": _format_samba_password_error(
                    err_msg, f"samba-tool user setpassword falhou (código {res.returncode})."
                ),
            }

        if unlock_account:
            _run_ldbmodify(f"{_ldif_attr('dn', clean_dn)}\nchangetype: modify\nreplace: lockoutTime\nlockoutTime: 0\n")

        return {
            "ok": True,
            "dn": clean_dn,
            "samAccountName": user_sam,
            "name": user_cn or target_name,
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _set_ad_user_status(*, raw_dn: str, enabled: bool) -> dict[str, object]:
    """Ativa ou desativa rapidamente uma conta de usuário real no Samba 4 AD DC."""
    try:
        _, _, base_dn = _get_ad_domain_info()
        clean_dn = raw_dn.strip()
        lower_dn = clean_dn.lower()

        if not clean_dn or not lower_dn.endswith(f",{base_dn.lower()}"):
            return {"ok": False, "error": "Distinguished Name do usuário fora do domínio."}

        if f",ou=domain controllers,{base_dn.lower()}" in lower_dn or f",cn=builtin,{base_dn.lower()}" in lower_dn:
            return {
                "ok": False,
                "error": "Não é permitido alterar o estado de contas internas ou de Controladores de Domínio.",
            }

        entries = _run_ldbsearch(
            [
                "-b",
                clean_dn,
                "-s",
                "base",
                "(&(objectClass=user)(!(objectClass=computer)))",
                "dn",
                "cn",
                "sAMAccountName",
                "userAccountControl",
            ]
        )
        if not entries:
            return {"ok": False, "error": "Usuário não encontrado no Samba 4 AD DC."}

        entry = entries[0]
        user_cn = (entry.get("cn") or [""])[0].strip()
        user_sam = (entry.get("samaccountname") or [""])[0].strip()

        if user_sam.lower() == "krbtgt" or user_cn.lower() == "krbtgt" or user_sam.lower().startswith("dns-"):
            return {
                "ok": False,
                "error": f"A conta protegida '{user_sam or user_cn}' não pode ter o status alterado.",
            }

        if not enabled and (user_sam.lower() == "administrator" or user_cn.lower() == "administrator"):
            return {
                "ok": False,
                "error": "Não é permitido desabilitar a conta interna Administrator.",
            }

        samba_tool_bin = _resolve_samba_tool()
        target_name = user_sam or user_cn
        if samba_tool_bin and target_name:
            subcmd = "enable" if enabled else "disable"
            res = subprocess.run(
                [samba_tool_bin, "user", subcmd, target_name],
                capture_output=True,
                text=True,
                timeout=15,
                check=False,
            )
            if res.returncode != 0:
                err_msg = (res.stderr or res.stdout or "").strip()
                return {
                    "ok": False,
                    "error": err_msg or f"samba-tool user {subcmd} falhou (código {res.returncode}).",
                }
        else:
            uac_raw = (entry.get("useraccountcontrol") or ["512"])[0].strip()
            try:
                uac = int(uac_raw)
            except ValueError:
                uac = 512
            new_uac = (uac & ~0x2) if enabled else (uac | 0x2)
            _run_ldbmodify(f"{_ldif_attr('dn', clean_dn)}\nchangetype: modify\nreplace: userAccountControl\nuserAccountControl: {new_uac}\n")

        verify_entries = _run_ldbsearch(
            ["-b", clean_dn, "-s", "base", "(objectClass=user)", "userAccountControl"]
        )
        verified_uac = int((verify_entries[0].get("useraccountcontrol") or ["0"])[0]) if verify_entries else 0
        is_now_enabled = (verified_uac & 0x2) == 0
        if is_now_enabled != enabled:
            return {
                "ok": False,
                "error": "O comando foi executado, mas o atributo userAccountControl não refletiu o novo status no sam.ldb.",
            }

        return {
            "ok": True,
            "dn": clean_dn,
            "samAccountName": user_sam,
            "name": user_cn or target_name,
            "enabled": is_now_enabled,
            "userAccountControl": verified_uac,
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _move_ad_user(raw_dn: str, raw_target_ou_dn: str) -> dict[str, object]:
    """Move um usuário real do Samba 4 AD DC para uma OU ou para o contêiner padrão Users."""
    try:
        _, _, base_dn = _get_ad_domain_info()
        clean_dn = raw_dn.strip()
        target_ou = raw_target_ou_dn.strip()
        lower_dn = clean_dn.lower()
        lower_target = target_ou.lower()

        if not clean_dn or not lower_dn.endswith(f",{base_dn.lower()}"):
            return {"ok": False, "error": "Distinguished Name do usuário fora do domínio."}

        if f",ou=domain controllers,{base_dn.lower()}" in lower_dn or f",cn=builtin,{base_dn.lower()}" in lower_dn:
            return {
                "ok": False,
                "error": "Não é permitido mover contas internas ou de Controladores de Domínio.",
            }

        is_valid_ou = target_ou.upper().startswith("OU=") and lower_target.endswith(f",{base_dn.lower()}")
        is_users_container = lower_target == f"cn=users,{base_dn.lower()}"
        if not is_valid_ou and not is_users_container:
            return {
                "ok": False,
                "error": "O destino deve ser uma Unidade Organizacional (OU) válida ou a pasta padrão Users.",
            }

        if lower_target == f"ou=domain controllers,{base_dn.lower()}":
            return {
                "ok": False,
                "error": "Não é permitido mover contas de usuário comuns para a OU crítica 'Domain Controllers'.",
            }

        user_entries = _run_ldbsearch(
            [
                "-b",
                clean_dn,
                "-s",
                "base",
                "(&(objectClass=user)(!(objectClass=computer)))",
                "dn",
                "cn",
                "sAMAccountName",
                "isCriticalSystemObject",
            ]
        )
        if not user_entries:
            return {"ok": False, "error": "Usuário não encontrado no Samba 4 AD DC."}

        entry = user_entries[0]
        user_cn = (entry.get("cn") or [""])[0].strip()
        user_sam = (entry.get("samaccountname") or [""])[0].strip()
        is_critical = (entry.get("iscriticalsystemobject") or [""])[0].strip().upper() == "TRUE"
        if (
            is_critical
            or user_sam.lower() in {"administrator", "guest", "krbtgt"}
            or user_cn.lower() in {"administrator", "guest", "krbtgt"}
            or user_sam.lower().startswith("dns-")
        ):
            return {
                "ok": False,
                "error": f"A conta protegida '{user_sam or user_cn}' não pode ser movida.",
            }

        target_entries = _run_ldbsearch(
            [
                "-b",
                target_ou,
                "-s",
                "base",
                "(|(objectClass=organizationalUnit)(objectClass=container))",
                "dn",
            ]
        )
        if not target_entries:
            return {"ok": False, "error": "Unidade Organizacional ou pasta Users de destino não encontrada."}

        current_parent = clean_dn.split(",", 1)[1] if "," in clean_dn else ""
        if current_parent.lower() == lower_target:
            return {"ok": False, "error": "O usuário já está nesta localização."}

        rdn = clean_dn.split(",", 1)[0]
        new_dn = f"{rdn},{target_ou}"

        samba_tool_bin = _resolve_samba_tool()
        target_name = user_sam or user_cn
        suffix = f",{base_dn}"
        relative_target = (
            target_ou[: -len(suffix)]
            if lower_target.endswith(suffix.lower())
            else target_ou
        )
        if samba_tool_bin and target_name:
            res = subprocess.run(
                [samba_tool_bin, "user", "move", target_name, relative_target],
                capture_output=True,
                text=True,
                timeout=20,
                check=False,
            )
            if res.returncode == 0:
                return {
                    "ok": True,
                    "oldDn": clean_dn,
                    "newDn": new_dn,
                    "targetOuDn": target_ou,
                    "name": user_cn or target_name,
                }

        ldbrename_bin = shutil.which("ldbrename") or "/usr/bin/ldbrename"
        if not Path(ldbrename_bin).is_file():
            return {"ok": False, "error": "Falha ao mover usuário: samba-tool/ldbrename indisponível."}

        ren_res = subprocess.run(
            [ldbrename_bin, "-H", "/var/lib/samba/private/sam.ldb", clean_dn, new_dn],
            capture_output=True,
            text=True,
            timeout=20,
            check=False,
        )
        if ren_res.returncode != 0:
            err_msg = (ren_res.stderr or ren_res.stdout or "").strip()
            return {"ok": False, "error": err_msg or f"ldbrename falhou ao mover usuário (código {ren_res.returncode})."}

        return {
            "ok": True,
            "oldDn": clean_dn,
            "newDn": new_dn,
            "targetOuDn": target_ou,
            "name": user_cn or target_name,
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _resolve_group_sam_by_dn(group_dn: str) -> str:
    entries = _run_ldbsearch(["-b", group_dn, "-s", "base", "(objectClass=group)", "sAMAccountName", "cn"])
    if not entries:
        return ""
    return ((entries[0].get("samaccountname") or entries[0].get("cn") or [""])[0]).strip()


def _resolve_primary_group(base_dn: str, primary_gid: str) -> dict[str, str] | None:
    if not primary_gid:
        primary_gid = "513"
    entries = _run_ldbsearch(
        ["-b", base_dn, "-s", "sub", f"(&(objectClass=group)(primaryGroupToken={primary_gid}))", "dn", "cn", "sAMAccountName"]
    )
    if entries:
        dn = (entries[0].get("dn") or [""])[0].strip()
        name = ((entries[0].get("cn") or entries[0].get("samaccountname") or [""])[0]).strip()
        if dn and name:
            return {"dn": dn, "name": name}
    if primary_gid == "513":
        return {"dn": f"CN=Domain Users,CN=Users,{base_dn}", "name": "Domain Users"}
    return None


def _list_ad_groups() -> dict[str, object]:
    """Lista todos os grupos do domínio Samba 4 AD DC para seleção em 'Membro de'."""
    try:
        _, _, base_dn = _get_ad_domain_info()
        entries = _run_ldbsearch(
            ["-b", base_dn, "-s", "sub", "(objectClass=group)", "dn", "cn", "sAMAccountName", "description"]
        )
        groups: list[dict[str, str]] = []
        for item in entries:
            dn = (item.get("dn") or [""])[0].strip()
            name = ((item.get("cn") or item.get("samaccountname") or [""])[0]).strip()
            sam = ((item.get("samaccountname") or [""])[0]).strip()
            desc = ((item.get("description") or [""])[0]).strip()
            if not dn or not name:
                continue
            groups.append({"dn": dn, "name": name, "samAccountName": sam, "description": desc})
        groups.sort(key=lambda g: g["name"].lower())
        return {"ok": True, "groups": groups}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _create_ad_group(
    *,
    raw_parent_dn: str,
    name: str,
    sam_account_name: str,
    group_scope: str,
    group_type: str,
    description: str = "",
) -> dict[str, object]:
    """Cria um grupo real (Security ou Distribution) no Samba 4 AD DC."""
    try:
        _, _, base_dn = _get_ad_domain_info()
        clean_parent = raw_parent_dn.strip()
        if not clean_parent or clean_parent == "domain-root":
            target_parent = f"CN=Users,{base_dn}"
        else:
            is_valid_ou = clean_parent.upper().startswith("OU=")
            is_users_container = clean_parent.lower() == f"cn=users,{base_dn.lower()}"
            if (not is_valid_ou and not is_users_container) or not clean_parent.lower().endswith(f",{base_dn.lower()}"):
                return {
                    "ok": False,
                    "error": "Grupos só podem ser criados em Unidades Organizacionais (OU) ou na pasta padrão Users.",
                }
            target_parent = clean_parent

        if target_parent.lower() == f"ou=domain controllers,{base_dn.lower()}":
            return {
                "ok": False,
                "error": "Não é permitido criar grupos dentro da OU crítica 'Domain Controllers'.",
            }

        parent_entries = _run_ldbsearch(
            ["-b", target_parent, "-s", "base", "(|(objectClass=organizationalUnit)(objectClass=container))", "dn"]
        )
        if not parent_entries:
            return {"ok": False, "error": "Unidade Organizacional ou contêiner Users de destino não encontrado."}

        clean_name = name.strip()
        if (
            not clean_name
            or len(clean_name) > 64
            or clean_name.startswith("-")
            or any(c in clean_name for c in ',=+<>;"/\\')
            or any(ord(c) < 32 for c in clean_name)
        ):
            return {"ok": False, "error": "Nome do grupo inválido."}

        clean_sam = (sam_account_name.strip() or clean_name).strip()
        if not re.match(r"^[a-zA-Z0-9][a-zA-Z0-9._ -]{0,63}$", clean_sam):
            return {
                "ok": False,
                "error": "Nome do grupo (pré-Windows 2000) inválido. Use letras, números, espaços, '.', '_' ou '-'.",
            }

        reserved_groups = {
            "domain admins",
            "enterprise admins",
            "schema admins",
            "administrators",
            "account operators",
            "server operators",
            "backup operators",
            "print operators",
            "replicator",
            "guests",
            "users",
            "krbtgt",
            "dnsadmins",
            "dnsupdateproxy",
            "domain users",
            "domain guests",
            "domain computers",
            "domain controllers",
        }
        if clean_name.lower() in reserved_groups or clean_sam.lower() in reserved_groups:
            return {
                "ok": False,
                "error": f"O nome '{clean_name}' é reservado pelo sistema e não pode ser utilizado.",
            }

        scope_norm_map = {
            "global": "Global",
            "domain": "Domain",
            "domain local": "Domain",
            "domainlocal": "Domain",
            "universal": "Universal",
        }
        mapped_scope = scope_norm_map.get(group_scope.strip().lower())
        if not mapped_scope:
            return {"ok": False, "error": "Escopo de grupo inválido (use Global, Domain local ou Universal)."}

        type_norm_map = {
            "security": "Security",
            "distribution": "Distribution",
        }
        mapped_type = type_norm_map.get(group_type.strip().lower())
        if not mapped_type:
            return {"ok": False, "error": "Tipo de grupo inválido (use Security ou Distribution)."}

        dup_sam = _run_ldbsearch(["-b", base_dn, "-s", "sub", f"(sAMAccountName={clean_sam})", "dn"])
        if dup_sam:
            return {"ok": False, "error": f"Já existe um objeto com o nome pré-Windows 2000 '{clean_sam}' no domínio."}

        dup_cn = _run_ldbsearch(["-b", target_parent, "-s", "one", f"(cn={clean_name})", "dn"])
        if dup_cn:
            return {"ok": False, "error": f"Já existe um grupo chamado '{clean_name}' neste local."}

        samba_tool_bin = _resolve_samba_tool()
        if not samba_tool_bin:
            return {"ok": False, "error": "Binário 'samba-tool' não encontrado no servidor."}

        suffix = f",{base_dn}"
        relative_ou = (
            target_parent[: -len(suffix)]
            if target_parent.lower().endswith(suffix.lower())
            else target_parent
        )

        cmd = [
            samba_tool_bin,
            "group",
            "add",
            clean_name,
            f"--group-scope={mapped_scope}",
            f"--group-type={mapped_type}",
        ]
        if relative_ou and relative_ou.lower() != "cn=users":
            cmd.append(f"--groupou={relative_ou}")
        clean_desc = description.strip()
        if clean_desc:
            cmd.append(f"--description={clean_desc}")

        res = subprocess.run(cmd, capture_output=True, text=True, timeout=20, check=False)
        if res.returncode != 0:
            err_msg = (res.stderr or res.stdout or "").strip()
            return {"ok": False, "error": err_msg or f"samba-tool group add falhou (código {res.returncode})."}

        created_entries = _run_ldbsearch(
            ["-b", target_parent, "-s", "one", f"(cn={clean_name})", "dn", "sAMAccountName"]
        )
        created_dn = (
            (created_entries[0].get("dn") or [""])[0].strip()
            if created_entries
            else f"CN={clean_name},{target_parent}"
        )

        if created_entries and clean_sam != clean_name:
            _run_ldbmodify(
                f"{_ldif_attr('dn', created_dn)}\nchangetype: modify\nreplace: sAMAccountName\n{_ldif_attr('sAMAccountName', clean_sam)}\n"
            )

        return {
            "ok": True,
            "dn": created_dn,
            "name": clean_name,
            "samAccountName": clean_sam,
            "groupScope": mapped_scope,
            "groupType": mapped_type,
            "parentDn": target_parent,
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _list_ad_principals() -> dict[str, object]:
    """Lista usuários, grupos e computadores do domínio para seleção de membros de grupo."""
    try:
        _, _, base_dn = _get_ad_domain_info()
        entries = _run_ldbsearch(
            [
                "-b",
                base_dn,
                "-s",
                "sub",
                "(|(objectClass=user)(objectClass=group))",
                "dn",
                "cn",
                "sAMAccountName",
                "objectClass",
                "description",
            ]
        )
        principals: list[dict[str, str]] = []
        for item in entries:
            dn = (item.get("dn") or [""])[0].strip()
            sam = (item.get("samaccountname") or [""])[0].strip()
            name = (item.get("cn") or item.get("samaccountname") or [""])[0].strip()
            if not dn or not name or not sam:
                continue
            classes = {c.lower() for c in item.get("objectclass", [])}
            if "computer" in classes:
                obj_type = "Computador"
            elif "group" in classes:
                obj_type = "Grupo de Segurança"
            else:
                obj_type = "Usuário"
            desc = (item.get("description") or [""])[0].strip()
            principals.append(
                {
                    "dn": dn,
                    "name": name,
                    "samAccountName": sam,
                    "type": obj_type,
                    "description": desc,
                }
            )
        principals.sort(key=lambda p: (p["type"], p["name"].lower()))
        return {"ok": True, "principals": principals}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _decode_group_type_flags(group_type_raw: str) -> tuple[str, str]:
    try:
        gt = int(group_type_raw)
    except ValueError:
        return "Global", "Security"
    is_security = (gt & 0x80000000) != 0 or gt < 0
    g_type = "Security" if is_security else "Distribution"
    if (gt & 0x4) != 0:
        g_scope = "Domain"
    elif (gt & 0x8) != 0:
        g_scope = "Universal"
    else:
        g_scope = "Global"
    return g_scope, g_type


def _resolve_principal_by_dn(member_dn: str) -> dict[str, str]:
    entries = _run_ldbsearch(
        ["-b", member_dn, "-s", "base", "(objectClass=*)", "dn", "cn", "sAMAccountName", "objectClass"]
    )
    if not entries:
        rdn_name = member_dn.split(",", 1)[0]
        if rdn_name.upper().startswith("CN="):
            rdn_name = rdn_name[3:]
        return {"dn": member_dn, "name": rdn_name, "samAccountName": rdn_name, "type": "Usuário"}
    entry = entries[0]
    name = (entry.get("cn") or entry.get("samaccountname") or [""])[0].strip()
    sam = (entry.get("samaccountname") or [""])[0].strip() or name
    classes = {c.lower() for c in entry.get("objectclass", [])}
    if "computer" in classes:
        obj_type = "Computador"
    elif "group" in classes:
        obj_type = "Grupo de Segurança"
    else:
        obj_type = "Usuário"
    return {"dn": member_dn, "name": name, "samAccountName": sam, "type": obj_type}


def _get_ad_group_details(raw_dn: str) -> dict[str, object]:
    """Lê atributos e membros reais de um grupo no Samba 4 AD DC."""
    try:
        _, _, base_dn = _get_ad_domain_info()
        clean_dn = raw_dn.strip()
        if not clean_dn or not clean_dn.lower().endswith(f",{base_dn.lower()}"):
            return {"ok": False, "error": "Distinguished Name do grupo fora do domínio."}

        entries = _run_ldbsearch(
            [
                "-b",
                clean_dn,
                "-s",
                "base",
                "(objectClass=group)",
                "dn",
                "cn",
                "sAMAccountName",
                "description",
                "mail",
                "groupType",
                "member",
                "memberOf",
                "isCriticalSystemObject",
            ]
        )
        if not entries:
            return {"ok": False, "error": "Grupo não encontrado no Samba 4 AD DC."}

        entry = entries[0]
        cn_val = (entry.get("cn") or [""])[0].strip()
        sam = (entry.get("samaccountname") or [""])[0].strip()
        g_scope, g_type = _decode_group_type_flags((entry.get("grouptype") or ["0"])[0].strip())
        is_critical = (entry.get("iscriticalsystemobject") or [""])[0].strip().upper() == "TRUE"

        members = [_resolve_principal_by_dn(m.strip()) for m in (entry.get("member") or []) if m.strip()]
        members.sort(key=lambda m: m["name"].lower())

        member_of_groups: list[dict[str, object]] = []
        for grp_dn in entry.get("memberof") or []:
            clean_g = grp_dn.strip()
            if not clean_g:
                continue
            g_name = clean_g.split(",", 1)[0]
            if g_name.upper().startswith("CN="):
                g_name = g_name[3:]
            member_of_groups.append({"dn": clean_g, "name": g_name, "isPrimary": False})
        member_of_groups.sort(key=lambda g: str(g["name"]).lower())

        return {
            "ok": True,
            "dn": clean_dn,
            "name": cn_val,
            "samAccountName": sam,
            "description": (entry.get("description") or [""])[0],
            "email": (entry.get("mail") or [""])[0],
            "groupScope": g_scope,
            "groupType": g_type,
            "isSystemGroup": is_critical or f",cn=builtin,{base_dn.lower()}" in clean_dn.lower(),
            "members": members,
            "memberOfGroups": member_of_groups,
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _update_ad_group(req: dict[str, object]) -> dict[str, object]:
    """Atualiza propriedades e membros reais de um grupo no Samba 4 AD DC."""
    try:
        _, _, base_dn = _get_ad_domain_info()
        clean_dn = str(req.get("dn", "")).strip()
        if not clean_dn or not clean_dn.lower().endswith(f",{base_dn.lower()}"):
            return {"ok": False, "error": "Distinguished Name do grupo fora do domínio."}

        entries = _run_ldbsearch(
            [
                "-b",
                clean_dn,
                "-s",
                "base",
                "(objectClass=group)",
                "dn",
                "cn",
                "sAMAccountName",
                "description",
                "mail",
                "member",
                "memberOf",
                "isCriticalSystemObject",
            ]
        )
        if not entries:
            return {"ok": False, "error": "Grupo não encontrado no Samba 4 AD DC."}

        entry = entries[0]
        current_sam = (entry.get("samaccountname") or [""])[0].strip()
        is_critical = (entry.get("iscriticalsystemobject") or [""])[0].strip().upper() == "TRUE"
        is_system_group = is_critical or f",cn=builtin,{base_dn.lower()}" in clean_dn.lower()

        new_sam = str(req.get("samAccountName", current_sam)).strip()
        if not re.match(r"^[a-zA-Z0-9][a-zA-Z0-9._ -]{0,63}$", new_sam):
            return {"ok": False, "error": "Nome do grupo (pré-Windows 2000) inválido."}

        if is_system_group and new_sam.lower() != current_sam.lower():
            return {"ok": False, "error": f"Não é permitido alterar o identificador do grupo protegido '{current_sam}'."}

        if new_sam.lower() != current_sam.lower():
            dup_sam = _run_ldbsearch(["-b", base_dn, "-s", "sub", f"(sAMAccountName={new_sam})", "dn"])
            if dup_sam and (dup_sam[0].get("dn") or [""])[0].strip().lower() != clean_dn.lower():
                return {"ok": False, "error": f"Já existe um objeto com o nome '{new_sam}' no domínio."}

        attr_map = [
            ("sAMAccountName", "samaccountname", new_sam),
            ("description", "description", str(req.get("description", "")).strip()),
            ("mail", "mail", str(req.get("email", "")).strip()),
        ]
        ldif_ops: list[str] = []
        for ldap_attr, entry_key, new_val in attr_map:
            old_val = (entry.get(entry_key) or [""])[0]
            if new_val == old_val:
                continue
            if new_val:
                ldif_ops.append(f"replace: {ldap_attr}\n{_ldif_attr(ldap_attr, new_val)}")
            elif old_val:
                ldif_ops.append(f"delete: {ldap_attr}")

        if ldif_ops:
            ldif_body = "\n-\n".join(ldif_ops)
            _run_ldbmodify(f"{_ldif_attr('dn', clean_dn)}\nchangetype: modify\n{ldif_body}\n")

        samba_tool_bin = _resolve_samba_tool()
        raw_member_dns = req.get("memberDns")
        if isinstance(raw_member_dns, list):
            if not samba_tool_bin:
                return {"ok": False, "error": "Binário 'samba-tool' não encontrado para atualizar membros."}
            current_members = {m.strip().lower(): m.strip() for m in (entry.get("member") or []) if m.strip()}
            desired_members: dict[str, str] = {}
            for raw_m in raw_member_dns:
                m_dn = str(raw_m).strip()
                if not m_dn or not m_dn.lower().endswith(f",{base_dn.lower()}"):
                    continue
                if m_dn.lower() == clean_dn.lower():
                    return {"ok": False, "error": "Não é permitido adicionar um grupo como membro de si mesmo."}
                desired_members[m_dn.lower()] = m_dn

            to_add = [dn for k, dn in desired_members.items() if k not in current_members]
            to_remove = [dn for k, dn in current_members.items() if k not in desired_members]

            protected_admin_groups = {"domain admins", "enterprise admins", "schema admins", "administrators"}
            for m_dn in to_remove:
                principal = _resolve_principal_by_dn(m_dn)
                m_sam = principal["samAccountName"]
                if current_sam.lower() in protected_admin_groups and m_sam.lower() == "administrator":
                    return {
                        "ok": False,
                        "error": f"Por segurança, não é permitido remover 'Administrator' do grupo '{current_sam}'.",
                    }
                rem_res = subprocess.run(
                    [samba_tool_bin, "group", "removemembers", new_sam, m_sam],
                    capture_output=True,
                    text=True,
                    timeout=15,
                    check=False,
                )
                if rem_res.returncode != 0:
                    err_msg = (rem_res.stderr or rem_res.stdout or "").strip()
                    return {"ok": False, "error": err_msg or f"Falha ao remover '{m_sam}' do grupo."}

            for m_dn in to_add:
                principal = _resolve_principal_by_dn(m_dn)
                m_sam = principal["samAccountName"]
                add_res = subprocess.run(
                    [samba_tool_bin, "group", "addmembers", new_sam, m_sam],
                    capture_output=True,
                    text=True,
                    timeout=15,
                    check=False,
                )
                if add_res.returncode != 0:
                    err_msg = (add_res.stderr or add_res.stdout or "").strip()
                    return {"ok": False, "error": err_msg or f"Falha ao adicionar '{m_sam}' ao grupo."}

        raw_member_of_dns = req.get("memberOfDns")
        if isinstance(raw_member_of_dns, list):
            if not samba_tool_bin:
                return {"ok": False, "error": "Binário 'samba-tool' não encontrado para atualizar grupos."}
            current_parents = {g.strip().lower(): g.strip() for g in (entry.get("memberof") or []) if g.strip()}
            desired_parents: dict[str, str] = {}
            for raw_g in raw_member_of_dns:
                g_dn = str(raw_g).strip()
                if not g_dn or not g_dn.lower().endswith(f",{base_dn.lower()}"):
                    continue
                if g_dn.lower() == clean_dn.lower():
                    return {"ok": False, "error": "Não é permitido adicionar um grupo como membro de si mesmo."}
                desired_parents[g_dn.lower()] = g_dn

            for g_dn in [dn for k, dn in desired_parents.items() if k not in current_parents]:
                g_sam = _resolve_group_sam_by_dn(g_dn)
                if not g_sam:
                    continue
                add_res = subprocess.run(
                    [samba_tool_bin, "group", "addmembers", g_sam, new_sam],
                    capture_output=True,
                    text=True,
                    timeout=15,
                    check=False,
                )
                if add_res.returncode != 0:
                    err_msg = (add_res.stderr or add_res.stdout or "").strip()
                    return {"ok": False, "error": err_msg or f"Falha ao adicionar grupo em '{g_sam}'."}

            for g_dn in [dn for k, dn in current_parents.items() if k not in desired_parents]:
                g_sam = _resolve_group_sam_by_dn(g_dn)
                if not g_sam:
                    continue
                rem_res = subprocess.run(
                    [samba_tool_bin, "group", "removemembers", g_sam, new_sam],
                    capture_output=True,
                    text=True,
                    timeout=15,
                    check=False,
                )
                if rem_res.returncode != 0:
                    err_msg = (rem_res.stderr or rem_res.stdout or "").strip()
                    return {"ok": False, "error": err_msg or f"Falha ao remover grupo de '{g_sam}'."}

        return _get_ad_group_details(clean_dn)
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _delete_ad_group(raw_dn: str) -> dict[str, object]:
    """Exclui um grupo real no Samba 4 AD DC (bloqueando grupos internos/críticos e grupos primários)."""
    try:
        _, _, base_dn = _get_ad_domain_info()
        clean_dn = raw_dn.strip()
        lower_dn = clean_dn.lower()

        if not clean_dn or not lower_dn.endswith(f",{base_dn.lower()}"):
            return {"ok": False, "error": "Distinguished Name do grupo fora do domínio."}

        if f",cn=builtin,{base_dn.lower()}" in lower_dn or f",ou=domain controllers,{base_dn.lower()}" in lower_dn:
            return {
                "ok": False,
                "error": "Não é permitido excluir grupos internos (Builtin) ou de Controladores de Domínio.",
            }

        entries = _run_ldbsearch(
            [
                "-b",
                clean_dn,
                "-s",
                "base",
                "(objectClass=group)",
                "dn",
                "cn",
                "sAMAccountName",
                "isCriticalSystemObject",
                "primaryGroupToken",
            ]
        )
        if not entries:
            return {"ok": False, "error": "Grupo não encontrado no Samba 4 AD DC."}

        entry = entries[0]
        grp_cn = (entry.get("cn") or [""])[0].strip()
        grp_sam = (entry.get("samaccountname") or [""])[0].strip()
        is_critical = (entry.get("iscriticalsystemobject") or [""])[0].strip().upper() == "TRUE"
        primary_token = (entry.get("primarygrouptoken") or [""])[0].strip()

        protected_groups = {
            "domain admins",
            "enterprise admins",
            "schema admins",
            "administrators",
            "account operators",
            "server operators",
            "backup operators",
            "print operators",
            "replicator",
            "guests",
            "users",
            "krbtgt",
            "dnsadmins",
            "dnsupdateproxy",
            "domain users",
            "domain guests",
            "domain computers",
            "domain controllers",
            "cert publishers",
            "ras and ias servers",
            "group policy creator owners",
            "read-only domain controllers",
            "enterprise read-only domain controllers",
            "allowed rodc password replication group",
            "denied rodc password replication group",
            "cloneable domain controllers",
            "protected users",
            "key admins",
            "enterprise key admins",
        }
        if (
            is_critical
            or grp_sam.lower() in protected_groups
            or grp_cn.lower() in protected_groups
        ):
            return {
                "ok": False,
                "error": f"O grupo '{grp_cn or grp_sam}' é protegido pelo sistema e não pode ser excluído.",
            }

        if primary_token and primary_token.isdigit():
            primary_holders = _run_ldbsearch(
                ["-b", base_dn, "-s", "sub", f"(&(objectClass=user)(primaryGroupID={primary_token}))", "dn"]
            )
            if primary_holders:
                return {
                    "ok": False,
                    "error": f"Não é permitido excluir o grupo '{grp_cn or grp_sam}' porque ele é o grupo primário de uma ou mais contas do domínio.",
                }

        samba_tool_bin = _resolve_samba_tool()
        target_name = grp_sam or grp_cn
        if samba_tool_bin and target_name:
            res = subprocess.run(
                [samba_tool_bin, "group", "delete", target_name],
                capture_output=True,
                text=True,
                timeout=20,
                check=False,
            )
            if res.returncode == 0:
                return {
                    "ok": True,
                    "deletedDn": clean_dn,
                    "name": grp_cn or target_name,
                    "samAccountName": grp_sam,
                }
            tool_err = (res.stderr or res.stdout or "").strip()
        else:
            tool_err = ""

        ldbdel_bin = shutil.which("ldbdel") or "/usr/bin/ldbdel"
        if not Path(ldbdel_bin).is_file():
            return {"ok": False, "error": tool_err or "Falha ao excluir grupo: samba-tool/ldbdel indisponível."}

        del_res = subprocess.run(
            [ldbdel_bin, "-H", "/var/lib/samba/private/sam.ldb", clean_dn],
            capture_output=True,
            text=True,
            timeout=15,
            check=False,
        )
        if del_res.returncode != 0:
            err_msg = (del_res.stderr or del_res.stdout or "").strip()
            return {"ok": False, "error": err_msg or tool_err or f"ldbdel falhou ao remover grupo (código {del_res.returncode})."}

        return {
            "ok": True,
            "deletedDn": clean_dn,
            "name": grp_cn or target_name,
            "samAccountName": grp_sam,
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _load_validated_computer_entry(
    raw_dn: str, *, require_non_dc: bool = False
) -> tuple[str, str, dict[str, list[str]], bool] | dict[str, object]:
    """Valida DN de computador no domínio e carrega seus atributos do Samba 4 AD DC."""
    _, _, base_dn = _get_ad_domain_info()
    clean_dn = raw_dn.strip()
    lower_dn = clean_dn.lower()

    if not clean_dn or not lower_dn.endswith(f",{base_dn.lower()}"):
        return {"ok": False, "error": "Distinguished Name do computador fora do domínio."}

    entries = _run_ldbsearch(
        [
            "-b",
            clean_dn,
            "-s",
            "base",
            "(objectClass=computer)",
            "dn",
            "cn",
            "sAMAccountName",
            "dNSHostName",
            "description",
            "location",
            "operatingSystem",
            "operatingSystemVersion",
            "operatingSystemServicePack",
            "userAccountControl",
            "primaryGroupID",
            "memberOf",
            "servicePrincipalName",
            "serverReferenceBL",
            "whenCreated",
            "whenChanged",
        ]
    )
    if not entries:
        return {"ok": False, "error": "Computador não encontrado no Samba 4 AD DC."}

    entry = entries[0]
    uac_raw = (entry.get("useraccountcontrol") or ["0"])[0].strip()
    try:
        uac = int(uac_raw)
    except ValueError:
        uac = 0

    is_dc = (
        f",ou=domain controllers,{base_dn.lower()}" in lower_dn
        or (uac & 0x2000) != 0
        or bool(entry.get("serverreferencebl"))
    )
    if require_non_dc and is_dc:
        return {
            "ok": False,
            "error": "Não é permitido executar esta operação em um Controlador de Domínio (Domain Controller).",
        }

    return base_dn, clean_dn, entry, is_dc


def _build_default_computer_spns(comp_cn: str, dns_host: str) -> list[str]:
    """Constrói os SPNs padrão de uma estação ingressada no domínio caso não haja backup prévio."""
    candidates: list[str] = []
    for prefix in ("HOST", "RestrictedKrbHost"):
        if comp_cn:
            candidates.append(f"{prefix}/{comp_cn}")
        if dns_host:
            candidates.append(f"{prefix}/{dns_host}")
    deduped: list[str] = []
    seen: set[str] = set()
    for spn in candidates:
        low = spn.lower()
        if low not in seen:
            seen.add(low)
            deduped.append(spn)
    return deduped


def _extract_ldif_b64_fields(raw_ldif: str, target_fields: set[str]) -> dict[str, str]:
    """Extrai valores base64 (::) de saída LDIF sem tentar decodificar bytes binários como UTF-8."""
    unfolded_lines: list[str] = []
    for raw_line in raw_ldif.splitlines():
        if raw_line.startswith(" ") and unfolded_lines:
            unfolded_lines[-1] += raw_line[1:]
        else:
            unfolded_lines.append(raw_line)

    wanted = {f.lower() for f in target_fields}
    result: dict[str, str] = {}
    for line in unfolded_lines:
        if ":: " in line:
            key, val = line.split(":: ", 1)
            low_key = key.strip().lower()
            if low_key in wanted:
                result[low_key] = val.strip()
    return result


def _run_ldbmodify_with_controls(ldif_text: str, controls: list[str]) -> None:
    """Executa ldbmodify contra sam.ldb passando controles LDB específicos (ex.: bypass_password_hash)."""
    sam_ldb = Path("/var/lib/samba/private/sam.ldb")
    if not sam_ldb.exists():
        raise RuntimeError("Samba 4 AD DC ainda não foi promovido neste servidor.")
    ldb_bin = shutil.which("ldbmodify") or "/usr/bin/ldbmodify"
    if not Path(ldb_bin).is_file():
        raise RuntimeError("Utilitário 'ldbmodify' (ldb-tools) não encontrado no servidor.")
    cmd = [ldb_bin, "-H", str(sam_ldb)]
    for ctrl in controls:
        cmd.extend(["--controls", ctrl])
    res = subprocess.run(
        cmd,
        input=ldif_text,
        capture_output=True,
        text=True,
        timeout=15,
        check=False,
    )
    if res.returncode != 0:
        err_msg = (res.stderr or res.stdout or "").strip()
        raise RuntimeError(err_msg or f"ldbmodify falhou com código {res.returncode}.")


def _read_computer_trust_secrets(samba_tool_bin: str, target_name: str) -> dict[str, str]:
    """Lê unicodePwd e supplementalCredentials em base64 via samba-tool user getpassword."""
    res = subprocess.run(
        [
            samba_tool_bin,
            "user",
            "getpassword",
            target_name,
            "--attributes=unicodePwd,supplementalCredentials",
        ],
        capture_output=True,
        text=True,
        timeout=15,
        check=False,
    )
    if res.returncode != 0:
        err_msg = (res.stderr or res.stdout or "").strip()
        raise RuntimeError(err_msg or f"samba-tool user getpassword falhou (código {res.returncode}).")
    return _extract_ldif_b64_fields(res.stdout, {"unicodePwd", "supplementalCredentials"})


def _set_ad_computer_status(
    *,
    raw_dn: str,
    enabled: bool,
    restore_trust: dict[str, object] | None = None,
    restore_spns: list[object] | None = None,
) -> dict[str, object]:
    """Ativa ou desativa uma conta de computador no Samba 4 AD DC com backup/restauração reversível da chave de confiança."""
    try:
        loaded = _load_validated_computer_entry(raw_dn, require_non_dc=True)
        if isinstance(loaded, dict):
            return loaded
        _, clean_dn, entry, _ = loaded

        comp_cn = (entry.get("cn") or [""])[0].strip()
        comp_sam = (entry.get("samaccountname") or [""])[0].strip()
        dns_host = (entry.get("dnshostname") or [""])[0].strip()
        existing_spns = [
            s.strip() for s in (entry.get("serviceprincipalname") or []) if s and s.strip()
        ]
        target_name = comp_sam or comp_cn

        samba_tool_bin = _resolve_samba_tool()
        if not samba_tool_bin or not target_name:
            return {"ok": False, "error": "Utilitário samba-tool ou sAMAccountName indisponível."}

        if not enabled:
            # 1. Backup obrigatório da chave de confiança atual antes de desativar/rotacionar
            secrets_b64 = _read_computer_trust_secrets(samba_tool_bin, target_name)
            unicode_pwd_b64 = secrets_b64.get("unicodepwd", "")
            supp_creds_b64 = secrets_b64.get("supplementalcredentials", "")
            if not unicode_pwd_b64:
                return {
                    "ok": False,
                    "error": "Não foi possível obter unicodePwd da conta de computador para backup seguro.",
                }

            pwd_last_set_entries = _run_ldbsearch(
                ["-b", clean_dn, "-s", "base", "(objectClass=computer)", "pwdLastSet"]
            )
            pwd_last_set = (
                (pwd_last_set_entries[0].get("pwdlastset") or [""])[0].strip()
                if pwd_last_set_entries
                else ""
            )

            # 2. Rotaciona unicodePwd com senha aleatória forte para derrubar imediatamente Netlogon/Kerberos no Samba 4
            random_secret = f"{secrets.token_urlsafe(24)}Aa1!"
            pw_res = subprocess.run(
                [samba_tool_bin, "user", "setpassword", target_name, f"--newpassword={random_secret}"],
                capture_output=True,
                text=True,
                timeout=20,
                check=False,
            )
            if pw_res.returncode != 0:
                err_msg = (pw_res.stderr or pw_res.stdout or "").strip()
                return {
                    "ok": False,
                    "error": err_msg or f"Falha ao rotacionar senha da máquina ao desativar (código {pw_res.returncode}).",
                }

            # 3. Marca bit 0x2 (ADS_UF_ACCOUNTDISABLE) por último e confirma no sam.ldb
            res = subprocess.run(
                [samba_tool_bin, "user", "disable", target_name],
                capture_output=True,
                text=True,
                timeout=15,
                check=False,
            )
            if res.returncode != 0:
                err_msg = (res.stderr or res.stdout or "").strip()
                return {
                    "ok": False,
                    "error": err_msg or f"samba-tool user disable falhou (código {res.returncode}).",
                }

            # 4. Suspende SPNs também no sam.ldb
            if existing_spns:
                try:
                    _run_ldbmodify(
                        f"{_ldif_attr('dn', clean_dn)}\nchangetype: modify\ndelete: servicePrincipalName\n"
                    )
                except Exception:
                    pass

            # 5. Verificação final obrigatória de userAccountControl no sam.ldb
            verify_entries = _run_ldbsearch(
                ["-b", clean_dn, "-s", "base", "(objectClass=computer)", "userAccountControl"]
            )
            verified_uac = int((verify_entries[0].get("useraccountcontrol") or ["0"])[0]) if verify_entries else 0
            if (verified_uac & 0x2) == 0:
                return {
                    "ok": False,
                    "error": f"userAccountControl não refletiu o bloqueio (0x2) no sam.ldb (valor atual: {verified_uac}).",
                }

            return {
                "ok": True,
                "dn": clean_dn,
                "name": comp_cn or target_name,
                "samAccountName": comp_sam,
                "enabled": False,
                "trustBackup": {
                    "unicodePwdB64": unicode_pwd_b64,
                    "supplementalCredentialsB64": supp_creds_b64,
                    "pwdLastSet": pwd_last_set,
                    "spns": existing_spns,
                },
            }

        # Reativação (enabled = True)
        res = subprocess.run(
            [samba_tool_bin, "user", "enable", target_name],
            capture_output=True,
            text=True,
            timeout=15,
            check=False,
        )
        if res.returncode != 0:
            err_msg = (res.stderr or res.stdout or "").strip()
            return {
                "ok": False,
                "error": err_msg or f"samba-tool user enable falhou (código {res.returncode}).",
            }

        verify_entries = _run_ldbsearch(
            ["-b", clean_dn, "-s", "base", "(objectClass=computer)", "userAccountControl"]
        )
        verified_uac = int((verify_entries[0].get("useraccountcontrol") or ["0"])[0]) if verify_entries else 0
        if (verified_uac & 0x2) != 0:
            return {
                "ok": False,
                "error": "userAccountControl não refletiu a reativação no sam.ldb.",
            }

        # Limpa eventual lockoutTime acumulado
        try:
            _run_ldbmodify(
                f"{_ldif_attr('dn', clean_dn)}\nchangetype: modify\nreplace: lockoutTime\nlockoutTime: 0\n"
            )
        except Exception:
            pass

        # Restaura unicodePwd + supplementalCredentials + pwdLastSet usando DSDB_CONTROL_BYPASS_PASSWORD_HASH_OID
        trust_data = restore_trust if isinstance(restore_trust, dict) else {}
        unicode_b64 = str(trust_data.get("unicodePwdB64") or "").strip()
        supp_b64 = str(trust_data.get("supplementalCredentialsB64") or "").strip()
        saved_pwd_last_set = str(trust_data.get("pwdLastSet") or "").strip()

        if unicode_b64:
            mods = [f"replace: unicodePwd\nunicodePwd:: {unicode_b64}"]
            if supp_b64:
                mods.append(f"replace: supplementalCredentials\nsupplementalCredentials:: {supp_b64}")
            if saved_pwd_last_set and saved_pwd_last_set.isdigit():
                mods.append(f"replace: pwdLastSet\npwdLastSet: {saved_pwd_last_set}")

            ldif_restore = f"{_ldif_attr('dn', clean_dn)}\nchangetype: modify\n" + "\n-\n".join(mods) + "\n"
            _run_ldbmodify_with_controls(
                ldif_restore,
                ["local_oid:1.3.6.1.4.1.7165.4.3.12:0"],
            )

            # Confirma byte-a-byte que unicodePwd foi restaurado no sam.ldb
            verified_secrets = _read_computer_trust_secrets(samba_tool_bin, target_name)
            if verified_secrets.get("unicodepwd", "") != unicode_b64:
                return {
                    "ok": False,
                    "error": "A conta foi habilitada, mas a restauração de unicodePwd no sam.ldb não pôde ser confirmada.",
                }

        # Restaura SPNs (do trustBackup, restore_spns legado ou padrão)
        spn_candidates: list[object] = []
        if isinstance(trust_data.get("spns"), list):
            spn_candidates.extend(trust_data.get("spns") or [])
        if restore_spns:
            spn_candidates.extend(restore_spns)

        cleaned_restore: list[str] = []
        seen_restore: set[str] = set()
        for item in spn_candidates:
            spn_val = str(item or "").strip()
            if not spn_val or any(ch in spn_val for ch in ("\r", "\n", "\x00")):
                continue
            low = spn_val.lower()
            if low not in seen_restore:
                seen_restore.add(low)
                cleaned_restore.append(spn_val)

        if not cleaned_restore and not existing_spns:
            cleaned_restore = _build_default_computer_spns(comp_cn, dns_host)

        existing_lower = {s.lower() for s in existing_spns}
        missing_spns = [s for s in cleaned_restore if s.lower() not in existing_lower]
        if missing_spns:
            spn_lines = "\n".join(_ldif_attr("servicePrincipalName", s) for s in missing_spns)
            _run_ldbmodify(
                f"{_ldif_attr('dn', clean_dn)}\nchangetype: modify\nadd: servicePrincipalName\n{spn_lines}\n"
            )

        return {
            "ok": True,
            "dn": clean_dn,
            "name": comp_cn or target_name,
            "samAccountName": comp_sam,
            "enabled": True,
            "trustRestored": bool(unicode_b64),
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _reset_ad_computer_account(raw_dn: str) -> dict[str, object]:
    """Redefine a senha da conta de computador para o padrão inicial do AD (preservando SID, OU e grupos)."""
    try:
        loaded = _load_validated_computer_entry(raw_dn, require_non_dc=True)
        if isinstance(loaded, dict):
            return loaded
        _, clean_dn, entry, _ = loaded

        comp_cn = (entry.get("cn") or [""])[0].strip()
        comp_sam = (entry.get("samaccountname") or [""])[0].strip()
        target_name = comp_sam or comp_cn
        if not target_name:
            return {"ok": False, "error": "Conta de computador sem sAMAccountName ou CN válido."}

        samba_tool_bin = _resolve_samba_tool()
        if not samba_tool_bin:
            return {"ok": False, "error": "Utilitário samba-tool indisponível para redefinir a conta de computador."}

        base_machine_name = (comp_cn or comp_sam.rstrip("$")).strip()
        initial_password = base_machine_name[:14].lower()
        if not initial_password:
            return {"ok": False, "error": "Não foi possível derivar a senha inicial padrão da máquina."}

        res = subprocess.run(
            [samba_tool_bin, "user", "setpassword", target_name, f"--newpassword={initial_password}"],
            capture_output=True,
            text=True,
            timeout=20,
            check=False,
        )
        if res.returncode != 0:
            err_msg = (res.stderr or res.stdout or "").strip()
            return {
                "ok": False,
                "error": err_msg or f"samba-tool user setpassword falhou (código {res.returncode}).",
            }

        # Limpa eventual lockoutTime residual para permitir novo ingresso ao domínio
        try:
            _run_ldbmodify(
                f"{_ldif_attr('dn', clean_dn)}\nchangetype: modify\nreplace: lockoutTime\nlockoutTime: 0\n"
            )
        except Exception:
            pass

        return {
            "ok": True,
            "dn": clean_dn,
            "name": comp_cn or target_name,
            "samAccountName": comp_sam,
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _get_ad_computer_details(raw_dn: str) -> dict[str, object]:
    """Retorna detalhes completos e participação em grupos de um computador no Samba 4 AD DC."""
    try:
        loaded = _load_validated_computer_entry(raw_dn, require_non_dc=False)
        if isinstance(loaded, dict):
            return loaded
        base_dn, clean_dn, entry, is_dc = loaded

        comp_cn = (entry.get("cn") or [""])[0].strip()
        comp_sam = (entry.get("samaccountname") or [""])[0].strip()
        dns_host = (entry.get("dnshostname") or [""])[0].strip()
        description = (entry.get("description") or [""])[0].strip()
        location = (entry.get("location") or [""])[0].strip()
        os_name = (entry.get("operatingsystem") or [""])[0].strip()
        os_version = (entry.get("operatingsystemversion") or [""])[0].strip()
        os_sp = (entry.get("operatingsystemservicepack") or [""])[0].strip()
        when_created = (entry.get("whencreated") or [""])[0].strip()
        when_changed = (entry.get("whenchanged") or [""])[0].strip()
        primary_gid = (entry.get("primarygroupid") or ["515"])[0].strip()

        uac_raw = (entry.get("useraccountcontrol") or ["4096"])[0].strip()
        try:
            uac = int(uac_raw)
        except ValueError:
            uac = 4096
        enabled = (uac & 0x2) == 0

        primary_group = _resolve_primary_group(base_dn, primary_gid)
        if not primary_group and primary_gid == "515":
            primary_group = {"dn": f"CN=Domain Computers,CN=Users,{base_dn}", "name": "Domain Computers"}
        elif not primary_group and primary_gid == "516":
            primary_group = {"dn": f"CN=Domain Controllers,CN=Users,{base_dn}", "name": "Domain Controllers"}

        member_of: list[dict[str, object]] = []
        seen_dns: set[str] = set()
        if primary_group:
            seen_dns.add(primary_group["dn"].lower())
            member_of.append({
                "dn": primary_group["dn"],
                "name": primary_group["name"],
                "isPrimary": True,
            })

        for group_dn in entry.get("memberof") or []:
            g_dn = group_dn.strip()
            if not g_dn or g_dn.lower() in seen_dns:
                continue
            seen_dns.add(g_dn.lower())
            g_entries = _run_ldbsearch(["-b", g_dn, "-s", "base", "(objectClass=group)", "cn", "sAMAccountName"])
            g_name = g_dn.split(",", 1)[0].replace("CN=", "", 1)
            if g_entries:
                g_name = ((g_entries[0].get("cn") or g_entries[0].get("samaccountname") or [g_name])[0]).strip()
            member_of.append({"dn": g_dn, "name": g_name, "isPrimary": False})

        return {
            "ok": True,
            "computer": {
                "dn": clean_dn,
                "name": comp_cn or comp_sam.rstrip("$"),
                "samAccountName": comp_sam,
                "dnsHostName": dns_host,
                "description": description,
                "location": location,
                "operatingSystem": os_name,
                "operatingSystemVersion": os_version,
                "operatingSystemServicePack": os_sp,
                "enabled": enabled,
                "isDomainController": is_dc,
                "primaryGroupId": primary_gid,
                "primaryGroupDn": primary_group["dn"] if primary_group else "",
                "primaryGroupName": primary_group["name"] if primary_group else "",
                "memberOf": member_of,
                "whenCreated": when_created,
                "whenChanged": when_changed,
            },
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _update_ad_computer(req: dict[str, object]) -> dict[str, object]:
    """Atualiza descrição, localização e grupos (Membro de) de um computador no Samba 4 AD DC."""
    try:
        raw_dn = str(req.get("dn", ""))
        loaded = _load_validated_computer_entry(raw_dn, require_non_dc=False)
        if isinstance(loaded, dict):
            return loaded
        base_dn, clean_dn, entry, is_dc = loaded

        comp_cn = (entry.get("cn") or [""])[0].strip()
        comp_sam = (entry.get("samaccountname") or [""])[0].strip()
        primary_gid = (entry.get("primarygroupid") or ["515"])[0].strip()
        primary_group = _resolve_primary_group(base_dn, primary_gid)
        primary_dn_lower = primary_group["dn"].lower() if primary_group else ""

        new_desc = str(req.get("description", "")).strip() if "description" in req else None
        new_loc = str(req.get("location", "")).strip() if "location" in req else None

        ldif_mods: list[str] = []
        for attr_name, new_val, old_key in [
            ("description", new_desc, "description"),
            ("location", new_loc, "location"),
        ]:
            if new_val is None:
                continue
            old_val = (entry.get(old_key) or [""])[0].strip()
            if new_val == old_val:
                continue
            if new_val:
                ldif_mods.append(f"replace: {attr_name}\n{_ldif_attr(attr_name, new_val)}")
            elif old_val:
                ldif_mods.append(f"delete: {attr_name}")

        if ldif_mods:
            ldif_body = f"{_ldif_attr('dn', clean_dn)}\nchangetype: modify\n" + "\n-\n".join(ldif_mods) + "\n"
            _run_ldbmodify(ldif_body)

        if "memberOfDns" in req and isinstance(req.get("memberOfDns"), list):
            if is_dc:
                return {
                    "ok": False,
                    "error": "Não é permitido alterar os grupos de um Controlador de Domínio (Domain Controller).",
                }
            samba_tool_bin = _resolve_samba_tool()
            if not samba_tool_bin:
                return {"ok": False, "error": "samba-tool indisponível para atualizar grupos do computador."}
            if not comp_sam:
                return {"ok": False, "error": "Computador sem sAMAccountName válido para associação de grupos."}

            desired_dns: dict[str, str] = {}
            for raw_g_dn in req.get("memberOfDns") or []:
                g_dn = str(raw_g_dn).strip()
                if not g_dn:
                    continue
                if not g_dn.lower().endswith(f",{base_dn.lower()}"):
                    return {"ok": False, "error": f"Grupo fora do domínio: {g_dn}"}
                if g_dn.lower() == primary_dn_lower:
                    continue
                desired_dns[g_dn.lower()] = g_dn

            current_dns: dict[str, str] = {}
            for raw_g_dn in entry.get("memberof") or []:
                g_dn = raw_g_dn.strip()
                if g_dn and g_dn.lower() != primary_dn_lower:
                    current_dns[g_dn.lower()] = g_dn

            for g_lower, g_dn in desired_dns.items():
                if g_lower not in current_dns:
                    grp_sam = _resolve_group_sam_by_dn(g_dn)
                    if not grp_sam:
                        return {"ok": False, "error": f"Grupo não encontrado: {g_dn}"}
                    res = subprocess.run(
                        [samba_tool_bin, "group", "addmembers", grp_sam, comp_sam],
                        capture_output=True,
                        text=True,
                        timeout=15,
                        check=False,
                    )
                    if res.returncode != 0:
                        err_msg = (res.stderr or res.stdout or "").strip()
                        return {"ok": False, "error": err_msg or f"Falha ao adicionar computador ao grupo {grp_sam}."}

            for g_lower, g_dn in current_dns.items():
                if g_lower not in desired_dns:
                    grp_sam = _resolve_group_sam_by_dn(g_dn)
                    if not grp_sam:
                        continue
                    res = subprocess.run(
                        [samba_tool_bin, "group", "removemembers", grp_sam, comp_sam],
                        capture_output=True,
                        text=True,
                        timeout=15,
                        check=False,
                    )
                    if res.returncode != 0:
                        err_msg = (res.stderr or res.stdout or "").strip()
                        return {"ok": False, "error": err_msg or f"Falha ao remover computador do grupo {grp_sam}."}

        return {
            "ok": True,
            "dn": clean_dn,
            "name": comp_cn or comp_sam.rstrip("$"),
            "samAccountName": comp_sam,
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


# ==============================================================================
# Samba Internal DNS — Helpers e Actions Seguras (V1)
# ==============================================================================

_DNS_ZONE_RE = re.compile(
    r"^(?=.{1,253}$)(?:[a-zA-Z0-9_](?:[a-zA-Z0-9_-]{0,61}[a-zA-Z0-9_])?\.)+"
    r"[a-zA-Z0-9-]{2,63}$"
)
_DNS_REVERSE_ZONE_RE = re.compile(
    r"^(?:\d{1,3}\.){1,3}in-addr\.arpa$",
    re.IGNORECASE,
)
_DNS_RECORD_NAME_RE = re.compile(
    r"^(?:@|\*|(?:[a-zA-Z0-9_*](?:[a-zA-Z0-9_*-]{0,61}[a-zA-Z0-9_*])?"
    r"(?:\.[a-zA-Z0-9_*](?:[a-zA-Z0-9_*-]{0,61}[a-zA-Z0-9_*])?)*))$",
)
_DNS_FQDN_TARGET_RE = re.compile(
    r"^(?=.{1,253}$)[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?"
    r"(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*\.?$"
)
_DNS_MUTABLE_TYPES = {"A", "CNAME", "PTR", "MX", "TXT"}
_DNS_PROTECTED_TYPES = {"SOA", "NS", "SRV"}
_DNS_AD_CRITICAL_PREFIXES = ("_ldap.", "_kerberos.", "_kpasswd.", "_gc.", "_msdcs.", "gc._msdcs")


def _validate_dns_zone_name(raw_zone: str) -> str:
    zone = raw_zone.strip().rstrip(".").lower()
    if not zone or zone.startswith("-") or any(ch in zone for ch in ("\r", "\n", "\0", " ", ";", "|", "&")):
        raise ValueError("Nome de zona DNS inválido.")
    if zone.endswith(".in-addr.arpa"):
        if not _DNS_REVERSE_ZONE_RE.match(zone):
            raise ValueError("Nome de zona reversa inválido. Use o padrão ex.: 1.168.192.in-addr.arpa.")
        octets = zone.replace(".in-addr.arpa", "").split(".")
        for oct_str in octets:
            val = int(oct_str)
            if val < 0 or val > 255:
                raise ValueError("Octeto inválido na zona reversa.")
        return zone
    if not _DNS_ZONE_RE.match(zone):
        raise ValueError("Nome de zona DNS inválido.")
    return zone


def _validate_dns_record_name(raw_name: str, zone: str) -> str:
    name = raw_name.strip()
    if not name:
        name = "@"
    if name.startswith("-") or any(ch in name for ch in ("\r", "\n", "\0", " ", ";", "|", "&", "$", "`")):
        raise ValueError("Nome de registro DNS inválido.")
    if len(name) > 253 or not _DNS_RECORD_NAME_RE.match(name):
        raise ValueError("Formato de nome de registro DNS inválido.")
    if zone.endswith(".in-addr.arpa") and name != "@":
        parts = name.split(".")
        if not all(part.isdigit() and 0 <= int(part) <= 255 for part in parts):
            raise ValueError("Em zonas reversas, o nome do registro PTR deve conter apenas octetos numéricos (0-255).")
    return name


def _validate_dns_record_payload(
    rec_type: str,
    zone: str,
    name: str,
    raw_data: str,
    priority: object = None,
) -> tuple[str, int | None]:
    data = raw_data.strip()
    if not data or any(ch in data for ch in ("\r", "\n", "\0")):
        raise ValueError("Valor/destino do registro DNS inválido.")

    if rec_type == "A":
        if data.startswith("-"):
            raise ValueError("Endereço IPv4 inválido.")
        try:
            ip_obj = ipaddress.IPv4Address(data)
        except ValueError as exc:
            raise ValueError("Endereço IPv4 inválido para registro A.") from exc
        if ip_obj.is_unspecified or ip_obj.is_multicast or ip_obj.is_loopback:
            raise ValueError("Endereço IPv4 não permitido (loopback, multicast ou 0.0.0.0).")
        return str(ip_obj), None

    if rec_type == "CNAME":
        if name == "@":
            raise ValueError("Não é permitido criar registro CNAME na raiz (@) da zona.")
        if data.startswith("-") or not _DNS_FQDN_TARGET_RE.match(data):
            raise ValueError("Destino FQDN inválido para registro CNAME.")
        return data.rstrip("."), None

    if rec_type == "PTR":
        if not zone.endswith(".in-addr.arpa"):
            raise ValueError("Registros PTR devem ser criados em uma Zona de Pesquisa Inversa (in-addr.arpa).")
        if name == "@":
            raise ValueError("Informe o octeto do host para o registro PTR (ex.: 50).")
        if data.startswith("-") or not _DNS_FQDN_TARGET_RE.match(data):
            raise ValueError("Hostname FQDN de destino inválido para registro PTR.")
        return data.rstrip("."), None

    if rec_type == "MX":
        if data.startswith("-") or not _DNS_FQDN_TARGET_RE.match(data):
            raise ValueError("Servidor de e-mail FQDN inválido para registro MX.")
        try:
            prio = int(priority) if priority is not None else 10
        except (TypeError, ValueError) as exc:
            raise ValueError("Prioridade MX inválida.") from exc
        if prio < 0 or prio > 65535:
            raise ValueError("Prioridade MX deve estar entre 0 e 65535.")
        return data.rstrip("."), prio

    if rec_type == "TXT":
        if len(data) > 255:
            raise ValueError("Registro TXT excede o limite de 255 caracteres.")
        clean_txt = data.strip('"').strip()
        if not clean_txt:
            raise ValueError("Texto do registro TXT não pode ser vazio.")
        return clean_txt, None

    raise ValueError(f"Tipo de registro não suportado na V1: {rec_type}.")


def _get_dc_hostnames_lower() -> set[str]:
    """Obtém os nomes curtos/FQDN dos Controladores de Domínio no sam.ldb para proteção."""
    dc_names: set[str] = set()
    try:
        _, _, base_dn = _get_ad_domain_info()
        entries = _run_ldbsearch(
            [
                "-b",
                f"OU=Domain Controllers,{base_dn}",
                "-s",
                "one",
                "(objectClass=computer)",
                "cn",
                "dNSHostName",
            ]
        )
        for entry in entries:
            for val in entry.get("cn", []):
                if val.strip():
                    dc_names.add(val.strip().lower())
            for val in entry.get("dnshostname", []):
                if val.strip():
                    dc_names.add(val.strip().rstrip(".").lower())
    except Exception:
        pass
    host_short = socket.gethostname().split(".", 1)[0].strip().lower()
    if host_short:
        dc_names.add(host_short)
    return dc_names


def _is_protected_dns_zone(zone: str, domain_name: str) -> bool:
    z = zone.strip().rstrip(".").lower()
    dom = domain_name.strip().rstrip(".").lower()
    if not z:
        return True
    if z in {dom, f"_msdcs.{dom}", "rootdnsservers"}:
        return True
    if z.startswith("_msdcs.") or z in {"forestdnszones", "domaindnszones"}:
        return True
    return False


def _is_protected_dns_record(
    zone: str,
    name: str,
    rec_type: str,
    domain_name: str,
    dc_names: set[str],
) -> bool:
    z = zone.strip().rstrip(".").lower()
    n = (name or "@").strip().lower()
    t = rec_type.strip().upper()
    if t in _DNS_PROTECTED_TYPES:
        return True
    if z.startswith("_msdcs.") or z == f"_msdcs.{domain_name.lower()}":
        return True
    if n in {"_ldap", "_kerberos", "_kpasswd", "_gc", "_msdcs"} or n.startswith(_DNS_AD_CRITICAL_PREFIXES):
        return True
    if n in {"forestdnszones", "domaindnszones"}:
        return True
    if t == "A" and z == domain_name.lower():
        if n == "@" or n in dc_names:
            return True
    return False


def _run_samba_tool_dns(args: list[str], timeout_sec: int = 15) -> str:
    samba_bin = _resolve_samba_tool()
    if not samba_bin:
        raise RuntimeError("Binário 'samba-tool' não encontrado no servidor.")
    cmd = [samba_bin, "dns", *args, "-P"]
    res = subprocess.run(
        cmd,
        capture_output=True,
        text=True,
        timeout=timeout_sec,
        check=False,
    )
    if res.returncode != 0:
        err = (res.stderr or res.stdout or "").strip()
        raise RuntimeError(err or f"samba-tool dns falhou com código {res.returncode}.")
    return res.stdout or ""


def _parse_samba_dns_zones(raw_output: str) -> tuple[list[dict], list[dict]]:
    forward_zones: list[dict] = []
    reverse_zones: list[dict] = []
    current: dict[str, object] = {}

    def _flush() -> None:
        nonlocal current
        name = str(current.get("name") or "").strip().rstrip(".")
        if not name or name.lower() == "rootdnsservers":
            current = {}
            return
        is_reverse = bool(current.get("is_reverse")) or name.lower().endswith(".in-addr.arpa") or name.lower().endswith(".ip6.arpa")
        zone_obj = {
            "name": name,
            "kind": "reverse" if is_reverse else "forward",
            "backend": "SAMBA_INTERNAL",
            "is_ad_integrated": bool(current.get("is_ad_integrated", True)),
        }
        if is_reverse:
            reverse_zones.append(zone_obj)
        else:
            forward_zones.append(zone_obj)
        current = {}

    for line in raw_output.splitlines():
        stripped = line.strip()
        if not stripped:
            continue
        if stripped.startswith("pszZoneName"):
            _flush()
            _, val = stripped.split(":", 1)
            current["name"] = val.strip()
        elif stripped.startswith("fReverse"):
            _, val = stripped.split(":", 1)
            current["is_reverse"] = val.strip().upper() in {"TRUE", "1", "YES"}
        elif stripped.startswith("fDsIntegrated"):
            _, val = stripped.split(":", 1)
            current["is_ad_integrated"] = val.strip().upper() in {"TRUE", "1", "YES"}
    _flush()

    forward_zones.sort(key=lambda z: str(z["name"]).lower())
    reverse_zones.sort(key=lambda z: str(z["name"]).lower())
    return forward_zones, reverse_zones


def _parse_samba_dns_records(
    raw_output: str,
    zone: str,
    domain_name: str,
    dc_names: set[str],
) -> list[dict]:
    records: list[dict] = []
    current_name = "@"
    name_header_re = re.compile(r"^Name=([^,]*),\s*Records=\d+,\s*children=\d+", re.IGNORECASE)
    ttl_re = re.compile(r"ttl=(\d+)", re.IGNORECASE)

    for line in raw_output.splitlines():
        stripped = line.strip()
        if not stripped:
            continue
        m_name = name_header_re.match(stripped)
        if m_name:
            parsed_name = m_name.group(1).strip()
            current_name = parsed_name if parsed_name else "@"
            continue

        if ":" not in stripped:
            continue
        rec_type_raw, rest = stripped.split(":", 1)
        rec_type = rec_type_raw.strip().upper()
        if rec_type not in {"A", "AAAA", "CNAME", "MX", "NS", "TXT", "SRV", "PTR", "SOA"}:
            continue

        ttl_val = 900
        m_ttl = ttl_re.search(rest)
        if m_ttl:
            try:
                ttl_val = int(m_ttl.group(1))
            except ValueError:
                ttl_val = 900

        # Remove sufixo de metadados "(flags=..., serial=..., ttl=...)"
        value_part = re.sub(r"\(flags=.*\)$", "", rest.strip()).strip()
        if rec_type == "MX":
            # Formato Samba: "mail.empresa.local. (10)"
            m_mx = re.match(r"^(.*?)\s*\((\d+)\)\s*$", value_part)
            if m_mx:
                host = m_mx.group(1).strip().rstrip(".")
                prio = m_mx.group(2).strip()
                display_data = f"{prio} {host}"
            else:
                display_data = value_part.rstrip(".")
        elif rec_type in {"CNAME", "PTR", "NS"}:
            display_data = value_part.rstrip(".")
        elif rec_type == "TXT":
            display_data = value_part.strip().strip('"')
        else:
            display_data = value_part

        is_prot = _is_protected_dns_record(zone, current_name, rec_type, domain_name, dc_names)
        rec_id = f"{rec_type}:{current_name}:{display_data}"
        records.append(
            {
                "id": rec_id,
                "zone": zone,
                "name": current_name,
                "type": rec_type,
                "data": display_data,
                "ttl": ttl_val,
                "timestamp": "Estático / AD",
                "protected": is_prot,
            }
        )

    return records


def _detect_primary_ipv4() -> str:
    try:
        res = subprocess.run(
            ["ip", "-4", "-o", "addr", "show", "scope", "global"],
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
        )
        for line in (res.stdout or "").splitlines():
            m = re.search(r"\binet\s+(\d+\.\d+\.\d+\.\d+)/", line)
            if m:
                return m.group(1)
    except Exception:
        pass
    return "127.0.0.1"


def _probe_local_dns_domain(domain_name: str) -> tuple[bool, str]:
    """Executa consulta DNS UDP real em 127.0.0.1:53 para validar resolução do domínio AD."""
    clean_domain = domain_name.strip().rstrip(".")
    if not clean_domain:
        return False, "Domínio AD não identificado."

    try:
        tx_id = secrets.randbits(16)
        header = struct.pack("!HHHHHH", tx_id, 0x0100, 1, 0, 0, 0)
        qname = b"".join(
            bytes([len(label)]) + label.encode("ascii")
            for label in clean_domain.split(".")
            if label
        ) + b"\x00"
        question = qname + struct.pack("!HH", 1, 1)  # QTYPE=A, QCLASS=IN
        packet = header + question

        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as udp_sock:
            udp_sock.settimeout(2.0)
            udp_sock.sendto(packet, ("127.0.0.1", 53))
            resp, _ = udp_sock.recvfrom(512)

        if len(resp) < 12:
            return False, "Resposta DNS local incompleta."
        resp_id, flags, _qdcount, ancount, _nscount, _arcount = struct.unpack("!HHHHHH", resp[:12])
        rcode = flags & 0x000F
        if resp_id != tx_id:
            return False, "ID de transação DNS divergente."
        if rcode != 0:
            return False, f"Samba Internal DNS retornou RCODE={rcode} para {clean_domain}."
        if ancount < 1:
            return False, f"Domínio {clean_domain} sem registros A na resposta local."
        return True, f"Resolução funcional de {clean_domain} OK ({ancount} registro(s))."
    except Exception as exc:
        return False, f"Falha na resolução DNS local de {clean_domain}: {exc}"


def _check_samba_dns_status(domain_name: str = "") -> tuple[str, bool, bool, str]:
    service_active = False
    try:
        res = subprocess.run(
            ["systemctl", "is-active", "samba-ad-dc"],
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
        )
        service_active = (res.stdout or "").strip() == "active"
    except Exception:
        service_active = False

    if not service_active:
        return "Parado", False, False, "Serviço samba-ad-dc parado."

    # Confirma se a porta 53 TCP local está respondendo no Samba Internal DNS
    try:
        with socket.create_connection(("127.0.0.1", 53), timeout=2.0):
            pass
    except OSError:
        return "Falha", False, False, "Porta 53 (DNS) não está respondendo em 127.0.0.1."

    if domain_name:
        res_ok, res_detail = _probe_local_dns_domain(domain_name)
        if not res_ok:
            return "Falha", False, False, res_detail
        return "Ativo", True, True, res_detail

    return "Ativo", True, True, "Porta 53 ativa em 127.0.0.1."


def _get_dns_overview() -> dict[str, object]:
    try:
        domain_name, _, _ = _get_ad_domain_info()
        status_label, dns_ok, res_ok, res_detail = _check_samba_dns_status(domain_name)
        server_name = socket.gethostname().split(".", 1)[0].strip().upper() or "OPNSERVER"
        server_ip = _detect_primary_ipv4()

        raw_zones = _run_samba_tool_dns(["zonelist", "127.0.0.1"])
        forward_zones, reverse_zones = _parse_samba_dns_zones(raw_zones)
        return {
            "ok": True,
            "server_name": server_name,
            "server_ip": server_ip,
            "domain": domain_name,
            "service_status": status_label,
            "dns_healthy": dns_ok,
            "resolution_ok": res_ok,
            "resolution_detail": res_detail,
            "forward_zones": forward_zones,
            "reverse_zones": reverse_zones,
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _list_dns_records(raw_zone: str) -> dict[str, object]:
    try:
        zone = _validate_dns_zone_name(raw_zone)
        domain_name, _, _ = _get_ad_domain_info()
        dc_names = _get_dc_hostnames_lower()
        raw_records = _run_samba_tool_dns(["query", "127.0.0.1", zone, "@", "ALL"], timeout_sec=20)
        records = _parse_samba_dns_records(raw_records, zone, domain_name, dc_names)
        return {"ok": True, "zone": zone, "records": records}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _create_dns_zone(raw_name: str, raw_kind: str) -> dict[str, object]:
    try:
        kind = raw_kind.strip().lower()
        if kind not in {"forward", "reverse"}:
            raise ValueError("Tipo de zona inválido. Use 'forward' ou 'reverse'.")
        zone = _validate_dns_zone_name(raw_name)
        if kind == "reverse" and not zone.endswith(".in-addr.arpa"):
            raise ValueError("Zonas reversas devem terminar com '.in-addr.arpa'.")
        if kind == "forward" and zone.endswith(".in-addr.arpa"):
            raise ValueError("Zonas diretas não podem usar sufixo '.in-addr.arpa'.")

        _run_samba_tool_dns(["zonecreate", "127.0.0.1", zone])
        return {
            "ok": True,
            "zone": {
                "name": zone,
                "kind": kind,
                "backend": "SAMBA_INTERNAL",
                "is_ad_integrated": True,
            },
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _delete_dns_zone(raw_name: str) -> dict[str, object]:
    try:
        zone = _validate_dns_zone_name(raw_name)
        domain_name, _, _ = _get_ad_domain_info()
        if _is_protected_dns_zone(zone, domain_name):
            return {
                "ok": False,
                "status_code": 403,
                "error": f"A zona '{zone}' é crítica para o Active Directory e não pode ser excluída.",
            }
        _run_samba_tool_dns(["zonedelete", "127.0.0.1", zone])
        return {"ok": True, "zone": zone}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _format_samba_record_data(rec_type: str, clean_data: str, priority: int | None) -> str:
    if rec_type == "MX":
        return f"{clean_data} {priority if priority is not None else 10}"
    return clean_data


def _try_create_associated_ptr(
    forward_zone: str,
    host_name: str,
    ipv4_str: str,
) -> tuple[bool, str]:
    """Tenta criar o registro PTR correspondente se houver zona reversa compatível."""
    octets = ipv4_str.split(".")
    if len(octets) != 4:
        return False, "IPv4 inválido para PTR."
    candidates = [
        (f"{octets[2]}.{octets[1]}.{octets[0]}.in-addr.arpa", octets[3]),
        (f"{octets[1]}.{octets[0]}.in-addr.arpa", f"{octets[3]}.{octets[2]}"),
        (f"{octets[0]}.in-addr.arpa", f"{octets[3]}.{octets[2]}.{octets[1]}"),
    ]
    raw_zones = _run_samba_tool_dns(["zonelist", "127.0.0.1"])
    _, reverse_zones = _parse_samba_dns_zones(raw_zones)
    existing_reverse = {str(z["name"]).lower() for z in reverse_zones}

    fqdn = forward_zone if host_name == "@" else f"{host_name}.{forward_zone}"
    for rev_zone, ptr_name in candidates:
        if rev_zone.lower() in existing_reverse:
            _run_samba_tool_dns(["add", "127.0.0.1", rev_zone, ptr_name, "PTR", fqdn])
            return True, f"PTR criado em {rev_zone} ({ptr_name} -> {fqdn})."

    return False, "Nenhuma zona de pesquisa inversa compatível encontrada para este IP."


def _create_dns_record(
    raw_zone: str,
    raw_name: str,
    raw_type: str,
    raw_data: str,
    priority: object = None,
    create_ptr: bool = False,
) -> dict[str, object]:
    try:
        zone = _validate_dns_zone_name(raw_zone)
        rec_type = raw_type.strip().upper()
        if rec_type not in _DNS_MUTABLE_TYPES:
            return {
                "ok": False,
                "status_code": 403,
                "error": f"Tipo de registro '{rec_type}' não é permitido para criação manual na V1.",
            }

        name = _validate_dns_record_name(raw_name, zone)
        domain_name, _, _ = _get_ad_domain_info()
        dc_names = _get_dc_hostnames_lower()
        if _is_protected_dns_record(zone, name, rec_type, domain_name, dc_names):
            return {
                "ok": False,
                "status_code": 403,
                "error": "Este nome/registro pertence à infraestrutura crítica do Active Directory e está protegido.",
            }

        clean_data, clean_prio = _validate_dns_record_payload(rec_type, zone, name, raw_data, priority)
        samba_data = _format_samba_record_data(rec_type, clean_data, clean_prio)
        _run_samba_tool_dns(["add", "127.0.0.1", zone, name, rec_type, samba_data])

        ptr_created = False
        ptr_message = ""
        if rec_type == "A" and create_ptr:
            try:
                ptr_created, ptr_message = _try_create_associated_ptr(zone, name, clean_data)
            except Exception as ptr_exc:
                ptr_created = False
                ptr_message = f"Registro A criado, mas falhou ao criar PTR: {ptr_exc}"

        display_data = f"{clean_prio} {clean_data}" if rec_type == "MX" and clean_prio is not None else clean_data
        return {
            "ok": True,
            "ptrCreated": ptr_created,
            "ptrMessage": ptr_message,
            "record": {
                "id": f"{rec_type}:{name}:{display_data}",
                "zone": zone,
                "name": name,
                "type": rec_type,
                "data": display_data,
                "ttl": 900,
                "timestamp": "Estático / AD",
                "protected": False,
            },
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _update_dns_record(
    raw_zone: str,
    raw_name: str,
    raw_type: str,
    raw_old_data: str,
    raw_new_data: str,
    old_priority: object = None,
    new_priority: object = None,
) -> dict[str, object]:
    try:
        zone = _validate_dns_zone_name(raw_zone)
        rec_type = raw_type.strip().upper()
        if rec_type not in _DNS_MUTABLE_TYPES:
            return {
                "ok": False,
                "status_code": 403,
                "error": f"Tipo de registro '{rec_type}' é protegido e somente leitura na V1.",
            }

        name = _validate_dns_record_name(raw_name, zone)
        domain_name, _, _ = _get_ad_domain_info()
        dc_names = _get_dc_hostnames_lower()
        if _is_protected_dns_record(zone, name, rec_type, domain_name, dc_names):
            return {
                "ok": False,
                "status_code": 403,
                "error": "Registro crítico do Active Directory protegido contra alteração.",
            }

        old_clean_data, old_clean_prio = _validate_dns_record_payload(rec_type, zone, name, raw_old_data, old_priority)
        new_clean_data, new_clean_prio = _validate_dns_record_payload(rec_type, zone, name, raw_new_data, new_priority)
        old_samba_data = _format_samba_record_data(rec_type, old_clean_data, old_clean_prio)
        new_samba_data = _format_samba_record_data(rec_type, new_clean_data, new_clean_prio)

        _run_samba_tool_dns(["update", "127.0.0.1", zone, name, rec_type, old_samba_data, new_samba_data])
        display_data = f"{new_clean_prio} {new_clean_data}" if rec_type == "MX" and new_clean_prio is not None else new_clean_data
        return {
            "ok": True,
            "record": {
                "id": f"{rec_type}:{name}:{display_data}",
                "zone": zone,
                "name": name,
                "type": rec_type,
                "data": display_data,
                "ttl": 900,
                "timestamp": "Estático / AD",
                "protected": False,
            },
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _delete_dns_record(
    raw_zone: str,
    raw_name: str,
    raw_type: str,
    raw_data: str,
    priority: object = None,
) -> dict[str, object]:
    try:
        zone = _validate_dns_zone_name(raw_zone)
        rec_type = raw_type.strip().upper()
        if rec_type not in _DNS_MUTABLE_TYPES:
            return {
                "ok": False,
                "status_code": 403,
                "error": f"Registros do tipo '{rec_type}' são protegidos e não podem ser excluídos.",
            }

        name = _validate_dns_record_name(raw_name, zone)
        domain_name, _, _ = _get_ad_domain_info()
        dc_names = _get_dc_hostnames_lower()
        if _is_protected_dns_record(zone, name, rec_type, domain_name, dc_names):
            return {
                "ok": False,
                "status_code": 403,
                "error": "Registro crítico do Active Directory protegido contra exclusão.",
            }

        clean_data, clean_prio = _validate_dns_record_payload(rec_type, zone, name, raw_data, priority)
        samba_data = _format_samba_record_data(rec_type, clean_data, clean_prio)
        _run_samba_tool_dns(["delete", "127.0.0.1", zone, name, rec_type, samba_data])
        return {"ok": True, "zone": zone, "name": name, "type": rec_type, "data": clean_data}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _get_dns_forwarders() -> dict[str, object]:
    try:
        smb_conf = Path("/etc/samba/smb.conf")
        if not smb_conf.exists():
            raise RuntimeError("Arquivo /etc/samba/smb.conf não encontrado.")
        forwarders: list[str] = []
        in_global = False
        for line in smb_conf.read_text(encoding="utf-8", errors="replace").splitlines():
            stripped = line.strip()
            if not stripped or stripped.startswith(("#", ";")):
                continue
            if stripped.startswith("[") and stripped.endswith("]"):
                in_global = stripped.lower() == "[global]"
                continue
            if in_global and "=" in stripped:
                k, v = [x.strip() for x in stripped.split("=", 1)]
                if k.lower() == "dns forwarder":
                    for token in re.split(r"[\s,]+", v.strip()):
                        if token:
                            forwarders.append(token)
                    break
        return {"ok": True, "forwarders": forwarders}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _update_dns_forwarders(raw_forwarders: list[object]) -> dict[str, object]:
    smb_conf = Path("/etc/samba/smb.conf")
    if not smb_conf.exists():
        return {"ok": False, "error": "Arquivo /etc/samba/smb.conf não encontrado."}

    clean_ips: list[str] = []
    seen: set[str] = set()
    try:
        for item in raw_forwarders:
            val = str(item or "").strip()
            if not val:
                continue
            if any(ch in val for ch in ("\r", "\n", "\0", "[", "]")):
                raise ValueError("Caracteres inválidos no endereço do encaminhador DNS.")
            ip_obj = ipaddress.ip_address(val)
            if ip_obj.is_unspecified or ip_obj.is_multicast:
                raise ValueError(f"Endereço IP não permitido como encaminhador DNS: {val}")
            ip_str = str(ip_obj)
            if ip_str not in seen:
                seen.add(ip_str)
                clean_ips.append(ip_str)
        if len(clean_ips) > 6:
            raise ValueError("Informe no máximo 6 encaminhadores DNS.")
    except ValueError as exc:
        return {"ok": False, "error": str(exc)}

    original_text = smb_conf.read_text(encoding="utf-8", errors="replace")
    lines = original_text.splitlines()
    new_lines: list[str] = []
    in_global = False
    replaced = False
    global_end_idx: int | None = None
    forwarder_value = " ".join(clean_ips)

    for idx, line in enumerate(lines):
        stripped = line.strip()
        if stripped.startswith("[") and stripped.endswith("]"):
            if in_global and not replaced:
                global_end_idx = len(new_lines)
            in_global = stripped.lower() == "[global]"
            new_lines.append(line)
            continue
        if in_global and "=" in stripped and not stripped.startswith(("#", ";")):
            k, _ = stripped.split("=", 1)
            if k.strip().lower() == "dns forwarder":
                if not replaced:
                    new_lines.append(f"\tdns forwarder = {forwarder_value}" if forwarder_value else "\t# dns forwarder =")
                    replaced = True
                continue
        new_lines.append(line)

    if not replaced:
        insert_at = global_end_idx if global_end_idx is not None else len(new_lines)
        new_lines.insert(insert_at, f"\tdns forwarder = {forwarder_value}" if forwarder_value else "\t# dns forwarder =")

    updated_text = "\n".join(new_lines) + "\n"
    tmp_path = smb_conf.with_name(".smb.conf.opnserver.tmp")

    try:
        tmp_path.write_text(updated_text, encoding="utf-8")
        os.chmod(tmp_path, 0o644)
        os.replace(tmp_path, smb_conf)

        # Validação sintática obrigatória do Samba antes de aplicar
        testparm_bin = shutil.which("testparm") or "/usr/bin/testparm"
        if Path(testparm_bin).is_file():
            tp = subprocess.run(
                [testparm_bin, "-s"],
                capture_output=True,
                text=True,
                timeout=10,
                check=False,
            )
            if tp.returncode != 0:
                raise RuntimeError((tp.stderr or tp.stdout or "testparm -s falhou").strip())

        smbcontrol_bin = shutil.which("smbcontrol") or "/usr/bin/smbcontrol"
        reloaded = False
        if Path(smbcontrol_bin).is_file():
            for target in ("all", "smbd"):
                rc = subprocess.run(
                    [smbcontrol_bin, target, "reload-config"],
                    capture_output=True,
                    text=True,
                    timeout=10,
                    check=False,
                )
                if rc.returncode == 0:
                    reloaded = True
        if not reloaded:
            subprocess.run(
                ["systemctl", "reload-or-restart", "samba-ad-dc"],
                capture_output=True,
                text=True,
                timeout=20,
                check=False,
            )

        _, dns_ok, _, _ = _check_samba_dns_status()
        if not dns_ok:
            raise RuntimeError("O serviço DNS do Samba não respondeu na porta 53 após o recarregamento.")

        return {"ok": True, "forwarders": clean_ips}
    except Exception as exc:
        # Rollback automático para preservar o Controlador de Domínio
        try:
            tmp_path.write_text(original_text, encoding="utf-8")
            os.chmod(tmp_path, 0o644)
            os.replace(tmp_path, smb_conf)
            subprocess.run(["systemctl", "reload-or-restart", "samba-ad-dc"], capture_output=True, timeout=15, check=False)
        except Exception:
            pass
        return {"ok": False, "error": f"Falha ao atualizar encaminhadores (rollback aplicado): {exc}"}


def _dns_lookup_test(raw_query: str, raw_type: str) -> dict[str, object]:
    query = raw_query.strip()
    rec_type = raw_type.strip().upper()
    if not query or query.startswith("-") or any(ch in query for ch in ("\r", "\n", "\0", " ", ";", "|", "&", "$", "`")):
        return {"ok": False, "error": "Consulta DNS inválida."}
    if rec_type not in {"A", "CNAME", "PTR", "MX", "TXT", "NS", "SRV"}:
        return {"ok": False, "error": "Tipo de consulta não suportado."}

    try:
        is_ipv4 = False
        try:
            ipaddress.IPv4Address(query)
            is_ipv4 = True
        except ValueError:
            is_ipv4 = False

        if not is_ipv4 and not _DNS_FQDN_TARGET_RE.match(query):
            return {"ok": False, "error": "Informe um hostname/FQDN ou endereço IPv4 válido."}

        dig_bin = shutil.which("dig")
        if dig_bin:
            args = [dig_bin, "+short", "+time=2", "+tries=1", "@127.0.0.1"]
            if is_ipv4 or rec_type == "PTR":
                args.extend(["-x", query])
            else:
                args.extend([query, rec_type])
            res = subprocess.run(args, capture_output=True, text=True, timeout=6, check=False)
            if res.returncode != 0:
                return {"ok": False, "error": (res.stderr or res.stdout or "Falha na consulta DNS.").strip()}
            answers = [line.strip() for line in (res.stdout or "").splitlines() if line.strip()]
            return {"ok": True, "query": query, "recordType": "PTR" if is_ipv4 else rec_type, "answers": answers}

        nslookup_bin = shutil.which("nslookup")
        if nslookup_bin:
            args = [nslookup_bin, f"-type={'PTR' if is_ipv4 else rec_type}", query, "127.0.0.1"]
            res = subprocess.run(args, capture_output=True, text=True, timeout=6, check=False)
            output = (res.stdout or res.stderr or "").strip()
            answers = [line.strip() for line in output.splitlines() if line.strip()]
            return {"ok": True, "query": query, "recordType": "PTR" if is_ipv4 else rec_type, "answers": answers}

        # Fallback nativo Python (suporta A e PTR básico)
        if is_ipv4:
            host, _, _ = socket.gethostbyaddr(query)
            return {"ok": True, "query": query, "recordType": "PTR", "answers": [host]}
        infos = socket.getaddrinfo(query, None, socket.AF_INET)
        ips = sorted({str(info[4][0]) for info in infos})
        return {"ok": True, "query": query, "recordType": "A", "answers": ips}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


# ==============================================================================
# File Server (Samba SMB/CIFS + ACLs) — Helpers e Actions Seguras (V1)
# ==============================================================================

_SMB_SHARES_ROOT = Path("/srv/shares")
_SMB_ALLOWED_ROOTS = (Path("/srv/shares"), Path("/mnt"))
_SMB_PROTECTED_SHARES = {"global", "sysvol", "netlogon", "ipc$", "print$", "homes", "printers"}
_SMB_SHARE_NAME_RE = re.compile(r"^(?:[^\W_])[\w. -]{0,62}\$?$")
_SMB_PRINCIPAL_RE = re.compile(r"^[\w.@\\ -]{1,128}$")
_SMB_BLOCKED_PREFIXES = (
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


def _validate_smb_share_name(raw_name: str) -> str:
    name = raw_name.strip()
    if not name or any(ch in name for ch in ("\r", "\n", "\0", "[", "]", "/", "\\", ";", "|", "&", "`")):
        raise ValueError("Nome de compartilhamento inválido.")
    if not _SMB_SHARE_NAME_RE.match(name):
        raise ValueError(
            "Nome de compartilhamento deve iniciar com letra ou número, ter até 64 caracteres "
            "e usar apenas letras, números, espaços, '.', '_' ou '-' (opcional '$' no final)."
        )
    return name


def _is_protected_smb_share(name: str) -> bool:
    return name.strip().lower() in _SMB_PROTECTED_SHARES


def _validate_smb_share_path(raw_path: str) -> Path:
    clean = raw_path.strip()
    if not clean or any(ch in clean for ch in ("\r", "\n", "\0", ";", "|", "&", "`")):
        raise ValueError("Caminho de diretório inválido.")
    if ".." in Path(clean).parts:
        raise ValueError("Path traversal ('..') não é permitido.")

    resolved = Path(clean).resolve(strict=False)
    resolved_str = str(resolved)
    if resolved_str == "/" or any(
        resolved_str == p or resolved_str.startswith(f"{p}/") for p in _SMB_BLOCKED_PREFIXES
    ):
        raise PermissionError(f"Diretório protegido do sistema operacional não pode ser compartilhado: {resolved_str}")

    if resolved == _SMB_SHARES_ROOT or resolved == Path("/mnt"):
        raise ValueError("Selecione ou crie uma subpasta dentro de /srv/shares (ou /mnt), não a raiz inteira.")

    if not any(resolved.is_relative_to(root) for root in _SMB_ALLOWED_ROOTS):
        raise PermissionError(
            f"Caminho fora das raízes autorizadas (/srv/shares/* ou /mnt/*): {resolved_str}"
        )

    # Garante que nenhum symlink intermediário aponta para fora das raízes autorizadas
    cur = Path(clean)
    if cur.exists() and cur.is_symlink():
        target = cur.resolve(strict=False)
        if not any(target.is_relative_to(root) for root in _SMB_ALLOWED_ROOTS):
            raise PermissionError("Symlink aponta para fora dos diretórios autorizados.")

    return resolved


def _check_smb_service_status() -> tuple[str, bool]:
    service_active = False
    for unit in ("samba-ad-dc", "smbd"):
        try:
            res = subprocess.run(
                ["systemctl", "is-active", unit],
                capture_output=True,
                text=True,
                timeout=5,
                check=False,
            )
            if (res.stdout or "").strip() == "active":
                service_active = True
                break
        except Exception:
            continue

    if not service_active:
        return "Parado", False

    try:
        with socket.create_connection(("127.0.0.1", 445), timeout=2.0):
            return "Ativo", True
    except OSError:
        return "Falha", False


def _parse_smb_conf_sections(text: str) -> list[tuple[str, list[str]]]:
    """Lê seções de /etc/samba/smb.conf preservando ordem e comentários."""
    sections: list[tuple[str, list[str]]] = []
    current_name = ""
    current_lines: list[str] = []
    for line in text.splitlines():
        stripped = line.strip()
        if stripped.startswith("[") and stripped.endswith("]"):
            if current_name or current_lines:
                sections.append((current_name, current_lines))
            current_name = stripped[1:-1].strip()
            current_lines = []
        else:
            current_lines.append(line)
    if current_name or current_lines:
        sections.append((current_name, current_lines))
    return sections


def _parse_section_kv(lines: list[str]) -> dict[str, str]:
    kv: dict[str, str] = {}
    for line in lines:
        stripped = line.strip()
        if not stripped or stripped.startswith(("#", ";")) or "=" not in stripped:
            continue
        k, v = stripped.split("=", 1)
        kv[k.strip().lower()] = v.strip()
    return kv


def _transactional_smb_conf_update(mutator_fn) -> None:
    """Atualiza /etc/samba/smb.conf de forma atômica com testparm -s, reload e rollback automático."""
    smb_conf = Path("/etc/samba/smb.conf")
    if not smb_conf.exists():
        raise RuntimeError("Arquivo /etc/samba/smb.conf não encontrado.")

    original_text = smb_conf.read_text(encoding="utf-8", errors="replace")
    updated_text = mutator_fn(original_text)
    tmp_path = smb_conf.with_name(".smb.conf.opnserver.tmp")

    try:
        tmp_path.write_text(updated_text, encoding="utf-8")
        os.chmod(tmp_path, 0o644)
        os.replace(tmp_path, smb_conf)

        testparm_bin = shutil.which("testparm") or "/usr/bin/testparm"
        if Path(testparm_bin).is_file():
            tp = subprocess.run(
                [testparm_bin, "-s"],
                capture_output=True,
                text=True,
                timeout=10,
                check=False,
            )
            if tp.returncode != 0:
                raise RuntimeError((tp.stderr or tp.stdout or "testparm -s falhou").strip())

        smbcontrol_bin = shutil.which("smbcontrol") or "/usr/bin/smbcontrol"
        reloaded = False
        if Path(smbcontrol_bin).is_file():
            for target in ("all", "smbd"):
                rc = subprocess.run(
                    [smbcontrol_bin, target, "reload-config"],
                    capture_output=True,
                    text=True,
                    timeout=10,
                    check=False,
                )
                if rc.returncode == 0:
                    reloaded = True
        if not reloaded:
            subprocess.run(
                ["systemctl", "reload-or-restart", "samba-ad-dc"],
                capture_output=True,
                text=True,
                timeout=20,
                check=False,
            )

        _, smb_ok = _check_smb_service_status()
        if not smb_ok:
            raise RuntimeError("Serviço SMB (porta 445) não respondeu após o recarregamento.")
    except Exception as exc:
        try:
            tmp_path.write_text(original_text, encoding="utf-8")
            os.chmod(tmp_path, 0o644)
            os.replace(tmp_path, smb_conf)
            subprocess.run(["systemctl", "reload-or-restart", "samba-ad-dc"], capture_output=True, timeout=15, check=False)
        except Exception:
            pass
        raise RuntimeError(f"Alteração no smb.conf revertida (rollback): {exc}") from exc


def _format_smb_principal(principal: str, is_group: bool = False) -> str:
    clean = principal.strip().strip('"')
    if not clean or any(ch in clean for ch in ("\r", "\n", "\0", ";", "|", "&", "`")):
        raise ValueError(f"Principal AD inválido: {principal}")
    if not _SMB_PRINCIPAL_RE.match(clean):
        raise ValueError(f"Formato de principal AD inválido: {principal}")
    prefix = "@" if is_group and not clean.startswith("@") else ""
    token = f"{prefix}{clean}"
    return f'"{token}"' if " " in token else token


def _resolve_acl_entity(principal: str, is_group: bool) -> str:
    """Resolve nome local ou AD (via NSS/wbinfo) para UID/GID numérico aceito pelo setfacl."""
    clean = principal.strip().replace("\\134", "\\").replace("\\\\", "\\")
    if clean.lower() in {"todos", "everyone"}:
        clean = "Domain Users"
        is_group = True

    candidates = [clean]
    if "\\" in clean:
        bare = clean.split("\\", 1)[1].strip()
        if bare and bare not in candidates:
            candidates.append(bare)

    for cand in candidates:
        if is_group:
            try:
                return str(grp.getgrnam(cand).gr_gid)
            except KeyError:
                pass
        else:
            try:
                return str(pwd.getpwnam(cand).pw_uid)
            except KeyError:
                pass

    wbinfo_bin = shutil.which("wbinfo") or "/usr/bin/wbinfo"
    if Path(wbinfo_bin).is_file():
        for cand in candidates:
            try:
                sid_res = subprocess.run(
                    [wbinfo_bin, "--name-to-sid", cand],
                    capture_output=True,
                    text=True,
                    timeout=5,
                    check=False,
                )
                sid_line = (sid_res.stdout or "").strip()
                if sid_res.returncode == 0 and sid_line:
                    sid = sid_line.split()[0].strip()
                    flag = "--sid-to-gid" if is_group else "--sid-to-uid"
                    id_res = subprocess.run(
                        [wbinfo_bin, flag, sid],
                        capture_output=True,
                        text=True,
                        timeout=5,
                        check=False,
                    )
                    id_val = (id_res.stdout or "").strip()
                    if id_res.returncode == 0 and id_val.isdigit():
                        return id_val
            except Exception:
                pass
    return clean


def _build_share_stanza_lines(
    path_str: str,
    comment: str,
    browseable: bool,
    read_only: bool,
    abe: bool,
    max_connections: int | None = None,
    valid_users: list[str] | None = None,
    read_list: list[str] | None = None,
    write_list: list[str] | None = None,
    admin_users: list[str] | None = None,
    invalid_users: list[str] | None = None,
) -> list[str]:
    # Em Samba 4 AD DC, acl_xattr + dfs_samba4 já operam por padrão;
    # map acl inherit e store dos attributes garantem compatibilidade total com ACLs Windows.
    lines = [
        f"\tpath = {path_str}",
        f"\tcomment = {comment.strip()}" if comment.strip() else "\tcomment = Compartilhamento OPNServer",
        f"\tbrowseable = {'yes' if browseable else 'no'}",
        f"\tread only = {'yes' if read_only else 'no'}",
        f"\taccess based share enum = {'yes' if abe else 'no'}",
        "\tmap acl inherit = yes",
        "\tstore dos attributes = yes",
        "\tcreate mask = 0660",
        "\tdirectory mask = 0770",
    ]
    if max_connections is not None and 0 < max_connections < 99999:
        lines.append(f"\tmax connections = {max_connections}")
    if valid_users:
        lines.append(f"\tvalid users = {' '.join(valid_users)}")
    if read_list:
        lines.append(f"\tread list = {' '.join(read_list)}")
    if write_list:
        lines.append(f"\twrite list = {' '.join(write_list)}")
    if admin_users:
        lines.append(f"\tadmin users = {' '.join(admin_users)}")
    if invalid_users:
        lines.append(f"\tinvalid users = {' '.join(invalid_users)}")
    return lines


_FASTSHARE_GLOBAL_DIRECTIVES: tuple[tuple[str, str], ...] = (
    ("change notify", "yes"),
    ("kernel change notify", "yes"),
    ("smb2 leases", "no"),
    ("csc policy", "disable"),
    ("aio read size", "1"),
    ("aio write size", "1"),
    ("use sendfile", "yes"),
    ("min receivefile size", "16384"),
)
_FASTSHARE_INITIALIZED = False


def _ensure_smb_global_fastshare_options() -> None:
    """Garante diretivas FastShare no [global] do smb.conf e limite de inotify no kernel."""
    global _FASTSHARE_INITIALIZED
    if _FASTSHARE_INITIALIZED:
        return

    try:
        watches_file = Path("/proc/sys/fs/inotify/max_user_watches")
        if watches_file.exists():
            cur_watches = int(watches_file.read_text(encoding="utf-8").strip())
            if cur_watches < 524288:
                watches_file.write_text("524288\n", encoding="utf-8")
                sysctl_conf = Path("/etc/sysctl.d/99-opnserver-inotify.conf")
                if not sysctl_conf.exists():
                    sysctl_conf.write_text("fs.inotify.max_user_watches=524288\n", encoding="utf-8")
    except Exception:
        pass

    smb_conf = Path("/etc/samba/smb.conf")
    if not smb_conf.exists():
        return

    sections = _parse_smb_conf_sections(smb_conf.read_text(encoding="utf-8", errors="replace"))
    global_kv: dict[str, str] = {}
    for sec_name, sec_lines in sections:
        if sec_name.lower() == "global":
            global_kv = _parse_section_kv(sec_lines)
            break

    missing = [
        (k, v)
        for k, v in _FASTSHARE_GLOBAL_DIRECTIVES
        if global_kv.get(k, "").strip().lower() != v.lower()
    ]
    if missing or "directory name cache size" in global_kv:
        def _mutate(original_text: str) -> str:
            parsed = _parse_smb_conf_sections(original_text)
            out_chunks: list[str] = []
            for sec_name, sec_lines in parsed:
                if not sec_name:
                    out_chunks.extend(sec_lines)
                    continue
                if sec_name.lower() == "global":
                    existing_keys = {k.lower() for k in _parse_section_kv(sec_lines)}
                    updated_lines: list[str] = []
                    desired_map = dict(_FASTSHARE_GLOBAL_DIRECTIVES)
                    for ln in sec_lines:
                        stripped = ln.strip()
                        if "=" in stripped and not stripped.startswith(("#", ";")):
                            k = stripped.split("=", 1)[0].strip().lower()
                            if k == "directory name cache size":
                                continue
                            if k in desired_map:
                                updated_lines.append(f"\t{k} = {desired_map[k]}")
                                continue
                        updated_lines.append(ln)
                    for k, v in _FASTSHARE_GLOBAL_DIRECTIVES:
                        if k.lower() not in existing_keys:
                            updated_lines.append(f"\t{k} = {v}")
                    out_chunks.append(f"[{sec_name}]")
                    out_chunks.extend(updated_lines)
                else:
                    out_chunks.append(f"[{sec_name}]")
                    out_chunks.extend(sec_lines)
            return "\n".join(out_chunks).rstrip() + "\n"

        _transactional_smb_conf_update(_mutate)

    _FASTSHARE_INITIALIZED = True


def _close_smb_shares_for_path(target: Path) -> None:
    """Fecha conexões SMB ativas dos compartilhamentos que cobrem o diretório alterado para efeito imediato."""
    smb_conf = Path("/etc/samba/smb.conf")
    smbcontrol_bin = shutil.which("smbcontrol") or "/usr/bin/smbcontrol"
    if not smb_conf.exists() or not Path(smbcontrol_bin).is_file():
        return

    resolved_target = target.resolve(strict=False)
    sections = _parse_smb_conf_sections(smb_conf.read_text(encoding="utf-8", errors="replace"))
    matched_shares: list[str] = []
    for sec_name, sec_lines in sections:
        if not sec_name or sec_name.lower() == "global":
            continue
        kv = _parse_section_kv(sec_lines)
        raw_p = kv.get("path", "").strip()
        if not raw_p:
            continue
        share_path = Path(raw_p).resolve(strict=False)
        if (
            resolved_target == share_path
            or resolved_target.is_relative_to(share_path)
            or share_path.is_relative_to(resolved_target)
        ):
            matched_shares.append(sec_name)

    for share_name in matched_shares:
        for proc in ("smbd", "all"):
            subprocess.run(
                [smbcontrol_bin, proc, "close-share", share_name],
                capture_output=True,
                text=True,
                timeout=8,
                check=False,
            )


def _ensure_srv_shares_permissions(target_dir: Path | None = None) -> None:
    """Garante /srv/shares e subpastas com permissão total para o grupo local opnadmin (e apiopnserver)."""
    _SMB_SHARES_ROOT.mkdir(parents=True, exist_ok=True)
    try:
        opnadmin_gid = grp.getgrnam(ALLOWED_LOCAL_GROUP).gr_gid
        os.chown(_SMB_SHARES_ROOT, 0, opnadmin_gid)
    except KeyError:
        opnadmin_gid = None
    os.chmod(_SMB_SHARES_ROOT, 0o2771)

    if target_dir is not None:
        target_dir.mkdir(parents=True, exist_ok=True)
        if opnadmin_gid is not None:
            os.chown(target_dir, 0, opnadmin_gid)
        os.chmod(target_dir, 0o2770)

    setfacl_bin = shutil.which("setfacl") or "/usr/bin/setfacl"
    if not Path(setfacl_bin).is_file():
        return

    acl_entries = [f"g:{ALLOWED_LOCAL_GROUP}:rwx", f"d:g:{ALLOWED_LOCAL_GROUP}:rwx"]
    try:
        pwd.getpwnam("apiopnserver")
        acl_entries.extend(["u:apiopnserver:rwx", "d:u:apiopnserver:rwx"])
    except KeyError:
        pass

    for path_obj in ([_SMB_SHARES_ROOT, target_dir] if target_dir is not None else [_SMB_SHARES_ROOT]):
        subprocess.run(
            [setfacl_bin, "-m", ",".join(acl_entries), str(path_obj)],
            capture_output=True,
            text=True,
            timeout=10,
            check=False,
        )


def _ensure_sysvol_admin_permissions() -> None:
    """Garante acesso de leitura/administração para opnadmin e apiopnserver em /var/lib/samba/sysvol."""
    samba_lib = Path("/var/lib/samba")
    sysvol_dir = samba_lib / "sysvol"
    if not sysvol_dir.exists() or not sysvol_dir.is_dir():
        return

    setfacl_bin = shutil.which("setfacl") or "/usr/bin/setfacl"
    if not Path(setfacl_bin).is_file():
        return

    # Permite listar (rx) /var/lib/samba para navegar até sysvol/ sem expor private/ (0700 root:root)
    traverse_acls = [f"g:{ALLOWED_LOCAL_GROUP}:rx"]
    sysvol_acls = [f"g:{ALLOWED_LOCAL_GROUP}:rwx", f"d:g:{ALLOWED_LOCAL_GROUP}:rwx"]
    try:
        pwd.getpwnam("apiopnserver")
        traverse_acls.append("u:apiopnserver:rx")
        sysvol_acls.extend(["u:apiopnserver:rwx", "d:u:apiopnserver:rwx"])
    except KeyError:
        pass

    subprocess.run(
        [setfacl_bin, "-m", ",".join(traverse_acls), str(samba_lib)],
        capture_output=True,
        text=True,
        timeout=10,
        check=False,
    )
    subprocess.run(
        [setfacl_bin, "-R", "-m", ",".join(sysvol_acls), str(sysvol_dir)],
        capture_output=True,
        text=True,
        timeout=20,
        check=False,
    )


def _list_smb_shares() -> dict[str, object]:
    try:
        _ensure_srv_shares_permissions()
        _ensure_sysvol_admin_permissions()
        status_label, smb_ok = _check_smb_service_status()
        server_name = socket.gethostname().split(".", 1)[0].strip().upper() or "OPNSERVER"
        smb_conf = Path("/etc/samba/smb.conf")
        shares: list[dict] = []

        if smb_conf.exists():
            sections = _parse_smb_conf_sections(smb_conf.read_text(encoding="utf-8", errors="replace"))
            for sec_name, sec_lines in sections:
                if not sec_name or sec_name.lower() == "global":
                    continue
                kv = _parse_section_kv(sec_lines)
                path_val = kv.get("path", "")
                browseable = kv.get("browseable", "yes").lower() in {"yes", "true", "1"}
                read_only = kv.get("read only", "yes").lower() in {"yes", "true", "1"}
                abe = kv.get("access based share enum", "no").lower() in {"yes", "true", "1"}
                is_prot = _is_protected_smb_share(sec_name)
                allowed_groups = sorted(
                    {
                        p.lstrip("@")
                        for key in ("valid users", "write list", "read list", "admin users")
                        for p in _split_smb_user_list(kv.get(key, ""))
                    }
                )
                shares.append(
                    {
                        "name": sec_name,
                        "path": path_val,
                        "comment": kv.get("comment", ""),
                        "browseable": browseable,
                        "readOnly": read_only,
                        "abe": abe,
                        "hidden": sec_name.endswith("$"),
                        "protected": is_prot,
                        "uncPath": f"\\\\{server_name}\\{sec_name}",
                        "existsOnDisk": bool(path_val and Path(path_val).exists()),
                        "allowedGroups": allowed_groups,
                    }
                )

        return {
            "ok": True,
            "serviceStatus": status_label,
            "smbHealthy": smb_ok,
            "serverName": server_name,
            "defaultRoot": str(_SMB_SHARES_ROOT),
            "shares": shares,
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _list_smb_folders(raw_path: str) -> dict[str, object]:
    try:
        _ensure_srv_shares_permissions()
        clean = raw_path.strip() or str(_SMB_SHARES_ROOT)
        target = Path(clean).resolve(strict=False)
        if not any(target.is_relative_to(root) for root in _SMB_ALLOWED_ROOTS):
            return {"ok": False, "status_code": 403, "error": "Caminho fora das raízes autorizadas (/srv/shares ou /mnt)."}
        if not target.exists() or not target.is_dir():
            return {"ok": False, "error": f"Diretório não encontrado: {target}"}

        folders = sorted(
            [
                {"name": child.name, "path": str(child)}
                for child in target.iterdir()
                if child.is_dir() and not child.is_symlink()
            ],
            key=lambda x: x["name"].lower(),
        )
        return {"ok": True, "path": str(target), "folders": folders}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _create_smb_share(req: dict) -> dict[str, object]:
    try:
        name = _validate_smb_share_name(str(req.get("name", "")))
        if _is_protected_smb_share(name):
            return {"ok": False, "status_code": 403, "error": f"Nome reservado do sistema não permitido: {name}"}

        raw_path = str(req.get("path", "")).strip()
        if not raw_path:
            folder_slug = name.rstrip("$").strip()
            raw_path = str(_SMB_SHARES_ROOT / folder_slug)

        target_path = _validate_smb_share_path(raw_path)
        comment = str(req.get("comment", "")).replace("\r", " ").replace("\n", " ").strip()[:200]
        browseable = bool(req.get("browseable", True)) and not name.endswith("$")
        read_only = bool(req.get("readOnly", False))
        abe = bool(req.get("abe", True))
        raw_max_conn = req.get("maxConnections")
        max_conn = int(raw_max_conn) if raw_max_conn is not None and str(raw_max_conn).isdigit() else None

        _ensure_smb_global_fastshare_options()
        _ensure_srv_shares_permissions(target_path)

        def _mutate(original_text: str) -> str:
            sections = _parse_smb_conf_sections(original_text)
            for sec_name, _ in sections:
                if sec_name.lower() == name.lower():
                    raise ValueError(f"Já existe um compartilhamento chamado '{name}'.")
            stanza_lines = _build_share_stanza_lines(
                path_str=str(target_path),
                comment=comment,
                browseable=browseable,
                read_only=read_only,
                abe=abe,
                max_connections=max_conn,
            )
            block = "\n".join([f"[{name}]", *stanza_lines])
            return original_text.rstrip() + "\n\n" + block + "\n"

        _ensure_smb_global_fastshare_options()
        _transactional_smb_conf_update(_mutate)
        return {"ok": True, "name": name, "path": str(target_path)}
    except PermissionError as exc:
        return {"ok": False, "status_code": 403, "error": str(exc)}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _update_smb_share(req: dict) -> dict[str, object]:
    try:
        name = _validate_smb_share_name(str(req.get("name", "")))
        if _is_protected_smb_share(name):
            return {"ok": False, "status_code": 403, "error": f"Compartilhamento protegido do AD não pode ser alterado: {name}"}

        comment = str(req.get("comment", "")).replace("\r", " ").replace("\n", " ").strip()[:200]
        browseable = bool(req.get("browseable", True)) and not name.endswith("$")
        read_only = bool(req.get("readOnly", False))
        abe = bool(req.get("abe", True))
        raw_max_conn = req.get("maxConnections")
        max_conn = int(raw_max_conn) if raw_max_conn is not None and str(raw_max_conn).isdigit() else None

        def _mutate(original_text: str) -> str:
            sections = _parse_smb_conf_sections(original_text)
            found = False
            out_chunks: list[str] = []
            for sec_name, sec_lines in sections:
                if not sec_name:
                    out_chunks.extend(sec_lines)
                    continue
                if sec_name.lower() == name.lower():
                    found = True
                    kv = _parse_section_kv(sec_lines)
                    existing_path = kv.get("path", "")
                    if not existing_path:
                        raise ValueError(f"Compartilhamento '{name}' não possui caminho válido.")
                    _validate_smb_share_path(existing_path)
                    # Preserva listas de acesso existentes ao editar propriedades gerais
                    kept = [
                        line for line in sec_lines
                        if line.strip() and not line.strip().lower().startswith((
                            "path =", "comment =", "browseable =", "read only =",
                            "access based share enum =", "map acl inherit =",
                            "store dos attributes =", "create mask =", "directory mask =",
                            "max connections ="
                        ))
                    ]
                    new_lines = _build_share_stanza_lines(
                        path_str=existing_path,
                        comment=comment,
                        browseable=browseable,
                        read_only=read_only,
                        abe=abe,
                        max_connections=max_conn,
                    )
                    out_chunks.append(f"[{sec_name}]")
                    out_chunks.extend(new_lines)
                    out_chunks.extend(kept)
                else:
                    out_chunks.append(f"[{sec_name}]")
                    out_chunks.extend(sec_lines)
            if not found:
                raise ValueError(f"Compartilhamento '{name}' não encontrado no smb.conf.")
            return "\n".join(out_chunks).rstrip() + "\n"

        _ensure_smb_global_fastshare_options()
        _transactional_smb_conf_update(_mutate)
        smbcontrol_bin = shutil.which("smbcontrol") or "/usr/bin/smbcontrol"
        if Path(smbcontrol_bin).is_file():
            for target in ("smbd", "all"):
                subprocess.run(
                    [smbcontrol_bin, target, "close-share", name],
                    capture_output=True,
                    text=True,
                    timeout=10,
                    check=False,
                )
        return {"ok": True, "name": name}
    except PermissionError as exc:
        return {"ok": False, "status_code": 403, "error": str(exc)}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _delete_smb_share(raw_name: str) -> dict[str, object]:
    try:
        name = _validate_smb_share_name(raw_name)
        if _is_protected_smb_share(name):
            return {"ok": False, "status_code": 403, "error": f"Compartilhamento crítico '{name}' não pode ser removido."}

        def _mutate(original_text: str) -> str:
            sections = _parse_smb_conf_sections(original_text)
            found = False
            out_chunks: list[str] = []
            for sec_name, sec_lines in sections:
                if not sec_name:
                    out_chunks.extend(sec_lines)
                    continue
                if sec_name.lower() == name.lower():
                    found = True
                    continue
                out_chunks.append(f"[{sec_name}]")
                out_chunks.extend(sec_lines)
            if not found:
                raise ValueError(f"Compartilhamento '{name}' não encontrado.")
            return "\n".join(out_chunks).rstrip() + "\n"

        _ensure_smb_global_fastshare_options()
        _transactional_smb_conf_update(_mutate)
        smbcontrol_bin = shutil.which("smbcontrol") or "/usr/bin/smbcontrol"
        if Path(smbcontrol_bin).is_file():
            for target in ("smbd", "all"):
                subprocess.run(
                    [smbcontrol_bin, target, "close-share", name],
                    capture_output=True,
                    text=True,
                    timeout=10,
                    check=False,
                )
        return {"ok": True, "name": name}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _split_smb_user_list(raw_val: str) -> list[str]:
    if not raw_val.strip():
        return []
    tokens = re.findall(r'"[^"]+"|\S+', raw_val.strip())
    return [tok.strip('"').strip() for tok in tokens if tok.strip('"').strip()]


def _get_smb_share_permissions(raw_name: str) -> dict[str, object]:
    try:
        name = _validate_smb_share_name(raw_name)
        if _is_protected_smb_share(name):
            return {"ok": False, "status_code": 403, "error": f"Compartilhamento '{name}' é protegido."}

        smb_conf = Path("/etc/samba/smb.conf")
        if not smb_conf.exists():
            raise RuntimeError("/etc/samba/smb.conf não encontrado.")

        sections = _parse_smb_conf_sections(smb_conf.read_text(encoding="utf-8", errors="replace"))
        kv: dict[str, str] | None = None
        for sec_name, sec_lines in sections:
            if sec_name.lower() == name.lower():
                kv = _parse_section_kv(sec_lines)
                break
        if kv is None:
            raise ValueError(f"Compartilhamento '{name}' não encontrado.")

        share_path = kv.get("path", "")
        share_perms: list[dict[str, str]] = []
        seen_principals: dict[str, str] = {}

        for p in _split_smb_user_list(kv.get("invalid users", "")):
            seen_principals[p] = "deny"
        for p in _split_smb_user_list(kv.get("admin users", "")):
            seen_principals[p] = "full"
        for p in _split_smb_user_list(kv.get("write list", "")):
            seen_principals.setdefault(p, "change")
        for p in _split_smb_user_list(kv.get("read list", "")):
            seen_principals.setdefault(p, "read")
        for p in _split_smb_user_list(kv.get("valid users", "")):
            seen_principals.setdefault(p, "read")

        for p, lvl in seen_principals.items():
            is_grp = p.startswith("@")
            clean_p = p.lstrip("@")
            if clean_p.lower() in {"domain users", "everyone"}:
                clean_p = "Todos"
                is_grp = True
            share_perms.append(
                {
                    "principal": clean_p,
                    "isGroup": is_grp,
                    "access": lvl,
                }
            )

        ntfs_acls: list[dict[str, object]] = []
        getfacl_bin = shutil.which("getfacl") or "/usr/bin/getfacl"
        if share_path and Path(share_path).exists() and Path(getfacl_bin).is_file():
            res = subprocess.run(
                [getfacl_bin, "-p", "--absolute-names", share_path],
                capture_output=True,
                text=True,
                timeout=10,
                check=False,
            )
            if res.returncode == 0:
                for line in (res.stdout or "").splitlines():
                    stripped = line.strip()
                    if not stripped or stripped.startswith("#"):
                        continue
                    if stripped.startswith(("user:", "group:")) and not stripped.startswith(("user::", "group::")):
                        parts = stripped.split(":")
                        if len(parts) >= 3:
                            kind, entity, perms = parts[0], parts[1], parts[2]
                            ntfs_acls.append(
                                {
                                    "principal": entity,
                                    "isGroup": kind == "group",
                                    "perms": perms,
                                }
                            )

        return {
            "ok": True,
            "name": name,
            "path": share_path,
            "sharePermissions": share_perms,
            "filesystemAcls": ntfs_acls,
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _set_smb_share_permissions(req: dict) -> dict[str, object]:
    try:
        name = _validate_smb_share_name(str(req.get("name", "")))
        if _is_protected_smb_share(name):
            return {"ok": False, "status_code": 403, "error": f"Compartilhamento '{name}' é protegido."}

        share_entries = req.get("sharePermissions")
        fs_entries = req.get("filesystemAcls")
        recursive = bool(req.get("recursive", False))

        valid_users: list[str] = []
        read_list: list[str] = []
        write_list: list[str] = []
        admin_users: list[str] = []
        invalid_users: list[str] = []

        if isinstance(share_entries, list):
            for entry in share_entries:
                if not isinstance(entry, dict):
                    continue
                principal = str(entry.get("principal", "")).strip()
                is_group = bool(entry.get("isGroup", False))
                access = str(entry.get("access", "read")).strip().lower()
                if not principal:
                    continue
                if principal.lower() in {"todos", "everyone"}:
                    principal = "Domain Users"
                    is_group = True
                formatted = _format_smb_principal(principal, is_group=is_group)
                if access == "deny":
                    invalid_users.append(formatted)
                elif access == "full":
                    valid_users.append(formatted)
                    write_list.append(formatted)
                    admin_users.append(formatted)
                elif access == "change":
                    valid_users.append(formatted)
                    write_list.append(formatted)
                elif access == "read":
                    valid_users.append(formatted)
                    read_list.append(formatted)
                elif access == "none":
                    continue
                else:
                    raise ValueError(f"Nível de permissão SMB inválido: {access}")

        share_path_holder: list[str] = []

        def _mutate(original_text: str) -> str:
            sections = _parse_smb_conf_sections(original_text)
            found = False
            out_chunks: list[str] = []
            for sec_name, sec_lines in sections:
                if not sec_name:
                    out_chunks.extend(sec_lines)
                    continue
                if sec_name.lower() == name.lower():
                    found = True
                    kv = _parse_section_kv(sec_lines)
                    existing_path = kv.get("path", "")
                    _validate_smb_share_path(existing_path)
                    share_path_holder.append(existing_path)
                    browseable = kv.get("browseable", "yes").lower() in {"yes", "true", "1"}
                    if write_list or admin_users:
                        read_only = False
                    elif isinstance(share_entries, list) and len(share_entries) > 0:
                        read_only = True
                    else:
                        read_only = kv.get("read only", "no").lower() in {"yes", "true", "1"}
                    abe = kv.get("access based share enum", "yes").lower() in {"yes", "true", "1"}
                    raw_max_conn = kv.get("max connections", "").strip()
                    max_conn = int(raw_max_conn) if raw_max_conn.isdigit() else None
                    new_lines = _build_share_stanza_lines(
                        path_str=existing_path,
                        comment=kv.get("comment", ""),
                        browseable=browseable,
                        read_only=read_only,
                        abe=abe,
                        max_connections=max_conn,
                        valid_users=valid_users or None,
                        read_list=read_list or None,
                        write_list=write_list or None,
                        admin_users=admin_users or None,
                        invalid_users=invalid_users or None,
                    )
                    out_chunks.append(f"[{sec_name}]")
                    out_chunks.extend(new_lines)
                else:
                    out_chunks.append(f"[{sec_name}]")
                    out_chunks.extend(sec_lines)
            if not found:
                raise ValueError(f"Compartilhamento '{name}' não encontrado.")
            return "\n".join(out_chunks).rstrip() + "\n"

        _ensure_smb_global_fastshare_options()
        _transactional_smb_conf_update(_mutate)
        smbcontrol_bin = shutil.which("smbcontrol") or "/usr/bin/smbcontrol"
        if Path(smbcontrol_bin).is_file():
            for target in ("smbd", "all"):
                subprocess.run(
                    [smbcontrol_bin, target, "close-share", name],
                    capture_output=True,
                    text=True,
                    timeout=10,
                    check=False,
                )

        # Aplica e sincroniza ACLs POSIX no sistema de arquivos se fornecido
        if isinstance(fs_entries, list) and share_path_holder:
            target_dir = _validate_smb_share_path(share_path_holder[0])
            if target_dir.exists():
                _apply_acl_sync(target_dir, fs_entries, recursive=recursive)

        return {"ok": True, "name": name}
    except PermissionError as exc:
        return {"ok": False, "status_code": 403, "error": str(exc)}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _get_smb_sessions() -> dict[str, object]:
    try:
        smbstatus_bin = shutil.which("smbstatus") or "/usr/bin/smbstatus"
        if not Path(smbstatus_bin).is_file():
            return {"ok": True, "sessions": [], "openFiles": []}

        res = subprocess.run(
            [smbstatus_bin, "--json"],
            capture_output=True,
            text=True,
            timeout=10,
            check=False,
        )
        sessions: list[dict] = []
        open_files: list[dict] = []
        if res.returncode == 0 and (res.stdout or "").strip().startswith("{"):
            parsed = json.loads(res.stdout)
            raw_sessions = parsed.get("sessions") or {}
            if isinstance(raw_sessions, dict):
                for sid, info in raw_sessions.items():
                    if not isinstance(info, dict):
                        continue
                    sessions.append(
                        {
                            "sessionId": str(sid),
                            "username": str(info.get("username") or ""),
                            "groupname": str(info.get("groupname") or ""),
                            "remoteMachine": str(info.get("remote_machine") or ""),
                            "hostname": str(info.get("hostname") or ""),
                            "dialect": str(info.get("protocol_version") or ""),
                        }
                    )
            raw_locks = parsed.get("open_files") or {}
            if isinstance(raw_locks, dict):
                for fid, info in raw_locks.items():
                    if not isinstance(info, dict):
                        continue
                    open_files.append(
                        {
                            "fileId": str(fid),
                            "servicePath": str(info.get("service_path") or ""),
                            "filename": str(info.get("filename") or ""),
                            "username": str(info.get("username") or ""),
                        }
                    )
        return {"ok": True, "sessions": sessions, "openFiles": open_files}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _close_smb_session(client_ip: str, share_name: str) -> dict[str, object]:
    try:
        smbcontrol_bin = shutil.which("smbcontrol") or "/usr/bin/smbcontrol"
        if not Path(smbcontrol_bin).is_file():
            raise RuntimeError("Utilitário 'smbcontrol' não encontrado.")

        if client_ip.strip():
            ip_obj = ipaddress.ip_address(client_ip.strip())
            res = subprocess.run(
                [smbcontrol_bin, "smbd", "kill-client-ip", str(ip_obj)],
                capture_output=True,
                text=True,
                timeout=10,
                check=False,
            )
            if res.returncode != 0:
                raise RuntimeError((res.stderr or res.stdout or "Falha ao encerrar sessão SMB.").strip())
            return {"ok": True, "closedIp": str(ip_obj)}

        if share_name.strip():
            clean_share = _validate_smb_share_name(share_name)
            if _is_protected_smb_share(clean_share):
                return {"ok": False, "status_code": 403, "error": "Não é permitido encerrar compartilhamentos críticos do AD."}
            res = subprocess.run(
                [smbcontrol_bin, "smbd", "close-share", clean_share],
                capture_output=True,
                text=True,
                timeout=10,
                check=False,
            )
            if res.returncode != 0:
                raise RuntimeError((res.stderr or res.stdout or "Falha ao desconectar compartilhamento.").strip())
            return {"ok": True, "closedShare": clean_share}

        raise ValueError("Informe clientIp ou shareName para encerrar sessão SMB.")
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _validate_acl_target_path(raw_path: str) -> Path:
    clean = raw_path.strip()
    if not clean or any(ch in clean for ch in ("\r", "\n", "\0", ";", "|", "&", "`")):
        raise ValueError("Caminho inválido para ACL.")
    if ".." in Path(clean).parts:
        raise ValueError("Path traversal ('..') não é permitido.")
    raw_obj = Path(clean)
    if raw_obj.is_symlink():
        raise PermissionError("Edição de ACLs em links simbólicos não é permitida.")
    resolved = raw_obj.resolve(strict=False)
    allowed_acl_roots = (Path("/srv/shares"), Path("/var/lib/samba/sysvol"))
    if not any(resolved != root and resolved.is_relative_to(root) for root in allowed_acl_roots):
        raise PermissionError(
            "Edição de ACLs permitida apenas em subpastas/arquivos dentro de /srv/shares/ ou /var/lib/samba/sysvol/."
        )
    return resolved


def _get_path_acls(raw_path: str) -> dict[str, object]:
    try:
        clean = raw_path.strip()
        if not clean or any(ch in clean for ch in ("\r", "\n", "\0")):
            raise ValueError("Caminho inválido.")
        target = Path(clean).resolve(strict=False)
        if not target.exists():
            raise ValueError(f"Caminho não encontrado: {target}")

        editable = not Path(clean).is_symlink() and any(
            target != root and target.is_relative_to(root)
            for root in (Path("/srv/shares"), Path("/var/lib/samba/sysvol"))
        )

        acls: list[dict[str, object]] = []
        getfacl_bin = shutil.which("getfacl") or "/usr/bin/getfacl"
        if Path(getfacl_bin).is_file():
            res = subprocess.run(
                [getfacl_bin, "-p", "--absolute-names", str(target)],
                capture_output=True,
                text=True,
                timeout=10,
                check=False,
            )
            if res.returncode == 0:
                for line in (res.stdout or "").splitlines():
                    stripped = line.strip()
                    if not stripped or stripped.startswith("#"):
                        continue
                    if stripped.startswith(("user:", "group:")) and not stripped.startswith(("user::", "group::")):
                        parts = stripped.split(":")
                        if len(parts) >= 3:
                            kind, entity, perms = parts[0], parts[1], parts[2]
                            entity = entity.replace("\\134", "\\").replace("\\\\", "\\")
                            eff_match = re.search(r"#effective:([rwx-]{3})", stripped)
                            effective_perms = eff_match.group(1) if eff_match else perms[:3]
                            if entity:
                                acls.append(
                                    {
                                        "principal": entity,
                                        "isGroup": kind == "group",
                                        "perms": effective_perms,
                                    }
                                )
        inheritance_disabled = False
        try:
            inheritance_disabled = os.getxattr(str(target), "user.opnserver.noinherit") == b"1"
        except OSError:
            inheritance_disabled = False
        return {
            "ok": True,
            "path": str(target),
            "editable": editable,
            "inheritanceDisabled": inheritance_disabled,
            "acls": acls,
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _clear_stale_ntacl(target: Path, recursive: bool) -> None:
    """Remove xattr security.NTACL obsoleto para que o vfs_acl_xattr do Samba avalie as ACLs POSIX atuais."""
    def _drop(p: Path) -> None:
        try:
            os.removexattr(str(p), "security.NTACL")
        except OSError:
            pass

    _drop(target)
    if recursive and target.is_dir():
        for root, dirs, files in os.walk(target):
            root_p = Path(root)
            for d in dirs:
                _drop(root_p / d)
            for f in files:
                _drop(root_p / f)


def _apply_acl_sync(target: Path, entries: list | None, recursive: bool) -> int:
    """Sincroniza ACLs POSIX nomeadas (adiciona/atualiza e remove excluídas), preservando opnadmin e apiopnserver."""
    setfacl_bin = shutil.which("setfacl") or "/usr/bin/setfacl"
    if not Path(setfacl_bin).is_file():
        raise RuntimeError("Utilitário 'setfacl' (pacote acl) não encontrado no servidor.")

    if target.is_relative_to(_SMB_SHARES_ROOT) and _SMB_SHARES_ROOT.exists():
        try:
            os.chmod(_SMB_SHARES_ROOT, 0o2771)
        except OSError:
            pass

    acl_specs: list[str] = []
    desired_keys: set[tuple[str, str]] = {("g", _resolve_acl_entity(ALLOWED_LOCAL_GROUP, True))}
    try:
        desired_keys.add(("u", str(pwd.getpwnam("apiopnserver").pw_uid)))
    except KeyError:
        pass

    traverse_entities: list[tuple[str, str]] = []

    if isinstance(entries, list):
        for entry in entries:
            if not isinstance(entry, dict):
                continue
            principal = str(entry.get("principal", "")).strip()
            is_group = bool(entry.get("isGroup", False))
            perms = str(entry.get("perms", "r-x")).strip().lower()
            if not principal or not _SMB_PRINCIPAL_RE.match(principal):
                continue
            bare_lower = (principal.split("\\", 1)[1] if "\\" in principal else principal).strip().lower()
            if bare_lower in {ALLOWED_LOCAL_GROUP, "apiopnserver", "root"}:
                # Contas administrativas padrão do OPNServer são sempre preservadas com rwx abaixo
                continue
            if principal.lower() in {"todos", "everyone"}:
                principal = "Domain Users"
                is_group = True
            if perms not in {"rwx", "r-x", "r--", "---", "-wx"}:
                raise ValueError(f"Permissão ACL inválida: {perms}")
            resolved_entity = _resolve_acl_entity(principal, is_group)
            prefix = "g" if is_group else "u"
            desired_keys.add((prefix, resolved_entity))
            acl_specs.append(f"{prefix}:{resolved_entity}:{perms}")
            if target.is_dir():
                acl_specs.append(f"d:{prefix}:{resolved_entity}:{perms}")
            if perms != "---":
                traverse_entities.append((prefix, resolved_entity))

    # Sempre preserva acesso administrativo local de opnadmin e apiopnserver, máscara rwx e bloqueia 'other' (o::---)
    acl_specs.append(f"g:{ALLOWED_LOCAL_GROUP}:rwx")
    acl_specs.append("o::---")
    acl_specs.append("m::rwx")
    if target.is_dir():
        acl_specs.append(f"d:g:{ALLOWED_LOCAL_GROUP}:rwx")
        acl_specs.append("d:o::---")
        acl_specs.append("d:m::rwx")
    try:
        pwd.getpwnam("apiopnserver")
        acl_specs.append("u:apiopnserver:rwx")
        if target.is_dir():
            acl_specs.append("d:u:apiopnserver:rwx")
    except KeyError:
        pass

    getfacl_bin = shutil.which("getfacl") or "/usr/bin/getfacl"
    if Path(getfacl_bin).is_file():
        cur_res = subprocess.run(
            [getfacl_bin, "-n", "-p", "--absolute-names", str(target)],
            capture_output=True,
            text=True,
            timeout=10,
            check=False,
        )
        if cur_res.returncode == 0:
            remove_specs: list[str] = []
            for line in (cur_res.stdout or "").splitlines():
                stripped = line.strip()
                if not stripped or stripped.startswith("#"):
                    continue
                is_default = stripped.startswith("default:")
                body = stripped[len("default:"):] if is_default else stripped
                if body.startswith(("user:", "group:")) and not body.startswith(("user::", "group::")):
                    parts = body.split(":")
                    if len(parts) >= 3 and parts[1]:
                        kind_prefix = "g" if parts[0] == "group" else "u"
                        entity = parts[1].replace("\\134", "\\").replace("\\\\", "\\")
                        if (kind_prefix, entity) not in desired_keys:
                            spec = f"d:{kind_prefix}:{entity}" if is_default else f"{kind_prefix}:{entity}"
                            if spec not in remove_specs:
                                remove_specs.append(spec)
            if remove_specs:
                rm_cmd = [setfacl_bin]
                if recursive and target.is_dir():
                    rm_cmd.append("-R")
                rm_cmd.extend(["-x", ",".join(remove_specs), str(target)])
                subprocess.run(rm_cmd, capture_output=True, text=True, timeout=30, check=False)

    cmd = [setfacl_bin]
    if recursive and target.is_dir():
        cmd.append("-R")
    cmd.extend(["-m", ",".join(acl_specs), str(target)])
    res = subprocess.run(cmd, capture_output=True, text=True, timeout=30, check=False)
    if res.returncode != 0:
        raise RuntimeError((res.stderr or res.stdout or "setfacl falhou.").strip())

    # Garante permissão de travessia (--x) em diretórios pais dentro de /srv/shares para que usuários/grupos
    # consigam acessar subpastas autorizadas mesmo sem permissão de listagem na pasta pai.
    if traverse_entities and target.is_relative_to(_SMB_SHARES_ROOT) and Path(getfacl_bin).is_file():
        parent = target.parent
        while parent != _SMB_SHARES_ROOT and parent.is_relative_to(_SMB_SHARES_ROOT):
            if parent.exists() and parent.is_dir():
                p_res = subprocess.run(
                    [getfacl_bin, "-n", "-p", "--absolute-names", str(parent)],
                    capture_output=True,
                    text=True,
                    timeout=10,
                    check=False,
                )
                existing_parent_keys: set[tuple[str, str]] = set()
                if p_res.returncode == 0:
                    for line in (p_res.stdout or "").splitlines():
                        stripped = line.strip()
                        if stripped.startswith(("user:", "group:")) and not stripped.startswith(("user::", "group::")):
                            parts = stripped.split(":")
                            if len(parts) >= 3 and parts[1]:
                                existing_parent_keys.add(("g" if parts[0] == "group" else "u", parts[1]))
                missing_traverse = [
                    f"{pfx}:{ent}:--x"
                    for pfx, ent in traverse_entities
                    if (pfx, ent) not in existing_parent_keys
                ]
                if missing_traverse:
                    missing_traverse.append("m::rwx")
                    subprocess.run(
                        [setfacl_bin, "-m", ",".join(missing_traverse), str(parent)],
                        capture_output=True,
                        text=True,
                        timeout=10,
                        check=False,
                    )
            parent = parent.parent

    _clear_stale_ntacl(target, recursive=recursive)
    return len(acl_specs)


def _set_path_acls(req: dict) -> dict[str, object]:
    try:
        target = _validate_acl_target_path(str(req.get("path", "")))
        if not target.exists():
            raise ValueError(f"Caminho não encontrado: {target}")

        entries = req.get("acls")
        recursive = bool(req.get("recursive", False))
        inheritance_disabled = bool(req.get("inheritanceDisabled", False))
        applied_count = _apply_acl_sync(target, entries if isinstance(entries, list) else None, recursive)
        _ensure_smb_global_fastshare_options()
        _close_smb_shares_for_path(target)

        try:
            if inheritance_disabled:
                os.setxattr(str(target), "user.opnserver.noinherit", b"1")
            else:
                os.removexattr(str(target), "user.opnserver.noinherit")
        except OSError:
            pass

        return {
            "ok": True,
            "path": str(target),
            "appliedCount": applied_count,
            "inheritanceDisabled": inheritance_disabled,
        }
    except PermissionError as exc:
        return {"ok": False, "status_code": 403, "error": str(exc)}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def main() -> int:
    # Mantém SIG_DFL em SIGCHLD para que subprocess, apt-get e dpkg-preconfigure
    # consigam aguardar filhos com waitpid() sem falhar com ECHILD.
    signal.signal(signal.SIGCHLD, signal.SIG_DFL)
    SOCKET_PATH.parent.mkdir(parents=True, exist_ok=True)
    if SOCKET_PATH.exists():
        SOCKET_PATH.unlink()

    srv = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    srv.bind(str(SOCKET_PATH))
    try:
        gid = grp.getgrnam(SOCKET_GROUP).gr_gid
        os.chown(SOCKET_PATH, 0, gid)
        os.chown(SOCKET_PATH.parent, 0, gid)
    except KeyError:
        pass
    os.chmod(SOCKET_PATH.parent, 0o750)
    os.chmod(SOCKET_PATH, 0o660)
    srv.listen(16)
    try:
        _ensure_smb_global_fastshare_options()
    except Exception:
        pass

    while True:
        conn, _ = srv.accept()
        with conn:
            conn.settimeout(5.0)
            chunks: list[bytes] = []
            total = 0
            while total < 8192:
                chunk = conn.recv(4096)
                if not chunk:
                    break
                chunks.append(chunk)
                total += len(chunk)
                if b"\n" in chunk:
                    break
            raw = b"".join(chunks).split(b"\n", 1)[0]
            try:
                resp, fd_to_send = _handle_request(raw)
            except Exception as exc:
                resp = {"ok": False, "detail": f"Erro interno em opnserver-authd: {exc}"}
                fd_to_send = None
            payload = (json.dumps(resp) + "\n").encode("utf-8")
            if fd_to_send is not None:
                try:
                    socket.send_fds(conn, [payload], [fd_to_send])
                finally:
                    os.close(fd_to_send)
            else:
                conn.sendall(payload)


if __name__ == "__main__":
    sys.exit(main())
