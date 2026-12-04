from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import secrets
import time
from typing import Any

from fastapi import Depends, HTTPException, Request, status

SESSION_COOKIE_NAME = "opnserver_session"
SESSION_TTL_SECONDS = 8 * 60 * 60

# Usa segredo configurado em ambiente ou gera chave efêmera criptográfica por processo
_EPHEMERAL_SECRET = secrets.token_hex(32)


def _get_signing_key() -> bytes:
    secret = os.environ.get("OPNSERVER_SESSION_SECRET", "").strip() or _EPHEMERAL_SECRET
    return secret.encode("utf-8")


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(data: str) -> bytes:
    padding = "=" * (-len(data) % 4)
    return base64.urlsafe_b64decode(data + padding)


def create_session_token(
    username: str,
    groups: list[str],
    auth_mode: str = "local",
    must_change_password: bool = False,
) -> str:
    """Cria um token de sessão assinado com HMAC-SHA256 e expiração."""
    payload = {
        "sub": username,
        "groups": groups,
        "authMode": auth_mode,
        "mustChangePassword": must_change_password,
        "iat": int(time.time()),
        "exp": int(time.time()) + SESSION_TTL_SECONDS,
    }
    encoded_payload = _b64url_encode(
        json.dumps(payload, separators=(",", ":")).encode("utf-8")
    )
    signature = hmac.new(
        _get_signing_key(),
        encoded_payload.encode("ascii"),
        hashlib.sha256,
    ).digest()
    return f"{encoded_payload}.{_b64url_encode(signature)}"


def verify_session_token(token: str) -> dict[str, Any] | None:
    """Valida a assinatura HMAC-SHA256 e a expiração do token de sessão."""
    if not token or "." not in token:
        return None

    encoded_payload, encoded_sig = token.split(".", 1)
    expected_sig = hmac.new(
        _get_signing_key(),
        encoded_payload.encode("ascii"),
        hashlib.sha256,
    ).digest()

    try:
        provided_sig = _b64url_decode(encoded_sig)
        if not hmac.compare_digest(expected_sig, provided_sig):
            return None
        payload = json.loads(_b64url_decode(encoded_payload).decode("utf-8"))
    except Exception:
        return None

    if not isinstance(payload, dict):
        return None
    exp = payload.get("exp", 0)
    if not isinstance(exp, int) or exp < int(time.time()):
        return None

    return payload


def get_current_session(request: Request) -> dict[str, Any]:
    """Dependência FastAPI que exige sessão válida no cookie HttpOnly."""
    token = request.cookies.get(SESSION_COOKIE_NAME, "")
    session = verify_session_token(token)
    if session is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Sessão ausente ou expirada. Faça login novamente.",
        )
    return session


def require_active_session(
    session: dict[str, Any] = Depends(get_current_session),
) -> dict[str, Any]:
    """Exige sessão autenticada e bloqueia acesso até a troca da senha inicial."""
    if session.get("mustChangePassword"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="É obrigatório alterar a senha inicial antes de acessar o painel.",
        )
    return session
