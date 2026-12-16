"""Trilha de auditoria estruturada do daemon privilegiado (journald / stderr).

Emite linhas JSON enxutas para o `stderr` (capturadas automaticamente pelo
`systemd-journald` em `opnserver-authd.service`). Campos sensíveis como senhas
e tokens nunca são registrados.
"""

from __future__ import annotations

import json
import sys
from datetime import datetime, timezone
from typing import Any

_SENSITIVE_KEYS: frozenset[str] = frozenset(
    {
        "password",
        "currentpassword",
        "newpassword",
        "adminpassword",
        "secret",
        "token",
        "confirmtoken",
        "preparetoken",
    }
)

_TARGET_KEYS: tuple[str, ...] = (
    "username",
    "name",
    "dn",
    "path",
    "zone",
    "hostname",
    "interface",
    "iface",
    "samAccountName",
    "jobId",
)


def extract_safe_target(req: dict[str, Any]) -> str:
    """Extrai um identificador seguro do alvo da requisição, sem vazar segredos."""
    for key in _TARGET_KEYS:
        val = req.get(key)
        if val is not None and str(val).strip():
            if key.lower() in _SENSITIVE_KEYS:
                continue
            return f"{key}={str(val).strip()[:120]}"
    return "-"


def emit_audit_event(
    *,
    event: str,
    action: str,
    domain: str,
    mutating: bool,
    peer_uid: int | None,
    peer_pid: int | None,
    ok: bool,
    target: str = "-",
    duration_ms: float = 0.0,
    detail: str = "",
) -> None:
    """Escreve um evento JSON de auditoria em stderr (capturado pelo journald)."""
    record: dict[str, Any] = {
        "ts": datetime.now(timezone.utc).isoformat(timespec="milliseconds"),
        "event": event,
        "action": action,
        "domain": domain,
        "mutating": mutating,
        "peer_uid": peer_uid,
        "peer_pid": peer_pid,
        "target": target,
        "ok": ok,
        "duration_ms": round(duration_ms, 2),
    }
    if detail:
        record["detail"] = detail[:240]
    try:
        sys.stderr.write(json.dumps(record, ensure_ascii=False) + "\n")
        sys.stderr.flush()
    except OSError:
        pass
