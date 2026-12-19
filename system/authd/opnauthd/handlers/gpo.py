"""Handler privilegiado de Gerenciamento de Política de Grupo (GPMC / Samba 4 AD DC).

Opera exclusivamente via `runner.run` (`samba-tool`, `ldbsearch`, `ldbmodify`, `setfacl`)
e `opnauthd.core.gpo_pol` (leitura/escrita atômica de `Registry.pol`, `GPT.INI` e `Drives.xml`).
"""

from __future__ import annotations

import re
import shutil
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from opnauthd.core import runner
from opnauthd.core.gpo_pol import (
    CSE_MACHINE_REGISTRY,
    CSE_USER_DRIVES_GPP,
    CSE_USER_REGISTRY,
    DriveMapItem,
    RegistryPolEntry,
    bump_gpo_version,
    decode_gpo_version,
    make_dword_entry,
    make_multi_sz_entry,
    make_qword_entry,
    make_sz_entry,
    merge_cse_guids,
    parse_drives_xml,
    read_gpt_ini_version,
    read_registry_pol,
    write_drives_xml_atomic,
    write_gpt_ini_atomic,
    write_registry_pol_atomic,
)
from opnauthd.core.samba import (
    _get_ad_domain_info,
    _ldif_attr,
    _resolve_samba_tool,
    _run_ldbmodify,
    _run_ldbsearch,
)
from opnauthd.dispatcher import action

# GPOs padrão críticas do Active Directory (proteção obrigatória contra exclusão)
DEFAULT_DOMAIN_POLICY_GUID = "{31B2F340-016D-11D2-945F-00C04FB984F9}"
DEFAULT_DC_POLICY_GUID = "{6AC1786C-016F-11D2-945F-00C04FB984F9}"
PROTECTED_GPO_GUIDS = frozenset({DEFAULT_DOMAIN_POLICY_GUID, DEFAULT_DC_POLICY_GUID})

_APPLY_GPO_RIGHT_GUID = "edacfd8f-ffb3-11d1-b41d-00a0c968f939"
_WELL_KNOWN_TRUSTEES: dict[str, str] = {
    "AU": "Authenticated Users",
    "DA": "Domain Admins",
    "EA": "Enterprise Admins",
    "DC": "Domain Computers",
    "DU": "Domain Users",
    "SY": "SYSTEM",
    "ED": "Enterprise Domain Controllers",
}
_SID_RE = re.compile(r"^(?:AU|DA|EA|DC|DU|S-1-5-[0-9-]+)$", re.IGNORECASE)

_GUID_RE = re.compile(r"^\{[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}\}$")
_GPLINK_ENTRY_RE = re.compile(r"\[LDAP://([^;\]]+);(\d+)\]", re.IGNORECASE)
_CN_GUID_RE = re.compile(r"CN=(\{[0-9A-Fa-f-]{36}\})", re.IGNORECASE)
_UNC_PATH_RE = re.compile(r"^\\\\[A-Za-z0-9._-]+\\[^\\/:*?\"<>|]+(?:\\[^\\/:*?\"<>|]+)*$")
_DRIVE_LETTER_RE = re.compile(r"^[E-Z]$")
_RESTRICT_RUN_APP_RE = re.compile(r"^[A-Za-z0-9._\- ]{1,128}$")
_SRP_PATH_PREFIX_RE = re.compile(r"^(?:[A-Za-z]:\\|%[A-Za-z0-9_()\- ]+%(\\|$)|\\\\[A-Za-z0-9._-]+\\)")

_RESTRICT_RUN_PARENT_KEY = r"Software\Microsoft\Windows\CurrentVersion\Policies\Explorer"
_RESTRICT_RUN_LIST_KEY = r"Software\Microsoft\Windows\CurrentVersion\Policies\Explorer\RestrictRun"
_SRP_BASE_KEY = r"Software\Policies\Microsoft\Windows\Safer\CodeIdentifiers"
_SRP_UNRESTRICTED_PATHS_PREFIX = r"Software\Policies\Microsoft\Windows\Safer\CodeIdentifiers\262144\Paths"
_SRP_SYSTEM_ROOT_GUID = "{191CD7FA-F240-4A17-8986-94D480A6C8CA}"
_SRP_DEFAULT_EXECUTABLE_TYPES = [
    "ADE", "ADP", "BAS", "BAT", "CHM", "CMD", "COM", "CPL", "CRT", "EXE",
    "HLP", "HTA", "INF", "INS", "ISP", "LNK", "MDB", "MDE", "MSC", "MSI",
    "MSP", "MST", "OCX", "PCD", "PIF", "REG", "SCR", "SHS", "URL", "VB", "WSC",
]

_GPO_STATUS_LABELS: dict[int, str] = {
    0: "enabled",
    1: "user_disabled",
    2: "computer_disabled",
    3: "disabled",
}
_GPO_STATUS_FROM_NAME: dict[str, int] = {v: k for k, v in _GPO_STATUS_LABELS.items()}

# Chaves gerenciadas pelo editor simplificado PME do OPNServer (preserva outras chaves RSAT)
_MANAGED_USER_KEYS: frozenset[tuple[str, str]] = frozenset(
    {
        (r"Software\Policies\Microsoft\Windows\System", "DisableCMD"),
        (r"Software\Microsoft\Windows\CurrentVersion\Policies\System", "DisableRegistryTools"),
        (r"Software\Microsoft\Windows\CurrentVersion\Policies\Explorer", "NoControlPanel"),
        (r"Software\Microsoft\Windows\CurrentVersion\Policies\Explorer", "RestrictRun"),
        (r"Software\Microsoft\Windows\CurrentVersion\Policies\System", "DisableTaskMgr"),
        (r"Software\Policies\Microsoft\Windows\RemovableStorageDevices", "Deny_All"),
        (r"Software\Policies\Microsoft\Windows\Control Panel\Desktop", "ScreenSaveActive"),
        (r"Software\Policies\Microsoft\Windows\Control Panel\Desktop", "ScreenSaverIsSecure"),
        (r"Software\Policies\Microsoft\Windows\Control Panel\Desktop", "ScreenSaveTimeOut"),
        (r"Software\Microsoft\Windows\CurrentVersion\Policies\System", "Wallpaper"),
        (r"Software\Microsoft\Windows\CurrentVersion\Policies\System", "WallpaperStyle"),
        (r"Software\Microsoft\Windows\CurrentVersion\Policies\ActiveDesktop", "NoChangingWallPaper"),
        (r"Software\Microsoft\Windows\CurrentVersion\Internet Settings", "ProxyEnable"),
        (r"Software\Microsoft\Windows\CurrentVersion\Internet Settings", "ProxyServer"),
        (r"Software\Microsoft\Windows\CurrentVersion\Internet Settings", "ProxyOverride"),
    }
)

_MANAGED_MACHINE_KEYS: frozenset[tuple[str, str]] = frozenset(
    {
        (r"Software\Microsoft\Windows\CurrentVersion\Policies\System", "legalnoticecaption"),
        (r"Software\Microsoft\Windows\CurrentVersion\Policies\System", "legalnoticetext"),
        (r"Software\Microsoft\Windows NT\CurrentVersion\Winlogon", "CachedLogonsCount"),
        (r"Software\Policies\Microsoft\Windows\RemovableStorageDevices", "Deny_All"),
        (r"Software\Policies\Microsoft\Windows\WindowsUpdate\AU", "NoAutoRebootWithLoggedOnUsers"),
    }
)


def _normalize_guid(raw: str) -> str:
    val = str(raw or "").strip().upper()
    if not val.startswith("{") and len(val) == 36:
        val = "{" + val + "}"
    if not _GUID_RE.match(val):
        raise ValueError("GUID de GPO inválido.")
    return val


def _validate_gpo_name(raw: str) -> str:
    name = str(raw or "").strip()
    if not name or len(name) > 120:
        raise ValueError("Nome da GPO deve ter entre 1 e 120 caracteres.")
    if any(ch in name for ch in ("\r", "\n", "\0", "/", "\\")):
        raise ValueError("Nome da GPO contém caracteres inválidos.")
    return name


