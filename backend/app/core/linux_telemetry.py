from __future__ import annotations

import json
import os
import platform
import pwd
import socket
import subprocess
import time
from collections import deque
from pathlib import Path
from typing import Any

_BYTES_PER_GB = 1024**3
_BYTES_PER_MB = 1024**2

_EXCLUDED_FS_TYPES = {
    "autofs",
    "binfmt_misc",
    "bpf",
    "cgroup",
    "cgroup2",
    "configfs",
    "debugfs",
    "devpts",
    "devtmpfs",
    "efivarfs",
    "fusectl",
    "hugetlbfs",
    "mqueue",
    "nsfs",
    "overlay",
    "proc",
    "pstore",
    "ramfs",
    "rpc_pipefs",
    "securityfs",
    "selinuxfs",
    "squashfs",
    "sysfs",
    "tmpfs",
    "tracefs",
}

_MONITORED_SERVICES: list[tuple[str, str]] = [
    ("opnserver-backend.service", "OPNServer Backend API"),
    ("nginx.service", "Nginx Web Server"),
    ("ssh.service", "OpenSSH Server"),
    ("systemd-timesyncd.service", "NTP Time Sync"),
    ("samba-ad-dc.service", "Samba 4 AD DC"),
    ("smbd.service", "Samba File Server"),
    ("samba-internal-dns", "Samba Internal DNS"),
]

_prev_cpu_sample: tuple[int, int] | None = None
_cpu_history: deque[float] = deque(maxlen=30)
_mem_history: deque[float] = deque(maxlen=30)
_prev_net_sample: tuple[float, dict[str, tuple[int, int]]] | None = None
_prev_proc_ticks: tuple[float, dict[int, int]] | None = None


def _run_cmd(args: list[str], timeout: float = 2.0) -> str | None:
    """Executa um comando somente-leitura com timeout curto, retornando stdout ou None."""
    try:
        res = subprocess.run(
            args,
            capture_output=True,
            text=True,
            timeout=timeout,
            check=False,
        )
        if res.returncode == 0:
            return res.stdout.strip()
    except (OSError, subprocess.SubprocessError):
        pass
    return None


def get_os_version() -> str:
    """Lê o nome amigável da distribuição em /etc/os-release."""
    os_release = Path("/etc/os-release")
    if os_release.is_file():
        try:
            for line in os_release.read_text(encoding="utf-8", errors="ignore").splitlines():
                if line.startswith("PRETTY_NAME="):
                    return line.split("=", 1)[1].strip().strip('"')
        except OSError:
            pass
    return platform.platform()


def get_hostname_and_fqdn() -> tuple[str, str]:
    """Retorna hostname e FQDN atuais do servidor."""
    hostname = ""
    etc_hostname = Path("/etc/hostname")
    if etc_hostname.is_file():
        try:
            hostname = etc_hostname.read_text(encoding="utf-8", errors="ignore").strip().splitlines()[0].strip()
        except Exception:
            hostname = ""
    if not hostname:
        hostname = socket.gethostname()
    fqdn = socket.getfqdn() or hostname
    return hostname, fqdn


def get_timezone_and_ntp() -> tuple[str, bool]:
    """Obtém timezone e status NTP via timedatectl, com fallback para /etc/timezone."""
    tz = "UTC"
    ntp_enabled = False

    out = _run_cmd(["timedatectl", "show", "-p", "Timezone", "-p", "NTP"])
    if out:
        for line in out.splitlines():
            if line.startswith("Timezone="):
                tz = line.split("=", 1)[1].strip() or tz
            elif line.startswith("NTP="):
                ntp_enabled = line.split("=", 1)[1].strip().lower() == "yes"
        return tz, ntp_enabled

    tz_file = Path("/etc/timezone")
    if tz_file.is_file():
        try:
            tz = tz_file.read_text(encoding="utf-8", errors="ignore").strip() or tz
        except OSError:
            pass
    return tz, ntp_enabled


def get_uptime_seconds() -> int:
    """Lê o uptime do sistema em /proc/uptime."""
    try:
        raw = Path("/proc/uptime").read_text(encoding="utf-8").split()[0]
        return int(float(raw))
    except (OSError, IndexError, ValueError):
        return 0


def _read_proc_stat_totals() -> tuple[int, int] | None:
    """Retorna (idle_ticks, total_ticks) da linha agregada 'cpu' de /proc/stat."""
    try:
        first_line = Path("/proc/stat").read_text(encoding="utf-8").splitlines()[0]
        parts = [int(x) for x in first_line.split()[1:]]
        idle = parts[3] + (parts[4] if len(parts) > 4 else 0)
        total = sum(parts)
        return idle, total
    except (OSError, IndexError, ValueError):
        return None


