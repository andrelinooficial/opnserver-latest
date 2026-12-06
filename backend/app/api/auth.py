from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import (
    SESSION_COOKIE_NAME,
    SESSION_TTL_SECONDS,
    create_session_token,
    get_current_session,
    verify_same_origin,
    verify_session_token,
)
from app.services.auth_service import (
    authenticate_samba_ad,
    change_local_admin_password,
    check_rate_limit,
    clear_failed_attempts,
    parse_login_identity,
    read_provisioning_state,
    record_auth_audit,
    register_failed_attempt,
    validate_local_account_eligibility,
    verify_local_admin_password,
)

router = APIRouter(prefix="/auth", tags=["auth"])


class LoginRequest(BaseModel):
    username: str = Field(min_length=1, max_length=128)
    password: str = Field(min_length=1, max_length=256)


class ChangePasswordRequest(BaseModel):
    currentPassword: str = Field(min_length=1, max_length=256)
    newPassword: str = Field(min_length=8, max_length=256)


def _set_session_cookie(
    request: Request,
    response: Response,
    token: str,
) -> None:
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


@router.post("/login", dependencies=[Depends(verify_same_origin)])
def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Autentica o usuário (`.\\administrator` local via PAM ou conta Samba AD) e emite cookie HttpOnly."""
    response.headers["Cache-Control"] = "no-store"
    prov = read_provisioning_state(db)
    identity = parse_login_identity(payload.username, bool(prov["adProvisioned"]))

    check_rate_limit(request, identity.username, db)

    if identity.auth_mode == "local":
        try:
            validate_local_account_eligibility(identity, db, request)
        except HTTPException as exc:
            locked, lock_or_left = register_failed_attempt(request, identity.username, db)
            if locked:
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail=(
                        f"Muitas tentativas inválidas. Acesso bloqueado temporariamente. "
                        f"Tente novamente em {lock_or_left}s."
                    ),
                    headers={"Retry-After": str(lock_or_left)},
                ) from exc
            raise

        if not verify_local_admin_password(payload.password):
            locked, lock_or_left = register_failed_attempt(request, identity.username, db)
            record_auth_audit(db, ".\\administrator", "login", "denied", request)
            if locked:
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail=(
                        f"Muitas tentativas inválidas. Acesso bloqueado temporariamente. "
                        f"Tente novamente em {lock_or_left}s."
                    ),
                    headers={"Retry-After": str(lock_or_left)},
                )
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail=(
                    f"Usuário ou senha incorretos. "
                    f"Tentativas restantes antes do bloqueio: {lock_or_left}."
                ),
            )
        canonical_user = ".\\administrator"
        groups = ["opnadmin"]
        must_change_password = not bool(prov["initialPasswordChanged"])
    else:
        groups = authenticate_samba_ad(
            identity.username,
            payload.password,
            prov["domainName"] if isinstance(prov["domainName"], str) else None,
            db,
            request,
        )
        canonical_user = identity.username
        must_change_password = False

    clear_failed_attempts(request, identity.username, db)
    token = create_session_token(
        canonical_user,
        groups,
        auth_mode=identity.auth_mode,
        must_change_password=must_change_password,
    )
    _set_session_cookie(request, response, token)
    record_auth_audit(db, canonical_user, "login", "success", request)

    return {
        "username": canonical_user,
        "groups": groups,
        "authMode": identity.auth_mode,
        "mustChangePassword": must_change_password,
        "adProvisioned": prov["adProvisioned"],
        "initialPasswordChanged": prov["initialPasswordChanged"],
        "domainName": prov["domainName"],
    }


@router.get("/me")
def get_me(
    response: Response,
    session: dict[str, Any] = Depends(get_current_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Retorna a sessão autenticada e o status atual do provisioning_state."""
    response.headers["Cache-Control"] = "no-store"
    prov = read_provisioning_state(db)
    auth_mode = str(session.get("authMode") or "local")
    must_change = (
        auth_mode == "local" and not bool(prov["initialPasswordChanged"])
    ) or bool(session.get("mustChangePassword"))
    return {
        "username": str(session["sub"]),
        "groups": list(session.get("groups", [])),
        "authMode": auth_mode,
        "mustChangePassword": must_change,
        "adProvisioned": prov["adProvisioned"],
        "initialPasswordChanged": prov["initialPasswordChanged"],
        "domainName": prov["domainName"],
    }


@router.get("/provisioning-status")
def get_provisioning_status(
    session: dict[str, Any] = Depends(get_current_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Retorna o status de provisionamento do Samba AD para controle de troca de senha."""
    _ = session
    return read_provisioning_state(db)


@router.post("/logout", dependencies=[Depends(verify_same_origin)])
def logout(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
) -> dict[str, str]:
    """Encerra a sessão removendo o cookie HttpOnly."""
    response.headers["Cache-Control"] = "no-store"
    token = request.cookies.get(SESSION_COOKIE_NAME, "")
    session = verify_session_token(token)
    actor = str(session["sub"]) if session and isinstance(session.get("sub"), str) else "anonymous"
    is_https = request.url.scheme == "https" or (
        request.headers.get("x-forwarded-proto", "").lower() == "https"
    )
    response.delete_cookie(
        key=SESSION_COOKIE_NAME,
        path="/",
        httponly=True,
        samesite="lax",
        secure=is_https,
    )
    if session is not None:
        record_auth_audit(db, actor, "logout", "success", request)
    return {"detail": "Sessão encerrada."}


@router.post("/change-password", dependencies=[Depends(verify_same_origin)])
def change_password(
    payload: ChangePasswordRequest,
    request: Request,
    response: Response,
    session: dict[str, Any] = Depends(get_current_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Altera a senha real do usuário autenticado (local `administrator` via PAM ou Samba AD)."""
    response.headers["Cache-Control"] = "no-store"
    username = str(session["sub"])
    auth_mode = str(session.get("authMode") or "local")
    groups = list(session.get("groups", []))

    if auth_mode == "local":
        change_local_admin_password(
            payload.currentPassword,
            payload.newPassword,
            db,
            request,
        )
        new_token = create_session_token(
            username,
            groups,
            auth_mode="local",
            must_change_password=False,
        )
        _set_session_cookie(request, response, new_token)
        prov = read_provisioning_state(db)
        return {
            "detail": "Senha do administrador local atualizada com sucesso no Ubuntu Server.",
            "mustChangePassword": False,
            "initialPasswordChanged": prov["initialPasswordChanged"],
        }

    raise HTTPException(
        status_code=status.HTTP_501_NOT_IMPLEMENTED,
        detail="Alteração de senha para contas do Samba 4 AD DC será habilitada no módulo Active Directory.",
    )