def _validate_container_dn(raw_dn: str, base_dn: str) -> str:
    dn = str(raw_dn or "").strip()
    if not dn:
        return base_dn
    if any(ch in dn for ch in ("\r", "\n", "\0")):
        raise ValueError("DN de destino inválido.")
    if dn.lower() != base_dn.lower() and not dn.lower().endswith("," + base_dn.lower()):
        raise ValueError("O contêiner informado não pertence ao domínio atual.")
    return dn


def _run_samba_tool_gpo(args: list[str], timeout_sec: int = 25) -> str:
    samba_bin = _resolve_samba_tool()
    if not samba_bin:
        raise RuntimeError("Binário 'samba-tool' não encontrado no servidor.")
    res = runner.run(
        [samba_bin, "gpo", *args, "-P"],
        capture_output=True,
        text=True,
        timeout=timeout_sec,
        check=False,
    )
    if res.returncode != 0:
        err = (res.stderr or res.stdout or "").strip()
        raise RuntimeError(err or f"samba-tool gpo falhou com código {res.returncode}.")
    return res.stdout or ""


def _parse_gplink(raw: str) -> list[dict[str, Any]]:
    """Converte string gPLink em lista ordenada (índice 0 = menor precedência no AD; retornamos em ordem de aplicação UI)."""
    if not raw:
        return []
    raw_items: list[dict[str, Any]] = []
    for match in _GPLINK_ENTRY_RE.finditer(raw):
        dn = match.group(1).strip()
        opt = int(match.group(2))
        guid_m = _CN_GUID_RE.search(dn)
        guid = guid_m.group(1).upper() if guid_m else ""
        raw_items.append(
            {
                "gpoDn": dn,
                "guid": guid,
                "options": opt,
                "enabled": (opt & 1) == 0,
                "enforced": (opt & 2) != 0,
            }
        )
    # No AD, gPLink armazena do menos prioritário ao mais prioritário; no GPMC (Ordem 1..N) o último tem Ordem 1.
    ordered = list(reversed(raw_items))
    for idx, item in enumerate(ordered, start=1):
        item["order"] = idx
    return ordered


def _serialize_gplink(ui_ordered_links: list[dict[str, Any]]) -> str:
    """Converte lista em ordem de UI (Ordem 1 = maior precedência) para o formato gPLink do AD."""
    parts: list[str] = []
    for item in reversed(ui_ordered_links):
        dn = str(item["gpoDn"]).strip()
        opt = (0 if item.get("enabled", True) else 1) | (2 if item.get("enforced", False) else 0)
        parts.append(f"[LDAP://{dn};{opt}]")
    return "".join(parts)


def _sysvol_gpo_dir(domain_name: str, guid: str) -> Path:
    return Path("/var/lib/samba/sysvol") / domain_name.lower() / "Policies" / guid.upper()


def _load_all_gpos(base_dn: str) -> list[dict[str, Any]]:
    policies_dn = f"CN=Policies,CN=System,{base_dn}"
    entries = _run_ldbsearch(
        [
            "-b",
            policies_dn,
            "-s",
            "one",
            "(objectClass=groupPolicyContainer)",
            "cn",
            "displayName",
            "flags",
            "versionNumber",
            "gPCFileSysPath",
            "gPCMachineExtensionNames",
            "gPCUserExtensionNames",
            "whenCreated",
            "whenChanged",
        ]
    )
    gpos: list[dict[str, Any]] = []
    for e in entries:
        cn = (e.get("cn") or [""])[0].strip().upper()
        if not cn or not _GUID_RE.match(cn):
            continue
        display_name = (e.get("displayname") or [cn])[0].strip()
        flags_raw = (e.get("flags") or ["0"])[0].strip()
        flags = int(flags_raw) if flags_raw.isdigit() else 0
        ver_raw = (e.get("versionnumber") or ["0"])[0].strip()
        version_num = int(ver_raw) if ver_raw.isdigit() else 0
        user_ver, mach_ver = decode_gpo_version(version_num)
        gpos.append(
            {
                "guid": cn,
                "dn": (e.get("dn") or [f"CN={cn},{policies_dn}"])[0].strip(),
                "displayName": display_name,
                "flags": flags,
                "status": _GPO_STATUS_LABELS.get(flags, "enabled"),
                "versionNumber": version_num,
                "userVersion": user_ver,
                "machineVersion": mach_ver,
                "fileSysPath": (e.get("gpcfilesyspath") or [""])[0].strip(),
                "machineExtensions": (e.get("gpcmachineextensionnames") or [""])[0].strip(),
                "userExtensions": (e.get("gpcuserextensionnames") or [""])[0].strip(),
                "whenCreated": (e.get("whencreated") or [""])[0].strip(),
                "whenChanged": (e.get("whenchanged") or [""])[0].strip(),
                "isProtected": cn in PROTECTED_GPO_GUIDS,
            }
        )
    gpos.sort(key=lambda g: (0 if g["isProtected"] else 1, g["displayName"].lower()))
    return gpos


def _load_containers_with_links(base_dn: str, gpo_by_guid: dict[str, dict[str, Any]]) -> list[dict[str, Any]]:
    containers: list[dict[str, Any]] = []
    # Domínio raiz
    dom_entries = _run_ldbsearch(["-b", base_dn, "-s", "base", "(objectClass=domainDNS)", "name", "gPLink", "gPOptions"])
    if dom_entries:
        de = dom_entries[0]
        raw_link = (de.get("gplink") or [""])[0]
        gp_opts = int((de.get("gpoptions") or ["0"])[0]) if (de.get("gpoptions") or ["0"])[0].isdigit() else 0
        links = _parse_gplink(raw_link)
        for lk in links:
            meta = gpo_by_guid.get(lk["guid"])
            lk["displayName"] = meta["displayName"] if meta else lk["guid"]
            lk["gpoStatus"] = meta["status"] if meta else "unknown"
        containers.append(
            {
                "dn": base_dn,
                "name": (de.get("name") or [base_dn])[0],
                "kind": "domain",
                "blockInheritance": (gp_opts & 1) != 0,
                "links": links,
            }
        )

    # Unidades Organizacionais
    ou_entries = _run_ldbsearch(["-b", base_dn, "(objectClass=organizationalUnit)", "ou", "gPLink", "gPOptions"])
    for oe in ou_entries:
        dn = (oe.get("dn") or [""])[0].strip()
        if not dn:
            continue
        raw_link = (oe.get("gplink") or [""])[0]
        gp_opts_str = (oe.get("gpoptions") or ["0"])[0]
        gp_opts = int(gp_opts_str) if gp_opts_str.isdigit() else 0
        links = _parse_gplink(raw_link)
        for lk in links:
            meta = gpo_by_guid.get(lk["guid"])
            lk["displayName"] = meta["displayName"] if meta else lk["guid"]
            lk["gpoStatus"] = meta["status"] if meta else "unknown"
        containers.append(
            {
                "dn": dn,
                "name": (oe.get("ou") or [dn])[0],
                "kind": "ou",
                "blockInheritance": (gp_opts & 1) != 0,
                "links": links,
            }
        )
    return containers


