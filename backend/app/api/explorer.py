from __future__ import annotations

import grp
import mimetypes
import os
import pwd
import re
import shutil
import threading
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Literal
from urllib.parse import quote, unquote

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import get_db
from app.core.linux_telemetry import get_linux_disks, get_services_status
from app.core.security import require_active_session
from app.models.settings import AuditLog

router = APIRouter(
    prefix="/explorer",
    tags=["explorer"],
    dependencies=[Depends(require_active_session)],
)

_ADMIN_HOME_ROOT = Path("/home/opnserver")
_SRV_SHARES_ROOT = Path("/srv/shares")
_SYSVOL_ROOT = Path("/var/lib/samba/sysvol")
_AUTHORIZED_ROOTS = [
    "/home/opnserver",
    "/",
    "/srv",
    "/opt/opnserver",
    "/var/lib/opnserver",
    "/etc/opnserver",
]

UserFolderKey = Literal["desktop", "documents", "downloads", "pictures", "videos"]

_USER_FOLDER_META: dict[UserFolderKey, tuple[str, tuple[str, ...]]] = {
    "desktop": ("Área de Trabalho", ("Área de Trabalho", "Desktop")),
    "documents": ("Documentos", ("Documentos", "Documents")),
    "downloads": ("Downloads", ("Downloads",)),
    "pictures": ("Imagens", ("Imagens", "Pictures")),
    "videos": ("Vídeos", ("Vídeos", "Videos")),
}

_PROTECTED_NATIVE_FOLDER_NAMES = {
    "Área de Trabalho",
    "Documentos",
    "Downloads",
    "Imagens",
    "Vídeos",
}


def _record_explorer_audit(
    db: Session,
    session: dict[str, Any],
    request: Request,
    operation: str,
    target: str,
    result: str = "success",
) -> None:
    """Registra operações do Explorer em audit_logs sem armazenar conteúdo de arquivos."""
    client_ip = request.headers.get("x-real-ip") or (
        request.client.host if request.client else None
    )
    db.add(
        AuditLog(
            username=str(session.get("sub") or ".\\opnserver")[:128],
            module="explorer",
            operation=operation,
            target=target[:255],
            result=result,
            source_ip=client_ip,
        )
    )
    db.commit()


def _format_permissions(mode: int, is_dir: bool) -> str:
    """Converte st_mode em string estilo ls -l (ex.: drwxr-xr-x)."""
    prefix = "d" if is_dir else "-"
    perms = [
        (0o400, "r"), (0o200, "w"), (0o100, "x"),
        (0o040, "r"), (0o020, "w"), (0o010, "x"),
        (0o004, "r"), (0o002, "w"), (0o001, "x"),
    ]
    return prefix + "".join(char if mode & bit else "-" for bit, char in perms)


def _sanitize_username(username: str) -> str:
    """Normaliza `.\\opnserver`, `DOMINIO\\user` ou `user@dominio` para /home/<user>."""
    raw = username.strip()
    if raw.startswith(".\\"):
        raw = raw[2:]
    elif "\\" in raw:
        raw = raw.split("\\", 1)[1]
    elif "@" in raw:
        raw = raw.split("@", 1)[0]
    cleaned = re.sub(r"[^a-zA-Z0-9._-]", "", raw.lower())
    return cleaned or "opnserver"


def _resolve_user_home(session: dict[str, Any]) -> Path:
    """Resolve o diretório pessoal do usuário logado.

    Atualmente aponta para /home/opnserver para o administrador local;
    quando a integração Samba/AD for ativada, resolverá automaticamente
    /home/<usuario> (ou o homeDirectory do domínio) a partir de session['sub'].
    """
    username = _sanitize_username(str(session.get("sub") or "opnserver"))
    if username == "opnserver":
        return _ADMIN_HOME_ROOT
    candidate = Path("/home") / username
    return candidate if candidate.exists() else _ADMIN_HOME_ROOT


def _get_user_trash_paths(user_home: Path) -> tuple[Path, Path, Path]:
    """Retorna (trash_root, files_dir, info_dir) seguindo padrão FreeDesktop Trash."""
    trash_root = user_home / ".local" / "share" / "Trash"
    return trash_root, trash_root / "files", trash_root / "info"


def _get_fallback_trash_paths(username: str) -> tuple[Path, Path, Path]:
    """Fallback gravável em /var/lib/opnserver/trash/<user> quando ~/.local não é acessível."""
    trash_root = settings.opnserver_db_path.parent / "trash" / username
    return trash_root, trash_root / "files", trash_root / "info"


def _get_user_trash_candidates(session: dict[str, Any]) -> list[tuple[Path, Path, Path]]:
    """Lista os diretórios de Lixeira do usuário (FreeDesktop primário + fallback do serviço)."""
    username = _sanitize_username(str(session.get("sub") or "opnserver"))
    user_home = _resolve_user_home(session)
    return [
        _get_user_trash_paths(user_home),
        _get_fallback_trash_paths(username),
    ]


def _ensure_trash_dirs(session: dict[str, Any]) -> tuple[Path, Path]:
    """Garante diretórios da Lixeira graváveis pelo processo do backend."""
    for _, files_dir, info_dir in _get_user_trash_candidates(session):
        try:
            files_dir.mkdir(parents=True, exist_ok=True)
            info_dir.mkdir(parents=True, exist_ok=True)
            if os.access(files_dir, os.W_OK | os.X_OK) and os.access(info_dir, os.W_OK | os.X_OK):
                return files_dir, info_dir
        except OSError:
            continue
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Sem permissão para inicializar a Lixeira do usuário.",
    )


