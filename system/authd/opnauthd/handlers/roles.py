"""Handler privilegiado de instalação de roles do servidor e promoção a Controlador de Domínio Samba AD."""

from __future__ import annotations

import ipaddress
import os
import re
import secrets
import shutil
import socket
import threading
import time
from pathlib import Path

from opnauthd.core import runner
from opnauthd.dispatcher import action
from opnauthd.core.hostinfo import (
    _detect_primary_global_ipv4,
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


def _is_package_installed(pkg: str) -> bool:
    """Verifica via dpkg-query se um pacote Debian/Ubuntu está instalado."""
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
        upd = runner.run(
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
            f"Instalando pacotes ({len(packages)} pacotes): {', '.join(packages)}",
            25,
            "apt-install",
        )
        proc = runner.Popen(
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
            stdout=runner.PIPE,
            stderr=runner.STDOUT,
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
                runner.run(
                    ["systemctl", "stop", svc],
                    capture_output=True,
                    timeout=15,
                    check=False,
                )
                runner.run(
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
    except Exception as exc:
        _append_role_job_log(job_id, f"[ERRO] {exc}", None, "error")
        with _ROLE_JOBS_LOCK:
            job = _ROLE_JOBS.get(job_id)
            if job:
                job["status"] = "error"
                job["error"] = str(exc)
                job["finishedMono"] = time.monotonic()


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
            runner.run(["systemctl", "stop", svc], capture_output=True, timeout=15, check=False)
            if svc != "samba-ad-dc":
                runner.run(["systemctl", "disable", svc], capture_output=True, timeout=15, check=False)
                runner.run(["systemctl", "mask", svc], capture_output=True, timeout=15, check=False)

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
            runner.run(["systemctl", "restart", "systemd-resolved"], capture_output=True, timeout=20, check=False)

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
            runner.run(
                ["apt-get", "-o", "DPkg::Lock::Timeout=120", "update", "-qq"],
                env=apt_env,
                capture_output=True,
                text=True,
                timeout=120,
                check=False,
            )
            pkg_res = runner.run(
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

        prov = runner.run(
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
        runner.run(["systemctl", "unmask", "samba-ad-dc"], capture_output=True, timeout=15, check=False)
        runner.run(["systemctl", "enable", "samba-ad-dc"], capture_output=True, timeout=15, check=False)
        start_res = runner.run(
            ["systemctl", "start", "samba-ad-dc"],
            capture_output=True,
            text=True,
            timeout=60,
            check=False,
        )
        if start_res.returncode != 0:
            raise RuntimeError(start_res.stderr.strip() or "Falha ao iniciar samba-ad-dc.service.")

        _append_promote_log(job_id, "Validando Samba 4 AD DC em execução...", 95, "verify")
        info_res = runner.run(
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
                job["finishedMono"] = time.monotonic()
    except Exception as exc:
        _append_promote_log(job_id, f"[ERRO] {exc}", None, "error")
        with _AD_PROMOTE_LOCK:
            job = _AD_PROMOTE_JOBS.get(job_id)
            if job:
                job["status"] = "error"
                job["error"] = str(exc)
                job["finishedMono"] = time.monotonic()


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