def _decode_managed_policies(domain_name: str, guid: str) -> dict[str, Any]:
    """Lê Registry.pol (User + Machine) e Drives.xml e converte no modelo estruturado PME."""
    gpo_dir = _sysvol_gpo_dir(domain_name, guid)
    user_entries = read_registry_pol(gpo_dir / "User" / "Registry.pol")
    mach_entries = read_registry_pol(gpo_dir / "Machine" / "Registry.pol")
    drives = parse_drives_xml(gpo_dir / "User" / "Preferences" / "Drives" / "Drives.xml")

    user_map = {(e.key.lower(), e.value.lower()): e for e in user_entries}
    mach_map = {(e.key.lower(), e.value.lower()): e for e in mach_entries}

    def _u_dw(key: str, val: str) -> int | None:
        ent = user_map.get((key.lower(), val.lower()))
        return ent.as_dword() if ent else None

    def _u_str(key: str, val: str) -> str:
        ent = user_map.get((key.lower(), val.lower()))
        return ent.as_str() if ent else ""

    def _m_dw(key: str, val: str) -> int | None:
        ent = mach_map.get((key.lower(), val.lower()))
        return ent.as_dword() if ent else None

    def _m_str(key: str, val: str) -> str:
        ent = mach_map.get((key.lower(), val.lower()))
        return ent.as_str() if ent else ""

    timeout_raw = _u_str(r"Software\Policies\Microsoft\Windows\Control Panel\Desktop", "ScreenSaveTimeOut")
    cached_raw = _m_str(r"Software\Microsoft\Windows NT\CurrentVersion\Winlogon", "CachedLogonsCount")

    # RestrictRun (Executar apenas aplicativos especificados — User)
    restrict_run_enabled = (_u_dw(_RESTRICT_RUN_PARENT_KEY, "RestrictRun") or 0) > 0
    restrict_run_raw: list[tuple[int, str]] = []
    for e in user_entries:
        if e.key.lower() == _RESTRICT_RUN_LIST_KEY.lower() and not e.value.startswith("**"):
            app_val = e.as_str().strip()
            if app_val:
                order_idx = int(e.value) if e.value.isdigit() else 999999
                restrict_run_raw.append((order_idx, app_val))
    restrict_run_raw.sort(key=lambda item: (item[0], item[1].lower()))
    restrict_run_apps = [item[1] for item in restrict_run_raw]

    # Software Restriction Policies (SRP — User)
    srp_default_level = _u_dw(_SRP_BASE_KEY, "DefaultLevel")
    srp_enabled = srp_default_level is not None and srp_default_level == 0
    srp_policy_scope = _u_dw(_SRP_BASE_KEY, "PolicyScope")
    srp_exclude_local_admins = True if not srp_enabled else (srp_policy_scope == 1)

    srp_paths_by_guid: dict[str, dict[str, str]] = {}
    srp_prefix_lower = _SRP_UNRESTRICTED_PATHS_PREFIX.lower() + "\\"
    for e in user_entries:
        kl = e.key.lower()
        if kl.startswith(srp_prefix_lower):
            rule_guid = e.key[len(_SRP_UNRESTRICTED_PATHS_PREFIX) + 1 :].split("\\", 1)[0].strip().upper()
            if not rule_guid:
                continue
            bucket = srp_paths_by_guid.setdefault(rule_guid, {"path": "", "description": ""})
            vl = e.value.lower()
            if vl == "itemdata":
                bucket["path"] = e.as_str().strip()
            elif vl == "description":
                bucket["description"] = e.as_str().strip()

    srp_allow_sysroot = False
    srp_allowed_paths: list[dict[str, str]] = []
    for r_guid, info in srp_paths_by_guid.items():
        p_val = info.get("path", "").strip()
        if not p_val:
            continue
        if r_guid == _SRP_SYSTEM_ROOT_GUID or p_val.lower() == "%systemroot%":
            srp_allow_sysroot = True
            continue
        srp_allowed_paths.append({"path": p_val, "description": info.get("description", "").strip()})
    srp_allowed_paths.sort(key=lambda item: item["path"].lower())
    if not srp_enabled:
        srp_allow_sysroot = True

    return {
        "restrictions": {
            "disableCmd": (_u_dw(r"Software\Policies\Microsoft\Windows\System", "DisableCMD") or 0) > 0,
            "disableRegedit": (_u_dw(r"Software\Microsoft\Windows\CurrentVersion\Policies\System", "DisableRegistryTools") or 0) > 0,
            "disableControlPanel": (_u_dw(r"Software\Microsoft\Windows\CurrentVersion\Policies\Explorer", "NoControlPanel") or 0) > 0,
            "disableTaskManager": (_u_dw(r"Software\Microsoft\Windows\CurrentVersion\Policies\System", "DisableTaskMgr") or 0) > 0,
            "blockRemovableStorage": (
                (_u_dw(r"Software\Policies\Microsoft\Windows\RemovableStorageDevices", "Deny_All") or 0) > 0
                or (_m_dw(r"Software\Policies\Microsoft\Windows\RemovableStorageDevices", "Deny_All") or 0) > 0
            ),
        },
        "appControl": {
            "restrictRunEnabled": restrict_run_enabled,
            "restrictRunAllowedApps": restrict_run_apps,
            "srpEnabled": srp_enabled,
            "srpAllowWindowsSystemRoot": srp_allow_sysroot,
            "srpExcludeLocalAdmins": srp_exclude_local_admins,
            "srpAllowedPaths": srp_allowed_paths,
        },
        "logonSecurity": {
            "legalNoticeCaption": _m_str(r"Software\Microsoft\Windows\CurrentVersion\Policies\System", "legalnoticecaption"),
            "legalNoticeText": _m_str(r"Software\Microsoft\Windows\CurrentVersion\Policies\System", "legalnoticetext"),
            "cachedLogonsCount": int(cached_raw) if cached_raw.isdigit() else None,
            "screenLockTimeoutSec": int(timeout_raw) if timeout_raw.isdigit() else None,
            "wallpaperPath": _u_str(r"Software\Microsoft\Windows\CurrentVersion\Policies\System", "Wallpaper"),
        },
        "networkAndUpdates": {
            "noAutoRebootWithLoggedOnUsers": (
                _m_dw(r"Software\Policies\Microsoft\Windows\WindowsUpdate\AU", "NoAutoRebootWithLoggedOnUsers") or 0
            ) > 0,
            "proxyEnabled": (_u_dw(r"Software\Microsoft\Windows\CurrentVersion\Internet Settings", "ProxyEnable") or 0) > 0,
            "proxyServer": _u_str(r"Software\Microsoft\Windows\CurrentVersion\Internet Settings", "ProxyServer"),
            "proxyOverride": _u_str(r"Software\Microsoft\Windows\CurrentVersion\Internet Settings", "ProxyOverride"),
        },
        "driveMaps": [
            {
                "letter": d.letter,
                "path": d.path,
                "label": d.label,
                "reconnect": d.reconnect,
                "action": d.action,
            }
            for d in drives
        ],
        "rawUserEntriesCount": len(user_entries),
        "rawMachineEntriesCount": len(mach_entries),
    }


def _ensure_sysvol_gpo_acls(gpo_dir: Path, *, reset_ntacl: bool = False) -> None:
    """Garante permissões consistentes no diretório da GPO no SYSVOL sem quebrar ACLs do AD."""
    if reset_ntacl:
        samba_bin = _resolve_samba_tool()
        if samba_bin:
            try:
                runner.run(
                    [samba_bin, "ntacl", "sysvolreset"],
                    capture_output=True,
                    text=True,
                    timeout=30,
                    check=False,
                )
            except Exception:
                pass
    try:
        runner.run(
            ["setfacl", "-R", "-m", "u:apiopnserver:rwx,g:opnadmin:rwx", str(gpo_dir)],
            capture_output=True,
            text=True,
            timeout=10,
            check=False,
        )
    except Exception:
        pass


