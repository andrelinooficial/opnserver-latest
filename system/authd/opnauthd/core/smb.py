"""Helpers compartilhados de File Server (validação de shares/paths, smb.conf transacional, FastShare, ACL POSIX)."""

from __future__ import annotations

import grp
import os
import pwd
import re
import shutil
import socket
from pathlib import Path

from opnauthd.core import runner
from opnauthd.core.accounts import (
    ALLOWED_LOCAL_GROUP,
)



# ==============================================================================
# File Server (Samba SMB/CIFS + ACLs) — Helpers e Actions Seguras (V1)
# ==============================================================================

_SMB_SHARES_ROOT = Path("/srv/shares")


_SMB_ALLOWED_ROOTS = (Path("/srv/shares"), Path("/mnt"))


_SMB_PROTECTED_SHARES = {"global", "sysvol", "netlogon", "ipc$", "print$", "homes", "printers"}


_SMB_SHARE_NAME_RE = re.compile(r"^(?:[^\W_])[\w. -]{0,62}\$?$")


_SMB_PRINCIPAL_RE = re.compile(r"^[\w.@\\ -]{1,128}$")


_SMB_BLOCKED_PREFIXES = (
    "/etc",
    "/boot",
    "/proc",
    "/sys",
    "/dev",
    "/run",
    "/root",
    "/usr",
    "/bin",
    "/sbin",
    "/lib",
    "/lib64",
    "/var",
    "/opt",
    "/tmp",
    "/home",
)


def _validate_smb_share_name(raw_name: str) -> str:
    name = raw_name.strip()
    if not name or any(ch in name for ch in ("\r", "\n", "\0", "[", "]", "/", "\\", ";", "|", "&", "`")):
        raise ValueError("Nome de compartilhamento inválido.")
    if not _SMB_SHARE_NAME_RE.match(name):
        raise ValueError(
            "Nome de compartilhamento deve iniciar com letra ou número, ter até 64 caracteres "
            "e usar apenas letras, números, espaços, '.', '_' ou '-' (opcional '$' no final)."
        )
    return name


def _is_protected_smb_share(name: str) -> bool:
    return name.strip().lower() in _SMB_PROTECTED_SHARES


def _validate_smb_share_path(raw_path: str) -> Path:
    clean = raw_path.strip()
    if not clean or any(ch in clean for ch in ("\r", "\n", "\0", ";", "|", "&", "`")):
        raise ValueError("Caminho de diretório inválido.")
    if ".." in Path(clean).parts:
        raise ValueError("Path traversal ('..') não é permitido.")

    resolved = Path(clean).resolve(strict=False)
    resolved_str = str(resolved)
    if resolved_str == "/" or any(
        resolved_str == p or resolved_str.startswith(f"{p}/") for p in _SMB_BLOCKED_PREFIXES
    ):
        raise PermissionError(f"Diretório protegido do sistema operacional não pode ser compartilhado: {resolved_str}")

    if resolved == _SMB_SHARES_ROOT or resolved == Path("/mnt"):
        raise ValueError("Selecione ou crie uma subpasta dentro de /srv/shares (ou /mnt), não a raiz inteira.")

    if not any(resolved.is_relative_to(root) for root in _SMB_ALLOWED_ROOTS):
        raise PermissionError(
            f"Caminho fora das raízes autorizadas (/srv/shares/* ou /mnt/*): {resolved_str}"
        )

    # Garante que nenhum symlink intermediário aponta para fora das raízes autorizadas
    cur = Path(clean)
    if cur.exists() and cur.is_symlink():
        target = cur.resolve(strict=False)
        if not any(target.is_relative_to(root) for root in _SMB_ALLOWED_ROOTS):
            raise PermissionError("Symlink aponta para fora dos diretórios autorizados.")

    return resolved