def _is_inside_trash(target: Path, user_home: Path) -> bool:
    """Verifica se o caminho está dentro da estrutura interna da Lixeira do usuário."""
    trash_root, _, _ = _get_user_trash_paths(user_home)
    trash_resolved = trash_root.resolve() if trash_root.exists() else trash_root
    return target == trash_resolved or target.is_relative_to(trash_resolved)


def _generate_unique_trash_id(files_dir: Path, info_dir: Path, base_name: str) -> str:
    """Gera um identificador único na Lixeira evitando colisão entre exclusões."""
    if not (files_dir / base_name).exists() and not (info_dir / f"{base_name}.trashinfo").exists():
        return base_name

    src_path = Path(base_name)
    stem = src_path.stem or base_name
    suffix = src_path.suffix
    counter = 2
    while True:
        candidate = f"{stem}_{counter}{suffix}" if suffix else f"{base_name}_{counter}"
        if not (files_dir / candidate).exists() and not (info_dir / f"{candidate}.trashinfo").exists():
            return candidate
        counter += 1


def _write_trashinfo(info_file: Path, original_path: Path, deleted_at: datetime) -> None:
    """Grava metadados .trashinfo no padrão FreeDesktop."""
    encoded_path = quote(str(original_path), safe="/")
    stamp = deleted_at.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S")
    info_file.write_text(
        f"[Trash Info]\nPath={encoded_path}\nDeletionDate={stamp}\n",
        encoding="utf-8",
    )


def _parse_trashinfo(info_file: Path) -> tuple[Path | None, str]:
    """Lê Path e DeletionDate de um arquivo .trashinfo."""
    try:
        lines = info_file.read_text(encoding="utf-8", errors="replace").splitlines()
    except OSError:
        return None, ""

    raw_path = ""
    raw_date = ""
    for line in lines:
        if line.startswith("Path="):
            raw_path = unquote(line[5:].strip())
        elif line.startswith("DeletionDate="):
            raw_date = line[13:].strip()

    if not raw_path:
        return None, raw_date
    # Garante formato ISO UTC para o frontend se vier sem timezone
    if raw_date and not raw_date.endswith("Z") and "+" not in raw_date:
        raw_date = f"{raw_date}Z"
    return Path(raw_path), raw_date


def _is_inside_admin_home(target: Path) -> bool:
    """Verifica se o caminho resolvido pertence exclusivamente a /home/opnserver."""
    admin_resolved = _ADMIN_HOME_ROOT.resolve() if _ADMIN_HOME_ROOT.exists() else _ADMIN_HOME_ROOT
    return target == admin_resolved or target.is_relative_to(admin_resolved)


def _is_inside_srv_shares(target: Path) -> bool:
    """Verifica se o caminho resolvido pertence a /srv/shares."""
    shares_resolved = _SRV_SHARES_ROOT.resolve() if _SRV_SHARES_ROOT.exists() else _SRV_SHARES_ROOT
    return target == shares_resolved or target.is_relative_to(shares_resolved)


def _is_inside_sysvol(target: Path) -> bool:
    """Verifica se o caminho resolvido pertence a /var/lib/samba/sysvol (SYSVOL / NETLOGON)."""
    sysvol_resolved = _SYSVOL_ROOT.resolve() if _SYSVOL_ROOT.exists() else _SYSVOL_ROOT
    return target == sysvol_resolved or target.is_relative_to(sysvol_resolved)


def _is_writable_admin_scope(target: Path) -> bool:
    """Permite escrita administrativa em /home/opnserver/*, /srv/shares/* e /var/lib/samba/sysvol/*."""
    return (
        _is_inside_admin_home(target)
        or _is_inside_srv_shares(target)
        or _is_inside_sysvol(target)
    )


def _is_protected_native_folder(target: Path) -> bool:
    """Impede renomear, mover ou excluir /home/opnserver, /srv/shares, /var/lib/samba/sysvol, suas pastas nativas e a Lixeira."""
    admin_resolved = _ADMIN_HOME_ROOT.resolve() if _ADMIN_HOME_ROOT.exists() else _ADMIN_HOME_ROOT
    shares_resolved = _SRV_SHARES_ROOT.resolve() if _SRV_SHARES_ROOT.exists() else _SRV_SHARES_ROOT
    sysvol_resolved = _SYSVOL_ROOT.resolve() if _SYSVOL_ROOT.exists() else _SYSVOL_ROOT
    if target == admin_resolved or target == shares_resolved or target == sysvol_resolved:
        return True
    if target.parent == sysvol_resolved:
        return True
    if target.parent.parent == sysvol_resolved and target.name in {"Policies", "scripts"}:
        return True
    if target.parent == admin_resolved and target.name in _PROTECTED_NATIVE_FOLDER_NAMES:
        return True
    if _is_inside_trash(target, admin_resolved):
        return True
    return False