def _read_cpu_usage_percent() -> float:
    """Calcula o uso percentual da CPU entre duas leituras de /proc/stat."""
    global _prev_cpu_sample
    current = _read_proc_stat_totals()
    if current is None:
        return 0.0

    if _prev_cpu_sample is None:
        _prev_cpu_sample = current
        time.sleep(0.12)
        second = _read_proc_stat_totals()
        if second is None:
            return 0.0
        prev_idle, prev_total = _prev_cpu_sample
        cur_idle, cur_total = second
        _prev_cpu_sample = second
    else:
        prev_idle, prev_total = _prev_cpu_sample
        cur_idle, cur_total = current
        _prev_cpu_sample = current

    delta_total = cur_total - prev_total
    delta_idle = cur_idle - prev_idle
    if delta_total <= 0:
        return _cpu_history[-1] if _cpu_history else 0.0

    usage = max(0.0, min(100.0, ((delta_total - delta_idle) / delta_total) * 100.0))
    return round(usage, 1)


def _count_processes_and_threads() -> tuple[int, int]:
    """Conta processos e threads ativos a partir de /proc."""
    proc_dir = Path("/proc")
    if not proc_dir.is_dir():
        return 0, 0

    procs = 0
    threads = 0
    try:
        for entry in proc_dir.iterdir():
            if not entry.name.isdigit():
                continue
            procs += 1
            status_file = entry / "status"
            try:
                for line in status_file.read_text(encoding="utf-8", errors="ignore").splitlines():
                    if line.startswith("Threads:"):
                        threads += int(line.split(":", 1)[1].strip())
                        break
            except (OSError, ValueError):
                threads += 1
    except OSError:
        pass
    return procs, threads


def get_cpu_metrics() -> dict[str, Any]:
    """Coleta informações e métricas em tempo real da CPU."""
    model = platform.processor() or "Unknown CPU"
    logical_processors = os.cpu_count() or 1
    physical_ids: set[str] = set()
    cores_per_socket: int | None = None
    mhz_values: list[float] = []

    cpuinfo = Path("/proc/cpuinfo")
    if cpuinfo.is_file():
        try:
            for line in cpuinfo.read_text(encoding="utf-8", errors="ignore").splitlines():
                if ":" not in line:
                    continue
                key, val = [p.strip() for p in line.split(":", 1)]
                if key == "model name" and val:
                    model = val
                elif key == "physical id" and val:
                    physical_ids.add(val)
                elif key == "cpu cores" and val.isdigit():
                    cores_per_socket = int(val)
                elif key == "cpu MHz":
                    try:
                        mhz_values.append(float(val))
                    except ValueError:
                        pass
        except OSError:
            pass

    sockets = max(1, len(physical_ids))
    cores = (cores_per_socket * sockets) if cores_per_socket else logical_processors
    speed_ghz = round((sum(mhz_values) / len(mhz_values)) / 1000.0, 2) if mhz_values else 0.0

    usage = _read_cpu_usage_percent()
    _cpu_history.append(usage)
    procs, threads = _count_processes_and_threads()

    return {
        "model": model,
        "usagePercent": usage,
        "speedGhz": speed_ghz,
        "baseSpeedGhz": speed_ghz,
        "sockets": sockets,
        "cores": cores,
        "logicalProcessors": logical_processors,
        "processesCount": procs,
        "threadsCount": threads,
        "uptimeSeconds": get_uptime_seconds(),
        "history": list(_cpu_history),
    }


def get_memory_metrics() -> dict[str, Any]:
    """Coleta métricas de memória RAM em /proc/meminfo."""
    mem_total_kb = 0
    mem_avail_kb = 0

    meminfo = Path("/proc/meminfo")
    if meminfo.is_file():
        try:
            for line in meminfo.read_text(encoding="utf-8", errors="ignore").splitlines():
                if line.startswith("MemTotal:"):
                    mem_total_kb = int(line.split()[1])
                elif line.startswith("MemAvailable:"):
                    mem_avail_kb = int(line.split()[1])
        except (OSError, IndexError, ValueError):
            pass

    total_gb = round((mem_total_kb * 1024) / _BYTES_PER_GB, 2)
    used_kb = max(0, mem_total_kb - mem_avail_kb)
    used_gb = round((used_kb * 1024) / _BYTES_PER_GB, 2)
    usage_pct = round((used_kb / mem_total_kb) * 100.0, 1) if mem_total_kb > 0 else 0.0

    _mem_history.append(usage_pct)
    return {
        "usedGb": used_gb,
        "totalGb": total_gb,
        "usagePercent": usage_pct,
        "history": list(_mem_history),
    }


