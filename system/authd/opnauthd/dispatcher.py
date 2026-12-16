"""Registro declarativo e despacho seguro de ações do `opnserver-authd`.

Substitui a cadeia sequencial de `if action == ...` por um registro auditável:
- Falha imediatamente na inicialização se duas funções registrarem a mesma ação.
- Aplica limite de tamanho de payload por ação (`max_bytes`).
- Serializa mutações por domínio via locks dedicados, mantendo autenticação PAM
  e abertura de terminal livres de bloqueio.
- Emite auditoria estruturada no journald para toda operação mutável ou erro.
"""

from __future__ import annotations

import contextlib
import threading
import time
import traceback
from dataclasses import dataclass
from typing import Any, Callable

from opnauthd.core.audit import emit_audit_event, extract_safe_target
from opnauthd.protocol import DEFAULT_MAX_PAYLOAD_BYTES, fail, parse_request


@dataclass(frozen=True)
class PeerCred:
    """Credenciais do processo cliente obtidas via SO_PEERCRED no socket Unix."""

    pid: int | None = None
    uid: int | None = None
    gid: int | None = None


@dataclass(frozen=True)
class ActionSpec:
    """Metadados e função executora de uma ação registrada no daemon."""

    name: str
    domain: str
    mutating: bool
    max_bytes: int
    returns_fd: bool
    handler: Callable[[dict[str, Any]], Any]


_REGISTRY: dict[str, ActionSpec] = {}

# Locks por domínio para operações mutáveis que alteram arquivos/bases compartilhadas.
# `pam` e `terminal` não usam lock para garantir que login e PTY nunca fiquem bloqueados.
_DOMAIN_LOCKS: dict[str, threading.Lock] = {
    "system_host": threading.Lock(),
    "network": threading.Lock(),
    "roles": threading.Lock(),
    "samba_ad": threading.Lock(),
    "dns": threading.Lock(),
    "smb": threading.Lock(),
}


def action(
    name: str,
    *,
    domain: str,
    mutating: bool,
    max_bytes: int = DEFAULT_MAX_PAYLOAD_BYTES,
    returns_fd: bool = False,
) -> Callable[[Callable[[dict[str, Any]], Any]], Callable[[dict[str, Any]], Any]]:
    """Decorador que registra uma ação no despachante central."""

    def decorator(fn: Callable[[dict[str, Any]], Any]) -> Callable[[dict[str, Any]], Any]:
        if name in _REGISTRY:
            raise RuntimeError(f"Ação duplicada no opnauthd: '{name}'")
        _REGISTRY[name] = ActionSpec(
            name=name,
            domain=domain,
            mutating=mutating,
            max_bytes=max_bytes,
            returns_fd=returns_fd,
            handler=fn,
        )
        return fn

    return decorator


def list_registered_actions() -> list[str]:
    """Retorna a lista ordenada de todas as ações registradas (útil para auditoria e testes)."""
    return sorted(_REGISTRY.keys())


def get_action_spec(name: str) -> ActionSpec | None:
    """Retorna os metadados de uma ação registrada, ou None se desconhecida."""
    return _REGISTRY.get(name)


def dispatch_raw(
    raw_data: bytes,
    peer: PeerCred | None = None,
) -> tuple[dict[str, Any], int | None]:
    """Valida, audita e despacha um payload bruto recebido via socket Unix."""
    peer_info = peer or PeerCred()
    req, parse_err = parse_request(raw_data)
    if parse_err is not None or req is None:
        return parse_err or fail("Payload inválido."), None

    action_name = str(req.get("action", "")).strip()
    spec = _REGISTRY.get(action_name)
    if spec is None:
        emit_audit_event(
            event="action_rejected",
            action=action_name or "<empty>",
            domain="unknown",
            mutating=False,
            peer_uid=peer_info.uid,
            peer_pid=peer_info.pid,
            ok=False,
            detail="Ação não suportada.",
        )
        return fail("Ação não suportada."), None

    if len(raw_data) > spec.max_bytes:
        emit_audit_event(
            event="payload_too_large",
            action=spec.name,
            domain=spec.domain,
            mutating=spec.mutating,
            peer_uid=peer_info.uid,
            peer_pid=peer_info.pid,
            ok=False,
            detail=f"Payload ({len(raw_data)} bytes) excede limite ({spec.max_bytes} bytes).",
        )
        return fail("Payload excede o limite permitido para esta ação.", status_code=413), None

    started = time.monotonic()
    target = extract_safe_target(req)
    lock_ctx = (
        _DOMAIN_LOCKS[spec.domain]
        if (spec.mutating and spec.domain in _DOMAIN_LOCKS)
        else contextlib.nullcontext()
    )

    try:
        with lock_ctx:
            result = spec.handler(req)
        if spec.returns_fd:
            resp, fd_to_send = result
        else:
            resp, fd_to_send = result, None
    except PermissionError as exc:
        duration_ms = (time.monotonic() - started) * 1000.0
        emit_audit_event(
            event="permission_denied",
            action=spec.name,
            domain=spec.domain,
            mutating=spec.mutating,
            peer_uid=peer_info.uid,
            peer_pid=peer_info.pid,
            ok=False,
            target=target,
            duration_ms=duration_ms,
            detail=str(exc),
        )
        return fail(str(exc), status_code=403), None
    except Exception:
        duration_ms = (time.monotonic() - started) * 1000.0
        traceback.print_exc()
        emit_audit_event(
            event="handler_exception",
            action=spec.name,
            domain=spec.domain,
            mutating=spec.mutating,
            peer_uid=peer_info.uid,
            peer_pid=peer_info.pid,
            ok=False,
            target=target,
            duration_ms=duration_ms,
            detail="Exceção não tratada no handler (detalhes no journald).",
        )
        return fail("Erro interno ao executar a operação solicitada.", field="detail"), None

    duration_ms = (time.monotonic() - started) * 1000.0
    is_ok = bool(resp.get("ok")) if isinstance(resp, dict) else False
    if spec.mutating or not is_ok:
        detail = ""
        if isinstance(resp, dict) and not is_ok:
            detail = str(resp.get("error") or resp.get("detail") or "")
        emit_audit_event(
            event="action_executed",
            action=spec.name,
            domain=spec.domain,
            mutating=spec.mutating,
            peer_uid=peer_info.uid,
            peer_pid=peer_info.pid,
            ok=is_ok,
            target=target,
            duration_ms=duration_ms,
            detail=detail,
        )

    return resp, fd_to_send