def _ensure_writable_admin_path(raw_path: str) -> Path:
    """Valida que a operação de escrita ocorre dentro de /home/opnserver, /srv/shares ou /var/lib/samba/sysvol."""
    try:
        target = Path(raw_path).resolve()
    except OSError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Caminho inválido.",
        ) from exc

    if not _is_writable_admin_scope(target):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Escrita pelo Explorer permitida apenas em /home/opnserver, /srv/shares ou /var/lib/samba/sysvol.",
        )
    return target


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
                    "protected": _is_protected_native_folder(item.resolve()),
                }
            )
        except OSError:
            continue

    return entries


@router.get("/disks")
def list_linux_disks() -> list[dict[str, Any]]:
    """Retorna os discos e pontos de montagem reais do servidor Linux."""
    return get_linux_disks()


@router.get("/list")
def list_directory(path: str = Query("/", description="Diretório Linux para leitura")) -> dict[str, Any]:
    """Lista arquivos e diretórios com validação de caminho."""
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


@router.get("/properties")
def get_entry_properties(
    path: str = Query(..., min_length=1, description="Caminho do arquivo ou pasta"),
) -> dict[str, Any]:
    """Retorna metadados completos de um arquivo ou diretório para a janela de Propriedades."""
    try:
        target = Path(path).resolve()
    except OSError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Caminho inválido.",
        ) from exc

    if not target.exists():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Item não encontrado: {path}",
        )

    try:
        st = target.stat()
    except OSError as exc:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Sem permissão para ler propriedades de {target}.",
        ) from exc

    is_dir = target.is_dir()
    contains_files = 0
    contains_folders = 0
    total_bytes = st.st_size
    total_blocks = getattr(st, "st_blocks", 0)

    if is_dir:
        total_bytes = 0
        total_blocks = 0
        for root, dirs, files in os.walk(target):
            contains_folders += len(dirs)
            contains_files += len(files)
            for fname in files:
                try:
                    fst = (Path(root) / fname).stat()
                    total_bytes += fst.st_size
                    total_blocks += getattr(fst, "st_blocks", 0)
                except OSError:
                    pass

    size_on_disk = total_blocks * 512 if total_blocks > 0 else total_bytes
    try:
        owner = pwd.getpwuid(st.st_uid).pw_name
    except KeyError:
        owner = str(st.st_uid)
    try:
        group = grp.getgrgid(st.st_gid).gr_name
    except KeyError:
        group = str(st.st_gid)

    mime_type, _ = mimetypes.guess_type(str(target))
    created_ts = getattr(st, "st_birthtime", None) or st.st_ctime

    return {
        "name": target.name or str(target),
        "path": str(target),
        "parentDir": str(target.parent),
        "isDirectory": is_dir,
        "extension": "" if is_dir else target.suffix.lower(),
        "mimeType": "inode/directory" if is_dir else (mime_type or "application/octet-stream"),
        "sizeBytes": total_bytes,
        "sizeOnDiskBytes": size_on_disk,
        "containsFiles": contains_files,
        "containsFolders": contains_folders,
        "createdAt": datetime.fromtimestamp(created_ts, tz=timezone.utc).isoformat(),
        "modifiedAt": datetime.fromtimestamp(st.st_mtime, tz=timezone.utc).isoformat(),
        "accessedAt": datetime.fromtimestamp(st.st_atime, tz=timezone.utc).isoformat(),
        "owner": owner,
        "group": group,
        "permissionsOctal": f"{st.st_mode & 0o777:04o}",
        "permissionsString": _format_permissions(st.st_mode, is_dir),
        "readOnly": not os.access(target, os.W_OK),
        "hidden": target.name.startswith("."),
        "protected": _is_protected_native_folder(target),
    }


@router.get("/user-folder")
def get_user_folder(
    folder: UserFolderKey = Query(..., description="Pasta pessoal do usuário"),
    username: str = Query("opnserver", description="Usuário autenticado"),
) -> dict[str, Any]:
    """Resolve e lista a pasta pessoal do usuário em /home/<usuario>/..."""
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


_TRANSFER_CHUNK_SIZE = 1024 * 1024  # 1 MB
_TRANSFER_JOB_TTL_SECONDS = 3600.0
_TRANSFER_JOB_MAX_HISTORY = 50
_TRANSFER_JOBS_LOCK = threading.Lock()
_TRANSFER_JOBS: dict[str, dict[str, Any]] = {}


def _prune_transfer_jobs_locked() -> None:
    """Remove jobs finalizados expirados (TTL) ou excedentes mantendo jobs ativos intactos."""
    now = time.monotonic()
    finished_states = ("completed", "cancelled", "error")
    expired = [
        k
        for k, v in _TRANSFER_JOBS.items()
        if v.get("status") in finished_states
        and (now - float(v.get("finishedMono") or v.get("startedMono") or now)) > _TRANSFER_JOB_TTL_SECONDS
    ]
    for k in expired:
        _TRANSFER_JOBS.pop(k, None)

    if len(_TRANSFER_JOBS) > _TRANSFER_JOB_MAX_HISTORY:
        finished_sorted = sorted(
            (
                (float(v.get("finishedMono") or v.get("startedMono") or 0.0), k)
                for k, v in _TRANSFER_JOBS.items()
                if v.get("status") in finished_states
            ),
            key=lambda item: item[0],
        )
        excess = len(_TRANSFER_JOBS) - _TRANSFER_JOB_MAX_HISTORY
        for _, k in finished_sorted[:excess]:
            _TRANSFER_JOBS.pop(k, None)