def _check_smb_service_status() -> tuple[str, bool]:
    service_active = False
    for unit in ("samba-ad-dc", "smbd"):
        try:
            res = runner.run(
                ["systemctl", "is-active", unit],
                capture_output=True,
                text=True,
                timeout=5,
                check=False,
            )
            if (res.stdout or "").strip() == "active":
                service_active = True
                break
        except Exception:
            continue

    if not service_active:
        return "Parado", False

    try:
        with socket.create_connection(("127.0.0.1", 445), timeout=2.0):
            return "Ativo", True
    except OSError:
        return "Falha", False


def _parse_smb_conf_sections(text: str) -> list[tuple[str, list[str]]]:
    """Lê seções de /etc/samba/smb.conf preservando ordem e comentários."""
    sections: list[tuple[str, list[str]]] = []
    current_name = ""
    current_lines: list[str] = []
    for line in text.splitlines():
        stripped = line.strip()
        if stripped.startswith("[") and stripped.endswith("]"):
            if current_name or current_lines:
                sections.append((current_name, current_lines))
            current_name = stripped[1:-1].strip()
            current_lines = []
        else:
            current_lines.append(line)
    if current_name or current_lines:
        sections.append((current_name, current_lines))
    return sections


def _parse_section_kv(lines: list[str]) -> dict[str, str]:
    kv: dict[str, str] = {}
    for line in lines:
        stripped = line.strip()
        if not stripped or stripped.startswith(("#", ";")) or "=" not in stripped:
            continue
        k, v = stripped.split("=", 1)
        kv[k.strip().lower()] = v.strip()
    return kv


def _transactional_smb_conf_update(mutator_fn) -> None:
    """Atualiza /etc/samba/smb.conf de forma atômica com testparm -s, reload e rollback automático."""
    smb_conf = Path("/etc/samba/smb.conf")
    if not smb_conf.exists():
        raise RuntimeError("Arquivo /etc/samba/smb.conf não encontrado.")

    original_text = smb_conf.read_text(encoding="utf-8", errors="replace")
    updated_text = mutator_fn(original_text)
    tmp_path = smb_conf.with_name(".smb.conf.opnserver.tmp")

    try:
        tmp_path.write_text(updated_text, encoding="utf-8")
        os.chmod(tmp_path, 0o644)
        os.replace(tmp_path, smb_conf)

        testparm_bin = shutil.which("testparm") or "/usr/bin/testparm"
        if Path(testparm_bin).is_file():
            tp = runner.run(
                [testparm_bin, "-s"],
                capture_output=True,
                text=True,
                timeout=10,
                check=False,
            )
            if tp.returncode != 0:
                raise RuntimeError((tp.stderr or tp.stdout or "testparm -s falhou").strip())

        smbcontrol_bin = shutil.which("smbcontrol") or "/usr/bin/smbcontrol"
        reloaded = False
        if Path(smbcontrol_bin).is_file():
            for target in ("all", "smbd"):
                rc = runner.run(
                    [smbcontrol_bin, target, "reload-config"],
                    capture_output=True,
                    text=True,
                    timeout=10,
                    check=False,
                )
                if rc.returncode == 0:
                    reloaded = True
        if not reloaded:
            runner.run(
                ["systemctl", "reload-or-restart", "samba-ad-dc"],
                capture_output=True,
                text=True,
                timeout=20,
                check=False,
            )

        _, smb_ok = _check_smb_service_status()
        if not smb_ok:
            raise RuntimeError("Serviço SMB (porta 445) não respondeu após o recarregamento.")
    except Exception as exc:
        try:
            tmp_path.write_text(original_text, encoding="utf-8")
            os.chmod(tmp_path, 0o644)
            os.replace(tmp_path, smb_conf)
            runner.run(["systemctl", "reload-or-restart", "samba-ad-dc"], capture_output=True, timeout=15, check=False)
        except Exception:
            pass
        raise RuntimeError(f"Alteração no smb.conf revertida (rollback): {exc}") from exc