def get_linux_disks() -> list[dict[str, Any]]:
    """Lista sistemas de arquivos reais montados no Linux (priorizando a raiz '/')."""
    mounts_file = Path("/proc/mounts")
    if not mounts_file.is_file():
        return []

    seen_mounts: set[str] = set()
    seen_devices: set[str] = set()
    disks: list[dict[str, Any]] = []

    try:
        lines = mounts_file.read_text(encoding="utf-8", errors="ignore").splitlines()
    except OSError:
        return []

    for line in lines:
        parts = line.split()
        if len(parts) < 3:
            continue
        device, mountpoint, fstype = parts[0], parts[1], parts[2]
        mountpoint = mountpoint.replace("\\040", " ")

        if fstype in _EXCLUDED_FS_TYPES:
            continue
        if mountpoint.startswith(("/proc", "/sys", "/dev", "/run", "/snap")):
            continue
        if mountpoint in seen_mounts:
            continue
        if device.startswith("/dev/") and device in seen_devices and mountpoint != "/":
            continue

        try:
            st = os.statvfs(mountpoint)
        except OSError:
            continue

        total_bytes = st.f_blocks * st.f_frsize
        if total_bytes <= 0:
            continue

        free_avail_bytes = st.f_bavail * st.f_frsize
        used_bytes = max(0, (st.f_blocks - st.f_bfree) * st.f_frsize)
        non_root_total = used_bytes + free_avail_bytes
        usage_pct = round((used_bytes / non_root_total) * 100.0, 1) if non_root_total > 0 else 0.0

        seen_mounts.add(mountpoint)
        if device.startswith("/dev/"):
            seen_devices.add(device)

        disks.append(
            {
                "device": device,
                "mountpoint": mountpoint,
                "filesystem": fstype,
                "usedGb": round(used_bytes / _BYTES_PER_GB, 2),
                "totalGb": round(total_bytes / _BYTES_PER_GB, 2),
                "freeGb": round(free_avail_bytes / _BYTES_PER_GB, 2),
                "usagePercent": usage_pct,
            }
        )

    disks.sort(key=lambda d: (0 if d["mountpoint"] == "/" else 1, d["mountpoint"]))
    return disks


def get_network_interfaces() -> list[dict[str, Any]]:
    """Coleta interfaces de rede, IPs e taxa aproximada RX/TX em Kbps."""
    global _prev_net_sample
    now = time.monotonic()

    rx_tx_bytes: dict[str, tuple[int, int]] = {}
    net_dev = Path("/proc/net/dev")
    if net_dev.is_file():
        try:
            for line in net_dev.read_text(encoding="utf-8", errors="ignore").splitlines()[2:]:
                if ":" not in line:
                    continue
                iface, stats = line.split(":", 1)
                iface = iface.strip()
                cols = stats.split()
                if len(cols) >= 9:
                    rx_tx_bytes[iface] = (int(cols[0]), int(cols[8]))
        except (OSError, ValueError):
            pass

    rates: dict[str, tuple[float, float]] = {}
    if _prev_net_sample is not None:
        prev_t, prev_bytes = _prev_net_sample
        dt = now - prev_t
        if dt > 0.05:
            for iface, (rx, tx) in rx_tx_bytes.items():
                if iface in prev_bytes:
                    prx, ptx = prev_bytes[iface]
                    rx_kbps = max(0.0, ((rx - prx) * 8.0) / 1000.0 / dt)
                    tx_kbps = max(0.0, ((tx - ptx) * 8.0) / 1000.0 / dt)
                    rates[iface] = (round(rx_kbps, 1), round(tx_kbps, 1))
    _prev_net_sample = (now, rx_tx_bytes)

    ip_map: dict[str, tuple[str, str]] = {}
    ip_json = _run_cmd(["ip", "-j", "addr"])
    if ip_json:
        try:
            for item in json.loads(ip_json):
                name = item.get("ifname", "")
                if not name or name == "lo":
                    continue
                oper = str(item.get("operstate", "UNKNOWN")).upper()
                addrs = [
                    f"{a['local']}/{a['prefixlen']}"
                    for a in item.get("addr_info", [])
                    if a.get("family") == "inet" and a.get("local")
                ]
                ip_map[name] = (", ".join(addrs) if addrs else "Sem IPv4", oper)
        except (json.JSONDecodeError, KeyError, TypeError):
            pass

    interfaces: list[dict[str, Any]] = []
    for name in sorted(set(ip_map.keys()) | (set(rx_tx_bytes.keys()) - {"lo"})):
        ip_addr, status = ip_map.get(name, ("Sem IPv4", "UNKNOWN"))
        rx_kbps, tx_kbps = rates.get(name, (0.0, 0.0))
        interfaces.append(
            {
                "name": name,
                "ipAddress": ip_addr,
                "rxKbps": rx_kbps,
                "txKbps": tx_kbps,
                "status": status,
            }
        )
    return interfaces


