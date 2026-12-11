from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import secrets
import time
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.database import get_db

SESSION_COOKIE_NAME = "opnserver_session"
SESSION_TTL_SECONDS = 8 * 60 * 60
_SECRET_FILE_PATH = Path("/var/lib/opnserver/.session_secret")

# Usa segredo configurado em ambiente, arquivo persistido ou fallback efêmero
_EPHEMERAL_SECRET = secrets.token_hex(32)
_CACHED_FILE_SECRET: str | None = None


def _get_signing_key() -> bytes:
    global _CACHED_FILE_SECRET
    env_secret = os.environ.get("OPNSERVER_SESSION_SECRET", "").strip()
    if env_secret:
        return env_secret.encode("utf-8")

    if _CACHED_FILE_SECRET:
        return _CACHED_FILE_SECRET.encode("utf-8")

    try:
        if _SECRET_FILE_PATH.is_file():
            stored = _SECRET_FILE_PATH.read_text(encoding="utf-8").strip()
            if len(stored) >= 32:
                _CACHED_FILE_SECRET = stored
                return stored.encode("utf-8")
        if _SECRET_FILE_PATH.parent.is_dir():
            generated = secrets.token_hex(32)
            _SECRET_FILE_PATH.write_text(generated, encoding="utf-8")
            os.chmod(_SECRET_FILE_PATH, 0o600)
            _CACHED_FILE_SECRET = generated
            return generated.encode("utf-8")
    except OSError:
        pass

    return _EPHEMERAL_SECRET.encode("utf-8")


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
    now = int(time.time())
    payload = {
        "jti": secrets.token_hex(16),
        "sub": username,
        "groups": groups,
        "authMode": auth_mode,
        "mustChangePassword": must_change_password,
        "iat": now,
        "exp": now + SESSION_TTL_SECONDS,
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
    sub = payload.get("sub")
    groups = payload.get("groups")
    if not isinstance(sub, str) or not sub.strip():
        return None
    if not isinstance(groups, list) or not all(isinstance(g, str) for g in groups):
        return None
    now = int(time.time())
    iat = payload.get("iat", 0)
    exp = payload.get("exp", 0)
    if not isinstance(iat, int) or iat > now + 30:
        return None
    if not isinstance(exp, int) or exp < now:
        return None

    return payload


def _extract_hostname(netloc: str) -> str:
    if not netloc:
        return ""
    try:
        return (urlparse(f"//{netloc}").hostname or "").lower()
    except ValueError:
        return ""


def verify_same_origin(request: Request) -> None:
    """Protege endpoints sensíveis contra CSRF validando Origin/Referer quando presentes."""
    host = (
        request.headers.get("x-forwarded-host")
        or request.headers.get("host")
        or ""
    ).strip().lower()
    if not host:
        return

    host_name = _extract_hostname(host)
    if not host_name:
        return

    is_dev_bind = os.environ.get("OPNSERVER_HOST", "127.0.0.1").strip() == "0.0.0.0"
    is_proxied = bool(request.headers.get("x-forwarded-proto"))
    dev_origins = (
        {
            o.strip().lower()
            for o in os.environ.get("OPNSERVER_DEV_ALLOWED_ORIGINS", "").split(",")
            if _extract_hostname(o.strip()) in {"localhost", "127.0.0.1"}
        }
        if (is_dev_bind and not is_proxied)
        else set()
    )

    for header_name in ("origin", "referer"):
        raw_value = (request.headers.get(header_name) or "").strip()
        if not raw_value:
            continue
        parsed = urlparse(raw_value)
        source_netloc = (parsed.netloc or "").lower()
        source_hostname = (parsed.hostname or "").lower()
        if source_netloc == host:
            return
        if source_hostname and source_hostname == host_name:
            return
        if dev_origins and (source_netloc in dev_origins or source_hostname in dev_origins):
            return
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Origem da requisição não autorizada.",
        )


def _ensure_revoked_tokens_table(db: Session) -> None:
    db.execute(
        text(
            "CREATE TABLE IF NOT EXISTS revoked_tokens ("
            "jti TEXT PRIMARY KEY, "
            "expires_at INTEGER NOT NULL"
            ")"
        )
    )


def revoke_session_token(db: Session, payload: dict[str, Any]) -> None:
    """Revoga imediatamente o jti do token no SQLite até sua expiração."""
    jti = payload.get("jti")
    exp = payload.get("exp")
    if not isinstance(jti, str) or not jti.strip():
        return
    exp_ts = int(exp) if isinstance(exp, int) else int(time.time()) + SESSION_TTL_SECONDS
    now = int(time.time())
    _ensure_revoked_tokens_table(db)
    db.execute(text("DELETE FROM revoked_tokens WHERE expires_at < :now"), {"now": now})
    db.execute(
        text(
            "INSERT OR IGNORE INTO revoked_tokens (jti, expires_at) "
            "VALUES (:jti, :exp)"
        ),
        {"jti": jti.strip(), "exp": exp_ts},
    )
    db.commit()


def is_token_revoked(db: Session, payload: dict[str, Any]) -> bool:
    jti = payload.get("jti")
    if not isinstance(jti, str) or not jti.strip():
        return True
    _ensure_revoked_tokens_table(db)
    row = db.execute(
        text("SELECT 1 FROM revoked_tokens WHERE jti = :jti LIMIT 1"),
        {"jti": jti.strip()},
    ).first()
    return row is not None


def get_current_session(
    request: Request,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Dependência FastAPI que exige sessão válida e não revogada no cookie HttpOnly."""
    token = request.cookies.get(SESSION_COOKIE_NAME, "")
    session = verify_session_token(token)
    if session is None or is_token_revoked(db, session):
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


def require_opnadmin_session(session: dict[str, Any]) -> str:
    """Garante que a sessão ativa pertence a um usuário local autenticado no grupo opnadmin."""
    sub = str(session.get("sub") or "").strip()
    groups = [str(g).strip() for g in (session.get("groups") or [])]
    auth_mode = str(session.get("authMode") or "local").strip().lower()
    if not sub or auth_mode != "local" or "opnadmin" not in groups:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Apenas usuários locais do grupo 'opnadmin' têm permissão para administrar o servidor.",
        )
    return sub