def _format_smb_principal(principal: str, is_group: bool = False) -> str:
    clean = principal.strip().strip('"')
    if not clean or any(ch in clean for ch in ("\r", "\n", "\0", ";", "|", "&", "`")):
        raise ValueError(f"Principal AD inválido: {principal}")
    if not _SMB_PRINCIPAL_RE.match(clean):
        raise ValueError(f"Formato de principal AD inválido: {principal}")
    prefix = "@" if is_group and not clean.startswith("@") else ""
    token = f"{prefix}{clean}"
    return f'"{token}"' if " " in token else token


def _resolve_acl_entity(principal: str, is_group: bool) -> str:
    """Resolve nome local ou AD (via NSS/wbinfo) para UID/GID numérico aceito pelo setfacl."""
    clean = principal.strip().replace("\\134", "\\").replace("\\\\", "\\")
    if clean.lower() in {"todos", "everyone"}:
        clean = "Domain Users"
        is_group = True

    candidates = [clean]
    if "\\" in clean:
        bare = clean.split("\\", 1)[1].strip()
        if bare and bare not in candidates:
            candidates.append(bare)

    for cand in candidates:
        if is_group:
            try:
                return str(grp.getgrnam(cand).gr_gid)
            except KeyError:
                pass
        else:
            try:
                return str(pwd.getpwnam(cand).pw_uid)
            except KeyError:
                pass

    wbinfo_bin = shutil.which("wbinfo") or "/usr/bin/wbinfo"
    if Path(wbinfo_bin).is_file():
        for cand in candidates:
            try:
                sid_res = runner.run(
                    [wbinfo_bin, "--name-to-sid", cand],
                    capture_output=True,
                    text=True,
                    timeout=5,
                    check=False,
                )
                sid_line = (sid_res.stdout or "").strip()
                if sid_res.returncode == 0 and sid_line:
                    sid = sid_line.split()[0].strip()
                    flag = "--sid-to-gid" if is_group else "--sid-to-uid"
                    id_res = runner.run(
                        [wbinfo_bin, flag, sid],
                        capture_output=True,
                        text=True,
                        timeout=5,
                        check=False,
                    )
                    id_val = (id_res.stdout or "").strip()
                    if id_res.returncode == 0 and id_val.isdigit():
                        return id_val
            except Exception:
                pass
    return clean


def _build_share_stanza_lines(
    path_str: str,
    comment: str,
    browseable: bool,
    read_only: bool,
    abe: bool,
    max_connections: int | None = None,
    valid_users: list[str] | None = None,
    read_list: list[str] | None = None,
    write_list: list[str] | None = None,
    admin_users: list[str] | None = None,
    invalid_users: list[str] | None = None,
) -> list[str]:
    # Em Samba 4 AD DC, acl_xattr + dfs_samba4 já operam por padrão;
    # map acl inherit e store dos attributes garantem compatibilidade total com ACLs Windows.
    lines = [
        f"\tpath = {path_str}",
        f"\tcomment = {comment.strip()}" if comment.strip() else "\tcomment = Compartilhamento OPNServer",
        f"\tbrowseable = {'yes' if browseable else 'no'}",
        f"\tread only = {'yes' if read_only else 'no'}",
        f"\taccess based share enum = {'yes' if abe else 'no'}",
        "\tmap acl inherit = yes",
        "\tstore dos attributes = yes",
        "\tcreate mask = 0660",
        "\tdirectory mask = 0770",
    ]
    if max_connections is not None and 0 < max_connections < 99999:
        lines.append(f"\tmax connections = {max_connections}")
    if valid_users:
        lines.append(f"\tvalid users = {' '.join(valid_users)}")
    if read_list:
        lines.append(f"\tread list = {' '.join(read_list)}")
    if write_list:
        lines.append(f"\twrite list = {' '.join(write_list)}")
    if admin_users:
        lines.append(f"\tadmin users = {' '.join(admin_users)}")
    if invalid_users:
        lines.append(f"\tinvalid users = {' '.join(invalid_users)}")
    return lines


