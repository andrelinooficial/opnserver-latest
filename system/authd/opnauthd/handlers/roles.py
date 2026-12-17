"""Handler privilegiado de instalação de roles do servidor e promoção a Controlador de Domínio Samba AD."""

from __future__ import annotations

import fcntl
import ipaddress
import os
import re
import secrets
import shutil
import socket
import threading
import time
from datetime import datetime
from pathlib import Path

from opnauthd.core import runner
from opnauthd.core.audit import emit_audit_event
from opnauthd.dispatcher import action
from opnauthd.core.hostinfo import (
    _detect_primary_global_ipv4,
    _read_current_short_hostname,
    _sync_etc_hosts,
)
from opnauthd.core.samba import (
    _resolve_samba_tool,
)
from opnauthd.core.validators import (
    _HOSTNAME_RE,
)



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


_JOB_TTL_SECONDS = 3600.0
_JOB_MAX_HISTORY = 50
_ROLE_JOBS_LOCK = threading.Lock()


_ROLE_JOBS: dict[str, dict[str, object]] = {}


_AD_PROMOTE_LOCK = threading.Lock()


_AD_PROMOTE_JOBS: dict[str, dict[str, object]] = {}


def _prune_jobs_locked(store: dict[str, dict[str, object]]) -> None:
    """Remove jobs finalizados expirados (TTL) ou excedentes mantendo jobs em execução."""
    now = time.monotonic()
    expired = [
        jid
        for jid, job in store.items()
        if job.get("status") != "running"
        and (now - float(job.get("finishedMono") or job.get("startedMono") or now)) > _JOB_TTL_SECONDS
    ]
    for jid in expired:
        store.pop(jid, None)

    if len(store) > _JOB_MAX_HISTORY:
        finished_sorted = sorted(
            (
                (float(job.get("finishedMono") or job.get("startedMono") or 0.0), jid)
                for jid, job in store.items()
                if job.get("status") != "running"
            ),
            key=lambda item: item[0],
        )
        excess = len(store) - _JOB_MAX_HISTORY
        for _, jid in finished_sorted[:excess]:
            store.pop(jid, None)


_FQDN_RE = re.compile(r"^[a-z0-9-]+(\.[a-z0-9-]+)+$")


_NETBIOS_RE = re.compile(r"^[A-Z0-9-]{1,15}$")


_APT_RESILIENT_OPTS: tuple[str, ...] = (
    "-o",
    "DPkg::Lock::Timeout=300",
    "-o",
    "Acquire::Retries=3",
    "-o",
    "Acquire::http::Timeout=30",
    "-o",
    "Acquire::https::Timeout=30",
)

_MIN_DISK_MB_FOR_ROLES = 1024


def _has_ad_schema_files() -> bool:
    """Retorna True se o diretório de esquemas AD do Samba contiver arquivos .ldf."""
    schema_dir = Path("/usr/share/samba/setup/ad-schema")
    if not schema_dir.is_dir():
        return False
    return any(schema_dir.glob("*.ldf"))