def _validate_paste_request(payload: ExplorerPastePayload) -> tuple[Path, list[tuple[Path, Path]]]:
    """Valida destino, origens e conflitos para operações de colar (copy/cut)."""
    dest_dir = _ensure_writable_admin_path(payload.destinationDir)
    if not dest_dir.exists() or not dest_dir.is_dir():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Diretório de destino não encontrado: {dest_dir}",
        )

    pairs: list[tuple[Path, Path]] = []
    for raw_src in payload.sourcePaths:
        try:
            src = Path(raw_src).resolve()
        except OSError as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Caminho de origem inválido: {raw_src}",
            ) from exc

        if not _is_writable_admin_scope(src):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Operação permitida apenas para itens dentro de /home/opnserver ou /srv/shares.",
            )
        if not src.exists():
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Origem não encontrada: {src}",
            )
        if payload.operation == "cut" and _is_protected_native_folder(src):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"A pasta nativa '{src.name}' não pode ser movida.",
            )

        target = dest_dir / src.name
        if target.exists():
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Já existe '{src.name}' no destino.",
            )
        pairs.append((src, target))
    return dest_dir, pairs


def _collect_transfer_plan(pairs: list[tuple[Path, Path]]) -> tuple[int, int]:
    """Calcula total de bytes e total de arquivos envolvidos na transferência."""
    total_bytes = 0
    total_files = 0
    for src, _ in pairs:
        if src.is_dir():
            for root, _dirs, files in os.walk(src):
                for fname in files:
                    fpath = Path(root) / fname
                    total_files += 1
                    try:
                        total_bytes += fpath.stat().st_size
                    except OSError:
                        pass
        else:
            total_files += 1
            try:
                total_bytes += src.stat().st_size
            except OSError:
                pass
    return total_bytes, max(total_files, len(pairs))


def _copy_file_chunked(
    src_file: Path,
    dst_file: Path,
    job_id: str,
    pause_event: threading.Event,
    cancel_event: threading.Event,
) -> bool:
    """Copia um arquivo em blocos de 1 MB atualizando o progresso do job."""
    dst_file.parent.mkdir(parents=True, exist_ok=True)
    with _TRANSFER_JOBS_LOCK:
        _prune_transfer_jobs_locked()
        job = _TRANSFER_JOBS.get(job_id)
        if job:
            job["currentItemName"] = src_file.name

    with open(src_file, "rb") as f_in, open(dst_file, "wb") as f_out:
        while True:
            while not pause_event.is_set():
                if cancel_event.is_set():
                    return False
                time.sleep(0.1)
            if cancel_event.is_set():
                return False

            chunk = f_in.read(_TRANSFER_CHUNK_SIZE)
            if not chunk:
                break
            f_out.write(chunk)
            with _TRANSFER_JOBS_LOCK:
                job = _TRANSFER_JOBS.get(job_id)
                if job:
                    job["copiedBytes"] += len(chunk)
                    elapsed = max(0.05, time.monotonic() - job["startedMono"])
                    speed = job["copiedBytes"] / elapsed
                    job["speedBytesPerSec"] = speed
                    remaining = max(0, job["totalBytes"] - job["copiedBytes"])
                    job["etaSeconds"] = (remaining / speed) if speed > 0 else 0

    try:
        shutil.copystat(src_file, dst_file)
    except OSError:
        pass

    with _TRANSFER_JOBS_LOCK:
        _prune_transfer_jobs_locked()
        job = _TRANSFER_JOBS.get(job_id)
        if job:
            job["completedFiles"] += 1
    return True


def _run_transfer_job(
    job_id: str,
    operation: Literal["copy", "cut"],
    pairs: list[tuple[Path, Path]],
    pause_event: threading.Event,
    cancel_event: threading.Event,
) -> None:
    """Executa a transferência de arquivos em background com suporte a pausa/cancelamento."""
    created_targets: list[Path] = []
    try:
        for src, target in pairs:
            while not pause_event.is_set():
                if cancel_event.is_set():
                    break
                time.sleep(0.1)
            if cancel_event.is_set():
                break

            if operation == "cut":
                with _TRANSFER_JOBS_LOCK:
                    job = _TRANSFER_JOBS.get(job_id)
                    if job:
                        job["currentItemName"] = src.name
                try:
                    os.rename(src, target)
                    created_targets.append(target)
                    size = src.stat().st_size if target.is_file() else 0
                    with _TRANSFER_JOBS_LOCK:
                        job = _TRANSFER_JOBS.get(job_id)
                        if job:
                            job["copiedBytes"] = job["totalBytes"]
                            job["completedFiles"] += 1
                    continue
                except OSError:
                    # Cross-filesystem move: fall back to chunked copy + unlink
                    pass

            created_targets.append(target)
            if src.is_dir():
                target.mkdir(parents=True, exist_ok=True)
                for root, dirs, files in os.walk(src):
                    rel = Path(root).relative_to(src)
                    for dname in dirs:
                        (target / rel / dname).mkdir(parents=True, exist_ok=True)
                    for fname in files:
                        if cancel_event.is_set():
                            break
                        ok = _copy_file_chunked(
                            Path(root) / fname,
                            target / rel / fname,
                            job_id,
                            pause_event,
                            cancel_event,
                        )
                        if not ok:
                            break
                    if cancel_event.is_set():
                        break
                if not cancel_event.is_set() and operation == "cut":
                    shutil.rmtree(src, ignore_errors=True)
            else:
                ok = _copy_file_chunked(src, target, job_id, pause_event, cancel_event)
                if ok and operation == "cut":
                    src.unlink(missing_ok=True)

            if cancel_event.is_set():
                break

        if cancel_event.is_set():
            for created in created_targets:
                if created.exists():
                    if created.is_dir():
                        shutil.rmtree(created, ignore_errors=True)
                    else:
                        created.unlink(missing_ok=True)
            with _TRANSFER_JOBS_LOCK:
                job = _TRANSFER_JOBS.get(job_id)
                if job:
                    job["status"] = "cancelled"
                    job["finishedMono"] = time.monotonic()
            return

        with _TRANSFER_JOBS_LOCK:
            job = _TRANSFER_JOBS.get(job_id)
            if job:
                job["copiedBytes"] = job["totalBytes"]
                job["completedFiles"] = job["totalFiles"]
                job["status"] = "completed"
                job["etaSeconds"] = 0
                job["finishedMono"] = time.monotonic()
    except Exception as exc:
        with _TRANSFER_JOBS_LOCK:
            job = _TRANSFER_JOBS.get(job_id)
            if job:
                job["status"] = "error"
                job["error"] = str(exc)
                job["finishedMono"] = time.monotonic()


