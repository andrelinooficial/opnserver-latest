"""Serviço de autenticação do OPNServer.

Implementa o roteamento estilo Windows Server:
- `.\\administrator` -> conta local de contingência via daemon PAM restrito (`opnserver-authd`).
- `usuario`, `DOMINIO\\usuario` ou `usuario@dominio` -> Samba 4 AD DC (com fallback inicial pré-AD).
"""

from __future__ import annotations

import json
import os
import re
import socket
import subprocess
import threading
import time
from collections import defaultdict
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

from fastapi import HTTPException, Request, status
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.models.settings import AuditLog

AUTH_SOCKET_PATH = Path(
    os.environ.get("OPNSERVER_AUTH_SOCKET", "/run/opnserver-auth/auth.sock")
)
ALLOWED_LOCAL_ADMIN = "administrator"
BLOCKED_SYSTEM_ACCOUNTS = {
    "root",
    "apiopnserver",
    "dbopnserver",
    "www-data",
    "nobody",
    "systemd-network",
    "systemd-resolve",
}

_RATE_LIMIT_MAX_ATTEMPTS = 5
_RATE_LIMIT_WINDOW_SEC = 300
_failed_attempts: dict[str, list[float]] = defaultdict(list)
_rate_lock = threading.Lock()


@dataclass(frozen=True)
class ParsedIdentity:
    raw_input: str
    auth_mode: Literal["local", "samba_ad"]
    username: str
    explicit_local_prefix: bool


def read_provisioning_state(db: Session) -> dict[str, object]:
    """Lê o estado de provisionamento do Samba AD e troca da senha inicial."""
    row = db.execute(
        text(
            "SELECT ad_provisioned, initial_password_changed, domain_name "
            "FROM provisioning_state WHERE id = 1"
        )
    ).first()
    if row is None:
        return {
            "adProvisioned": False,
            "initialPasswordChanged": False,
            "domainName": None,
        }
    return {
        "adProvisioned": bool(row[0]),
        "initialPasswordChanged": bool(row[1]),
        "domainName": str(row[2]) if row[2] else None,
    }


def record_auth_audit(
    db: Session,
    username: str,
    operation: str,
    result: str,
    request: Request,
    details: str | None = None,
) -> None:
    """Grava evento de autenticação em audit_logs sem registrar senhas ou tokens."""
    client_ip = request.headers.get("x-real-ip") or (
        request.client.host if request.client else None
    )
    db.add(
        AuditLog(
            username=(username or "unknown")[:128],
            module="auth",
            operation=operation,
            target=(username or None),
            result=result,
            details_json=details,
            source_ip=client_ip,
        )
    )
    db.commit()


def _client_key(request: Request, username: str) -> str:
    ip = request.headers.get("x-real-ip") or (
        request.client.host if request.client else "local"
    )
    return f"{ip}:{username.lower()}"


def check_rate_limit(request: Request, username: str) -> None:
    """Bloqueia temporariamente excesso de tentativas falhas por IP e usuário."""
    key = _client_key(request, username)
    now = time.monotonic()
    with _rate_lock:
        recent = [t for t in _failed_attempts[key] if now - t < _RATE_LIMIT_WINDOW_SEC]
        _failed_attempts[key] = recent
        if len(recent) >= _RATE_LIMIT_MAX_ATTEMPTS:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Muitas tentativas inválidas. Aguarde alguns minutos antes de tentar novamente.",
            )


def register_failed_attempt(request: Request, username: str) -> None:
    key = _client_key(request, username)
    now = time.monotonic()
    with _rate_lock:
        _failed_attempts[key].append(now)


def clear_failed_attempts(request: Request, username: str) -> None:
    key = _client_key(request, username)
    with _rate_lock:
        _failed_attempts.pop(key, None)


def parse_login_identity(raw_username: str, ad_provisioned: bool) -> ParsedIdentity:
    """Resolve o provedor de autenticação seguindo o padrão Windows Server (`.\`)."""
    cleaned = raw_username.strip()
    if not cleaned or any(ord(c) < 32 for c in cleaned):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Nome de usuário inválido.",
        )

    if cleaned.startswith(".\\"):
        local_name = cleaned[2:].strip().lower()
        return ParsedIdentity(
            raw_input=cleaned,
            auth_mode="local",
            username=local_name,
            explicit_local_prefix=True,
        )

    # Antes de provisionar o Samba AD, permite `administrator` como fallback para local
    if not ad_provisioned and "\\" not in cleaned and "@" not in cleaned:
        return ParsedIdentity(
            raw_input=cleaned,
            auth_mode="local",
            username=cleaned.lower(),
            explicit_local_prefix=False,
        )

    return ParsedIdentity(
        raw_input=cleaned,
        auth_mode="samba_ad",
        username=cleaned,
        explicit_local_prefix=False,
    )


