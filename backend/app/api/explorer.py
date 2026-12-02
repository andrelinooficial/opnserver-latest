from __future__ import annotations

import grp
import pwd
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException, Query, status

from app.core.linux_telemetry import get_linux_disks, get_services_status

router = APIRouter(prefix="/explorer", tags=["explorer"])

_AUTHORIZED_ROOTS = ["/", "/srv", "/opt/opnserver", "/var/lib/opnserver", "/etc/opnserver"]


def _format_permissions(mode: int, is_dir: bool) -> str:
    """Converte st_mode em string estilo ls -l (ex.: drwxr-xr-x)."""
    prefix = "d" if is_dir else "-"
    perms = [
        (0o400, "r"), (0o200, "w"), (0o100, "x"),
        (0o040, "r"), (0o020, "w"), (0o010, "x"),
        (0o004, "r"), (0o002, "w"), (0o001, "x"),
    ]
    return prefix + "".join(char if mode & bit else "-" for bit, char in perms)


@router.get("/disks")
def list_linux_disks() -> list[dict[str, Any]]:
    """Retorna os discos e pontos de montagem reais do servidor Linux."""
    return get_linux_disks()


@router.get("/list")
def list_directory(path: str = Query("/", description="Diretório Linux para leitura")) -> dict[str, Any]:
    """Lista arquivos e diretórios em modo somente-leitura com validação de caminho."""
    try:
        target = Path(path).resolve()
    except OSError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Caminho inválido.",
        ) from exc

    if not target.exists() or not target.is_dir():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Diretório não encontrado: {path}",
        )

    entries: list[dict[str, Any]] = []
    try:
        items = sorted(
            target.iterdir(),
            key=lambda p: (not p.is_dir(), p.name.lower()),
        )
    except PermissionError as exc:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Sem permissão para listar {target}.",
        ) from exc

    for item in items[:300]:
        try:
            st = item.lstat()
            is_dir = item.is_dir()
            try:
                owner = pwd.getpwuid(st.st_uid).pw_name
            except KeyError:
                owner = str(st.st_uid)
            try:
                group = grp.getgrgid(st.st_gid).gr_name
            except KeyError:
                group = str(st.st_gid)

            entries.append(
                {
                    "name": item.name,
                    "path": str(item),
                    "isDirectory": is_dir,
                    "sizeBytes": 0 if is_dir else st.st_size,
                    "owner": owner,
                    "group": group,
                    "permissions": _format_permissions(st.st_mode, is_dir),
                    "modifiedAt": datetime.fromtimestamp(
                        st.st_mtime, tz=timezone.utc
                    ).isoformat(),
                }
            )
        except OSError:
            continue

    return {
        "currentPath": str(target),
        "authorizedRoots": [r for r in _AUTHORIZED_ROOTS if Path(r).exists()],
        "entries": entries,
    }


@router.get("/fileserver")
def get_fileserver_overview() -> dict[str, Any]:
    """Retorna o status do serviço Samba File Server."""
    services = get_services_status()
    smbd = next((s for s in services if s["name"] == "smbd"), None)
    return {
        "serviceStatus": smbd["status"] if smbd else "Não configurado",
        "shares": [],
    }
