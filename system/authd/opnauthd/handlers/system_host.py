"""Handler privilegiado de alteração do hostname do servidor (set_hostname)."""

from __future__ import annotations

import os
from pathlib import Path

from opnauthd.core import runner
from opnauthd.dispatcher import action
from opnauthd.core.hostinfo import (
    _detect_primary_global_ipv4,
    _read_existing_managed_static_ip,
    _sync_etc_hosts,
)
from opnauthd.core.validators import (
    _HOSTNAME_RE,
)



def _set_system_hostname(new_hostname: str) -> tuple[bool, str]:
    """Altera o hostname real do Ubuntu via hostnamectl e sincroniza /etc/hosts."""
    cleaned = new_hostname.strip()
    if not _HOSTNAME_RE.match(cleaned):
        return False, "Hostname inválido. Use apenas letras, números e hífen (1 a 63 caracteres)."

    if os.path.exists("/usr/bin/hostnamectl") or os.path.exists("/bin/hostnamectl"):
        proc = runner.run(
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
        runner.run(["hostname", cleaned], check=False, timeout=5)

    current_static_ip = _read_existing_managed_static_ip() or _detect_primary_global_ipv4()
    _sync_etc_hosts(cleaned, current_static_ip)

    return True, f"Hostname alterado para '{cleaned}'."



# ---------------------------------------------------------------------------
# Registro de ações — Hostname do Sistema
# ---------------------------------------------------------------------------


@action("set_hostname", domain="system_host", mutating=True)
def handle_set_hostname(req: dict) -> dict:
    new_hostname = str(req.get("hostname", ""))
    ok, msg = _set_system_hostname(new_hostname)
    return {"ok": ok, "detail": msg}