def validate_local_account_eligibility(
    identity: ParsedIdentity,
    db: Session,
    request: Request,
) -> None:
    """Bloqueia root, UID 0, contas técnicas e usuários fora da whitelist local."""
    name = identity.username.lower()

    if name in BLOCKED_SYSTEM_ACCOUNTS:
        record_auth_audit(
            db,
            identity.raw_input,
            "login_blocked_system_account",
            "denied",
            request,
        )
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Conta não autorizada para acesso ao painel web.",
        )

    if name != ALLOWED_LOCAL_ADMIN:
        record_auth_audit(db, identity.raw_input, "login", "denied", request)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Usuário ou senha incorretos.",
        )


def _call_auth_daemon(payload: dict[str, str]) -> dict[str, object]:
    """Comunica-se com o daemon PAM restrito via socket Unix (sem expor /etc/shadow)."""
    if not AUTH_SOCKET_PATH.exists():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                "Serviço de autenticação local (opnserver-authd) indisponível neste servidor. "
                "Execute update.sh ou verifique systemctl status opnserver-authd."
            ),
        )

    try:
        with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as client:
            client.settimeout(8.0)
            client.connect(str(AUTH_SOCKET_PATH))
            client.sendall((json.dumps(payload) + "\n").encode("utf-8"))
            chunks: list[bytes] = []
            while True:
                data = client.recv(4096)
                if not data:
                    break
                chunks.append(data)
                if b"\n" in data:
                    break
        raw = b"".join(chunks).split(b"\n", 1)[0]
        parsed = json.loads(raw.decode("utf-8"))
        if not isinstance(parsed, dict):
            raise ValueError("Resposta inválida do daemon.")
        return parsed
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Falha ao comunicar com o serviço de autenticação local.",
        ) from exc


def verify_local_admin_password(password: str) -> bool:
    resp = _call_auth_daemon(
        {
            "action": "verify",
            "username": ALLOWED_LOCAL_ADMIN,
            "password": password,
        }
    )
    return bool(resp.get("ok"))


def _is_samba_ad_active() -> bool:
    try:
        proc = subprocess.run(
            ["systemctl", "is-active", "--quiet", "samba-ad-dc"],
            timeout=3,
            check=False,
        )
        return proc.returncode == 0
    except Exception:
        return False


def authenticate_samba_ad(
    username: str,
    password: str,
    domain_name: str | None,
    db: Session,
    request: Request,
) -> list[str]:
    """Autentica contas de domínio no Samba 4 AD DC e orienta contingência se inativo."""
    _ = password
    if not _is_samba_ad_active():
        record_auth_audit(
            db,
            username,
            "samba_unavailable",
            "error",
            request,
        )
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                "Entre com o seu usuário administrador local (.\\administrator) "
                "e revise o status do serviço Samba."
            ),
        )

    raise HTTPException(
        status_code=status.HTTP_501_NOT_IMPLEMENTED,
        detail=(
            f"Samba 4 AD DC ({domain_name or 'domínio'}) ativo, mas o conector "
            "LDAPS/Kerberos da API será habilitado no módulo Active Directory. "
            "Use .\\administrator para acessar o painel."
        ),
    )


def validate_new_password_policy(current_password: str, new_password: str) -> None:
    if new_password == "opnserver":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A nova senha não pode ser igual à senha inicial padrão.",
        )
    if new_password == current_password:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A nova senha deve ser diferente da senha atual.",
        )
    has_upper = bool(re.search(r"[A-Z]", new_password))
    has_lower = bool(re.search(r"[a-z]", new_password))
    has_digit = bool(re.search(r"\d", new_password))
    if not (has_upper and has_lower and has_digit):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A nova senha deve conter letras maiúsculas, minúsculas e números.",
        )


def change_local_admin_password(
    current_password: str,
    new_password: str,
    db: Session,
    request: Request,
) -> None:
    """Altera a senha real do usuário `administrator` no Ubuntu e marca troca inicial no SQLite."""
    validate_new_password_policy(current_password, new_password)

    resp = _call_auth_daemon(
        {
            "action": "passwd",
            "username": ALLOWED_LOCAL_ADMIN,
            "currentPassword": current_password,
            "newPassword": new_password,
        }
    )
    if not resp.get("ok"):
        record_auth_audit(
            db,
            ".\\administrator",
            "change_password",
            "denied",
            request,
        )
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(resp.get("detail") or "Não foi possível alterar a senha."),
        )

    db.execute(
        text(
            "UPDATE provisioning_state "
            "SET initial_password_changed = 1, updated_at = datetime('now') "
            "WHERE id = 1"
        )
    )
    db.commit()
    record_auth_audit(
        db,
        ".\\administrator",
        "change_password",
        "success",
        request,
    )
