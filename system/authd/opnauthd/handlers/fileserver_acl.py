"""Handler de gerenciamento de ACLs POSIX e herança de diretórios do File Server."""

from __future__ import annotations

import os
import re
import shutil
from pathlib import Path

from opnauthd.core import runner
from opnauthd.dispatcher import action
from opnauthd.core.smb import (
    _apply_acl_sync,
    _close_smb_shares_for_path,
    _ensure_smb_global_fastshare_options,
)



def _validate_acl_target_path(raw_path: str) -> Path:
    clean = raw_path.strip()
    if not clean or any(ch in clean for ch in ("\r", "\n", "\0", ";", "|", "&", "`")):
        raise ValueError("Caminho inválido para ACL.")
    if ".." in Path(clean).parts:
        raise ValueError("Path traversal ('..') não é permitido.")
    raw_obj = Path(clean)
    if raw_obj.is_symlink():
        raise PermissionError("Edição de ACLs em links simbólicos não é permitida.")
    resolved = raw_obj.resolve(strict=False)
    allowed_acl_roots = (Path("/srv/shares"), Path("/var/lib/samba/sysvol"))
    if not any(resolved != root and resolved.is_relative_to(root) for root in allowed_acl_roots):
        raise PermissionError(
            "Edição de ACLs permitida apenas em subpastas/arquivos dentro de /srv/shares/ ou /var/lib/samba/sysvol/."
        )
    return resolved


def _get_path_acls(raw_path: str) -> dict[str, object]:
    try:
        clean = raw_path.strip()
        if not clean or any(ch in clean for ch in ("\r", "\n", "\0")):
            raise ValueError("Caminho inválido.")
        target = Path(clean).resolve(strict=False)
        if not target.exists():
            raise ValueError(f"Caminho não encontrado: {target}")

        editable = not Path(clean).is_symlink() and any(
            target != root and target.is_relative_to(root)
            for root in (Path("/srv/shares"), Path("/var/lib/samba/sysvol"))
        )

        acls: list[dict[str, object]] = []
        getfacl_bin = shutil.which("getfacl") or "/usr/bin/getfacl"
        if Path(getfacl_bin).is_file():
            res = runner.run(
                [getfacl_bin, "-p", "--absolute-names", str(target)],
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
                            entity = entity.replace("\\134", "\\").replace("\\\\", "\\")
                            eff_match = re.search(r"#effective:([rwx-]{3})", stripped)
                            effective_perms = eff_match.group(1) if eff_match else perms[:3]
                            if entity:
                                acls.append(
                                    {
                                        "principal": entity,
                                        "isGroup": kind == "group",
                                        "perms": effective_perms,
                                    }
                                )
        inheritance_disabled = False
        try:
            inheritance_disabled = os.getxattr(str(target), "user.opnserver.noinherit") == b"1"
        except OSError:
            inheritance_disabled = False
        return {
            "ok": True,
            "path": str(target),
            "editable": editable,
            "inheritanceDisabled": inheritance_disabled,
            "acls": acls,
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _set_path_acls(req: dict) -> dict[str, object]:
    try:
        target = _validate_acl_target_path(str(req.get("path", "")))
        if not target.exists():
            raise ValueError(f"Caminho não encontrado: {target}")

        entries = req.get("acls")
        recursive = bool(req.get("recursive", False))
        inheritance_disabled = bool(req.get("inheritanceDisabled", False))
        applied_count = _apply_acl_sync(target, entries if isinstance(entries, list) else None, recursive)
        _ensure_smb_global_fastshare_options()
        _close_smb_shares_for_path(target)

        try:
            if inheritance_disabled:
                os.setxattr(str(target), "user.opnserver.noinherit", b"1")
            else:
                os.removexattr(str(target), "user.opnserver.noinherit")
        except OSError:
            pass

        return {
            "ok": True,
            "path": str(target),
            "appliedCount": applied_count,
            "inheritanceDisabled": inheritance_disabled,
        }
    except PermissionError as exc:
        return {"ok": False, "status_code": 403, "error": str(exc)}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}



# ---------------------------------------------------------------------------
# Registro de ações — File Server (ACLs POSIX e Herança)
# ---------------------------------------------------------------------------


@action("get_path_acls", domain="smb", mutating=False)
def handle_get_path_acls(req: dict) -> dict:
    return _get_path_acls(str(req.get("path", "")))


@action("set_path_acls", domain="smb", mutating=True, max_bytes=32768)
def handle_set_path_acls(req: dict) -> dict:
    return _set_path_acls(req)
