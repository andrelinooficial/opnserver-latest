from __future__ import annotations

import grp
import pwd
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field

from app.core.linux_telemetry import get_linux_disks, get_services_status
from app.core.security import require_active_session

router = APIRouter(
    prefix="/explorer",
    tags=["explorer"],
    dependencies=[Depends(require_active_session)],
)

_AUTHORIZED_ROOTS = ["/", "/srv", "/opt/opnserver", "/var/lib/opnserver", "/etc/opnserver"]

UserFolderKey = Literal["desktop", "documents", "downloads", "pictures", "videos"]

_USER_FOLDER_META: dict[UserFolderKey, tuple[str, tuple[str, ...]]] = {
    "desktop": ("Área de Trabalho", ("Área de Trabalho", "Desktop")),
    "documents": ("Documentos", ("Documentos", "Documents")),
    "downloads": ("Downloads", ("Downloads",)),
    "pictures": ("Imagens", ("Imagens", "Pictures")),
    "videos": ("Vídeos", ("Vídeos", "Videos")),
}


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


def _read_directory_entries(target: Path) -> list[dict[str, Any]]:
    """Lê entradas de um diretório em modo somente-leitura."""
    entries: list[dict[str, Any]] = []
    items = sorted(
        target.iterdir(),
        key=lambda p: (not p.is_dir(), p.name.lower()),
    )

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

    return entries


def _sanitize_username(username: str) -> str:
    """Normaliza o nome do usuário para uso seguro em caminhos /home/<usuario>."""
    cleaned = re.sub(r"[^a-zA-Z0-9._-]", "", username.strip().lower())
    return cleaned or "administrator"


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

    try:
        entries = _read_directory_entries(target)
    except PermissionError as exc:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Sem permissão para listar {target}.",
        ) from exc

    return {
        "currentPath": str(target),
        "authorizedRoots": [r for r in _AUTHORIZED_ROOTS if Path(r).exists()],
        "entries": entries,
    }


@router.get("/user-folder")
def get_user_folder(
    folder: UserFolderKey = Query(..., description="Pasta pessoal do usuário"),
    username: str = Query("administrator", description="Usuário autenticado"),
) -> dict[str, Any]:
    """Resolve e lista a pasta pessoal do usuário (/home/<user>/... ou fallback)."""
    label, candidates = _USER_FOLDER_META[folder]
    safe_user = _sanitize_username(username)
    expected_home_path = f"/home/{safe_user}/{candidates[0]}"

    base_dirs = [Path(f"/home/{safe_user}"), Path(f"/var/lib/opnserver/homes/{safe_user}")]
    for base in base_dirs:
        for folder_name in candidates:
            candidate = base / folder_name
            try:
                if candidate.exists() and candidate.is_dir():
                    return {
                        "folderKey": folder,
                        "label": label,
                        "username": safe_user,
                        "provisioned": True,
                        "currentPath": str(candidate),
                        "authorizedRoots": [r for r in _AUTHORIZED_ROOTS if Path(r).exists()],
                        "entries": _read_directory_entries(candidate),
                    }
            except OSError:
                continue

    return {
        "folderKey": folder,
        "label": label,
        "username": safe_user,
        "provisioned": False,
        "currentPath": expected_home_path,
        "authorizedRoots": [r for r in _AUTHORIZED_ROOTS if Path(r).exists()],
        "entries": [],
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


class ExplorerPastePayload(BaseModel):
    operation: Literal["copy", "cut"]
    sourcePaths: list[str] = Field(..., min_length=1)
    destinationDir: str = Field(..., min_length=1)


@router.post("/paste")
def paste_entries(payload: ExplorerPastePayload) -> dict[str, Any]:
    """Endpoint preparado para copiar/mover arquivos no Linux após liberação de escrita."""
    raise HTTPException(
        status_code=status.HTTP_501_NOT_IMPLEMENTED,
        detail=(
            f"Operação '{payload.operation}' preparada para {payload.destinationDir}. "
            "A execução real no Linux aguarda liberação de escrita e integração com /home."
        ),
    )


_BLOCKED_FILE_ROOTS = ("/etc", "/root", "/proc", "/sys", "/dev", "/boot", "/run")
_MAX_TEXT_FILE_BYTES = 2 * 1024 * 1024


def _validate_text_file_path(raw_path: str) -> Path:
    """Resolve o caminho e bloqueia diretórios críticos do sistema operacional."""
    try:
        target = Path(raw_path).resolve()
    except OSError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Caminho de arquivo inválido.",
        ) from exc

    for blocked in _BLOCKED_FILE_ROOTS:
        blocked_path = Path(blocked)
        if target == blocked_path or target.is_relative_to(blocked_path):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Acesso bloqueado ao caminho protegido: {blocked}",
            )
    return target