_FASTSHARE_GLOBAL_DIRECTIVES: tuple[tuple[str, str], ...] = (
    ("change notify", "yes"),
    ("kernel change notify", "yes"),
    ("smb2 leases", "no"),
    ("csc policy", "disable"),
    ("aio read size", "1"),
    ("aio write size", "1"),
    ("use sendfile", "yes"),
    ("min receivefile size", "16384"),
)


_FASTSHARE_INITIALIZED = False


def _ensure_smb_global_fastshare_options() -> None:
    """Garante diretivas FastShare no [global] do smb.conf e limite de inotify no kernel."""
    global _FASTSHARE_INITIALIZED
    if _FASTSHARE_INITIALIZED:
        return

    try:
        watches_file = Path("/proc/sys/fs/inotify/max_user_watches")
        if watches_file.exists():
            cur_watches = int(watches_file.read_text(encoding="utf-8").strip())
            if cur_watches < 524288:
                watches_file.write_text("524288\n", encoding="utf-8")
                sysctl_conf = Path("/etc/sysctl.d/99-opnserver-inotify.conf")
                if not sysctl_conf.exists():
                    sysctl_conf.write_text("fs.inotify.max_user_watches=524288\n", encoding="utf-8")
    except Exception:
        pass

    smb_conf = Path("/etc/samba/smb.conf")
    if not smb_conf.exists():
        return

    sections = _parse_smb_conf_sections(smb_conf.read_text(encoding="utf-8", errors="replace"))
    global_kv: dict[str, str] = {}
    for sec_name, sec_lines in sections:
        if sec_name.lower() == "global":
            global_kv = _parse_section_kv(sec_lines)
            break

    missing = [
        (k, v)
        for k, v in _FASTSHARE_GLOBAL_DIRECTIVES
        if global_kv.get(k, "").strip().lower() != v.lower()
    ]
    if missing or "directory name cache size" in global_kv:
        def _mutate(original_text: str) -> str:
            parsed = _parse_smb_conf_sections(original_text)
            out_chunks: list[str] = []
            for sec_name, sec_lines in parsed:
                if not sec_name:
                    out_chunks.extend(sec_lines)
                    continue
                if sec_name.lower() == "global":
                    existing_keys = {k.lower() for k in _parse_section_kv(sec_lines)}
                    updated_lines: list[str] = []
                    desired_map = dict(_FASTSHARE_GLOBAL_DIRECTIVES)
                    for ln in sec_lines:
                        stripped = ln.strip()
                        if "=" in stripped and not stripped.startswith(("#", ";")):
                            k = stripped.split("=", 1)[0].strip().lower()
                            if k == "directory name cache size":
                                continue
                            if k in desired_map:
                                updated_lines.append(f"\t{k} = {desired_map[k]}")
                                continue
                        updated_lines.append(ln)
                    for k, v in _FASTSHARE_GLOBAL_DIRECTIVES:
                        if k.lower() not in existing_keys:
                            updated_lines.append(f"\t{k} = {v}")
                    out_chunks.append(f"[{sec_name}]")
                    out_chunks.extend(updated_lines)
                else:
                    out_chunks.append(f"[{sec_name}]")
                    out_chunks.extend(sec_lines)
            return "\n".join(out_chunks).rstrip() + "\n"

        _transactional_smb_conf_update(_mutate)

    _FASTSHARE_INITIALIZED = True