@router.post("/paste/start")
def start_paste_transfer(
    payload: ExplorerPastePayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Inicia uma transferência em background e retorna o jobId para acompanhar o progresso."""
    dest_dir, pairs = _validate_paste_request(payload)
    total_bytes, total_files = _collect_transfer_plan(pairs)

    job_id = str(uuid.uuid4())
    pause_event = threading.Event()
    pause_event.set()
    cancel_event = threading.Event()

    source_parent = pairs[0][0].parent.name or str(pairs[0][0].parent)
    dest_name = dest_dir.name or str(dest_dir)

    with _TRANSFER_JOBS_LOCK:
        _prune_transfer_jobs_locked()
        _TRANSFER_JOBS[job_id] = {
            "jobId": job_id,
            "operation": payload.operation,
            "status": "running",
            "totalBytes": total_bytes,
            "copiedBytes": 0,
            "totalItems": len(pairs),
            "totalFiles": total_files,
            "completedFiles": 0,
            "currentItemName": pairs[0][0].name,
            "sourceDirName": source_parent,
            "destinationDirName": dest_name,
            "destinationDir": str(dest_dir),
            "speedBytesPerSec": 0.0,
            "etaSeconds": 0.0,
            "startedMono": time.monotonic(),
            "error": None,
            "_pauseEvent": pause_event,
            "_cancelEvent": cancel_event,
        }

    _record_explorer_audit(
        db, session, request, f"paste_{payload.operation}", str(dest_dir)
    )

    worker = threading.Thread(
        target=_run_transfer_job,
        args=(job_id, payload.operation, pairs, pause_event, cancel_event),
        daemon=True,
    )
    worker.start()

    return {
        "jobId": job_id,
        "totalBytes": total_bytes,
        "totalItems": len(pairs),
    }


def _serialize_transfer_job(job: dict[str, Any]) -> dict[str, Any]:
    total = max(1, int(job["totalBytes"]))
    copied = min(total, int(job["copiedBytes"]))
    percent = 100 if job["status"] == "completed" else min(99, int((copied / total) * 100))
    return {
        "jobId": job["jobId"],
        "operation": job["operation"],
        "status": job["status"],
        "percent": percent,
        "totalBytes": job["totalBytes"],
        "copiedBytes": job["copiedBytes"],
        "totalItems": job["totalItems"],
        "totalFiles": job["totalFiles"],
        "completedFiles": job["completedFiles"],
        "currentItemName": job["currentItemName"],
        "sourceDirName": job["sourceDirName"],
        "destinationDirName": job["destinationDirName"],
        "destinationDir": job["destinationDir"],
        "speedBytesPerSec": round(float(job["speedBytesPerSec"]), 1),
        "etaSeconds": round(float(job["etaSeconds"]), 1),
        "error": job["error"],
    }


@router.get("/paste/status/{job_id}")
def get_paste_transfer_status(job_id: str) -> dict[str, Any]:
    """Retorna o progresso atual de uma transferência iniciada com /paste/start."""
    with _TRANSFER_JOBS_LOCK:
        _prune_transfer_jobs_locked()
        job = _TRANSFER_JOBS.get(job_id)
        if not job:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Transferência não encontrada.",
            )
        return _serialize_transfer_job(job)


@router.post("/paste/pause/{job_id}")
def toggle_paste_transfer_pause(job_id: str) -> dict[str, Any]:
    """Pausa ou retoma uma transferência em andamento."""
    with _TRANSFER_JOBS_LOCK:
        _prune_transfer_jobs_locked()
        job = _TRANSFER_JOBS.get(job_id)
        if not job:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Transferência não encontrada.",
            )
        pause_event: threading.Event = job["_pauseEvent"]
        if job["status"] == "running":
            pause_event.clear()
            job["status"] = "paused"
        elif job["status"] == "paused":
            pause_event.set()
            job["status"] = "running"
        return _serialize_transfer_job(job)


@router.post("/paste/cancel/{job_id}")
def cancel_paste_transfer(job_id: str) -> dict[str, Any]:
    """Cancela uma transferência em andamento e remove arquivos parciais."""
    with _TRANSFER_JOBS_LOCK:
        _prune_transfer_jobs_locked()
        job = _TRANSFER_JOBS.get(job_id)
        if not job:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Transferência não encontrada.",
            )
        cancel_event: threading.Event = job["_cancelEvent"]
        pause_event: threading.Event = job["_pauseEvent"]
        cancel_event.set()
        pause_event.set()
        if job["status"] in ("running", "paused"):
            job["status"] = "cancelled"
        return _serialize_transfer_job(job)


_SYNC_PASTE_MAX_BYTES = 10 * 1024 * 1024  # 10 MB
_SYNC_PASTE_MAX_FILES = 100


@router.post("/paste", deprecated=True)
def paste_entries(
    payload: ExplorerPastePayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Endpoint legado síncrono (limitado a 10 MB / 100 arquivos). Prefira `/paste/start`."""
    dest_dir, pairs = _validate_paste_request(payload)
    total_bytes, total_files = _collect_transfer_plan(pairs)
    if total_bytes > _SYNC_PASTE_MAX_BYTES or total_files > _SYNC_PASTE_MAX_FILES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=(
                "Transferência excede o limite síncrono (10 MB / 100 arquivos). "
                "Utilize /api/explorer/paste/start para cópias ou movimentações grandes."
            ),
        )

    processed = 0
    for src, target in pairs:
        try:
            if payload.operation == "copy":
                if src.is_dir():
                    shutil.copytree(src, target)
                else:
                    shutil.copy2(src, target)
            else:
                shutil.move(str(src), str(target))
            processed += 1
        except PermissionError as exc:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Sem permissão para {payload.operation} '{src.name}'.",
            ) from exc

    _record_explorer_audit(
        db, session, request, f"paste_{payload.operation}", str(dest_dir)
    )
    return {
        "operation": payload.operation,
        "processedCount": processed,
        "destinationDir": str(dest_dir),
        "message": f"{processed} item(ns) processado(s) em {dest_dir}.",
    }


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
        "readOnly": not _is_writable_admin_scope(target),
    }