@router.get("/file")
def read_text_file(
    path: str = Query(..., min_length=1, description="Caminho do arquivo texto no Linux"),
) -> dict[str, Any]:
    """Lê o conteúdo de um arquivo texto real no servidor para exibição no Bloco de Notas."""
    target = _validate_text_file_path(path)

    if not target.exists() or not target.is_file():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Arquivo não encontrado: {path}",
        )

    try:
        size_bytes = target.stat().st_size
    except OSError as exc:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Sem permissão para acessar {target}.",
        ) from exc

    if size_bytes > _MAX_TEXT_FILE_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="Arquivo excede o limite de 2 MB para abertura no Bloco de Notas.",
        )

    try:
        raw_bytes = target.read_bytes()
    except PermissionError as exc:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Sem permissão de leitura para {target}.",
        ) from exc
    except OSError as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Falha ao ler arquivo {target}.",
        ) from exc

    try:
        text_content = raw_bytes.decode("utf-8")
    except UnicodeDecodeError as exc:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="O arquivo não é texto UTF-8 válido.",
        ) from exc

    line_ending: Literal["LF", "CRLF"] = "CRLF" if "\r\n" in text_content else "LF"
    return {
        "path": str(target),
        "name": target.name,
        "content": text_content,
        "encoding": "utf-8",
        "lineEnding": line_ending,
        "sizeBytes": size_bytes,
        "readOnly": True,
    }


class ExplorerFileWritePayload(BaseModel):
    path: str = Field(..., min_length=1)
    content: str
    lineEnding: Literal["LF", "CRLF"] = "LF"


@router.put("/file")
def save_text_file(payload: ExplorerFileWritePayload) -> dict[str, Any]:
    """Estrutura preparada para gravação controlada de arquivos texto no Linux."""
    target = _validate_text_file_path(payload.path)
    raise HTTPException(
        status_code=status.HTTP_501_NOT_IMPLEMENTED,
        detail=(
            f"Gravação de '{target}' preparada no backend. "
            "A escrita real no Linux aguarda ativação do helper privilegiado e auditoria."
        ),
    )


class ExplorerMkdirPayload(BaseModel):
    parentPath: str = Field(..., min_length=1)
    folderName: str = Field(..., min_length=1, max_length=128)


@router.post("/mkdir")
def create_directory(payload: ExplorerMkdirPayload) -> dict[str, str]:
    """Cria uma nova pasta em um diretório autorizado no servidor Linux."""
    name = payload.folderName.strip()
    if not name or "/" in name or "\\" in name or name in {".", ".."}:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Nome de pasta inválido.",
        )

    parent = _validate_text_file_path(payload.parentPath)
    if not parent.exists() or not parent.is_dir():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Diretório de destino não encontrado: {parent}",
        )

    target = (parent / name).resolve()
    if target.parent != parent:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Operação bloqueada por segurança de caminho.",
        )

    if target.exists():
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Já existe um item com o nome '{name}'.",
        )

    try:
        target.mkdir(parents=False, exist_ok=False)
    except PermissionError as exc:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=(
                f"Sem permissão para criar pasta em '{parent}'. "
                "Diretórios fora de /var/lib/opnserver aguardam helper privilegiado."
            ),
        ) from exc
    except OSError as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Falha ao criar pasta '{name}'.",
        ) from exc

    return {"path": str(target), "name": name}
