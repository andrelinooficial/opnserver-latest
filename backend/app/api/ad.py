from __future__ import annotations

import json
import logging
import socket
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field

from app.core.security import require_active_session
from app.services.auth_service import AUTH_SOCKET_PATH

router = APIRouter(
    prefix="/ad",
    tags=["active-directory"],
    dependencies=[Depends(require_active_session)],
)

logger = logging.getLogger(__name__)


class CreateOuPayload(BaseModel):
    name: str = Field(..., min_length=1, max_length=64)
    parentDn: str = Field(default="domain-root", max_length=512)
    description: str = Field(default="", max_length=255)


def _call_authd(payload: dict[str, Any], timeout_sec: float = 15.0) -> dict[str, Any]:
    """Envia comando estruturado para o daemon opnserver-authd via socket Unix."""
    try:
        with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as sock:
            sock.settimeout(timeout_sec)
            sock.connect(str(AUTH_SOCKET_PATH))
            sock.sendall((json.dumps(payload) + "\n").encode("utf-8"))
            chunks: list[bytes] = []
            while True:
                chunk = sock.recv(8192)
                if not chunk:
                    break
                chunks.append(chunk)
                if b"\n" in chunk:
                    break
        raw = b"".join(chunks).decode("utf-8", errors="replace").strip()
        if not raw:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail="Resposta vazia do daemon opnserver-authd.",
            )
        return json.loads(raw)
    except HTTPException:
        raise
    except OSError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Daemon opnserver-authd indisponível: {exc}",
        ) from exc
    except json.JSONDecodeError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Resposta JSON inválida do daemon opnserver-authd.",
        ) from exc


@router.get("/overview")
def get_ad_overview() -> dict[str, Any]:
    """Retorna domínio real, NetBIOS e contêineres/OUs do Samba 4 AD DC provisionado."""
    try:
        res = _call_authd({"action": "get_ad_overview"})
        if not res.get("ok"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=str(
                    res.get("error")
                    or res.get("detail")
                    or "Não foi possível consultar o Samba 4 AD DC."
                ),
            )
        return {
            "domainName": str(res.get("domainName") or ""),
            "netbiosName": str(res.get("netbiosName") or ""),
            "containers": res.get("containers", []),
            "savestates": res.get("savestates", []),
        }
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Erro inesperado em GET /api/ad/overview")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Erro interno ao consultar Active Directory: {exc}",
        ) from exc


@router.get("/objects")
def get_ad_objects(
    dn: str = Query(..., min_length=1, max_length=512),
) -> list[dict[str, Any]]:
    """Lista os objetos reais (usuários, grupos, computadores, OUs) do contêiner informado."""
    try:
        res = _call_authd({"action": "get_ad_objects", "dn": dn})
        if not res.get("ok"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=str(
                    res.get("error")
                    or res.get("detail")
                    or "Não foi possível listar objetos do Active Directory."
                ),
            )
        objects = res.get("objects", [])
        return objects if isinstance(objects, list) else []
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Erro inesperado em GET /api/ad/objects")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Erro interno ao listar objetos do Active Directory: {exc}",
        ) from exc


@router.post("/ou")
def create_ad_ou(payload: CreateOuPayload) -> dict[str, Any]:
    """Cria uma Unidade Organizacional real na raiz do domínio ou dentro de outra OU."""
    try:
        res = _call_authd(
            {
                "action": "create_ad_ou",
                "name": payload.name,
                "parentDn": payload.parentDn,
                "description": payload.description,
            }
        )
        if not res.get("ok"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=str(
                    res.get("error")
                    or res.get("detail")
                    or "Não foi possível criar a Unidade Organizacional."
                ),
            )
        return {
            "ok": True,
            "dn": str(res.get("dn") or ""),
            "name": str(res.get("name") or payload.name),
        }
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Erro inesperado em POST /api/ad/ou")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Erro interno ao criar Unidade Organizacional: {exc}",
        ) from exc