class ExplorerFileWritePayload(BaseModel):
    path: str = Field(..., min_length=1)
    content: str
    lineEnding: Literal["LF", "CRLF"] = "LF"


@router.put("/file")
def save_text_file(
    payload: ExplorerFileWritePayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Cria ou atualiza arquivo texto UTF-8 exclusivamente dentro de /home/opnserver."""
    _validate_text_file_path(payload.path)
    target = _ensure_writable_admin_path(payload.path)

    if target.exists() and target.is_dir():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="O caminho informado é um diretório.",
        )

    if not target.parent.exists() or not target.parent.is_dir():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Diretório pai não encontrado: {target.parent}",
        )

    normalized = payload.content.replace("\r\n", "\n")
    if payload.lineEnding == "CRLF":
        normalized = normalized.replace("\n", "\r\n")
    raw_bytes = normalized.encode("utf-8")

    if len(raw_bytes) > _MAX_TEXT_FILE_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="Conteúdo excede o limite de 2 MB.",
        )

    try:
        target.write_bytes(raw_bytes)
    except PermissionError as exc:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Sem permissão de escrita para {target}.",
        ) from exc

    _record_explorer_audit(db, session, request, "save_file", str(target))
    return {
        "path": str(target),
        "name": target.name,
        "sizeBytes": len(raw_bytes),
        "lineEnding": payload.lineEnding,
        "readOnly": False,
    }


class ExplorerMkdirPayload(BaseModel):
    parentPath: str = Field(..., min_length=1)
    folderName: str = Field(..., min_length=1, max_length=128)


@router.post("/mkdir")
def create_directory(
    payload: ExplorerMkdirPayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    """Cria uma nova pasta dentro de /home/opnserver."""
    name = payload.folderName.strip()
    if not name or "/" in name or "\\" in name or name in {".", ".."}:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Nome de pasta inválido.",
        )

    parent = _ensure_writable_admin_path(payload.parentPath)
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
            detail=f"Sem permissão para criar pasta em '{parent}'.",
        ) from exc

    _record_explorer_audit(db, session, request, "mkdir", str(target))
    return {"path": str(target), "name": name}


class ExplorerRenamePayload(BaseModel):
    path: str = Field(..., min_length=1)
    newName: str = Field(..., min_length=1, max_length=128)


@router.post("/rename")
def rename_entry(
    payload: ExplorerRenamePayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    """Renomeia arquivo ou subpasta dentro de /home/opnserver (protegendo pastas nativas)."""
    new_name = payload.newName.strip()
    if not new_name or "/" in new_name or "\\" in new_name or new_name in {".", ".."}:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Novo nome inválido.",
        )

    target = _ensure_writable_admin_path(payload.path)
    if _is_protected_native_folder(target):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"A pasta nativa '{target.name}' é protegida e não pode ser renomeada.",
        )
    if not target.exists():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Item não encontrado: {target}",
        )
    if target.is_dir():
        active_share = _find_active_smb_share_for_path(target)
        if active_share:
            _record_explorer_audit(db, session, request, "rename_blocked_shared", f"{target} ({active_share})")
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Esta pasta está sendo compartilhada no momento, remova o compartilhamento antes de renomear.",
            )

    destination = (target.parent / new_name).resolve()
    if destination.parent != target.parent:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Operação bloqueada por segurança de caminho.",
        )
    if destination.exists():
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Já existe um item chamado '{new_name}'.",
        )

    try:
        target.rename(destination)
    except PermissionError as exc:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Sem permissão para renomear '{target.name}'.",
        ) from exc

    _record_explorer_audit(db, session, request, "rename", f"{target} -> {destination}")
    return {"path": str(destination), "name": new_name}


class TrashRestorePayload(BaseModel):
    ids: list[str] = Field(..., min_length=1)
    overwrite: bool = False


def _validate_trash_id(trash_id: str) -> str:
    cleaned = trash_id.strip()
    if not cleaned or "/" in cleaned or "\\" in cleaned or cleaned in {".", ".."}:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Identificador de item na Lixeira inválido.",
        )
    return cleaned


@router.get("/trash")
def list_trash(
    session: dict[str, Any] = Depends(require_active_session),
) -> dict[str, Any]:
    """Lista os itens atualmente na Lixeira do usuário logado."""
    items: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    primary_files_dir = ""

    for _, files_dir, info_dir in _get_user_trash_candidates(session):
        if not primary_files_dir:
            primary_files_dir = str(files_dir)
        try:
            if not files_dir.exists() or not info_dir.exists():
                continue
            info_files = list(info_dir.glob("*.trashinfo"))
        except OSError:
            continue

        for info_file in info_files:
            trash_id = info_file.name[: -len(".trashinfo")]
            if trash_id in seen_ids:
                continue
            trashed_file = files_dir / trash_id
            try:
                if not trashed_file.exists():
                    continue
                original_path, deleted_at = _parse_trashinfo(info_file)
                if original_path is None:
                    continue
                st = trashed_file.lstat()
                is_dir = trashed_file.is_dir()
                seen_ids.add(trash_id)
                items.append(
                    {
                        "id": trash_id,
                        "name": original_path.name or trash_id,
                        "originalPath": str(original_path),
                        "originalParent": str(original_path.parent),
                        "deletedAt": deleted_at
                        or datetime.fromtimestamp(st.st_mtime, tz=timezone.utc).isoformat(),
                        "isDirectory": is_dir,
                        "sizeBytes": 0 if is_dir else st.st_size,
                    }
                )
            except OSError:
                continue

    items.sort(key=lambda item: item["deletedAt"], reverse=True)
    return {"trashPath": primary_files_dir, "items": items}


@router.post("/trash/restore")
def restore_from_trash(
    payload: TrashRestorePayload,
    request: Request,
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Restaura um ou mais itens da Lixeira para seu local original."""
    user_home = _resolve_user_home(session)
    user_home_resolved = user_home.resolve() if user_home.exists() else user_home
    candidates = _get_user_trash_candidates(session)

    restored: list[str] = []
    for raw_id in payload.ids:
        trash_id = _validate_trash_id(raw_id)
        info_file: Path | None = None
        trashed_file: Path | None = None
        for _, files_dir, info_dir in candidates:
            cand_info = info_dir / f"{trash_id}.trashinfo"
            cand_file = files_dir / trash_id
            try:
                if cand_info.exists() and cand_file.exists():
                    info_file = cand_info
                    trashed_file = cand_file
                    break
            except OSError:
                continue

        if info_file is None or trashed_file is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Item não encontrado na Lixeira: {trash_id}",
            )

        original_path, _ = _parse_trashinfo(info_file)
        if original_path is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Metadados inválidos na Lixeira para '{trash_id}'.",
            )

        dest_resolved = original_path.resolve(strict=False)
        if not (
            dest_resolved == user_home_resolved
            or dest_resolved.is_relative_to(user_home_resolved)
        ):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Restauração bloqueada fora do diretório pessoal do usuário.",
            )

        if dest_resolved.exists():
            if not payload.overwrite:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"Já existe um item chamado '{dest_resolved.name}' em {dest_resolved.parent}.",
                )
            if _is_protected_native_folder(dest_resolved):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail=f"A pasta nativa '{dest_resolved.name}' é protegida e não pode ser substituída.",
                )
            try:
                if dest_resolved.is_dir():
                    shutil.rmtree(dest_resolved)
                else:
                    dest_resolved.unlink()
            except PermissionError as exc:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail=f"Sem permissão para substituir '{dest_resolved.name}'.",
                ) from exc

        try:
            dest_resolved.parent.mkdir(parents=True, exist_ok=True)
            shutil.move(str(trashed_file), str(dest_resolved))
            info_file.unlink(missing_ok=True)
        except PermissionError as exc:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Sem permissão para restaurar '{dest_resolved.name}'.",
            ) from exc

        _record_explorer_audit(
            db, session, request, "trash_restore", f"{trash_id} -> {dest_resolved}"
        )
        restored.append(str(dest_resolved))

    return {"restored": restored}