def _is_package_installed(pkg: str) -> bool:
    """Verifica via dpkg-query se um pacote Debian/Ubuntu está instalado."""
    if pkg == "samba-ad-provision" and _has_ad_schema_files():
        return True

    candidates = [pkg]
    if pkg == "bind9-dnsutils":
        candidates.append("dnsutils")
    elif pkg == "dnsutils":
        candidates.append("bind9-dnsutils")

    for candidate in candidates:
        try:
            res = runner.run(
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


def _is_service_active(svc: str) -> bool:
    """Retorna True se o unit systemd informado estiver ativo."""
    try:
        res = runner.run(
            ["systemctl", "is-active", "--quiet", svc],
            timeout=5,
            check=False,
        )
        return res.returncode == 0
    except Exception:
        return False


_INSTALL_LOCK_FILE = Path("/run/opnserver-install.lock")
_ROLES_LOG_DIR = Path("/var/log")


def _is_system_installer_locked() -> bool:
    """Verifica sem bloquear se o instalador/atualizador do OPNServer está segurando /run/opnserver-install.lock."""
    if not _INSTALL_LOCK_FILE.exists() or not hasattr(fcntl, "flock"):
        return False
    try:
        with open(_INSTALL_LOCK_FILE, "r+", encoding="utf-8") as fh:
            try:
                fcntl.flock(fh.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
                fcntl.flock(fh.fileno(), fcntl.LOCK_UN)
                return False
            except BlockingIOError:
                return True
    except OSError:
        return False


def _find_running_job_id(store: dict[str, dict[str, object]], lock: threading.Lock) -> str:
    with lock:
        for jid, job in store.items():
            if job.get("status") == "running":
                return str(jid)
    return ""


def _create_job_log_file(prefix: str) -> Path | None:
    """Cria arquivo persistente em /var/log/<prefix>_<data_hora>.log (0640) quando disponível."""
    try:
        if not _ROLES_LOG_DIR.is_dir():
            return None
        stamp = datetime.now().strftime("%Y-%m-%d_%H-%M-%S")
        log_path = _ROLES_LOG_DIR / f"{prefix}_{stamp}.log"
        log_path.touch(exist_ok=True)
        try:
            os.chmod(log_path, 0o640)
        except OSError:
            pass
        return log_path
    except OSError:
        return None


def _collect_stage1_preflight() -> dict[str, object]:
    """Coleta checagens leves em tempo real para a tela 'Antes de Começar' (SMB-010)."""
    disk_mb_values: list[int] = []
    for mp in ("/", "/var"):
        try:
            disk_mb_values.append(shutil.disk_usage(mp).free // (1024 * 1024))
        except OSError:
            pass
    disk_free_mb = min(disk_mb_values) if disk_mb_values else 0
    disk_ok = disk_free_mb >= _MIN_DISK_MB_FOR_ROLES

    host = socket.gethostname().strip()
    short_host = host.split(".")[0].lower() if host else ""
    hostname_ok = bool(short_host and _HOSTNAME_RE.match(short_host) and short_host not in {"localhost", "ubuntu"})

    static_ip_ok = False
    try:
        ip_res = runner.run(
            ["ip", "-4", "-o", "addr", "show", "scope", "global"],
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
        )
        for ln in (ip_res.stdout or "").splitlines():
            if "inet " in ln and " dynamic " not in f" {ln} ":
                static_ip_ok = True
                break
    except Exception:
        pass

    dpkg_ok = True
    try:
        aud = runner.run(
            ["dpkg", "--audit"],
            stdin=runner.DEVNULL,
            capture_output=True,
            text=True,
            timeout=10,
            check=False,
        )
        dpkg_ok = aud.returncode == 0 and not (aud.stdout or "").strip()
    except Exception:
        dpkg_ok = True

    return {
        "diskFreeMb": disk_free_mb,
        "diskOk": disk_ok,
        "hostname": host,
        "hostnameOk": hostname_ok,
        "staticIpOk": static_ip_ok,
        "dpkgOk": dpkg_ok,
    }


def _get_roles_status() -> dict[str, object]:
    """Retorna as roles realmente instaladas no Ubuntu e o estado de promoção do Samba AD DC."""
    installed_roles: list[str] = []
    incomplete_roles: list[str] = []
    samba_tool_bin = _resolve_samba_tool()
    for role_id, pkgs in _ROLE_PACKAGES.items():
        installed_count = sum(1 for pkg in pkgs if _is_package_installed(pkg))
        if installed_count == len(pkgs):
            if role_id == "ad-ds" and not samba_tool_bin:
                incomplete_roles.append(role_id)
            else:
                installed_roles.append(role_id)
        elif installed_count > 0:
            incomplete_roles.append(role_id)

    sam_ldb = Path("/var/lib/samba/private/sam.ldb")
    ad_promoted = sam_ldb.exists()
    smbd_active_warning = (not ad_promoted) and _is_service_active("smbd")
    samba_version = ""
    if samba_tool_bin:
        try:
            ver = runner.run(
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

    active_install_job_id = _find_running_job_id(_ROLE_JOBS, _ROLE_JOBS_LOCK)
    active_promote_job_id = _find_running_job_id(_AD_PROMOTE_JOBS, _AD_PROMOTE_LOCK)

    return {
        "ok": True,
        "installedRoles": installed_roles,
        "incompleteRoles": incomplete_roles,
        "adPromoted": ad_promoted,
        "requiresPromotion": ("ad-ds" in installed_roles) and (not ad_promoted),
        "smbdActiveWarning": smbd_active_warning,
        "activeInstallJobId": active_install_job_id,
        "activePromoteJobId": active_promote_job_id,
        "preflight": _collect_stage1_preflight(),
        "sambaVersion": samba_version,
        "rolePackages": {k: list(v) for k, v in _ROLE_PACKAGES.items()},
    }


def _append_role_job_log(
    job_id: str,
    line: str,
    percent: int | None = None,
    step: str | None = None,
) -> None:
    clean = line.strip()
    log_file_path: Path | None = None
    with _ROLE_JOBS_LOCK:
        job = _ROLE_JOBS.get(job_id)
        if not job:
            return
        raw_log_path = job.get("logFile")
        if isinstance(raw_log_path, str) and raw_log_path:
            log_file_path = Path(raw_log_path)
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

    if clean and log_file_path is not None:
        try:
            with open(log_file_path, "a", encoding="utf-8") as fh:
                fh.write(f"[{datetime.now().strftime('%H:%M:%S')}] {clean}\n")
        except OSError:
            pass


def _preflight_roles_install(job_id: str, env: dict[str, str]) -> None:
    """Valida espaço em disco e integridade do dpkg antes de acionar apt-get (SMB-001)."""
    for mount_path in ("/", "/var"):
        try:
            usage = shutil.disk_usage(mount_path)
            free_mb = usage.free // (1024 * 1024)
        except OSError:
            continue
        if free_mb < _MIN_DISK_MB_FOR_ROLES:
            raise RuntimeError(
                f"Espaço livre insuficiente em '{mount_path}' ({free_mb} MB livres; mínimo exigido: {_MIN_DISK_MB_FOR_ROLES} MB)."
            )

    audit_res = runner.run(
        ["dpkg", "--audit"],
        env=env,
        stdin=runner.DEVNULL,
        capture_output=True,
        text=True,
        timeout=30,
        check=False,
    )
    if audit_res.returncode != 0 or (audit_res.stdout or "").strip():
        _append_role_job_log(
            job_id,
            "Estado pendente do dpkg detectado; executando recuperação segura (dpkg --configure -a)...",
            8,
            "dpkg-recover",
        )
        rec = runner.run(
            ["dpkg", "--configure", "-a"],
            env=env,
            stdin=runner.DEVNULL,
            capture_output=True,
            text=True,
            timeout=300,
            check=False,
        )
        if rec.returncode != 0:
            raise RuntimeError(
                (rec.stderr or rec.stdout or "").strip()
                or "Falha ao recuperar estado interrompido do dpkg (dpkg --configure -a)."
            )


def _is_apt_package_available(pkg: str, env: dict[str, str]) -> bool:
    """Verifica via apt-cache se um pacote existe nos repositórios configurados."""
    res = runner.run(
        ["apt-cache", "show", pkg],
        env=env,
        stdin=runner.DEVNULL,
        capture_output=True,
        text=True,
        timeout=10,
        check=False,
    )
    return res.returncode == 0 and bool((res.stdout or "").strip())


def _resolve_available_packages(job_id: str, packages: list[str], env: dict[str, str]) -> list[str]:
    """Valida disponibilidade dos pacotes no Ubuntu 26.04 e aplica fallbacks conhecidos (SMB-004)."""
    resolved: list[str] = []
    missing: list[str] = []
    for pkg in packages:
        if _is_apt_package_available(pkg, env):
            resolved.append(pkg)
            continue
        if pkg == "bind9-dnsutils" and _is_apt_package_available("dnsutils", env):
            _append_role_job_log(job_id, "Pacote 'bind9-dnsutils' indisponível; usando fallback 'dnsutils'.")
            resolved.append("dnsutils")
            continue
        if pkg == "samba-ad-provision" and _is_apt_package_available("samba-ad-dc", env):
            _append_role_job_log(
                job_id,
                "Pacote separado 'samba-ad-provision' não listado no repositório; esquemas AD serão providos por 'samba-ad-dc'.",
            )
            continue
        missing.append(pkg)

    if missing:
        raise RuntimeError(
            f"Pacote(s) indisponível(is) nos repositórios APT configurados: {', '.join(missing)}. "
            "Verifique os repositórios Ubuntu (main/universe) e a conectividade."
        )
    return resolved


def _run_popen_with_watchdog(
    cmd: list[str],
    *,
    env: dict[str, str],
    timeout_sec: int,
    on_line,
) -> int:
    """Executa Popen com stdin=DEVNULL e watchdog real de timeout para impedir deadlock (SMB-003)."""
    proc = runner.Popen(
        cmd,
        env=env,
        stdin=runner.DEVNULL,
        stdout=runner.PIPE,
        stderr=runner.STDOUT,
        text=True,
        bufsize=1,
    )
    timed_out = threading.Event()

    def _on_timeout() -> None:
        timed_out.set()
        try:
            proc.terminate()
        except OSError:
            pass
        time.sleep(3.0)
        if proc.poll() is None:
            try:
                proc.kill()
            except OSError:
                pass

    watchdog = threading.Timer(float(timeout_sec), _on_timeout)
    watchdog.daemon = True
    watchdog.start()
    try:
        if proc.stdout is not None:
            for raw_line in proc.stdout:
                on_line(raw_line)
        ret = proc.wait(timeout=30)
    finally:
        watchdog.cancel()

    if timed_out.is_set():
        raise TimeoutError(
            f"Tempo limite ({timeout_sec}s) excedido durante a instalação de pacotes APT."
        )
    return int(ret)


def _run_install_roles_job(job_id: str, roles: list[str]) -> None:
    """Executa preflight, apt-get update/install não-interativo e prepara o Ubuntu para a Etapa 2."""
    env = os.environ.copy()
    env["PATH"] = "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
    env["DEBIAN_FRONTEND"] = "noninteractive"
    env["NEEDRESTART_MODE"] = "l"
    env["NEEDRESTART_SUSPEND"] = "1"
    env["APT_LISTCHANGES_FRONTEND"] = "none"

    packages: list[str] = []
    for role_id in roles:
        for pkg in _ROLE_PACKAGES.get(role_id, []):
            if pkg not in packages:
                packages.append(pkg)

    try:
        _append_role_job_log(job_id, "Executando pré-validação de disco e integridade do dpkg...", 6, "preflight")
        _preflight_roles_install(job_id, env)

        _append_role_job_log(job_id, "Atualizando índices de pacotes (apt-get update)...", 12, "apt-update")
        upd = runner.run(
            ["apt-get", *_APT_RESILIENT_OPTS, "update", "-qq"],
            env=env,
            stdin=runner.DEVNULL,
            capture_output=True,
            text=True,
            timeout=240,
            check=False,
        )
        if upd.returncode != 0:
            raise RuntimeError(upd.stderr.strip() or "Falha ao executar apt-get update.")

        resolved_packages = _resolve_available_packages(job_id, packages, env)

        if "ad-ds" in roles and shutil.which("debconf-set-selections"):
            _append_role_job_log(job_id, "Configurando respostas não-interativas do krb5-config...", 20, "preseed")
            preseed = (
                "krb5-config krb5-config/default_realm string OPNSERVER.LOCAL\n"
                "krb5-config krb5-config/kerberos_servers string\n"
                "krb5-config krb5-config/admin_server string\n"
            )
            runner.run(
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
            f"Instalando pacotes ({len(resolved_packages)} pacotes): {', '.join(resolved_packages)}",
            25,
            "apt-install",
        )
        pct_state = [25]

        def _handle_apt_line(raw_line: str) -> None:
            stripped = raw_line.strip()
            step_label: str | None = None
            next_pct: int | None = None
            if stripped.startswith(("Get:", "Hit:", "Fetched ")):
                step_label = "apt-download"
                next_pct = min(48, max(pct_state[0], 26) + 1)
            elif stripped.startswith(("Unpacking ", "Descompactando ")):
                step_label = "apt-unpack"
                next_pct = min(68, max(pct_state[0], 50) + 1)
            elif stripped.startswith(("Setting up ", "Configurando ")):
                step_label = "apt-configure"
                next_pct = min(84, max(pct_state[0], 70) + 1)
            elif stripped.startswith(("Processing triggers ", "Processando gatilhos ")):
                step_label = "apt-triggers"
                next_pct = min(89, max(pct_state[0], 86) + 1)

            if next_pct is not None and next_pct > pct_state[0]:
                pct_state[0] = next_pct
            _append_role_job_log(job_id, raw_line, pct_state[0], step_label)

        ret = _run_popen_with_watchdog(
            [
                "apt-get",
                *_APT_RESILIENT_OPTS,
                "install",
                "-y",
                "--no-install-recommends",
                "-o",
                "Dpkg::Options::=--force-confdef",
                "-o",
                "Dpkg::Options::=--force-confold",
                *resolved_packages,
            ],
            env=env,
            timeout_sec=900,
            on_line=_handle_apt_line,
        )
        if ret != 0:
            raise RuntimeError(f"apt-get install retornou código {ret}.")

        _append_role_job_log(job_id, "Validando binários instalados e isolando serviços padrão...", 90, "post-install")
        missing_pkgs = [pkg for pkg in resolved_packages if not _is_package_installed(pkg)]
        if missing_pkgs:
            raise RuntimeError(
                f"Pacotes não foram instalados corretamente pelo apt-get: {', '.join(missing_pkgs)}"
            )

        if "ad-ds" in roles and not Path("/var/lib/samba/private/sam.ldb").exists():
            for svc in ("smbd", "nmbd", "winbind"):
                runner.run(["systemctl", "stop", svc], stdin=runner.DEVNULL, capture_output=True, timeout=15, check=False)
                runner.run(["systemctl", "disable", svc], stdin=runner.DEVNULL, capture_output=True, timeout=15, check=False)
                runner.run(["systemctl", "mask", svc], stdin=runner.DEVNULL, capture_output=True, timeout=15, check=False)
            runner.run(["systemctl", "stop", "samba-ad-dc"], stdin=runner.DEVNULL, capture_output=True, timeout=15, check=False)
            runner.run(["systemctl", "disable", "samba-ad-dc"], stdin=runner.DEVNULL, capture_output=True, timeout=15, check=False)
            _append_role_job_log(
                job_id,
                "Serviços smbd/nmbd/winbind parados, desabilitados e mascarados (mask) para evitar conflito nas portas 139/445 antes da promoção AD DC.",
                95,
            )

        samba_tool_bin = _resolve_samba_tool()
        if "ad-ds" in roles and not samba_tool_bin:
            raise RuntimeError("Binário 'samba-tool' não encontrado após a instalação dos pacotes.")

        if samba_tool_bin:
            ver_check = runner.run(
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
                job["finishedMono"] = time.monotonic()
        emit_audit_event(
            event="roles_install_completed",
            action="start_install_roles",
            domain="roles",
            mutating=True,
            peer_uid=0,
            peer_pid=os.getpid(),
            ok=True,
            target=",".join(roles),
            detail=f"Instalação concluída com sucesso ({len(resolved_packages)} pacotes).",
        )
    except Exception as exc:
        _append_role_job_log(job_id, f"[ERRO] {exc}", None, "error")
        with _ROLE_JOBS_LOCK:
            job = _ROLE_JOBS.get(job_id)
            if job:
                job["status"] = "error"
                job["error"] = str(exc)
                job["finishedMono"] = time.monotonic()
        emit_audit_event(
            event="roles_install_failed",
            action="start_install_roles",
            domain="roles",
            mutating=True,
            peer_uid=0,
            peer_pid=os.getpid(),
            ok=False,
            target=",".join(roles),
            detail=str(exc),
        )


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

    if _find_running_job_id(_AD_PROMOTE_JOBS, _AD_PROMOTE_LOCK):
        return {
            "ok": False,
            "error": "Existe uma promoção a Controlador de Domínio em andamento. Aguarde a conclusão antes de instalar funções.",
        }
    if _is_system_installer_locked():
        return {
            "ok": False,
            "error": "Uma instalação ou atualização do OPNServer está em andamento (/run/opnserver-install.lock). Aguarde concluir.",
        }

    log_path = _create_job_log_file("opnserver-roles-install")
    with _ROLE_JOBS_LOCK:
        _prune_jobs_locked(_ROLE_JOBS)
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
            "logFile": str(log_path) if log_path else "",
            "requiresPromotion": False,
            "installedRoles": [],
            "error": None,
            "startedMono": time.monotonic(),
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
            "logFile": str(job.get("logFile") or ""),
            "error": job.get("error"),
        }


def _validate_ad_admin_password(password: str, netbios: str = "") -> str | None:
    """Valida complexidade compatível com Samba 4 AD DC antes de iniciar a promoção (AD-003)."""
    if len(password) < 8:
        return "A senha de administrador/DSRM deve ter ao menos 8 caracteres."
    classes = sum(
        [
            any("A" <= ch <= "Z" for ch in password),
            any("a" <= ch <= "z" for ch in password),
            any("0" <= ch <= "9" for ch in password),
            any(not ch.isalnum() for ch in password),
        ]
    )
    if classes < 3:
        return (
            "A senha do Administrador/DSRM deve combinar ao menos 3 tipos de caracteres "
            "(letras maiúsculas, minúsculas, números e símbolos) para atender à política do Samba 4 AD DC."
        )
    low = password.lower()
    if "administrator" in low:
        return "A senha do Administrador/DSRM não pode conter a palavra 'administrator'."
    nb = netbios.strip().lower()
    if len(nb) >= 3 and nb in low:
        return f"A senha do Administrador/DSRM não pode conter o nome NetBIOS do domínio ('{netbios}')."
    return None


def _check_ad_port_conflicts() -> list[str]:
    """Verifica se portas críticas do AD DC (53, 88, 389, 445) estão ocupadas por terceiros (AD-004)."""
    conflicts: list[str] = []
    if not shutil.which("ss"):
        return conflicts
    try:
        res = runner.run(
            ["ss", "-lntup"],
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
        )
        lines = (res.stdout or "").splitlines()
    except Exception:
        return conflicts

    critical_ports = ("53", "88", "389", "445")
    for port in critical_ports:
        pat = re.compile(rf"[:.]{port}\s")
        for ln in lines:
            if not pat.search(ln):
                continue
            # Porta 53 ocupada por systemd-resolved será liberada automaticamente na promoção
            if port == "53" and "systemd-resolve" in ln:
                continue
            conflicts.append(f"porta {port} ({ln.strip()[:80]})")
            break
    return conflicts


def _check_ad_prereqs() -> dict[str, object]:
    """Verifica pré-requisitos reais do Ubuntu antes de promover a Samba 4 AD DC (AD-004)."""
    checks: list[dict[str, object]] = []
    has_samba_tool = bool(_resolve_samba_tool())
    has_ad_pkg = _is_package_installed("samba-ad-dc")
    checks.append(
        {
            "id": "packages",
            "ok": has_samba_tool and has_ad_pkg,
            "message": "Binários do Samba 4 AD DC instalados (samba-tool / samba-ad-dc)"
            if (has_samba_tool and has_ad_pkg)
            else "Pacotes do Samba 4 AD DC não instalados. Conclua a Etapa 1 primeiro.",
        }
    )

    already_promoted = Path("/var/lib/samba/private/sam.ldb").exists()
    checks.append(
        {
            "id": "not_promoted",
            "ok": not already_promoted,
            "message": "Nenhuma base Samba AD DC existente encontrada"
            if not already_promoted
            else "Este servidor já foi promovido (/var/lib/samba/private/sam.ldb existe).",
        }
    )

    host = socket.gethostname().strip()
    short_host = host.split(".")[0].lower() if host else ""
    host_ok = bool(short_host and _HOSTNAME_RE.match(short_host) and short_host not in {"localhost", "ubuntu"})
    checks.append(
        {
            "id": "hostname",
            "ok": host_ok,
            "message": f"Hostname válido: {host}"
            if host_ok
            else f"Hostname inválido ou genérico ('{host}'). Defina um nome definitivo (ex.: SRV-DC01) em Propriedades do Sistema.",
        }
    )

    primary_ip = _detect_primary_global_ipv4() or ""
    preflight = _collect_stage1_preflight()
    static_ip_ok = bool(preflight.get("staticIpOk", False))
    checks.append(
        {
            "id": "ipv4",
            "ok": bool(primary_ip) and static_ip_ok,
            "message": f"Endereço IPv4 estático confirmado: {primary_ip}"
            if (primary_ip and static_ip_ok)
            else (
                f"IPv4 detectado ({primary_ip}), porém em modo DHCP. Configure um IP fixo no módulo Conexões de Rede antes de promover."
                if primary_ip
                else "Nenhum endereço IPv4 global detectado nas interfaces de rede."
            ),
        }
    )

    disk_free_mb = int(preflight.get("diskFreeMb") or 0)
    disk_ok = bool(preflight.get("diskOk", False))
    checks.append(
        {
            "id": "disk",
            "ok": disk_ok,
            "message": f"Espaço em disco disponível: {disk_free_mb} MB (mínimo {_MIN_DISK_MB_FOR_ROLES} MB)"
            if disk_ok
            else f"Espaço livre insuficiente em / ou /var ({disk_free_mb} MB; mínimo exigido: {_MIN_DISK_MB_FOR_ROLES} MB).",
        }
    )

    port_conflicts = _check_ad_port_conflicts()
    checks.append(
        {
            "id": "ports",
            "ok": len(port_conflicts) == 0,
            "message": "Portas críticas do AD DC (53, 88, 389, 445) livres"
            if not port_conflicts
            else f"Conflito de portas detectado: {'; '.join(port_conflicts)}",
        }
    )

    ntp_ok = True
    ntp_msg = "Relógio/NTP verificado"
    if shutil.which("timedatectl"):
        try:
            ntp_res = runner.run(
                ["timedatectl", "show", "-p", "NTPSynchronized", "--value"],
                capture_output=True,
                text=True,
                timeout=5,
                check=False,
            )
            synced = (ntp_res.stdout or "").strip().lower() == "yes"
            ntp_msg = (
                "Sincronização NTP ativa (requisito Kerberos atendido)"
                if synced
                else "Aviso: NTP não sincronizado (verifique porta UDP 123 para evitar erros de relógio Kerberos)"
            )
        except Exception:
            pass
    checks.append({"id": "ntp", "ok": ntp_ok, "message": ntp_msg})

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
    log_file_path: Path | None = None
    with _AD_PROMOTE_LOCK:
        job = _AD_PROMOTE_JOBS.get(job_id)
        if not job:
            return
        raw_log_path = job.get("logFile")
        if isinstance(raw_log_path, str) and raw_log_path:
            log_file_path = Path(raw_log_path)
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

    if clean and log_file_path is not None:
        try:
            with open(log_file_path, "a", encoding="utf-8") as fh:
                fh.write(f"[{datetime.now().strftime('%H:%M:%S')}] {clean}\n")
        except OSError:
            pass


def _capture_ad_pre_promote_snapshot() -> dict[str, object]:
    """Salva snapshot pré-promoção para permitir rollback completo em caso de falha (AD-002)."""
    snap: dict[str, object] = {
        "smb_conf": None,
        "krb5_conf": None,
        "hosts": None,
        "resolv_is_symlink": False,
        "resolv_symlink_target": "",
        "resolv_content": None,
        "resolved_was_active": _is_service_active("systemd-resolved"),
    }
    for key, path in (
        ("smb_conf", Path("/etc/samba/smb.conf")),
        ("krb5_conf", Path("/etc/krb5.conf")),
        ("hosts", Path("/etc/hosts")),
    ):
        if path.is_file():
            try:
                snap[key] = path.read_bytes()
            except OSError:
                pass

    resolv = Path("/etc/resolv.conf")
    if resolv.is_symlink():
        snap["resolv_is_symlink"] = True
        try:
            snap["resolv_symlink_target"] = os.readlink(resolv)
        except OSError:
            pass
    elif resolv.is_file():
        try:
            snap["resolv_content"] = resolv.read_bytes()
        except OSError:
            pass
    return snap


def _write_file_atomic(path: Path, content: str, mode: int = 0o644) -> None:
    tmp_path = path.parent / f".{path.name}.opnserver.tmp"
    with open(tmp_path, "w", encoding="utf-8") as fh:
        fh.write(content)
        fh.flush()
        try:
            os.fsync(fh.fileno())
        except OSError:
            pass
    try:
        os.chmod(tmp_path, mode)
    except OSError:
        pass
    os.replace(tmp_path, path)


def _rollback_failed_ad_promotion(job_id: str, snap: dict[str, object]) -> None:
    """Restaura o servidor ao estado íntegro pré-promoção caso qualquer etapa falhe (AD-002)."""
    _append_promote_log(job_id, "Executando rollback completo da promoção AD DC...", None, "rollback")
    runner.run(["systemctl", "stop", "samba-ad-dc"], stdin=runner.DEVNULL, capture_output=True, timeout=15, check=False)
    runner.run(["systemctl", "disable", "samba-ad-dc"], stdin=runner.DEVNULL, capture_output=True, timeout=15, check=False)

    for partial_file in ("sam.ldb", "secrets.ldb", "share.ldb", "privilege.ldb", "idmap.ldb", "krb5.conf"):
        p_path = Path("/var/lib/samba/private") / partial_file
        try:
            p_path.unlink(missing_ok=True)
        except OSError:
            pass
    sam_d = Path("/var/lib/samba/private/sam.ldb.d")
    if sam_d.is_dir():
        shutil.rmtree(sam_d, ignore_errors=True)

    for key, path, mode in (
        ("smb_conf", Path("/etc/samba/smb.conf"), 0o644),
        ("krb5_conf", Path("/etc/krb5.conf"), 0o644),
        ("hosts", Path("/etc/hosts"), 0o644),
    ):
        raw = snap.get(key)
        if isinstance(raw, bytes):
            try:
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(raw)
                os.chmod(path, mode)
            except OSError:
                pass
        elif key == "smb_conf":
            try:
                path.unlink(missing_ok=True)
            except OSError:
                pass

    resolved_dropin = Path("/etc/systemd/resolved.conf.d/99-opnserver-ad.conf")
    try:
        resolved_dropin.unlink(missing_ok=True)
    except OSError:
        pass

    resolv = Path("/etc/resolv.conf")
    try:
        if resolv.is_symlink() or resolv.exists():
            resolv.unlink(missing_ok=True)
        if snap.get("resolv_is_symlink") and snap.get("resolv_symlink_target"):
            os.symlink(str(snap["resolv_symlink_target"]), resolv)
        elif isinstance(snap.get("resolv_content"), bytes):
            resolv.write_bytes(snap["resolv_content"])  # type: ignore[arg-type]
            os.chmod(resolv, 0o644)
    except OSError:
        pass

    if snap.get("resolved_was_active"):
        runner.run(["systemctl", "enable", "systemd-resolved"], stdin=runner.DEVNULL, capture_output=True, timeout=15, check=False)
        runner.run(["systemctl", "restart", "systemd-resolved"], stdin=runner.DEVNULL, capture_output=True, timeout=20, check=False)

    _append_promote_log(job_id, "Rollback concluído: smb.conf, resolv.conf, /etc/hosts e DNS do sistema restaurados.")


def _verify_ad_post_promotion(
    job_id: str,
    samba_tool_bin: str,
    realm: str,
    dns_backend: str,
) -> None:
    """Valida serviço samba-ad-dc, domain info e registros DNS SRV/A com polling até 15s (AD-005)."""
    deadline = time.monotonic() + 15.0
    domain_ok = False
    last_err = ""
    while time.monotonic() < deadline:
        if _is_service_active("samba-ad-dc"):
            info_res = runner.run(
                [samba_tool_bin, "domain", "info", "127.0.0.1"],
                stdin=runner.DEVNULL,
                capture_output=True,
                text=True,
                timeout=10,
                check=False,
            )
            if info_res.returncode == 0:
                for line in (info_res.stdout or "").splitlines():
                    _append_promote_log(job_id, line)
                domain_ok = True
                break
            last_err = (info_res.stderr or info_res.stdout or "").strip()
        time.sleep(1.5)

    if not domain_ok:
        raise RuntimeError(
            last_err or "Samba 4 AD DC não respondeu ao 'samba-tool domain info 127.0.0.1' em 15s."
        )

    if dns_backend == "SAMBA_INTERNAL" and shutil.which("host"):
        short_host = _read_current_short_hostname().lower()
        queries = [
            ("SRV", f"_ldap._tcp.{realm.lower()}"),
            ("SRV", f"_kerberos._udp.{realm.lower()}"),
            ("A", f"{short_host}.{realm.lower()}"),
        ]
        for qtype, qname in queries:
            q_ok = False
            q_err = ""
            q_deadline = time.monotonic() + 10.0
            while time.monotonic() < q_deadline:
                res = runner.run(
                    ["host", "-t", qtype, qname, "127.0.0.1"],
                    stdin=runner.DEVNULL,
                    capture_output=True,
                    text=True,
                    timeout=5,
                    check=False,
                )
                if res.returncode == 0:
                    first_line = (res.stdout or "").strip().splitlines()[0] if (res.stdout or "").strip() else "OK"
                    _append_promote_log(job_id, f"DNS OK ({qtype} {qname}): {first_line}")
                    q_ok = True
                    break
                q_err = (res.stderr or res.stdout or "").strip()
                time.sleep(1.0)
            if not q_ok:
                raise RuntimeError(f"Falha na verificação DNS pós-promoção ({qtype} {qname}): {q_err}")


def _apply_sysvol_acls(job_id: str) -> None:
    """Reaplica ACLs POSIX em /var/lib/samba/sysvol para opnadmin e apiopnserver (AD-007)."""
    if not shutil.which("setfacl"):
        return
    sysvol_dir = Path("/var/lib/samba/sysvol")
    if not sysvol_dir.is_dir():
        return
    runner.run(
        ["setfacl", "-m", "g:opnadmin:rx,u:apiopnserver:rx", "/var/lib/samba"],
        stdin=runner.DEVNULL,
        capture_output=True,
        timeout=10,
        check=False,
    )
    runner.run(
        [
            "setfacl",
            "-R",
            "-m",
            "g:opnadmin:rwx,d:g:opnadmin:rwx,u:apiopnserver:rwx,d:u:apiopnserver:rwx",
            str(sysvol_dir),
        ],
        stdin=runner.DEVNULL,
        capture_output=True,
        timeout=20,
        check=False,
    )
    _append_promote_log(job_id, "ACLs POSIX reaplicadas em /var/lib/samba/sysvol para opnadmin e apiopnserver.", 97)


def _run_promote_ad_job(
    job_id: str,
    realm: str,
    netbios: str,
    admin_password: str,
    dns_backend: str,
    dns_forwarder: str,
    function_level: str = "2016",
) -> None:
    """Executa a promoção real do servidor para Samba 4 AD DC com rollback seguro."""
    pre_snap = _capture_ad_pre_promote_snapshot()
    try:
        _append_promote_log(job_id, "Parando serviços Samba legados e preparando smb.conf...", 10, "prepare")
        for svc in ("smbd", "nmbd", "winbind", "samba-ad-dc"):
            runner.run(["systemctl", "stop", svc], stdin=runner.DEVNULL, capture_output=True, timeout=15, check=False)
            if svc != "samba-ad-dc":
                runner.run(["systemctl", "disable", svc], stdin=runner.DEVNULL, capture_output=True, timeout=15, check=False)
                runner.run(["systemctl", "mask", svc], stdin=runner.DEVNULL, capture_output=True, timeout=15, check=False)

        smb_conf = Path("/etc/samba/smb.conf")
        if smb_conf.exists():
            backup = Path("/etc/samba/smb.conf.pre-ad.bak")
            shutil.copy2(smb_conf, backup)
            smb_conf.unlink()
            _append_promote_log(job_id, f"Backup de smb.conf salvo em {backup}.")

        if dns_backend == "SAMBA_INTERNAL":
            _append_promote_log(job_id, "Liberando porta 53 (parando e desabilitando systemd-resolved)...", 25, "dns-stub")
            resolved_dir = Path("/etc/systemd/resolved.conf.d")
            resolved_dir.mkdir(parents=True, exist_ok=True)
            _write_file_atomic(resolved_dir / "99-opnserver-ad.conf", "[Resolve]\nDNSStubListener=no\n", 0o644)
            runner.run(["systemctl", "stop", "systemd-resolved"], stdin=runner.DEVNULL, capture_output=True, timeout=20, check=False)
            runner.run(["systemctl", "disable", "systemd-resolved"], stdin=runner.DEVNULL, capture_output=True, timeout=20, check=False)

        if (not _is_package_installed("samba-ad-provision")) and (not _has_ad_schema_files()):
            _append_promote_log(
                job_id,
                "Instalando pacote obrigatório de esquema AD (samba-ad-provision)...",
                35,
                "ad-provision-pkg",
            )
            apt_env = os.environ.copy()
            apt_env["PATH"] = "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
            apt_env["DEBIAN_FRONTEND"] = "noninteractive"
            apt_env["NEEDRESTART_MODE"] = "l"
            apt_env["NEEDRESTART_SUSPEND"] = "1"
            apt_env["APT_LISTCHANGES_FRONTEND"] = "none"
            runner.run(
                ["apt-get", *_APT_RESILIENT_OPTS, "update", "-qq"],
                env=apt_env,
                stdin=runner.DEVNULL,
                capture_output=True,
                text=True,
                timeout=180,
                check=False,
            )
            pkg_res = runner.run(
                [
                    "apt-get",
                    *_APT_RESILIENT_OPTS,
                    "install",
                    "-y",
                    "--no-install-recommends",
                    "samba-ad-provision",
                ],
                env=apt_env,
                stdin=runner.DEVNULL,
                capture_output=True,
                text=True,
                timeout=300,
                check=False,
            )
            if pkg_res.returncode != 0 or not _has_ad_schema_files():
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

        prov = runner.run(
            cmd,
            stdin=runner.DEVNULL,
            capture_output=True,
            text=True,
            timeout=300,
            check=False,
        )
        for line in (prov.stdout or "").splitlines():
            safe_line = line.replace(admin_password, "********") if admin_password else line
            _append_promote_log(job_id, safe_line)
        for line in (prov.stderr or "").splitlines():
            safe_line = line.replace(admin_password, "********") if admin_password else line
            _append_promote_log(job_id, safe_line)
        if prov.returncode != 0:
            combined_lines = [
                (ln.replace(admin_password, "********") if admin_password else ln).strip()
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

        _append_promote_log(job_id, "Configurando /etc/krb5.conf, /etc/hosts (FQDN) e /etc/resolv.conf...", 75, "krb5-dns")
        krb5_src = Path("/var/lib/samba/private/krb5.conf")
        if krb5_src.exists():
            shutil.copy2(krb5_src, Path("/etc/krb5.conf"))
            os.chmod("/etc/krb5.conf", 0o644)

        # AD-001: sincroniza /etc/hosts com o novo FQDN (<hostname>.<realm>)
        _sync_etc_hosts(_read_current_short_hostname(), _detect_primary_global_ipv4())

        # AD-001 / AD-009: somente sobrescreve /etc/resolv.conf quando SAMBA_INTERNAL, apontando exclusivamente para 127.0.0.1
        if dns_backend == "SAMBA_INTERNAL":
            resolv_path = Path("/etc/resolv.conf")
            if resolv_path.is_symlink():
                try:
                    resolv_path.unlink()
                except OSError:
                    pass
            resolv_content = (
                "# Gerenciado pelo OPNServer (Samba 4 AD DC — forwarders definidos em /etc/samba/smb.conf)\n"
                f"search {realm.lower()}\n"
                "nameserver 127.0.0.1\n"
            )
            _write_file_atomic(resolv_path, resolv_content, 0o644)

        _append_promote_log(job_id, "Habilitando e iniciando serviço samba-ad-dc...", 88, "start-service")
        runner.run(["systemctl", "unmask", "samba-ad-dc"], stdin=runner.DEVNULL, capture_output=True, timeout=15, check=False)
        runner.run(["systemctl", "enable", "samba-ad-dc"], stdin=runner.DEVNULL, capture_output=True, timeout=15, check=False)
        start_res = runner.run(
            ["systemctl", "start", "samba-ad-dc"],
            stdin=runner.DEVNULL,
            capture_output=True,
            text=True,
            timeout=60,
            check=False,
        )
        if start_res.returncode != 0:
            raise RuntimeError(start_res.stderr.strip() or "Falha ao iniciar samba-ad-dc.service.")

        _append_promote_log(job_id, "Validando Samba 4 AD DC e registros DNS SRV/A...", 93, "verify")
        _verify_ad_post_promotion(job_id, samba_tool_bin, realm, dns_backend)
        _apply_sysvol_acls(job_id)

        with _AD_PROMOTE_LOCK:
            job = _AD_PROMOTE_JOBS.get(job_id)
            if job:
                job["status"] = "completed"
                job["percent"] = 100
                job["currentStep"] = "completed"
                job["finishedMono"] = time.monotonic()
        emit_audit_event(
            event="ad_promote_completed",
            action="start_promote_ad",
            domain="roles",
            mutating=True,
            peer_uid=0,
            peer_pid=os.getpid(),
            ok=True,
            target=realm.upper(),
            detail=f"Servidor promovido a Controlador de Domínio ({realm.upper()}, nível {function_level}).",
        )
    except Exception as exc:
        _rollback_failed_ad_promotion(job_id, pre_snap)
        _append_promote_log(job_id, f"[ERRO] {exc}", None, "error")
        with _AD_PROMOTE_LOCK:
            job = _AD_PROMOTE_JOBS.get(job_id)
            if job:
                job["status"] = "error"
                job["error"] = str(exc)
                job["finishedMono"] = time.monotonic()
        emit_audit_event(
            event="ad_promote_failed",
            action="start_promote_ad",
            domain="roles",
            mutating=True,
            peer_uid=0,
            peer_pid=os.getpid(),
            ok=False,
            target=realm.upper(),
            detail=str(exc),
        )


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
    short_host = _read_current_short_hostname().strip().upper()
    if short_host == netbios:
        return {
            "ok": False,
            "error": f"O nome NetBIOS do domínio ('{netbios}') não pode ser igual ao hostname do servidor ('{short_host}').",
        }
    pw_err = _validate_ad_admin_password(admin_password, netbios)
    if pw_err:
        return {"ok": False, "error": pw_err}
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
    if _find_running_job_id(_ROLE_JOBS, _ROLE_JOBS_LOCK):
        return {
            "ok": False,
            "error": "Existe uma instalação de funções em andamento. Aguarde concluir antes de promover o servidor.",
        }
    if _is_system_installer_locked():
        return {
            "ok": False,
            "error": "Uma instalação ou atualização do OPNServer está em andamento (/run/opnserver-install.lock). Aguarde concluir.",
        }

    promote_log_path = _create_job_log_file("opnserver-ad-promote")
    with _AD_PROMOTE_LOCK:
        _prune_jobs_locked(_AD_PROMOTE_JOBS)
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
            "logFile": str(promote_log_path) if promote_log_path else "",
            "error": None,
            "startedMono": time.monotonic(),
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
            "logFile": str(job.get("logFile") or ""),
            "error": job.get("error"),
        }



# ---------------------------------------------------------------------------
# Registro de ações — Roles e Promoção AD DC
# ---------------------------------------------------------------------------


@action("get_roles_status", domain="roles", mutating=False)
def handle_get_roles_status(_req: dict) -> dict:
    return _get_roles_status()


@action("start_install_roles", domain="roles", mutating=True)
def handle_start_install_roles(req: dict) -> dict:
    return _start_install_roles(req.get("roles"))


@action("get_install_roles_status", domain="roles", mutating=False)
def handle_get_install_roles_status(req: dict) -> dict:
    job_id = str(req.get("jobId", "")).strip()
    return _get_install_roles_status(job_id)


@action("check_ad_prereqs", domain="roles", mutating=False)
def handle_check_ad_prereqs(_req: dict) -> dict:
    return _check_ad_prereqs()


@action("start_promote_ad", domain="roles", mutating=True)
def handle_start_promote_ad(req: dict) -> dict:
    return _start_promote_ad(req)


@action("get_promote_ad_status", domain="roles", mutating=False)
def handle_get_promote_ad_status(req: dict) -> dict:
    job_id = str(req.get("jobId", "")).strip()
    return _get_promote_ad_status(job_id)