def _get_gpo_overview() -> dict[str, Any]:
    try:
        domain_name, netbios_name, base_dn = _get_ad_domain_info()
        gpos = _load_all_gpos(base_dn)
        gpo_by_guid = {g["guid"]: g for g in gpos}
        containers = _load_containers_with_links(base_dn, gpo_by_guid)
        return {
            "ok": True,
            "domain": domain_name,
            "netbios": netbios_name,
            "baseDn": base_dn,
            "gpos": gpos,
            "containers": containers,
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _resolve_trustee_label(trustee: str, base_dn: str) -> str:
    code = trustee.strip().upper()
    if code in _WELL_KNOWN_TRUSTEES:
        return _WELL_KNOWN_TRUSTEES[code]
    if code.startswith("S-1-5-"):
        try:
            entries = _run_ldbsearch(["-b", base_dn, f"(objectSid={code})", "sAMAccountName", "cn"])
            if entries:
                sam = (entries[0].get("samaccountname") or entries[0].get("cn") or [code])[0].strip()
                if sam:
                    return sam
        except Exception:
            pass
    return trustee


def _parse_apply_gpo_trustees_from_sddl(sddl_text: str) -> list[str]:
    """Extrai os trustees (SIDs/abreviações SDDL) com permissão Apply Group Policy (CR + edacfd8f-...)."""
    trustees: list[str] = []
    seen: set[str] = set()
    ace_re = re.compile(r"\(([^()]+)\)")
    for m in ace_re.finditer(sddl_text or ""):
        parts = m.group(1).split(";")
        if len(parts) < 6:
            continue
        ace_type, _flags, rights, obj_guid, _inh, trustee = [p.strip() for p in parts[:6]]
        if ace_type.upper() == "OA" and obj_guid.lower() == _APPLY_GPO_RIGHT_GUID and "CR" in rights.upper():
            key = trustee.upper()
            if key and key not in seen:
                seen.add(key)
                trustees.append(trustee)
    return trustees


def _read_gpo_security_filtering(gpo_dn: str, base_dn: str) -> list[dict[str, str]]:
    """Lê a Filtragem de Segurança real da GPO via samba-tool dsacl get."""
    samba_bin = _resolve_samba_tool()
    if not samba_bin:
        return [{"sid": "AU", "name": "Authenticated Users"}]
    res = runner.run(
        [samba_bin, "dsacl", "get", f"--objectdn={gpo_dn}"],
        capture_output=True,
        text=True,
        timeout=15,
        check=False,
    )
    if res.returncode != 0:
        return [{"sid": "AU", "name": "Authenticated Users"}]
    trustees = _parse_apply_gpo_trustees_from_sddl(res.stdout or "")
    if not trustees:
        return [{"sid": "AU", "name": "Authenticated Users"}]
    return [{"sid": tr, "name": _resolve_trustee_label(tr, base_dn)} for tr in trustees]


def _set_gpo_security_filtering(req: dict[str, Any]) -> dict[str, Any]:
    """Atualiza a Filtragem de Segurança da GPO preservando leitura de Domain Computers (MS16-072)."""
    try:
        guid = _normalize_guid(str(req.get("guid", "")))
        raw_trustees = req.get("trustees")
        if not isinstance(raw_trustees, list) or len(raw_trustees) == 0:
            raise ValueError("Informe ao menos um grupo/principal na Filtragem de Segurança (ex.: Authenticated Users).")

        _, _, base_dn = _get_ad_domain_info()
        gpos = _load_all_gpos(base_dn)
        target = next((g for g in gpos if g["guid"] == guid), None)
        if not target:
            return {"ok": False, "status_code": 404, "error": f"GPO {guid} não encontrada."}

        resolved_sids: list[str] = []
        seen: set[str] = set()
        for item in raw_trustees:
            tok = str(item or "").strip()
            if not tok:
                continue
            if tok.lower() == "authenticated users" or tok.upper() == "AU":
                sid = "AU"
            elif tok.lower() == "domain computers" or tok.upper() == "DC":
                sid = "DC"
            elif tok.lower() == "domain users" or tok.upper() == "DU":
                sid = "DU"
            elif _SID_RE.match(tok):
                sid = tok.upper()
            else:
                # Resolve sAMAccountName/CN no AD para objectSid
                safe_tok = re.sub(r"[^a-zA-Z0-9._\-\s]", "", tok).strip()
                if not safe_tok:
                    raise ValueError(f"Principal inválido: '{tok}'.")
                entries = _run_ldbsearch(
                    ["-b", base_dn, f"(|(sAMAccountName={safe_tok})(cn={safe_tok}))", "objectSid"]
                )
                if not entries or not entries[0].get("objectsid"):
                    raise ValueError(f"Grupo/usuário '{safe_tok}' não encontrado no Active Directory.")
                sid = entries[0]["objectsid"][0].strip()
            if sid not in seen:
                seen.add(sid)
                resolved_sids.append(sid)

        if not resolved_sids:
            raise ValueError("Nenhum principal válido informado para Filtragem de Segurança.")

        samba_bin = _resolve_samba_tool()
        if not samba_bin:
            raise RuntimeError("Binário 'samba-tool' não encontrado no servidor.")

        gpo_dn = str(target["dn"])
        # Garante permissão de Leitura + Aplicar GPO para cada trustee selecionado
        # e mantém Leitura para Domain Computers (MS16-072 — obrigatório no Windows 10/11)
        sddl_parts: list[str] = ["(A;;LCRPLORC;;;DC)"]
        for sid in resolved_sids:
            sddl_parts.append(f"(A;;LCRPLORC;;;{sid})")
            sddl_parts.append(f"(OA;;CR;{_APPLY_GPO_RIGHT_GUID};;{sid})")

        res = runner.run(
            [samba_bin, "dsacl", "set", f"--objectdn={gpo_dn}", f"--sddl={''.join(sddl_parts)}"],
            capture_output=True,
            text=True,
            timeout=20,
            check=False,
        )
        if res.returncode != 0:
            raise RuntimeError((res.stderr or res.stdout or "").strip() or "Falha ao atualizar ACL/Filtragem da GPO.")

        return {
            "ok": True,
            "guid": guid,
            "securityFiltering": _read_gpo_security_filtering(gpo_dn, base_dn),
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _get_gpo_details(raw_guid: str) -> dict[str, Any]:
    try:
        guid = _normalize_guid(raw_guid)
        domain_name, _, base_dn = _get_ad_domain_info()
        gpos = _load_all_gpos(base_dn)
        gpo_by_guid = {g["guid"]: g for g in gpos}
        target = gpo_by_guid.get(guid)
        if not target:
            return {"ok": False, "status_code": 404, "error": f"GPO {guid} não encontrada no domínio."}

        containers = _load_containers_with_links(base_dn, gpo_by_guid)
        linked_to = []
        for cont in containers:
            for lk in cont["links"]:
                if lk["guid"] == guid:
                    linked_to.append(
                        {
                            "containerDn": cont["dn"],
                            "containerName": cont["name"],
                            "containerKind": cont["kind"],
                            "enabled": lk["enabled"],
                            "enforced": lk["enforced"],
                            "order": lk["order"],
                        }
                    )

        policies = _decode_managed_policies(domain_name, guid)
        security_filtering = _read_gpo_security_filtering(str(target["dn"]), base_dn)
        result: dict[str, Any] = {
            "ok": True,
            "gpo": target,
            "linkedTo": linked_to,
            "securityFiltering": security_filtering,
            "policies": policies,
        }
        if guid == DEFAULT_DOMAIN_POLICY_GUID:
            pw_res = _get_domain_password_policy()
            if pw_res.get("ok"):
                result["domainPasswordPolicy"] = pw_res.get("policy")
        return result
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _create_gpo(raw_name: str) -> dict[str, Any]:
    """Cria uma nova GPO nativamente em sam.ldb + SYSVOL como root (evita erro de permissão de -P)."""
    gpo_dir: Path | None = None
    try:
        name = _validate_gpo_name(raw_name)
        domain_name, _, base_dn = _get_ad_domain_info()
        existing = _load_all_gpos(base_dn)
        if any(g["displayName"].lower() == name.lower() for g in existing):
            return {"ok": False, "status_code": 409, "error": f"Já existe uma GPO com o nome '{name}'."}

        guid = "{" + str(uuid.uuid4()).upper() + "}"
        policies_dn = f"CN=Policies,CN=System,{base_dn}"
        gpo_dn = f"CN={guid},{policies_dn}"
        filesys_path = f"\\\\{domain_name}\\sysvol\\{domain_name}\\Policies\\{guid}"

        # 1) Cria estrutura da GPO no SYSVOL
        gpo_dir = _sysvol_gpo_dir(domain_name, guid)
        (gpo_dir / "Machine").mkdir(parents=True, exist_ok=True)
        (gpo_dir / "User").mkdir(parents=True, exist_ok=True)
        write_gpt_ini_atomic(gpo_dir / "GPT.INI", 0)

        # 2) Cria groupPolicyContainer + subcontêineres User e Machine em sam.ldb
        ldif_blocks = [
            "\n".join(
                [
                    _ldif_attr("dn", gpo_dn),
                    "changetype: add",
                    "objectClass: top",
                    "objectClass: container",
                    "objectClass: groupPolicyContainer",
                    _ldif_attr("displayName", name),
                    _ldif_attr("gPCFileSysPath", filesys_path),
                    "flags: 0",
                    "versionNumber: 0",
                    "gPCFunctionalityVersion: 2",
                    "",
                ]
            ),
            "\n".join(
                [
                    _ldif_attr("dn", f"CN=User,{gpo_dn}"),
                    "changetype: add",
                    "objectClass: top",
                    "objectClass: container",
                    "",
                ]
            ),
            "\n".join(
                [
                    _ldif_attr("dn", f"CN=Machine,{gpo_dn}"),
                    "changetype: add",
                    "objectClass: top",
                    "objectClass: container",
                    "",
                ]
            ),
        ]
        for block in ldif_blocks:
            _run_ldbmodify(block)

        # 3) Aplica ACLs NT oficiais no SYSVOL para leitura pelas estações Windows
        _ensure_sysvol_gpo_acls(gpo_dir, reset_ntacl=True)

        gpos = _load_all_gpos(base_dn)
        created = next((g for g in gpos if g["guid"] == guid), None)
        return {"ok": True, "gpo": created}
    except Exception as exc:
        if gpo_dir is not None and gpo_dir.exists():
            shutil.rmtree(gpo_dir, ignore_errors=True)
        return {"ok": False, "error": str(exc)}


def _delete_gpo(raw_guid: str) -> dict[str, Any]:
    """Remove vínculos residuais, exclui groupPolicyContainer em sam.ldb e apaga pasta no SYSVOL."""
    try:
        guid = _normalize_guid(raw_guid)
        if guid in PROTECTED_GPO_GUIDS:
            return {
                "ok": False,
                "status_code": 403,
                "error": "As GPOs padrão do Active Directory (Default Domain Policy e Default Domain Controllers Policy) são protegidas e não podem ser excluídas.",
            }
        domain_name, _, base_dn = _get_ad_domain_info()
        gpos = _load_all_gpos(base_dn)
        gpo_by_guid = {g["guid"]: g for g in gpos}
        if guid not in gpo_by_guid:
            return {"ok": False, "status_code": 404, "error": f"GPO {guid} não encontrada."}

        # 1) Remove vínculos residuais em Domínio e OUs
        containers = _load_containers_with_links(base_dn, gpo_by_guid)
        for cont in containers:
            if any(lk["guid"] == guid for lk in cont["links"]):
                remaining = [lk for lk in cont["links"] if lk["guid"] != guid]
                _write_container_gplink(cont["dn"], remaining)

        # 2) Remove filhos e o próprio groupPolicyContainer em sam.ldb
        gpo_dn = str(gpo_by_guid[guid]["dn"])
        sub_entries = _run_ldbsearch(["-b", gpo_dn, "(objectClass=*)", "dn"])
        dns_to_delete = sorted(
            [(e.get("dn") or [""])[0].strip() for e in sub_entries if (e.get("dn") or [""])[0].strip()],
            key=lambda d: d.count(","),
            reverse=True,
        )
        for dn_item in dns_to_delete:
            ldif = "\n".join([_ldif_attr("dn", dn_item), "changetype: delete", ""])
            _run_ldbmodify(ldif)

        # 3) Remove diretório da GPO no SYSVOL
        gpo_dir = _sysvol_gpo_dir(domain_name, guid)
        if gpo_dir.is_dir():
            shutil.rmtree(gpo_dir, ignore_errors=True)

        return {"ok": True, "guid": guid}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _set_gpo_status(raw_guid: str, raw_status: str) -> dict[str, Any]:
    try:
        guid = _normalize_guid(raw_guid)
        status_key = str(raw_status or "").strip().lower()
        if status_key not in _GPO_STATUS_FROM_NAME:
            raise ValueError("Status de GPO inválido. Use: enabled, user_disabled, computer_disabled ou disabled.")
        flags_val = _GPO_STATUS_FROM_NAME[status_key]
        if guid in PROTECTED_GPO_GUIDS and flags_val == 3:
            return {
                "ok": False,
                "status_code": 403,
                "error": "Não é permitido desabilitar completamente uma GPO padrão crítica do Active Directory.",
            }

        _, _, base_dn = _get_ad_domain_info()
        gpo_dn = f"CN={guid},CN=Policies,CN=System,{base_dn}"
        ldif = "\n".join(
            [
                _ldif_attr("dn", gpo_dn),
                "changetype: modify",
                "replace: flags",
                f"flags: {flags_val}",
                "",
            ]
        )
        _run_ldbmodify(ldif)
        return {"ok": True, "guid": guid, "flags": flags_val, "status": status_key}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _write_container_gplink(container_dn: str, ui_ordered_links: list[dict[str, Any]]) -> None:
    serialized = _serialize_gplink(ui_ordered_links)
    if serialized:
        ldif = "\n".join(
            [
                _ldif_attr("dn", container_dn),
                "changetype: modify",
                "replace: gPLink",
                _ldif_attr("gPLink", serialized),
                "",
            ]
        )
    else:
        ldif = "\n".join(
            [
                _ldif_attr("dn", container_dn),
                "changetype: modify",
                "delete: gPLink",
                "",
            ]
        )
    _run_ldbmodify(ldif)


def _set_gpo_link(req: dict[str, Any]) -> dict[str, Any]:
    try:
        guid = _normalize_guid(str(req.get("guid", "")))
        _, _, base_dn = _get_ad_domain_info()
        container_dn = _validate_container_dn(str(req.get("containerDn", "")), base_dn)
        enabled = bool(req.get("enabled", True))
        enforced = bool(req.get("enforced", False))

        gpos = _load_all_gpos(base_dn)
        gpo_by_guid = {g["guid"]: g for g in gpos}
        if guid not in gpo_by_guid:
            return {"ok": False, "status_code": 404, "error": f"GPO {guid} não encontrada."}

        entries = _run_ldbsearch(["-b", container_dn, "-s", "base", "(objectClass=*)", "gPLink"])
        if not entries:
            return {"ok": False, "status_code": 404, "error": "Contêiner/OU de destino não encontrado."}
        links = _parse_gplink((entries[0].get("gplink") or [""])[0])
        gpo_dn = gpo_by_guid[guid]["dn"]

        found = False
        for lk in links:
            if lk["guid"] == guid:
                lk["enabled"] = enabled
                lk["enforced"] = enforced
                found = True
                break
        if not found:
            links.append({"gpoDn": gpo_dn, "guid": guid, "enabled": enabled, "enforced": enforced})

        _write_container_gplink(container_dn, links)
        return {"ok": True, "containerDn": container_dn, "guid": guid, "enabled": enabled, "enforced": enforced}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _delete_gpo_link(req: dict[str, Any]) -> dict[str, Any]:
    try:
        guid = _normalize_guid(str(req.get("guid", "")))
        _, _, base_dn = _get_ad_domain_info()
        container_dn = _validate_container_dn(str(req.get("containerDn", "")), base_dn)
        if guid == DEFAULT_DOMAIN_POLICY_GUID and container_dn.lower() == base_dn.lower():
            return {
                "ok": False,
                "status_code": 403,
                "error": "Não é permitido desvincular a Default Domain Policy da raiz do domínio.",
            }

        entries = _run_ldbsearch(["-b", container_dn, "-s", "base", "(objectClass=*)", "gPLink"])
        if not entries:
            return {"ok": False, "status_code": 404, "error": "Contêiner/OU de destino não encontrado."}
        links = _parse_gplink((entries[0].get("gplink") or [""])[0])
        remaining = [lk for lk in links if lk["guid"] != guid]
        _write_container_gplink(container_dn, remaining)
        return {"ok": True, "containerDn": container_dn, "guid": guid}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _reorder_gpo_links(req: dict[str, Any]) -> dict[str, Any]:
    try:
        _, _, base_dn = _get_ad_domain_info()
        container_dn = _validate_container_dn(str(req.get("containerDn", "")), base_dn)
        ordered_guids = [_normalize_guid(g) for g in (req.get("orderedGuids") or [])]
        if not ordered_guids:
            raise ValueError("Informe a lista ordenada de GUIDs.")

        entries = _run_ldbsearch(["-b", container_dn, "-s", "base", "(objectClass=*)", "gPLink"])
        if not entries:
            return {"ok": False, "status_code": 404, "error": "Contêiner/OU de destino não encontrado."}
        current_links = _parse_gplink((entries[0].get("gplink") or [""])[0])
        by_guid = {lk["guid"]: lk for lk in current_links}

        reordered: list[dict[str, Any]] = []
        seen: set[str] = set()
        for g in ordered_guids:
            if g in by_guid and g not in seen:
                reordered.append(by_guid[g])
                seen.add(g)
        for lk in current_links:
            if lk["guid"] not in seen:
                reordered.append(lk)

        _write_container_gplink(container_dn, reordered)
        return {"ok": True, "containerDn": container_dn, "orderedGuids": [lk["guid"] for lk in reordered]}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _set_ou_block_inheritance(req: dict[str, Any]) -> dict[str, Any]:
    try:
        _, _, base_dn = _get_ad_domain_info()
        container_dn = _validate_container_dn(str(req.get("containerDn", "")), base_dn)
        if container_dn.lower() == base_dn.lower():
            raise ValueError("Bloquear Herança aplica-se apenas a Unidades Organizacionais (OUs).")
        block = bool(req.get("blockInheritance", False))
        gp_opts = 1 if block else 0
        ldif = "\n".join(
            [
                _ldif_attr("dn", container_dn),
                "changetype: modify",
                "replace: gPOptions",
                f"gPOptions: {gp_opts}",
                "",
            ]
        )
        _run_ldbmodify(ldif)
        return {"ok": True, "containerDn": container_dn, "blockInheritance": block}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _update_gpo_policies(req: dict[str, Any]) -> dict[str, Any]:
    """Aplica o catálogo de políticas PME em Registry.pol + Drives.xml e sincroniza versionNumber + CSE GUIDs."""
    try:
        guid = _normalize_guid(str(req.get("guid", "")))
        domain_name, _, base_dn = _get_ad_domain_info()
        gpos = _load_all_gpos(base_dn)
        target = next((g for g in gpos if g["guid"] == guid), None)
        if not target:
            return {"ok": False, "status_code": 404, "error": f"GPO {guid} não encontrada."}

        gpo_dir = _sysvol_gpo_dir(domain_name, guid)
        if not gpo_dir.is_dir():
            return {"ok": False, "error": f"Diretório da GPO não encontrado no SYSVOL: {gpo_dir}"}

        policies = req.get("policies")
        if not isinstance(policies, dict):
            raise ValueError("Payload 'policies' inválido.")

        restrictions = policies.get("restrictions") or {}
        app_ctrl = policies.get("appControl") or {}
        logon_sec = policies.get("logonSecurity") or {}
        net_upd = policies.get("networkAndUpdates") or {}
        raw_drives = policies.get("driveMaps") or []

        # 1) Preserva entradas externas (ex.: RSAT) e reconstrói entradas gerenciadas pelo OPNServer
        user_pol_path = gpo_dir / "User" / "Registry.pol"
        mach_pol_path = gpo_dir / "Machine" / "Registry.pol"
        managed_user_lower = {(k.lower(), v.lower()) for k, v in _MANAGED_USER_KEYS}
        restrict_run_list_lower = _RESTRICT_RUN_LIST_KEY.lower()
        srp_base_lower = _SRP_BASE_KEY.lower()

        def _is_managed_user_entry(ent: RegistryPolEntry) -> bool:
            kl = ent.key.lower()
            if (kl, ent.value.lower()) in managed_user_lower:
                return True
            if kl == restrict_run_list_lower:
                return True
            if kl == srp_base_lower or kl.startswith(srp_base_lower + "\\"):
                return True
            return False

        existing_user = [e for e in read_registry_pol(user_pol_path) if not _is_managed_user_entry(e)]
        existing_mach = [
            e for e in read_registry_pol(mach_pol_path)
            if (e.key.lower(), e.value.lower()) not in {(k.lower(), v.lower()) for k, v in _MANAGED_MACHINE_KEYS}
        ]

        new_user: list[RegistryPolEntry] = list(existing_user)
        new_mach: list[RegistryPolEntry] = list(existing_mach)

        # Restrições de Estação (User)
        if restrictions.get("disableCmd"):
            new_user.append(make_dword_entry(r"Software\Policies\Microsoft\Windows\System", "DisableCMD", 2))
        if restrictions.get("disableRegedit"):
            new_user.append(make_dword_entry(r"Software\Microsoft\Windows\CurrentVersion\Policies\System", "DisableRegistryTools", 1))
        if restrictions.get("disableControlPanel"):
            new_user.append(make_dword_entry(r"Software\Microsoft\Windows\CurrentVersion\Policies\Explorer", "NoControlPanel", 1))
        if restrictions.get("disableTaskManager"):
            new_user.append(make_dword_entry(r"Software\Microsoft\Windows\CurrentVersion\Policies\System", "DisableTaskMgr", 1))
        if restrictions.get("blockRemovableStorage"):
            new_user.append(make_dword_entry(r"Software\Policies\Microsoft\Windows\RemovableStorageDevices", "Deny_All", 1))
            new_mach.append(make_dword_entry(r"Software\Policies\Microsoft\Windows\RemovableStorageDevices", "Deny_All", 1))

        # Controle de Aplicativos — RestrictRun (por nome de executável — User)
        if app_ctrl.get("restrictRunEnabled"):
            raw_apps = app_ctrl.get("restrictRunAllowedApps") or []
            if not isinstance(raw_apps, list):
                raise ValueError("Lista de aplicativos permitidos (RestrictRun) inválida.")
            clean_apps: list[str] = []
            seen_apps: set[str] = set()
            for raw_app in raw_apps:
                app_name = str(raw_app or "").strip()
                if not app_name:
                    continue
                if app_name in (".", "..") or not _RESTRICT_RUN_APP_RE.match(app_name):
                    raise ValueError(
                        f"Nome de executável inválido em RestrictRun: '{app_name}'. Informe apenas o nome do arquivo (ex.: chrome.exe)."
                    )
                if app_name.lower() not in seen_apps:
                    seen_apps.add(app_name.lower())
                    clean_apps.append(app_name)
            if not clean_apps:
                raise ValueError("Informe ao menos um executável permitido ao habilitar RestrictRun (ex.: chrome.exe).")
            if len(clean_apps) > 100:
                raise ValueError("Máximo de 100 executáveis permitidos em RestrictRun.")
            new_user.append(make_dword_entry(_RESTRICT_RUN_PARENT_KEY, "RestrictRun", 1))
            new_user.append(make_sz_entry(_RESTRICT_RUN_LIST_KEY, "**delvals.", " "))
            for idx, app_name in enumerate(clean_apps, start=1):
                new_user.append(make_sz_entry(_RESTRICT_RUN_LIST_KEY, str(idx), app_name))

        # Controle de Aplicativos — Software Restriction Policies / SRP (por caminho completo/pasta — User)
        if app_ctrl.get("srpEnabled"):
            raw_srp_paths = app_ctrl.get("srpAllowedPaths") or []
            if not isinstance(raw_srp_paths, list):
                raise ValueError("Lista de caminhos permitidos (SRP) inválida.")
            allow_sysroot = bool(app_ctrl.get("srpAllowWindowsSystemRoot", True))
            exclude_admins = bool(app_ctrl.get("srpExcludeLocalAdmins", True))
            clean_srp_paths: list[tuple[str, str]] = []
            seen_srp: set[str] = set()
            for raw_item in raw_srp_paths:
                if isinstance(raw_item, dict):
                    p_str = str(raw_item.get("path") or "").strip()
                    p_desc = str(raw_item.get("description") or "").strip()[:120]
                else:
                    p_str = str(raw_item or "").strip()
                    p_desc = ""
                if not p_str:
                    continue
                if len(p_str) > 260 or any(ch in p_str for ch in ("\r", "\n", "\0", '"', "<", ">", "|")):
                    raise ValueError(f"Caminho SRP inválido: '{p_str}'.")
                if not _SRP_PATH_PREFIX_RE.match(p_str):
                    raise ValueError(
                        f"Caminho SRP inválido: '{p_str}'. Use caminho absoluto (ex.: C:\\Sistema\\app.exe, %ProgramFiles%\\... ou \\\\servidor\\pasta\\app.exe)."
                    )
                if p_str.lower() == "%systemroot%":
                    allow_sysroot = True
                    continue
                if p_str.lower() not in seen_srp:
                    seen_srp.add(p_str.lower())
                    clean_srp_paths.append((p_str, p_desc))
            if not allow_sysroot and not clean_srp_paths:
                raise ValueError("Informe ao menos um caminho permitido ou mantenha %SystemRoot% habilitado no SRP.")
            if len(clean_srp_paths) > 100:
                raise ValueError("Máximo de 100 regras de caminho permitidas no SRP.")

            filetime_now = int((datetime.now(timezone.utc).timestamp() + 11644473600) * 10_000_000)
            new_user.append(make_dword_entry(_SRP_BASE_KEY, "DefaultLevel", 0))
            new_user.append(make_dword_entry(_SRP_BASE_KEY, "AuthenticodeEnabled", 0))
            new_user.append(make_dword_entry(_SRP_BASE_KEY, "PolicyScope", 1 if exclude_admins else 0))
            new_user.append(make_dword_entry(_SRP_BASE_KEY, "TransparentEnabled", 1))
            new_user.append(make_multi_sz_entry(_SRP_BASE_KEY, "ExecutableTypes", _SRP_DEFAULT_EXECUTABLE_TYPES))

            if allow_sysroot:
                sysroot_key = f"{_SRP_UNRESTRICTED_PATHS_PREFIX}\\{_SRP_SYSTEM_ROOT_GUID}"
                new_user.append(make_sz_entry(sysroot_key, "ItemData", "%SystemRoot%", expand=True))
                new_user.append(make_dword_entry(sysroot_key, "SaferFlags", 0))
                new_user.append(make_sz_entry(sysroot_key, "Description", "Pasta do sistema Windows (OPNServer)"))
                new_user.append(make_qword_entry(sysroot_key, "LastModified", filetime_now))

            for p_str, p_desc in clean_srp_paths:
                rule_guid = "{" + str(uuid.uuid5(uuid.NAMESPACE_URL, f"opnserver-srp-path:{p_str.lower()}")).upper() + "}"
                rule_key = f"{_SRP_UNRESTRICTED_PATHS_PREFIX}\\{rule_guid}"
                new_user.append(make_sz_entry(rule_key, "ItemData", p_str, expand="%" in p_str))
                new_user.append(make_dword_entry(rule_key, "SaferFlags", 0))
                new_user.append(make_sz_entry(rule_key, "Description", p_desc))
                new_user.append(make_qword_entry(rule_key, "LastModified", filetime_now))

        # Segurança de Logon e Tela
        caption = str(logon_sec.get("legalNoticeCaption") or "").strip()
        notice_txt = str(logon_sec.get("legalNoticeText") or "").strip()
        if caption or notice_txt:
            new_mach.append(make_sz_entry(r"Software\Microsoft\Windows\CurrentVersion\Policies\System", "legalnoticecaption", caption))
            new_mach.append(make_sz_entry(r"Software\Microsoft\Windows\CurrentVersion\Policies\System", "legalnoticetext", notice_txt))

        cached = logon_sec.get("cachedLogonsCount")
        if cached is not None and str(cached).strip() != "":
            c_int = int(cached)
            if not (0 <= c_int <= 50):
                raise ValueError("CachedLogonsCount deve estar entre 0 e 50.")
            new_mach.append(make_sz_entry(r"Software\Microsoft\Windows NT\CurrentVersion\Winlogon", "CachedLogonsCount", str(c_int)))

        timeout_sec = logon_sec.get("screenLockTimeoutSec")
        if timeout_sec is not None and str(timeout_sec).strip() != "":
            t_int = int(timeout_sec)
            if not (60 <= t_int <= 86400):
                raise ValueError("Tempo de bloqueio de tela deve estar entre 60 e 86400 segundos.")
            new_user.append(make_sz_entry(r"Software\Policies\Microsoft\Windows\Control Panel\Desktop", "ScreenSaveActive", "1"))
            new_user.append(make_sz_entry(r"Software\Policies\Microsoft\Windows\Control Panel\Desktop", "ScreenSaverIsSecure", "1"))
            new_user.append(make_sz_entry(r"Software\Policies\Microsoft\Windows\Control Panel\Desktop", "ScreenSaveTimeOut", str(t_int)))

        wallpaper = str(logon_sec.get("wallpaperPath") or "").strip()
        if wallpaper:
            new_user.append(make_sz_entry(r"Software\Microsoft\Windows\CurrentVersion\Policies\System", "Wallpaper", wallpaper))
            new_user.append(make_sz_entry(r"Software\Microsoft\Windows\CurrentVersion\Policies\System", "WallpaperStyle", "10"))
            new_user.append(make_dword_entry(r"Software\Microsoft\Windows\CurrentVersion\Policies\ActiveDesktop", "NoChangingWallPaper", 1))

        # Windows Update e Proxy
        if net_upd.get("noAutoRebootWithLoggedOnUsers"):
            new_mach.append(make_dword_entry(r"Software\Policies\Microsoft\Windows\WindowsUpdate\AU", "NoAutoRebootWithLoggedOnUsers", 1))

        proxy_srv = str(net_upd.get("proxyServer") or "").strip()
        proxy_ovr = str(net_upd.get("proxyOverride") or "").strip()
        if net_upd.get("proxyEnabled") and proxy_srv:
            new_user.append(make_dword_entry(r"Software\Microsoft\Windows\CurrentVersion\Internet Settings", "ProxyEnable", 1))
            new_user.append(make_sz_entry(r"Software\Microsoft\Windows\CurrentVersion\Internet Settings", "ProxyServer", proxy_srv))
            if proxy_ovr:
                new_user.append(make_sz_entry(r"Software\Microsoft\Windows\CurrentVersion\Internet Settings", "ProxyOverride", proxy_ovr))

        # Mapeamento de Unidades de Rede (Drives.xml)
        drive_items: list[DriveMapItem] = []
        seen_letters: set[str] = set()
        for raw_d in raw_drives:
            if not isinstance(raw_d, dict):
                continue
            letter = str(raw_d.get("letter") or "").strip().upper().rstrip(":")
            unc = str(raw_d.get("path") or "").strip()
            label = str(raw_d.get("label") or "").strip()[:64]
            reconnect = bool(raw_d.get("reconnect", True))
            act = str(raw_d.get("action") or "U").strip().upper()
            if not _DRIVE_LETTER_RE.match(letter):
                raise ValueError(f"Letra de unidade inválida '{letter}' (use E até Z).")
            if letter in seen_letters:
                raise ValueError(f"Letra de unidade duplicada: {letter}:")
            if not _UNC_PATH_RE.match(unc):
                raise ValueError(f"Caminho UNC inválido para unidade {letter}: '{unc}' (use \\\\servidor\\compartilhamento).")
            seen_letters.add(letter)
            drive_items.append(DriveMapItem(letter=letter, path=unc, label=label, reconnect=reconnect, action=act if act in {"U", "C", "R", "D"} else "U"))

        write_registry_pol_atomic(user_pol_path, new_user)
        write_registry_pol_atomic(mach_pol_path, new_mach)

        drives_xml_path = gpo_dir / "User" / "Preferences" / "Drives" / "Drives.xml"
        if drive_items:
            write_drives_xml_atomic(drives_xml_path, drive_items)
        elif drives_xml_path.is_file():
            drives_xml_path.unlink()

        # 2) Sincroniza versionNumber em GPT.INI e sam.ldb + extensões CSE
        gpt_ini_path = gpo_dir / "GPT.INI"
        base_ver = max(int(target["versionNumber"]), read_gpt_ini_version(gpt_ini_path))
        new_ver = bump_gpo_version(base_ver, bump_user=True, bump_machine=True)
        write_gpt_ini_atomic(gpt_ini_path, new_ver)

        req_user_cse = [CSE_USER_REGISTRY]
        if drive_items:
            req_user_cse.append(CSE_USER_DRIVES_GPP)
        merged_user_cse = merge_cse_guids(str(target.get("userExtensions") or ""), req_user_cse)
        merged_mach_cse = merge_cse_guids(str(target.get("machineExtensions") or ""), [CSE_MACHINE_REGISTRY])

        ldif_lines = [
            _ldif_attr("dn", str(target["dn"])),
            "changetype: modify",
            "replace: versionNumber",
            f"versionNumber: {new_ver}",
            "-",
            "replace: gPCUserExtensionNames",
            _ldif_attr("gPCUserExtensionNames", merged_user_cse),
            "-",
            "replace: gPCMachineExtensionNames",
            _ldif_attr("gPCMachineExtensionNames", merged_mach_cse),
            "",
        ]
        _run_ldbmodify("\n".join(ldif_lines))
        _ensure_sysvol_gpo_acls(gpo_dir)

        user_ver, mach_ver = decode_gpo_version(new_ver)
        return {
            "ok": True,
            "guid": guid,
            "versionNumber": new_ver,
            "userVersion": user_ver,
            "machineVersion": mach_ver,
            "policies": _decode_managed_policies(domain_name, guid),
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _get_domain_password_policy() -> dict[str, Any]:
    try:
        samba_bin = _resolve_samba_tool()
        if not samba_bin:
            raise RuntimeError("Binário 'samba-tool' não encontrado no servidor.")
        res = runner.run(
            [samba_bin, "domain", "passwordsettings", "show"],
            capture_output=True,
            text=True,
            timeout=15,
            check=False,
        )
        if res.returncode != 0:
            raise RuntimeError((res.stderr or res.stdout or "").strip() or "Falha ao consultar política de senhas.")

        parsed: dict[str, Any] = {
            "complexity": "on",
            "minPwdLength": 7,
            "historyLength": 24,
            "minPwdAge": 1,
            "maxPwdAge": 42,
            "accountLockoutThreshold": 0,
            "accountLockoutDuration": 30,
            "resetAccountLockoutAfter": 30,
        }
        for line in (res.stdout or "").splitlines():
            if ":" not in line:
                continue
            k, v = [p.strip() for p in line.split(":", 1)]
            kl = k.lower()
            if "password complexity" in kl:
                parsed["complexity"] = v.lower()
            elif "minimum password length" in kl and v.isdigit():
                parsed["minPwdLength"] = int(v)
            elif "password history length" in kl and v.isdigit():
                parsed["historyLength"] = int(v)
            elif "minimum password age" in kl and v.isdigit():
                parsed["minPwdAge"] = int(v)
            elif "maximum password age" in kl and v.isdigit():
                parsed["maxPwdAge"] = int(v)
            elif "account lockout threshold" in kl and v.isdigit():
                parsed["accountLockoutThreshold"] = int(v)
            elif "account lockout duration" in kl and v.isdigit():
                parsed["accountLockoutDuration"] = int(v)
            elif "reset account lockout after" in kl and v.isdigit():
                parsed["resetAccountLockoutAfter"] = int(v)
        return {"ok": True, "policy": parsed}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _update_domain_password_policy(req: dict[str, Any]) -> dict[str, Any]:
    try:
        samba_bin = _resolve_samba_tool()
        if not samba_bin:
            raise RuntimeError("Binário 'samba-tool' não encontrado no servidor.")
        args = [samba_bin, "domain", "passwordsettings", "set"]
        if "complexity" in req and req["complexity"] is not None:
            comp = str(req["complexity"]).strip().lower()
            if comp not in {"on", "off"}:
                raise ValueError("Complexidade deve ser 'on' ou 'off'.")
            args.append(f"--complexity={comp}")
        int_flags = [
            ("minPwdLength", "--min-pwd-length", 0, 128),
            ("historyLength", "--history-length", 0, 24),
            ("minPwdAge", "--min-pwd-age", 0, 998),
            ("maxPwdAge", "--max-pwd-age", 0, 999),
            ("accountLockoutThreshold", "--account-lockout-threshold", 0, 999),
            ("accountLockoutDuration", "--account-lockout-duration", 0, 99999),
            ("resetAccountLockoutAfter", "--reset-account-lockout-after", 0, 99999),
        ]
        for field_name, flag, lo, hi in int_flags:
            if field_name in req and req[field_name] is not None:
                val = int(req[field_name])
                if not (lo <= val <= hi):
                    raise ValueError(f"{field_name} deve estar entre {lo} e {hi}.")
                args.append(f"{flag}={val}")

        if len(args) == 4:
            raise ValueError("Informe ao menos um parâmetro de política de senha para alterar.")

        res = runner.run(args, capture_output=True, text=True, timeout=15, check=False)
        if res.returncode != 0:
            raise RuntimeError((res.stderr or res.stdout or "").strip() or "Falha ao atualizar política de senhas.")
        return _get_domain_password_policy()
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


# ---------------------------------------------------------------------------
# Registro de ações — Group Policy Management (GPO)
# ---------------------------------------------------------------------------


@action("get_gpo_overview", domain="gpo", mutating=False)
def handle_get_gpo_overview(_req: dict) -> dict:
    return _get_gpo_overview()


@action("get_gpo_details", domain="gpo", mutating=False)
def handle_get_gpo_details(req: dict) -> dict:
    return _get_gpo_details(str(req.get("guid", "")))


@action("create_gpo", domain="gpo", mutating=True)
def handle_create_gpo(req: dict) -> dict:
    return _create_gpo(str(req.get("name", "")))


@action("delete_gpo", domain="gpo", mutating=True)
def handle_delete_gpo(req: dict) -> dict:
    return _delete_gpo(str(req.get("guid", "")))


@action("set_gpo_status", domain="gpo", mutating=True)
def handle_set_gpo_status(req: dict) -> dict:
    return _set_gpo_status(str(req.get("guid", "")), str(req.get("status", "")))


@action("set_gpo_link", domain="gpo", mutating=True)
def handle_set_gpo_link(req: dict) -> dict:
    return _set_gpo_link(req)


@action("delete_gpo_link", domain="gpo", mutating=True)
def handle_delete_gpo_link(req: dict) -> dict:
    return _delete_gpo_link(req)


@action("reorder_gpo_links", domain="gpo", mutating=True)
def handle_reorder_gpo_links(req: dict) -> dict:
    return _reorder_gpo_links(req)


@action("set_ou_block_inheritance", domain="gpo", mutating=True)
def handle_set_ou_block_inheritance(req: dict) -> dict:
    return _set_ou_block_inheritance(req)


@action("update_gpo_policies", domain="gpo", mutating=True)
def handle_update_gpo_policies(req: dict) -> dict:
    return _update_gpo_policies(req)


@action("get_domain_password_policy", domain="gpo", mutating=False)
def handle_get_domain_password_policy(_req: dict) -> dict:
    return _get_domain_password_policy()


@action("update_domain_password_policy", domain="gpo", mutating=True)
def handle_update_domain_password_policy(req: dict) -> dict:
    return _update_domain_password_policy(req)


@action("set_gpo_security_filtering", domain="gpo", mutating=True)
def handle_set_gpo_security_filtering(req: dict) -> dict:
    return _set_gpo_security_filtering(req)