def _close_smb_shares_for_path(target: Path) -> None:
    """Fecha conexões SMB ativas dos compartilhamentos que cobrem o diretório alterado para efeito imediato."""
    smb_conf = Path("/etc/samba/smb.conf")
    smbcontrol_bin = shutil.which("smbcontrol") or "/usr/bin/smbcontrol"
    if not smb_conf.exists() or not Path(smbcontrol_bin).is_file():
        return

    resolved_target = target.resolve(strict=False)
    sections = _parse_smb_conf_sections(smb_conf.read_text(encoding="utf-8", errors="replace"))
    matched_shares: list[str] = []
    for sec_name, sec_lines in sections:
        if not sec_name or sec_name.lower() == "global":
            continue
        kv = _parse_section_kv(sec_lines)
        raw_p = kv.get("path", "").strip()
        if not raw_p:
            continue
        share_path = Path(raw_p).resolve(strict=False)
        if (
            resolved_target == share_path
            or resolved_target.is_relative_to(share_path)
            or share_path.is_relative_to(resolved_target)
        ):
            matched_shares.append(sec_name)

    for share_name in matched_shares:
        for proc in ("smbd", "all"):
            runner.run(
                [smbcontrol_bin, proc, "close-share", share_name],
                capture_output=True,
                text=True,
                timeout=8,
                check=False,
            )


def _ensure_srv_shares_permissions(target_dir: Path | None = None) -> None:
    """Garante /srv/shares e subpastas com permissão total para o grupo local opnadmin (e apiopnserver)."""
    _SMB_SHARES_ROOT.mkdir(parents=True, exist_ok=True)
    try:
        opnadmin_gid = grp.getgrnam(ALLOWED_LOCAL_GROUP).gr_gid
        os.chown(_SMB_SHARES_ROOT, 0, opnadmin_gid)
    except KeyError:
        opnadmin_gid = None
    os.chmod(_SMB_SHARES_ROOT, 0o2771)

    if target_dir is not None:
        target_dir.mkdir(parents=True, exist_ok=True)
        if opnadmin_gid is not None:
            os.chown(target_dir, 0, opnadmin_gid)
        os.chmod(target_dir, 0o2770)

    setfacl_bin = shutil.which("setfacl") or "/usr/bin/setfacl"
    if not Path(setfacl_bin).is_file():
        return

    acl_entries = [f"g:{ALLOWED_LOCAL_GROUP}:rwx", f"d:g:{ALLOWED_LOCAL_GROUP}:rwx"]
    try:
        pwd.getpwnam("apiopnserver")
        acl_entries.extend(["u:apiopnserver:rwx", "d:u:apiopnserver:rwx"])
    except KeyError:
        pass

    for path_obj in ([_SMB_SHARES_ROOT, target_dir] if target_dir is not None else [_SMB_SHARES_ROOT]):
        runner.run(
            [setfacl_bin, "-m", ",".join(acl_entries), str(path_obj)],
            capture_output=True,
            text=True,
            timeout=10,
            check=False,
        )


def _ensure_sysvol_admin_permissions() -> None:
    """Garante acesso de leitura/administração para opnadmin e apiopnserver em /var/lib/samba/sysvol."""
    samba_lib = Path("/var/lib/samba")
    sysvol_dir = samba_lib / "sysvol"
    if not sysvol_dir.exists() or not sysvol_dir.is_dir():
        return

    setfacl_bin = shutil.which("setfacl") or "/usr/bin/setfacl"
    if not Path(setfacl_bin).is_file():
        return

    # Permite listar (rx) /var/lib/samba para navegar até sysvol/ sem expor private/ (0700 root:root)
    traverse_acls = [f"g:{ALLOWED_LOCAL_GROUP}:rx"]
    sysvol_acls = [f"g:{ALLOWED_LOCAL_GROUP}:rwx", f"d:g:{ALLOWED_LOCAL_GROUP}:rwx"]
    try:
        pwd.getpwnam("apiopnserver")
        traverse_acls.append("u:apiopnserver:rx")
        sysvol_acls.extend(["u:apiopnserver:rwx", "d:u:apiopnserver:rwx"])
    except KeyError:
        pass

    runner.run(
        [setfacl_bin, "-m", ",".join(traverse_acls), str(samba_lib)],
        capture_output=True,
        text=True,
        timeout=10,
        check=False,
    )
    runner.run(
        [setfacl_bin, "-R", "-m", ",".join(sysvol_acls), str(sysvol_dir)],
        capture_output=True,
        text=True,
        timeout=20,
        check=False,
    )