@router.delete("/trash")
def delete_or_empty_trash(
    request: Request,
    trash_id: str | None = Query(None, alias="id", description="ID do item na Lixeira; omita para esvaziar tudo"),
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Exclui permanentemente um item da Lixeira ou esvazia toda a Lixeira."""
    candidates = _get_user_trash_candidates(session)

    if trash_id is not None:
        cleaned_id = _validate_trash_id(trash_id)
        found = False
        for _, files_dir, info_dir in candidates:
            trashed_file = files_dir / cleaned_id
            info_file = info_dir / f"{cleaned_id}.trashinfo"
            try:
                if not trashed_file.exists() and not info_file.exists():
                    continue
                found = True
                if trashed_file.is_dir():
                    shutil.rmtree(trashed_file)
                elif trashed_file.exists() or trashed_file.is_symlink():
                    trashed_file.unlink()
                info_file.unlink(missing_ok=True)
            except PermissionError as exc:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail=f"Sem permissão para excluir definitivamente '{cleaned_id}'.",
                ) from exc
            except OSError:
                continue

        if not found:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Item não encontrado na Lixeira: {cleaned_id}",
            )

        _record_explorer_audit(db, session, request, "trash_delete", cleaned_id)
        return {"deleted": cleaned_id}

    removed_count = 0
    for _, files_dir, info_dir in candidates:
        try:
            if files_dir.exists():
                for entry in list(files_dir.iterdir()):
                    if entry.is_dir():
                        shutil.rmtree(entry)
                    else:
                        entry.unlink(missing_ok=True)
                    removed_count += 1
            if info_dir.exists():
                for info_file in list(info_dir.glob("*.trashinfo")):
                    info_file.unlink(missing_ok=True)
        except OSError:
            continue

    _record_explorer_audit(db, session, request, "trash_empty", "all")
    return {"emptied": removed_count}


def _find_active_smb_share_for_path(target: Path) -> str | None:
    """Retorna o nome do compartilhamento SMB se o diretório ou alguma subpasta estiver compartilhada no smb.conf."""
    smb_conf = Path("/etc/samba/smb.conf")
    if not smb_conf.exists():
        return None
    try:
        resolved_target = target.resolve(strict=False)
        current_section = ""
        for raw_line in smb_conf.read_text(encoding="utf-8", errors="replace").splitlines():
            line = raw_line.strip()
            if not line or line.startswith(("#", ";")):
                continue
            if line.startswith("[") and line.endswith("]"):
                current_section = line[1:-1].strip()
                continue
            if not current_section or current_section.lower() == "global":
                continue
            if "=" in line:
                key, val = line.split("=", 1)
                if key.strip().lower() == "path":
                    share_path = Path(val.strip()).resolve(strict=False)
                    if share_path == resolved_target or share_path.is_relative_to(resolved_target):
                        return current_section
    except OSError:
        return None
    return None


@router.delete("/entry")
def delete_entry(
    request: Request,
    path: str = Query(..., min_length=1, description="Caminho do item dentro de /home/opnserver"),
    permanent: bool = Query(False, description="Se true, exclui definitivamente sem enviar para a Lixeira"),
    session: dict[str, Any] = Depends(require_active_session),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Move arquivo/subpasta para a Lixeira do usuário ou exclui definitivamente."""
    target = _ensure_writable_admin_path(path)
    if _is_protected_native_folder(target):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"A pasta nativa '{target.name}' é protegida e não pode ser excluída.",
        )
    if not target.exists():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Item não encontrado: {target}",
        )
    if target.is_dir():
        active_share = _find_active_smb_share_for_path(target)
        if active_share:
            _record_explorer_audit(db, session, request, "delete_blocked_shared", f"{target} ({active_share})")
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Esta pasta está sendo compartilhada no momento, remova o compartilhamento antes de excluir.",
            )

    if permanent:
        try:
            if target.is_dir():
                shutil.rmtree(target)
            else:
                target.unlink()
        except PermissionError as exc:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Sem permissão para excluir '{target.name}'.",
            ) from exc

        _record_explorer_audit(db, session, request, "delete", str(target))
        return {"deleted": str(target), "trashed": False}

    files_dir, info_dir = _ensure_trash_dirs(session)
    trash_id = _generate_unique_trash_id(files_dir, info_dir, target.name)
    trashed_dest = files_dir / trash_id
    info_file = info_dir / f"{trash_id}.trashinfo"

    try:
        shutil.move(str(target), str(trashed_dest))
        _write_trashinfo(info_file, target, datetime.now(timezone.utc))
    except PermissionError:
        # Se ~/.local/share/Trash falhar por permissão, usa o fallback do serviço em /var/lib/opnserver/trash
        username = _sanitize_username(str(session.get("sub") or "opnserver"))
        _, fb_files_dir, fb_info_dir = _get_fallback_trash_paths(username)
        try:
            fb_files_dir.mkdir(parents=True, exist_ok=True)
            fb_info_dir.mkdir(parents=True, exist_ok=True)
            trash_id = _generate_unique_trash_id(fb_files_dir, fb_info_dir, target.name)
            shutil.move(str(target), str(fb_files_dir / trash_id))
            _write_trashinfo(fb_info_dir / f"{trash_id}.trashinfo", target, datetime.now(timezone.utc))
        except PermissionError as exc:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Sem permissão para mover '{target.name}' para a Lixeira.",
            ) from exc

    _record_explorer_audit(db, session, request, "trash", f"{target} -> {trash_id}")
    return {"deleted": str(target), "trashed": True, "trashId": trash_id}
