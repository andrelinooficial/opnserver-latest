from __future__ import annotations

import hmac
import os
import re
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import (
    SESSION_COOKIE_NAME,
    SESSION_TTL_SECONDS,
    create_session_token,
    get_current_session,
)
from app.models.settings import AuditLog

router = APIRouter(prefix="/auth", tags=["auth"])


class LoginRequest(BaseModel):
    username: str = Field(min_length=1, max_length=128)
    password: str = Field(min_length=1, max_length=256)


class ChangePasswordRequest(BaseModel):
    currentPassword: str = Field(min_length=1, max_length=256)
    newPassword: str = Field(min_length=8, max_length=256)


def _read_provisioning_state(db: Session) -> dict[str, Any]:
    """Lê o estado de provisionamento do Samba AD e status da senha inicial."""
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


def _record_auth_audit(
    db: Session,
    username: str,
    operation: str,
    result: str,
    request: Request,
    details: str | None = None,
) -> None:
    """Registra evento de autenticação sem nunca armazenar senhas ou tokens."""
    db.add(
        AuditLog(
            username=username or "unknown",
            module="auth",
            operation=operation,
            target=username or None,
            result=result,
            details_json=details,
            source_ip=request.client.host if request.client else None,
        )
    )
    db.commit()


def _authenticate_samba_ad(username: str, password: str, domain_name: str | None) -> list[str]:
    """Ponto de integração futura com Samba 4 AD DC (LDAPS / Kerberos / PAM)."""
    raise HTTPException(
        status_code=status.HTTP_501_NOT_IMPLEMENTED,
        detail=(
            f"Samba 4 AD DC ({domain_name or 'domínio'}) marcado como provisionado, "
            "mas o conector LDAPS/Kerberos ainda não foi ativado neste ambiente."
        ),
    )


@router.post("/login")
def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Autentica o usuário e emite cookie HttpOnly assinado (sem bloquear acesso por troca inicial)."""
    normalized_user = payload.username.strip()
    prov = _read_provisioning_state(db)

    if prov["adProvisioned"]:
        groups = _authenticate_samba_ad(
            normalized_user, payload.password, prov["domainName"]
        )
        canonical_user = normalized_user
    else:
        bootstrap_password = (
            os.environ.get("OPNSERVER_BOOTSTRAP_PASSWORD", "").strip() or "opnserver"
        )
        valid_user = hmac.compare_digest(normalized_user.lower(), "administrator")
        valid_pass = hmac.compare_digest(payload.password, bootstrap_password)
        if not (valid_user and valid_pass):
            _record_auth_audit(db, normalized_user, "login", "denied", request)
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Usuário ou senha incorretos.",
            )
        canonical_user = "Administrator"
        groups = ["Domain Admins"]

    token = create_session_token(canonical_user, groups)
    is_https = request.url.scheme == "https" or (
        request.headers.get("x-forwarded-proto", "").lower() == "https"
    )
    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=token,
        max_age=SESSION_TTL_SECONDS,
        httponly=True,
        samesite="lax",
        secure=is_https,
        path="/",
    )

    _record_auth_audit(db, canonical_user, "login", "success", request)

    return {
        "username": canonical_user,
        "groups": groups,
        "adProvisioned": prov["adProvisioned"],
        "initialPasswordChanged": prov["initialPasswordChanged"],
        "domainName": prov["domainName"],
    }


@router.get("/me")
def get_me(
    session: dict[str, Any] = Depends(get_current_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Retorna a sessão autenticada e o status atual do provisioning_state."""
    prov = _read_provisioning_state(db)
    return {
        "username": str(session["sub"]),
        "groups": list(session.get("groups", [])),
        "adProvisioned": prov["adProvisioned"],
        "initialPasswordChanged": prov["initialPasswordChanged"],
        "domainName": prov["domainName"],
    }


@router.get("/provisioning-status")
def get_provisioning_status(
    session: dict[str, Any] = Depends(get_current_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Retorna o status de provisionamento do Samba AD para controle do alerta periódico."""
    _ = session
    return _read_provisioning_state(db)


@router.post("/logout")
def logout(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
) -> dict[str, str]:
    """Encerra a sessão removendo o cookie HttpOnly."""
    response.delete_cookie(key=SESSION_COOKIE_NAME, path="/")
    _record_auth_audit(db, "Administrator", "logout", "success", request)
    return {"detail": "Sessão encerrada."}


@router.post("/change-password")
def change_administrator_password(
    payload: ChangePasswordRequest,
    request: Request,
    session: dict[str, Any] = Depends(get_current_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Endpoint preparado para alteração segura da senha do Administrator no Samba 4 AD DC."""
    username = str(session["sub"])
    prov = _read_provisioning_state(db)

    if payload.newPassword == "opnserver":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A nova senha não pode ser igual à senha inicial padrão.",
        )

    has_upper = bool(re.search(r"[A-Z]", payload.newPassword))
    has_lower = bool(re.search(r"[a-z]", payload.newPassword))
    has_digit = bool(re.search(r"\d", payload.newPassword))
    if not (has_upper and has_lower and has_digit):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="A nova senha deve conter letras maiúsculas, minúsculas e números.",
        )

    if not prov["adProvisioned"]:
        _record_auth_audit(
            db,
            username,
            "change_password_pending_samba",
            "denied",
            request,
        )
        raise HTTPException(
            status_code=status.HTTP_501_NOT_IMPLEMENTED,
            detail=(
                "O Samba 4 AD DC ainda não foi provisionado neste servidor. "
                "Assim que o Samba 4 for instalado e provisionado, a alteração de senha "
                "será aplicada diretamente no diretório AD com segurança."
            ),
        )

    # Espaço reservado para execução segura via helper privilegiado / LDAPS (sem shell=True)
    raise HTTPException(
        status_code=status.HTTP_501_NOT_IMPLEMENTED,
        detail="Conector de alteração de senha no Samba 4 AD DC aguardando ativação no servidor.",
    )
