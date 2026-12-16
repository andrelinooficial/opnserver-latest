"""Protocolo JSON do socket Unix do `opnserver-authd`."""

from __future__ import annotations

import json
from typing import Any

# Limite padrão por requisição (8 KiB) e teto absoluto de proteção contra DoS local (64 KiB)
DEFAULT_MAX_PAYLOAD_BYTES = 8192
ABSOLUTE_MAX_PAYLOAD_BYTES = 65536


def ok(**fields: Any) -> dict[str, Any]:
    """Retorna resposta padronizada de sucesso mantendo compatibilidade com o contrato."""
    return {"ok": True, **fields}


def fail(message: str, *, status_code: int | None = None, field: str = "error") -> dict[str, Any]:
    """Retorna resposta padronizada de erro."""
    resp: dict[str, Any] = {"ok": False, field: message}
    if status_code is not None:
        resp["status_code"] = status_code
    return resp


def parse_request(raw_data: bytes) -> tuple[dict[str, Any] | None, dict[str, Any] | None]:
    """Decodifica e valida a estrutura básica do payload JSON recebido no socket."""
    if not raw_data:
        return None, fail("Payload inválido.")
    if len(raw_data) > ABSOLUTE_MAX_PAYLOAD_BYTES:
        return None, fail("Payload excede o tamanho máximo permitido.", status_code=413)
    try:
        req = json.loads(raw_data.decode("utf-8"))
    except Exception:
        return None, fail("Payload inválido.")
    if not isinstance(req, dict):
        return None, fail("Payload inválido.")
    return req, None
