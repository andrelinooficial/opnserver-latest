"""Serviço de autenticação local do OPNServer.

Restringe o acesso ao painel administrativo exclusivamente a usuários locais do Ubuntu
pertencentes ao grupo `opnadmin`, validados via daemon PAM isolado (`opnserver-authd`).
"""

from __future__ import annotations

import json
import math
import os
import re
import socket
import threading
import time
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
ALLOWED_LOCAL_ADMIN = "opnserver"
_LOCAL_USERNAME_RE = re.compile(r"^[a-z_][a-z0-9_-]{0,31}$")
BLOCKED_SYSTEM_ACCOUNTS = {
    "root",
    "apiopnserver",
    "dbopnserver",
    "www-data",
    "nobody",
    "systemd-network",
    "systemd-resolve",
    "daemon",
    "bin",
    "sys",
    "sync",
    "games",
    "man",
    "lp",
    "mail",
    "news",
    "uucp",
    "proxy",
    "backup",
    "list",
    "irc",
    "_apt",
    "sshd",
    "messagebus",
    "polkitd",
}

_RATE_LIMIT_MAX_ATTEMPTS = 3
_RATE_LIMIT_LOCK_SECONDS = 60
_IP_GLOBAL_MAX_ATTEMPTS = 6
_ACCOUNT_GLOBAL_MAX_ATTEMPTS = 12
_rate_lock = threading.Lock()


@dataclass(frozen=True)
class ParsedIdentity:
    raw_input: str
    auth_mode: Literal["local"]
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


def _resolve_client_ip(request: Request) -> str:
    """Resolve o IP do cliente confiando em X-Real-IP apenas via proxy loopback."""
    peer_ip = request.client.host if request.client else "local"
    if peer_ip in ("127.0.0.1", "::1"):
        forwarded = (request.headers.get("x-real-ip") or "").strip()
        if forwarded:
            return forwarded[:64]
    return peer_ip


def record_auth_audit(
    db: Session,
    username: str,
    operation: str,
    result: str,
    request: Request,
    details: str | None = None,
) -> None:
    """Grava evento de autenticação em audit_logs sem registrar senhas ou tokens."""
    client_ip = _resolve_client_ip(request)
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


def _ensure_rate_limit_table(db: Session) -> None:
    db.execute(
        text(
            "CREATE TABLE IF NOT EXISTS auth_rate_limits ("
            "client_key TEXT PRIMARY KEY, "
            "failed_count INTEGER NOT NULL DEFAULT 0, "
            "locked_until REAL NOT NULL DEFAULT 0, "
            "updated_at REAL NOT NULL DEFAULT 0"
            ")"
        )
    )


def _client_keys(request: Request, username: str) -> tuple[str, str, str]:
    ip = _resolve_client_ip(request)
    uname = username.lower()
    return f"user:{ip}:{uname}", f"ip:{ip}", f"account:{uname}"


def check_rate_limit(request: Request, username: str, db: Session) -> None:
    """Bloqueia por 60s após 3 erros por usuário/IP, 6 por IP ou 12 globais por conta."""
    user_key, ip_key, account_key = _client_keys(request, username)
    now = time.time()
    with _rate_lock:
        _ensure_rate_limit_table(db)
        rows = db.execute(
            text(
                "SELECT client_key, locked_until FROM auth_rate_limits "
                "WHERE client_key IN (:uk, :ik, :ak)"
            ),
            {"uk": user_key, "ik": ip_key, "ak": account_key},
        ).fetchall()

        max_locked_until = max((float(r[1]) for r in rows), default=0.0)
        if max_locked_until > now:
            remaining = max(1, int(math.ceil(max_locked_until - now)))
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=(
                    f"Muitas tentativas inválidas. Acesso bloqueado temporariamente. "
                    f"Tente novamente em {remaining}s."
                ),
                headers={"Retry-After": str(remaining)},
            )


def _increment_key_failure(db: Session, key: str, max_attempts: int, now: float) -> float:
    row = db.execute(
        text(
            "SELECT failed_count, locked_until, updated_at "
            "FROM auth_rate_limits WHERE client_key = :k"
        ),
        {"k": key},
    ).first()

    if row is None:
        failed_count = 1
        locked_until = 0.0
    else:
        prev_count, prev_locked, prev_updated = int(row[0]), float(row[1]), float(row[2])
        if prev_locked > now:
            return prev_locked
        # Se a janela anterior já expirou (> 10 min sem erros), reinicia contagem
        if now - prev_updated > 600:
            failed_count = 1
        else:
            failed_count = prev_count + 1
        locked_until = 0.0

    if failed_count >= max_attempts:
        locked_until = now + _RATE_LIMIT_LOCK_SECONDS
        failed_count = 0

    db.execute(
        text(
            "INSERT INTO auth_rate_limits (client_key, failed_count, locked_until, updated_at) "
            "VALUES (:k, :fc, :lu, :ua) "
            "ON CONFLICT(client_key) DO UPDATE SET "
            "failed_count = excluded.failed_count, "
            "locked_until = excluded.locked_until, "
            "updated_at = excluded.updated_at"
        ),
        {"k": key, "fc": failed_count, "lu": locked_until, "ua": now},
    )
    return locked_until


