"""Handler de gerenciamento de compartilhamentos SMB/CIFS, permissões de share e sessões."""

from __future__ import annotations

import ipaddress
import json
import re
import shutil
import socket
from pathlib import Path

from opnauthd.core import runner
from opnauthd.dispatcher import action
from opnauthd.core.smb import (
    _SMB_ALLOWED_ROOTS,
    _SMB_SHARES_ROOT,
    _apply_acl_sync,
    _build_share_stanza_lines,
    _check_smb_service_status,
    _ensure_smb_global_fastshare_options,
    _ensure_srv_shares_permissions,
    _ensure_sysvol_admin_permissions,
    _format_smb_principal,
    _is_protected_smb_share,
    _parse_section_kv,
    _parse_smb_conf_sections,
    _transactional_smb_conf_update,
    _validate_smb_share_name,
    _validate_smb_share_path,
)



def _list_smb_shares() -> dict[str, object]:
    try:
        _ensure_srv_shares_permissions()
        _ensure_sysvol_admin_permissions()
        status_label, smb_ok = _check_smb_service_status()
        server_name = socket.gethostname().split(".", 1)[0].strip().upper() or "OPNSERVER"
        smb_conf = Path("/etc/samba/smb.conf")
        shares: list[dict] = []

        if smb_conf.exists():
            sections = _parse_smb_conf_sections(smb_conf.read_text(encoding="utf-8", errors="replace"))
            for sec_name, sec_lines in sections:
                if not sec_name or sec_name.lower() == "global":
                    continue
                kv = _parse_section_kv(sec_lines)
                path_val = kv.get("path", "")
                browseable = kv.get("browseable", "yes").lower() in {"yes", "true", "1"}
                read_only = kv.get("read only", "yes").lower() in {"yes", "true", "1"}
                abe = kv.get("access based share enum", "no").lower() in {"yes", "true", "1"}
                is_prot = _is_protected_smb_share(sec_name)
                allowed_groups = sorted(
                    {
                        p.lstrip("@")
                        for key in ("valid users", "write list", "read list", "admin users")
                        for p in _split_smb_user_list(kv.get(key, ""))
                    }
                )
                shares.append(
                    {
                        "name": sec_name,
                        "path": path_val,
                        "comment": kv.get("comment", ""),
                        "browseable": browseable,
                        "readOnly": read_only,
                        "abe": abe,
                        "hidden": sec_name.endswith("$"),
                        "protected": is_prot,
                        "uncPath": f"\\\\{server_name}\\{sec_name}",
                        "existsOnDisk": bool(path_val and Path(path_val).exists()),
                        "allowedGroups": allowed_groups,
                    }
                )

        return {
            "ok": True,
            "serviceStatus": status_label,
            "smbHealthy": smb_ok,
            "serverName": server_name,
            "defaultRoot": str(_SMB_SHARES_ROOT),
            "shares": shares,
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _list_smb_folders(raw_path: str) -> dict[str, object]:
    try:
        _ensure_srv_shares_permissions()
        clean = raw_path.strip() or str(_SMB_SHARES_ROOT)
        target = Path(clean).resolve(strict=False)
        if not any(target.is_relative_to(root) for root in _SMB_ALLOWED_ROOTS):
            return {"ok": False, "status_code": 403, "error": "Caminho fora das raízes autorizadas (/srv/shares ou /mnt)."}
        if not target.exists() or not target.is_dir():
            return {"ok": False, "error": f"Diretório não encontrado: {target}"}

        folders = sorted(
            [
                {"name": child.name, "path": str(child)}
                for child in target.iterdir()
                if child.is_dir() and not child.is_symlink()
            ],
            key=lambda x: x["name"].lower(),
        )
        return {"ok": True, "path": str(target), "folders": folders}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _create_smb_share(req: dict) -> dict[str, object]:
    try:
        name = _validate_smb_share_name(str(req.get("name", "")))
        if _is_protected_smb_share(name):
            return {"ok": False, "status_code": 403, "error": f"Nome reservado do sistema não permitido: {name}"}

        raw_path = str(req.get("path", "")).strip()
        if not raw_path:
            folder_slug = name.rstrip("$").strip()
            raw_path = str(_SMB_SHARES_ROOT / folder_slug)

        target_path = _validate_smb_share_path(raw_path)
        comment = str(req.get("comment", "")).replace("\r", " ").replace("\n", " ").strip()[:200]
        browseable = bool(req.get("browseable", True)) and not name.endswith("$")
        read_only = bool(req.get("readOnly", False))
        abe = bool(req.get("abe", True))
        raw_max_conn = req.get("maxConnections")
        max_conn = int(raw_max_conn) if raw_max_conn is not None and str(raw_max_conn).isdigit() else None

        _ensure_smb_global_fastshare_options()
        _ensure_srv_shares_permissions(target_path)

        def _mutate(original_text: str) -> str:
            sections = _parse_smb_conf_sections(original_text)
            for sec_name, _ in sections:
                if sec_name.lower() == name.lower():
                    raise ValueError(f"Já existe um compartilhamento chamado '{name}'.")
            stanza_lines = _build_share_stanza_lines(
                path_str=str(target_path),
                comment=comment,
                browseable=browseable,
                read_only=read_only,
                abe=abe,
                max_connections=max_conn,
            )
            block = "\n".join([f"[{name}]", *stanza_lines])
            return original_text.rstrip() + "\n\n" + block + "\n"

        _ensure_smb_global_fastshare_options()
        _transactional_smb_conf_update(_mutate)
        return {"ok": True, "name": name, "path": str(target_path)}
    except PermissionError as exc:
        return {"ok": False, "status_code": 403, "error": str(exc)}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _update_smb_share(req: dict) -> dict[str, object]:
    try:
        name = _validate_smb_share_name(str(req.get("name", "")))
        if _is_protected_smb_share(name):
            return {"ok": False, "status_code": 403, "error": f"Compartilhamento protegido do AD não pode ser alterado: {name}"}

        comment = str(req.get("comment", "")).replace("\r", " ").replace("\n", " ").strip()[:200]
        browseable = bool(req.get("browseable", True)) and not name.endswith("$")
        read_only = bool(req.get("readOnly", False))
        abe = bool(req.get("abe", True))
        raw_max_conn = req.get("maxConnections")
        max_conn = int(raw_max_conn) if raw_max_conn is not None and str(raw_max_conn).isdigit() else None

        def _mutate(original_text: str) -> str:
            sections = _parse_smb_conf_sections(original_text)
            found = False
            out_chunks: list[str] = []
            for sec_name, sec_lines in sections:
                if not sec_name:
                    out_chunks.extend(sec_lines)
                    continue
                if sec_name.lower() == name.lower():
                    found = True
                    kv = _parse_section_kv(sec_lines)
                    existing_path = kv.get("path", "")
                    if not existing_path:
                        raise ValueError(f"Compartilhamento '{name}' não possui caminho válido.")
                    _validate_smb_share_path(existing_path)
                    # Preserva listas de acesso existentes ao editar propriedades gerais
                    kept = [
                        line for line in sec_lines
                        if line.strip() and not line.strip().lower().startswith((
                            "path =", "comment =", "browseable =", "read only =",
                            "access based share enum =", "map acl inherit =",
                            "store dos attributes =", "create mask =", "directory mask =",
                            "max connections ="
                        ))
                    ]
                    new_lines = _build_share_stanza_lines(
                        path_str=existing_path,
                        comment=comment,
                        browseable=browseable,
                        read_only=read_only,
                        abe=abe,
                        max_connections=max_conn,
                    )
                    out_chunks.append(f"[{sec_name}]")
                    out_chunks.extend(new_lines)
                    out_chunks.extend(kept)
                else:
                    out_chunks.append(f"[{sec_name}]")
                    out_chunks.extend(sec_lines)
            if not found:
                raise ValueError(f"Compartilhamento '{name}' não encontrado no smb.conf.")
            return "\n".join(out_chunks).rstrip() + "\n"

        _ensure_smb_global_fastshare_options()
        _transactional_smb_conf_update(_mutate)
        smbcontrol_bin = shutil.which("smbcontrol") or "/usr/bin/smbcontrol"
        if Path(smbcontrol_bin).is_file():
            for target in ("smbd", "all"):
                runner.run(
                    [smbcontrol_bin, target, "close-share", name],
                    capture_output=True,
                    text=True,
                    timeout=10,
                    check=False,
                )
        return {"ok": True, "name": name}
    except PermissionError as exc:
        return {"ok": False, "status_code": 403, "error": str(exc)}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _delete_smb_share(raw_name: str) -> dict[str, object]:
    try:
        name = _validate_smb_share_name(raw_name)
        if _is_protected_smb_share(name):
            return {"ok": False, "status_code": 403, "error": f"Compartilhamento crítico '{name}' não pode ser removido."}

        def _mutate(original_text: str) -> str:
            sections = _parse_smb_conf_sections(original_text)
            found = False
            out_chunks: list[str] = []
            for sec_name, sec_lines in sections:
                if not sec_name:
                    out_chunks.extend(sec_lines)
                    continue
                if sec_name.lower() == name.lower():
                    found = True
                    continue
                out_chunks.append(f"[{sec_name}]")
                out_chunks.extend(sec_lines)
            if not found:
                raise ValueError(f"Compartilhamento '{name}' não encontrado.")
            return "\n".join(out_chunks).rstrip() + "\n"

        _ensure_smb_global_fastshare_options()
        _transactional_smb_conf_update(_mutate)
        smbcontrol_bin = shutil.which("smbcontrol") or "/usr/bin/smbcontrol"
        if Path(smbcontrol_bin).is_file():
            for target in ("smbd", "all"):
                runner.run(
                    [smbcontrol_bin, target, "close-share", name],
                    capture_output=True,
                    text=True,
                    timeout=10,
                    check=False,
                )
        return {"ok": True, "name": name}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _split_smb_user_list(raw_val: str) -> list[str]:
    if not raw_val.strip():
        return []
    tokens = re.findall(r'"[^"]+"|\S+', raw_val.strip())
    return [tok.strip('"').strip() for tok in tokens if tok.strip('"').strip()]


def _get_smb_share_permissions(raw_name: str) -> dict[str, object]:
    try:
        name = _validate_smb_share_name(raw_name)
        if _is_protected_smb_share(name):
            return {"ok": False, "status_code": 403, "error": f"Compartilhamento '{name}' é protegido."}

        smb_conf = Path("/etc/samba/smb.conf")
        if not smb_conf.exists():
            raise RuntimeError("/etc/samba/smb.conf não encontrado.")

        sections = _parse_smb_conf_sections(smb_conf.read_text(encoding="utf-8", errors="replace"))
        kv: dict[str, str] | None = None
        for sec_name, sec_lines in sections:
            if sec_name.lower() == name.lower():
                kv = _parse_section_kv(sec_lines)
                break
        if kv is None:
            raise ValueError(f"Compartilhamento '{name}' não encontrado.")

        share_path = kv.get("path", "")
        share_perms: list[dict[str, str]] = []
        seen_principals: dict[str, str] = {}

        for p in _split_smb_user_list(kv.get("invalid users", "")):
            seen_principals[p] = "deny"
        for p in _split_smb_user_list(kv.get("admin users", "")):
            seen_principals[p] = "full"
        for p in _split_smb_user_list(kv.get("write list", "")):
            seen_principals.setdefault(p, "change")
        for p in _split_smb_user_list(kv.get("read list", "")):
            seen_principals.setdefault(p, "read")
        for p in _split_smb_user_list(kv.get("valid users", "")):
            seen_principals.setdefault(p, "read")

        for p, lvl in seen_principals.items():
            is_grp = p.startswith("@")
            clean_p = p.lstrip("@")
            if clean_p.lower() in {"domain users", "everyone"}:
                clean_p = "Todos"
                is_grp = True
            share_perms.append(
                {
                    "principal": clean_p,
                    "isGroup": is_grp,
                    "access": lvl,
                }
            )

        ntfs_acls: list[dict[str, object]] = []
        getfacl_bin = shutil.which("getfacl") or "/usr/bin/getfacl"
        if share_path and Path(share_path).exists() and Path(getfacl_bin).is_file():
            res = runner.run(
                [getfacl_bin, "-p", "--absolute-names", share_path],
                capture_output=True,
                text=True,
                timeout=10,
                check=False,
            )
            if res.returncode == 0:
                for line in (res.stdout or "").splitlines():
                    stripped = line.strip()
                    if not stripped or stripped.startswith("#"):
                        continue
                    if stripped.startswith(("user:", "group:")) and not stripped.startswith(("user::", "group::")):
                        parts = stripped.split(":")
                        if len(parts) >= 3:
                            kind, entity, perms = parts[0], parts[1], parts[2]
                            ntfs_acls.append(
                                {
                                    "principal": entity,
                                    "isGroup": kind == "group",
                                    "perms": perms,
                                }
                            )

        return {
            "ok": True,
            "name": name,
            "path": share_path,
            "sharePermissions": share_perms,
            "filesystemAcls": ntfs_acls,
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _set_smb_share_permissions(req: dict) -> dict[str, object]:
    try:
        name = _validate_smb_share_name(str(req.get("name", "")))
        if _is_protected_smb_share(name):
            return {"ok": False, "status_code": 403, "error": f"Compartilhamento '{name}' é protegido."}

        share_entries = req.get("sharePermissions")
        fs_entries = req.get("filesystemAcls")
        recursive = bool(req.get("recursive", False))

        valid_users: list[str] = []
        read_list: list[str] = []
        write_list: list[str] = []
        admin_users: list[str] = []
        invalid_users: list[str] = []

        if isinstance(share_entries, list):
            for entry in share_entries:
                if not isinstance(entry, dict):
                    continue
                principal = str(entry.get("principal", "")).strip()
                is_group = bool(entry.get("isGroup", False))
                access = str(entry.get("access", "read")).strip().lower()
                if not principal:
                    continue
                if principal.lower() in {"todos", "everyone"}:
                    principal = "Domain Users"
                    is_group = True
                formatted = _format_smb_principal(principal, is_group=is_group)
                if access == "deny":
                    invalid_users.append(formatted)
                elif access == "full":
                    valid_users.append(formatted)
                    write_list.append(formatted)
                    admin_users.append(formatted)
                elif access == "change":
                    valid_users.append(formatted)
                    write_list.append(formatted)
                elif access == "read":
                    valid_users.append(formatted)
                    read_list.append(formatted)
                elif access == "none":
                    continue
                else:
                    raise ValueError(f"Nível de permissão SMB inválido: {access}")

        share_path_holder: list[str] = []

        def _mutate(original_text: str) -> str:
            sections = _parse_smb_conf_sections(original_text)
            found = False
            out_chunks: list[str] = []
            for sec_name, sec_lines in sections:
                if not sec_name:
                    out_chunks.extend(sec_lines)
                    continue
                if sec_name.lower() == name.lower():
                    found = True
                    kv = _parse_section_kv(sec_lines)
                    existing_path = kv.get("path", "")
                    _validate_smb_share_path(existing_path)
                    share_path_holder.append(existing_path)
                    browseable = kv.get("browseable", "yes").lower() in {"yes", "true", "1"}
                    if write_list or admin_users:
                        read_only = False
                    elif isinstance(share_entries, list) and len(share_entries) > 0:
                        read_only = True
                    else:
                        read_only = kv.get("read only", "no").lower() in {"yes", "true", "1"}
                    abe = kv.get("access based share enum", "yes").lower() in {"yes", "true", "1"}
                    raw_max_conn = kv.get("max connections", "").strip()
                    max_conn = int(raw_max_conn) if raw_max_conn.isdigit() else None
                    new_lines = _build_share_stanza_lines(
                        path_str=existing_path,
                        comment=kv.get("comment", ""),
                        browseable=browseable,
                        read_only=read_only,
                        abe=abe,
                        max_connections=max_conn,
                        valid_users=valid_users or None,
                        read_list=read_list or None,
                        write_list=write_list or None,
                        admin_users=admin_users or None,
                        invalid_users=invalid_users or None,
                    )
                    out_chunks.append(f"[{sec_name}]")
                    out_chunks.extend(new_lines)
                else:
                    out_chunks.append(f"[{sec_name}]")
                    out_chunks.extend(sec_lines)
            if not found:
                raise ValueError(f"Compartilhamento '{name}' não encontrado.")
            return "\n".join(out_chunks).rstrip() + "\n"

        _ensure_smb_global_fastshare_options()
        _transactional_smb_conf_update(_mutate)
        smbcontrol_bin = shutil.which("smbcontrol") or "/usr/bin/smbcontrol"
        if Path(smbcontrol_bin).is_file():
            for target in ("smbd", "all"):
                runner.run(
                    [smbcontrol_bin, target, "close-share", name],
                    capture_output=True,
                    text=True,
                    timeout=10,
                    check=False,
                )

        # Aplica e sincroniza ACLs POSIX no sistema de arquivos se fornecido
        if isinstance(fs_entries, list) and share_path_holder:
            target_dir = _validate_smb_share_path(share_path_holder[0])
            if target_dir.exists():
                _apply_acl_sync(target_dir, fs_entries, recursive=recursive)

        return {"ok": True, "name": name}
    except PermissionError as exc:
        return {"ok": False, "status_code": 403, "error": str(exc)}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _get_smb_sessions() -> dict[str, object]:
    try:
        smbstatus_bin = shutil.which("smbstatus") or "/usr/bin/smbstatus"
        if not Path(smbstatus_bin).is_file():
            return {"ok": True, "sessions": [], "openFiles": []}

        res = runner.run(
            [smbstatus_bin, "--json"],
            capture_output=True,
            text=True,
            timeout=10,
            check=False,
        )
        sessions: list[dict] = []
        open_files: list[dict] = []
        if res.returncode == 0 and (res.stdout or "").strip().startswith("{"):
            parsed = json.loads(res.stdout)
            raw_sessions = parsed.get("sessions") or {}
            if isinstance(raw_sessions, dict):
                for sid, info in raw_sessions.items():
                    if not isinstance(info, dict):
                        continue
                    sessions.append(
                        {
                            "sessionId": str(sid),
                            "username": str(info.get("username") or ""),
                            "groupname": str(info.get("groupname") or ""),
                            "remoteMachine": str(info.get("remote_machine") or ""),
                            "hostname": str(info.get("hostname") or ""),
                            "dialect": str(info.get("protocol_version") or ""),
                        }
                    )
            raw_locks = parsed.get("open_files") or {}
            if isinstance(raw_locks, dict):
                for fid, info in raw_locks.items():
                    if not isinstance(info, dict):
                        continue
                    open_files.append(
                        {
                            "fileId": str(fid),
                            "servicePath": str(info.get("service_path") or ""),
                            "filename": str(info.get("filename") or ""),
                            "username": str(info.get("username") or ""),
                        }
                    )
        return {"ok": True, "sessions": sessions, "openFiles": open_files}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _close_smb_session(client_ip: str, share_name: str) -> dict[str, object]:
    try:
        smbcontrol_bin = shutil.which("smbcontrol") or "/usr/bin/smbcontrol"
        if not Path(smbcontrol_bin).is_file():
            raise RuntimeError("Utilitário 'smbcontrol' não encontrado.")

        if client_ip.strip():
            ip_obj = ipaddress.ip_address(client_ip.strip())
            res = runner.run(
                [smbcontrol_bin, "smbd", "kill-client-ip", str(ip_obj)],
                capture_output=True,
                text=True,
                timeout=10,
                check=False,
            )
            if res.returncode != 0:
                raise RuntimeError((res.stderr or res.stdout or "Falha ao encerrar sessão SMB.").strip())
            return {"ok": True, "closedIp": str(ip_obj)}

        if share_name.strip():
            clean_share = _validate_smb_share_name(share_name)
            if _is_protected_smb_share(clean_share):
                return {"ok": False, "status_code": 403, "error": "Não é permitido encerrar compartilhamentos críticos do AD."}
            res = runner.run(
                [smbcontrol_bin, "smbd", "close-share", clean_share],
                capture_output=True,
                text=True,
                timeout=10,
                check=False,
            )
            if res.returncode != 0:
                raise RuntimeError((res.stderr or res.stdout or "Falha ao desconectar compartilhamento.").strip())
            return {"ok": True, "closedShare": clean_share}

        raise ValueError("Informe clientIp ou shareName para encerrar sessão SMB.")
    except Exception as exc:
        return {"ok": False, "error": str(exc)}



# ---------------------------------------------------------------------------
# Registro de ações — File Server (Shares SMB e Sessões)
# ---------------------------------------------------------------------------


@action("list_smb_shares", domain="smb", mutating=False)
def handle_list_smb_shares(_req: dict) -> dict:
    return _list_smb_shares()


@action("list_smb_folders", domain="smb", mutating=False)
def handle_list_smb_folders(req: dict) -> dict:
    return _list_smb_folders(str(req.get("path", "/srv/shares")))


@action("create_smb_share", domain="smb", mutating=True)
def handle_create_smb_share(req: dict) -> dict:
    return _create_smb_share(req)


@action("update_smb_share", domain="smb", mutating=True)
def handle_update_smb_share(req: dict) -> dict:
    return _update_smb_share(req)


@action("delete_smb_share", domain="smb", mutating=True)
def handle_delete_smb_share(req: dict) -> dict:
    return _delete_smb_share(str(req.get("name", "")))


@action("get_smb_share_permissions", domain="smb", mutating=False)
def handle_get_smb_share_permissions(req: dict) -> dict:
    return _get_smb_share_permissions(str(req.get("name", "")))


@action("set_smb_share_permissions", domain="smb", mutating=True, max_bytes=32768)
def handle_set_smb_share_permissions(req: dict) -> dict:
    return _set_smb_share_permissions(req)


@action("get_smb_sessions", domain="smb", mutating=False)
def handle_get_smb_sessions(_req: dict) -> dict:
    return _get_smb_sessions()


@action("close_smb_session", domain="smb", mutating=True)
def handle_close_smb_session(req: dict) -> dict:
    return _close_smb_session(
        client_ip=str(req.get("clientIp", "")),
        share_name=str(req.get("shareName", "")),
    )