def _clear_stale_ntacl(target: Path, recursive: bool) -> None:
    """Remove xattr security.NTACL obsoleto para que o vfs_acl_xattr do Samba avalie as ACLs POSIX atuais."""
    def _drop(p: Path) -> None:
        try:
            os.removexattr(str(p), "security.NTACL")
        except OSError:
            pass

    _drop(target)
    if recursive and target.is_dir():
        for root, dirs, files in os.walk(target):
            root_p = Path(root)
            for d in dirs:
                _drop(root_p / d)
            for f in files:
                _drop(root_p / f)


def _apply_acl_sync(target: Path, entries: list | None, recursive: bool) -> int:
    """Sincroniza ACLs POSIX nomeadas (adiciona/atualiza e remove excluídas), preservando opnadmin e apiopnserver."""
    setfacl_bin = shutil.which("setfacl") or "/usr/bin/setfacl"
    if not Path(setfacl_bin).is_file():
        raise RuntimeError("Utilitário 'setfacl' (pacote acl) não encontrado no servidor.")

    if target.is_relative_to(_SMB_SHARES_ROOT) and _SMB_SHARES_ROOT.exists():
        try:
            os.chmod(_SMB_SHARES_ROOT, 0o2771)
        except OSError:
            pass

    acl_specs: list[str] = []
    desired_keys: set[tuple[str, str]] = {("g", _resolve_acl_entity(ALLOWED_LOCAL_GROUP, True))}
    try:
        desired_keys.add(("u", str(pwd.getpwnam("apiopnserver").pw_uid)))
    except KeyError:
        pass

    traverse_entities: list[tuple[str, str]] = []

    if isinstance(entries, list):
        for entry in entries:
            if not isinstance(entry, dict):
                continue
            principal = str(entry.get("principal", "")).strip()
            is_group = bool(entry.get("isGroup", False))
            perms = str(entry.get("perms", "r-x")).strip().lower()
            if not principal or not _SMB_PRINCIPAL_RE.match(principal):
                continue
            bare_lower = (principal.split("\\", 1)[1] if "\\" in principal else principal).strip().lower()
            if bare_lower in {ALLOWED_LOCAL_GROUP, "apiopnserver", "root"}:
                # Contas administrativas padrão do OPNServer são sempre preservadas com rwx abaixo
                continue
            if principal.lower() in {"todos", "everyone"}:
                principal = "Domain Users"
                is_group = True
            if perms not in {"rwx", "r-x", "r--", "---", "-wx", "--x"}:
                raise ValueError(f"Permissão ACL inválida: {perms}")
            resolved_entity = _resolve_acl_entity(principal, is_group)
            prefix = "g" if is_group else "u"
            desired_keys.add((prefix, resolved_entity))
            acl_specs.append(f"{prefix}:{resolved_entity}:{perms}")
            if target.is_dir():
                acl_specs.append(f"d:{prefix}:{resolved_entity}:{perms}")
            if perms != "---":
                traverse_entities.append((prefix, resolved_entity))

    # Sempre preserva acesso administrativo local de opnadmin e apiopnserver, máscara rwx e bloqueia 'other' (o::---)
    acl_specs.append(f"g:{ALLOWED_LOCAL_GROUP}:rwx")
    acl_specs.append("o::---")
    acl_specs.append("m::rwx")
    if target.is_dir():
        acl_specs.append(f"d:g:{ALLOWED_LOCAL_GROUP}:rwx")
        acl_specs.append("d:o::---")
        acl_specs.append("d:m::rwx")
    try:
        pwd.getpwnam("apiopnserver")
        acl_specs.append("u:apiopnserver:rwx")
        if target.is_dir():
            acl_specs.append("d:u:apiopnserver:rwx")
    except KeyError:
        pass

    getfacl_bin = shutil.which("getfacl") or "/usr/bin/getfacl"
    if Path(getfacl_bin).is_file():
        cur_res = runner.run(
            [getfacl_bin, "-n", "-p", "--absolute-names", str(target)],
            capture_output=True,
            text=True,
            timeout=10,
            check=False,
        )
        if cur_res.returncode == 0:
            remove_specs: list[str] = []
            for line in (cur_res.stdout or "").splitlines():
                stripped = line.strip()
                if not stripped or stripped.startswith("#"):
                    continue
                is_default = stripped.startswith("default:")
                body = stripped[len("default:"):] if is_default else stripped
                if body.startswith(("user:", "group:")) and not body.startswith(("user::", "group::")):
                    parts = body.split(":")
                    if len(parts) >= 3 and parts[1]:
                        kind_prefix = "g" if parts[0] == "group" else "u"
                        entity = parts[1].replace("\\134", "\\").replace("\\\\", "\\")
                        if (kind_prefix, entity) not in desired_keys:
                            spec = f"d:{kind_prefix}:{entity}" if is_default else f"{kind_prefix}:{entity}"
                            if spec not in remove_specs:
                                remove_specs.append(spec)
            if remove_specs:
                rm_cmd = [setfacl_bin]
                if recursive and target.is_dir():
                    rm_cmd.append("-R")
                rm_cmd.extend(["-x", ",".join(remove_specs), str(target)])
                runner.run(rm_cmd, capture_output=True, text=True, timeout=30, check=False)

    cmd = [setfacl_bin]
    if recursive and target.is_dir():
        cmd.append("-R")
    cmd.extend(["-m", ",".join(acl_specs), str(target)])
    res = runner.run(cmd, capture_output=True, text=True, timeout=30, check=False)
    if res.returncode != 0:
        raise RuntimeError((res.stderr or res.stdout or "setfacl falhou.").strip())

    # Garante permissão de travessia (--x) em diretórios pais dentro de /srv/shares para que usuários/grupos
    # consigam acessar subpastas autorizadas mesmo sem permissão de listagem na pasta pai.
    if traverse_entities and target.is_relative_to(_SMB_SHARES_ROOT) and Path(getfacl_bin).is_file():
        parent = target.parent
        while parent != _SMB_SHARES_ROOT and parent.is_relative_to(_SMB_SHARES_ROOT):
            if parent.exists() and parent.is_dir():
                p_res = runner.run(
                    [getfacl_bin, "-n", "-p", "--absolute-names", str(parent)],
                    capture_output=True,
                    text=True,
                    timeout=10,
                    check=False,
                )
                existing_parent_keys: set[tuple[str, str]] = set()
                if p_res.returncode == 0:
                    for line in (p_res.stdout or "").splitlines():
                        stripped = line.strip()
                        if stripped.startswith(("user:", "group:")) and not stripped.startswith(("user::", "group::")):
                            parts = stripped.split(":")
                            if len(parts) >= 3 and parts[1]:
                                existing_parent_keys.add(("g" if parts[0] == "group" else "u", parts[1]))
                missing_traverse = [
                    f"{pfx}:{ent}:--x"
                    for pfx, ent in traverse_entities
                    if (pfx, ent) not in existing_parent_keys
                ]
                if missing_traverse:
                    missing_traverse.append("m::rwx")
                    runner.run(
                        [setfacl_bin, "-m", ",".join(missing_traverse), str(parent)],
                        capture_output=True,
                        text=True,
                        timeout=10,
                        check=False,
                    )
            parent = parent.parent

    _clear_stale_ntacl(target, recursive=recursive)
    return len(acl_specs)