def _is_local_dns_port_open() -> bool:
    """Verifica se a porta 53 TCP local do Samba Internal DNS está aceitando conexões."""
    try:
        with socket.create_connection(("127.0.0.1", 53), timeout=1.0):
            return True
    except OSError:
        return False


def get_services_status() -> list[dict[str, Any]]:
    """Consulta o status dos principais serviços systemd sem exigir root."""
    items: list[dict[str, Any]] = []
    for unit_name, display_name in _MONITORED_SERVICES:
        systemd_unit = "samba-ad-dc.service" if unit_name == "samba-internal-dns" else unit_name
        out = _run_cmd(
            ["systemctl", "show", systemd_unit, "--property=LoadState,ActiveState,MainPID"]
        )
        props: dict[str, str] = {}
        if out:
            for line in out.splitlines():
                if "=" in line:
                    k, v = line.split("=", 1)
                    props[k] = v.strip()

        load_state = props.get("LoadState", "not-found")
        active_state = props.get("ActiveState", "inactive")
        pid_raw = props.get("MainPID", "0")
        pid = int(pid_raw) if pid_raw.isdigit() and int(pid_raw) > 0 else None

        if load_state != "loaded":
            status = "Não configurado"
        elif active_state == "active":
            if unit_name == "samba-internal-dns" and not _is_local_dns_port_open():
                status = "Falha"
            else:
                status = "Ativo"
        elif active_state == "failed":
            status = "Falha"
        elif active_state in ("inactive", "deactivating"):
            status = "Parado"
        else:
            status = "Inativo"

        items.append(
            {
                "name": unit_name.removesuffix(".service"),
                "displayName": display_name,
                "status": status,
                "pid": pid,
            }
        )
    return items


def get_top_processes(limit: int = 30) -> list[dict[str, Any]]:
    """Lista os principais processos do servidor a partir de /proc."""
    global _prev_proc_ticks
    proc_dir = Path("/proc")
    if not proc_dir.is_dir():
        return []

    now = time.monotonic()
    page_size = os.sysconf("SC_PAGE_SIZE") if hasattr(os, "sysconf") else 4096
    clk_tck = os.sysconf("SC_CLK_TCK") if hasattr(os, "sysconf") else 100
    num_cpus = os.cpu_count() or 1

    prev_t, prev_ticks = _prev_proc_ticks if _prev_proc_ticks else (now, {})
    dt = max(0.0, now - prev_t)
    new_ticks: dict[int, int] = {}
    processes: list[dict[str, Any]] = []

    try:
        entries = list(proc_dir.iterdir())
    except OSError:
        return []

    for entry in entries:
        if not entry.name.isdigit():
            continue
        pid = int(entry.name)
        try:
            stat_text = (entry / "stat").read_text(encoding="utf-8", errors="ignore")
            rparen = stat_text.rfind(")")
            if rparen == -1:
                continue
            lparen = stat_text.find("(")
            comm = stat_text[lparen + 1 : rparen]
            rest = stat_text[rparen + 2 :].split()
            state = rest[0]
            utime = int(rest[11])
            stime = int(rest[12])
            rss_pages = int(rest[21])

            total_ticks = utime + stime
            new_ticks[pid] = total_ticks

            cpu_pct = 0.0
            if dt > 0.05 and pid in prev_ticks:
                delta_ticks = max(0, total_ticks - prev_ticks[pid])
                cpu_pct = round(
                    min(100.0, ((delta_ticks / clk_tck) / dt / num_cpus) * 100.0), 1
                )

            uid = (entry / "stat").stat().st_uid
            try:
                user = pwd.getpwuid(uid).pw_name
            except KeyError:
                user = str(uid)

            mem_mb = round((rss_pages * page_size) / _BYTES_PER_MB, 1)
            processes.append(
                {
                    "pid": pid,
                    "name": comm,
                    "user": user,
                    "cpuPercent": cpu_pct,
                    "memoryMb": mem_mb,
                    "status": state,
                }
            )
        except (OSError, IndexError, ValueError):
            continue

    _prev_proc_ticks = (now, new_ticks)
    processes.sort(key=lambda p: (p["cpuPercent"], p["memoryMb"]), reverse=True)
    return processes[:limit]
