"""Cliente IPC único para comunicação entre o backend FastAPI e o `opnserver-authd`.

Centraliza a abertura do socket Unix (`/run/opnserver-auth/auth.sock`),
serialização JSON delimitada por `\\n`, timeout e tratamento uniforme de falhas,
eliminando implementações duplicadas nos routers em `backend/app/api/`.
"""

from __future__ import annotations

import json
import os
import socket
from pathlib import Path
from typing import Any

from fastapi import HTTPException, status

AUTH_SOCKET_PATH = Path(
    os.environ.get("OPNSERVER_AUTH_SOCKET", "/run/opnserver-auth/auth.sock")
)


def is_authd_available() -> bool:
    """Verifica se o socket Unix do daemon privilegiado está presente."""
    return AUTH_SOCKET_PATH.exists()


def check_authd_connectivity(timeout_sec: float = 1.5) -> bool:
    """Verifica se o socket Unix existe e o daemon está efetivamente aceitando conexões."""
    if not AUTH_SOCKET_PATH.exists():
        return False
    af_unix = getattr(socket, "AF_UNIX", None)
    if af_unix is None:
        return False
    try:
        with socket.socket(af_unix, socket.SOCK_STREAM) as sock:
            sock.settimeout(timeout_sec)
            sock.connect(str(AUTH_SOCKET_PATH))
        return True
    except OSError:
        return False


def call_authd(
    payload: dict[str, Any],
    *,
    timeout_sec: float = 20.0,
    unavailable_detail: str | None = None,
) -> dict[str, Any]:
    """Envia comando JSON estruturado ao `opnserver-authd` via socket Unix."""
    if not AUTH_SOCKET_PATH.exists():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=unavailable_detail
            or "Serviço opnserver-authd indisponível neste servidor.",
        )

    raw_req = (json.dumps(payload) + "\n").encode("utf-8")
    try:
        with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as sock:
            sock.settimeout(timeout_sec)
            sock.connect(str(AUTH_SOCKET_PATH))
            sock.sendall(raw_req)
            chunks: list[bytes] = []
            while True:
                chunk = sock.recv(8192)
                if not chunk:
                    break
                chunks.append(chunk)
                if b"\n" in chunk:
                    break
        raw = b"".join(chunks).split(b"\n", 1)[0].decode("utf-8", errors="replace").strip()
        if not raw:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="Resposta vazia do daemon opnserver-authd.",
            )
        parsed = json.loads(raw)
        if not isinstance(parsed, dict):
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="Resposta inválida do daemon opnserver-authd.",
            )
        return parsed
    except HTTPException:
        raise
    except OSError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=unavailable_detail
            or f"Daemon opnserver-authd indisponível: {exc}",
        ) from exc
    except json.JSONDecodeError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Resposta JSON inválida do daemon opnserver-authd.",
        ) from exc