def register_failed_attempt(
    request: Request,
    username: str,
    db: Session,
) -> tuple[bool, int]:
    """Registra falha de login; retorna (bloqueado, segundos_ou_tentativas_restantes)."""
    user_key, ip_key, account_key = _client_keys(request, username)
    now = time.time()
    with _rate_lock:
        _ensure_rate_limit_table(db)
        db.execute(
            text(
                "DELETE FROM auth_rate_limits "
                "WHERE locked_until <= :now AND (:now - updated_at) > 3600"
            ),
            {"now": now},
        )
        user_locked_until = _increment_key_failure(
            db, user_key, _RATE_LIMIT_MAX_ATTEMPTS, now
        )
        ip_locked_until = _increment_key_failure(
            db, ip_key, _IP_GLOBAL_MAX_ATTEMPTS, now
        )
        account_locked_until = _increment_key_failure(
            db, account_key, _ACCOUNT_GLOBAL_MAX_ATTEMPTS, now
        )
        db.commit()

        locked_until = max(user_locked_until, ip_locked_until, account_locked_until)
        if locked_until > now:
            remaining_sec = max(1, int(math.ceil(locked_until - now)))
            record_auth_audit(
                db,
                username,
                "login_locked",
                "denied",
                request,
                details=json.dumps({"lockSeconds": remaining_sec}),
            )
            return True, remaining_sec

        row = db.execute(
            text("SELECT failed_count FROM auth_rate_limits WHERE client_key = :k"),
            {"k": user_key},
        ).first()
        current_count = int(row[0]) if row else 1
        remaining_attempts = max(0, _RATE_LIMIT_MAX_ATTEMPTS - current_count)
        return False, remaining_attempts


def clear_failed_attempts(request: Request, username: str, db: Session) -> None:
    user_key, ip_key, account_key = _client_keys(request, username)
    with _rate_lock:
        _ensure_rate_limit_table(db)
        db.execute(
            text(
                "DELETE FROM auth_rate_limits "
                "WHERE client_key IN (:uk, :ik, :ak)"
            ),
            {"uk": user_key, "ik": ip_key, "ak": account_key},
        )
        db.commit()


def parse_login_identity(raw_username: str) -> ParsedIdentity:
    """Valida e normaliza identidade local (`usuario` ou `.\\usuario`), bloqueando logins de domínio."""
    cleaned = raw_username.strip()
    if (
        not cleaned
        or len(cleaned) > 128
        or any(ord(c) < 32 or ord(c) == 127 for c in cleaned)
        or "/" in cleaned
        or ".." in cleaned
        or "@" in cleaned
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Informe uma conta local válida do servidor (ex.: .\\opnserver).",
        )

    explicit_local = False
    local_candidate = cleaned
    if cleaned.startswith(".\\"):
        explicit_local = True
        local_candidate = cleaned[2:].strip()
    elif "\\" in cleaned:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Contas de domínio não têm acesso ao painel. Utilize uma conta local do grupo opnadmin.",
        )

    local_name = local_candidate.lower()
    if not _LOCAL_USERNAME_RE.fullmatch(local_name):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Nome de usuário local inválido.",
        )

    return ParsedIdentity(
        raw_input=cleaned,
        auth_mode="local",
        username=local_name,
        explicit_local_prefix=explicit_local,
    )


def validate_local_account_eligibility(
    identity: ParsedIdentity,
    db: Session,
    request: Request,
) -> None:
    """Bloqueia root e contas técnicas/sistema antes mesmo de consultar o daemon PAM."""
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


def verify_local_admin_password(username: str, password: str) -> bool:
    clean_user = username.strip().lower()
    if clean_user.startswith(".\\"):
        clean_user = clean_user[2:].strip()
    resp = _call_auth_daemon(
        {
            "action": "verify",
            "username": clean_user,
            "password": password,
        }
    )
    return bool(resp.get("ok"))


def validate_new_password_policy(current_password: str, new_password: str) -> None:
    if new_password == "opnserver":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A nova senha não pode ser igual ao nome do usuário.",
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
    username: str,
    current_password: str,
    new_password: str,
    db: Session,
    request: Request,
) -> None:
    """Altera a senha real do usuário local `opnadmin` no Ubuntu e marca troca inicial de `opnserver` no SQLite."""
    clean_user = username.strip().lower()
    if clean_user.startswith(".\\"):
        clean_user = clean_user[2:].strip()
    canonical_user = f".\\{clean_user}"
    validate_new_password_policy(current_password, new_password)

    resp = _call_auth_daemon(
        {
            "action": "passwd",
            "username": clean_user,
            "currentPassword": current_password,
            "newPassword": new_password,
        }
    )
    if not resp.get("ok"):
        record_auth_audit(
            db,
            canonical_user,
            "change_password",
            "denied",
            request,
        )
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(resp.get("detail") or "Não foi possível alterar a senha."),
        )

    if clean_user == ALLOWED_LOCAL_ADMIN:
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
        canonical_user,
        "change_password",
        "success",
        request,
    )
