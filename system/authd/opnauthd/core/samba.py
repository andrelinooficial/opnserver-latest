"""Helpers compartilhados de integração Samba AD (samba-tool, ldbsearch, ldbmodify, LDIF, logonHours)."""

from __future__ import annotations

import base64
import shutil
from datetime import datetime
from pathlib import Path

from opnauthd.core import runner



def _resolve_samba_tool() -> str | None:
    """Localiza o binário samba-tool mesmo quando /usr/sbin não está no PATH."""
    found = shutil.which("samba-tool")
    if found:
        return found
    for candidate in ("/usr/sbin/samba-tool", "/usr/bin/samba-tool", "/usr/local/sbin/samba-tool"):
        if Path(candidate).is_file():
            return candidate
    return None


def _parse_ldif_entries(raw: str) -> list[dict[str, list[str]]]:
    """Converte saída LDIF do ldbsearch em lista de dicionários com chaves em minúsculo."""
    unfolded: list[str] = []
    for line in raw.splitlines():
        if line.startswith(" ") and unfolded:
            unfolded[-1] += line[1:]
        else:
            unfolded.append(line)

    entries: list[dict[str, list[str]]] = []
    current: dict[str, list[str]] = {}
    for line in unfolded:
        if not line.strip():
            if current and "dn" in current:
                entries.append(current)
            current = {}
            continue
        if line.startswith("#") or line.startswith("ref:"):
            continue
        if ":: " in line:
            key, b64_val = line.split(":: ", 1)
            try:
                val = base64.b64decode(b64_val.strip()).decode("utf-8", errors="replace")
            except Exception:
                val = b64_val.strip()
            current.setdefault(key.strip().lower(), []).append(val)
        elif ": " in line:
            key, val = line.split(": ", 1)
            current.setdefault(key.strip().lower(), []).append(val)
    if current and "dn" in current:
        entries.append(current)
    return entries


def _run_ldbsearch(args: list[str]) -> list[dict[str, list[str]]]:
    """Executa ldbsearch contra /var/lib/samba/private/sam.ldb."""
    sam_ldb = Path("/var/lib/samba/private/sam.ldb")
    if not sam_ldb.exists():
        raise RuntimeError("Samba 4 AD DC ainda não foi promovido neste servidor.")
    ldb_bin = shutil.which("ldbsearch") or "/usr/bin/ldbsearch"
    if not Path(ldb_bin).is_file():
        raise RuntimeError("Utilitário 'ldbsearch' (ldb-tools) não encontrado no servidor.")
    res = runner.run(
        [ldb_bin, "-H", str(sam_ldb), *args],
        capture_output=True,
        text=True,
        timeout=15,
        check=False,
    )
    if res.returncode != 0:
        raise RuntimeError(res.stderr.strip() or f"ldbsearch falhou com código {res.returncode}.")
    return _parse_ldif_entries(res.stdout)


def _ldif_attr(attr: str, value: str) -> str:
    """Formata um par atributo/valor em LDIF (usa base64 quando há caracteres não-ASCII ou especiais)."""
    is_safe_ascii = (
        bool(value)
        and all(32 <= ord(ch) <= 126 for ch in value)
        and value[0] not in (" ", ":", "<")
        and not value.endswith(" ")
    )
    if is_safe_ascii:
        return f"{attr}: {value}"
    encoded = base64.b64encode(value.encode("utf-8")).decode("ascii")
    return f"{attr}:: {encoded}"


def _run_ldbmodify(ldif_text: str) -> None:
    """Executa ldbmodify contra /var/lib/samba/private/sam.ldb usando entrada LDIF via stdin."""
    sam_ldb = Path("/var/lib/samba/private/sam.ldb")
    if not sam_ldb.exists():
        raise RuntimeError("Samba 4 AD DC ainda não foi promovido neste servidor.")
    ldb_bin = shutil.which("ldbmodify") or "/usr/bin/ldbmodify"
    if not Path(ldb_bin).is_file():
        raise RuntimeError("Utilitário 'ldbmodify' (ldb-tools) não encontrado no servidor.")
    res = runner.run(
        [ldb_bin, "-H", str(sam_ldb)],
        input=ldif_text,
        capture_output=True,
        text=True,
        timeout=15,
        check=False,
    )
    if res.returncode != 0:
        err_msg = (res.stderr or res.stdout or "").strip()
        raise RuntimeError(err_msg or f"ldbmodify falhou com código {res.returncode}.")


def _get_ad_domain_info() -> tuple[str, str, str]:
    """Retorna (domainName, netbiosName, baseDn) reais do Samba 4 AD DC provisionado."""
    base_dn = ""
    domain_entries = _run_ldbsearch(["(objectClass=domainDNS)", "dn", "name"])
    if domain_entries:
        base_dn = (domain_entries[0].get("dn") or [""])[0].strip()

    if not base_dn:
        base_entries = _run_ldbsearch(["-s", "base", "(objectClass=*)", "defaultNamingContext"])
        if base_entries:
            vals = base_entries[0].get("defaultnamingcontext", [])
            if vals:
                base_dn = vals[0].strip()

    domain_name = ""
    netbios_name = ""
    smb_conf = Path("/etc/samba/smb.conf")
    if smb_conf.exists():
        for line in smb_conf.read_text(encoding="utf-8", errors="replace").splitlines():
            stripped = line.strip()
            if "=" not in stripped or stripped.startswith(("#", ";", "[")):
                continue
            k, v = [x.strip() for x in stripped.split("=", 1)]
            if k.lower() == "realm" and v:
                domain_name = v.lower()
            elif k.lower() == "workgroup" and v:
                netbios_name = v.upper()

    if not base_dn and domain_name:
        base_dn = ",".join(f"DC={part}" for part in domain_name.split(".") if part)

    if not base_dn:
        raise RuntimeError("Não foi possível identificar o domínio base (domainDNS) em sam.ldb.")

    dc_parts = [
        part.split("=", 1)[1].strip()
        for part in base_dn.split(",")
        if part.strip().upper().startswith("DC=") and "=" in part
    ]
    if not domain_name:
        domain_name = ".".join(dc_parts).lower() if dc_parts else base_dn
    if not netbios_name:
        netbios_name = dc_parts[0].upper() if dc_parts else "OPNSERVER"

    return domain_name, netbios_name, base_dn


def _format_samba_password_error(raw_err: str, fallback: str) -> str:
    """Traduz erros brutos de política de senha do Samba AD (0000052D / check_password_restrictions)."""
    lower = raw_err.lower()
    if "0000052d" in lower or "check_password_restrictions" in lower or "password does not meet" in lower:
        return (
            "A senha informada foi rejeitada pela política de complexidade do Samba 4 AD DC "
            "(utilize ao menos 7 caracteres combinando maiúsculas, minúsculas, números ou símbolos, "
            "sem repetir o nome ou logon do usuário)."
        )
    return raw_err or fallback


def _has_cannot_change_password_acl(samba_tool_bin: str | None, user_dn: str) -> bool:
    """Verifica via `samba-tool dsacl get` se há ACE Deny para User-Change-Password."""
    if not samba_tool_bin:
        return False
    res = runner.run(
        [
            samba_tool_bin,
            "dsacl",
            "get",
            "-H",
            "/var/lib/samba/private/sam.ldb",
            f"--objectdn={user_dn}",
        ],
        capture_output=True,
        text=True,
        timeout=15,
        check=False,
    )
    if res.returncode != 0:
        return False
    sddl_out = (res.stdout or "").lower()
    guid = "ab721a53-1e2f-11d0-9819-00aa0040529b"
    return (
        f"(od;;cr;{guid};;wd)" in sddl_out
        or f"(od;;cr;{guid};;ps)" in sddl_out
        or f"(od;;cr;{guid};;s-1-1-0)" in sddl_out
        or f"(od;;cr;{guid};;s-1-5-10)" in sddl_out
    )


def _local_utc_offset_hours() -> int:
    """Retorna o deslocamento UTC atual do servidor em horas inteiras (ex.: -3 para America/Sao_Paulo)."""
    offset = datetime.now().astimezone().utcoffset()
    return int(round(offset.total_seconds() / 3600)) if offset else 0


def _read_user_logon_hours_raw(clean_dn: str) -> bytes | None:
    """Lê os 21 bytes brutos do atributo binário logonHours sem passar por decodificação UTF-8."""
    sam_ldb = Path("/var/lib/samba/private/sam.ldb")
    if not sam_ldb.exists():
        return None
    ldb_bin = shutil.which("ldbsearch") or "/usr/bin/ldbsearch"
    if not Path(ldb_bin).is_file():
        return None
    res = runner.run(
        [ldb_bin, "-H", str(sam_ldb), "-b", clean_dn, "-s", "base", "(objectClass=user)", "logonHours"],
        capture_output=True,
        text=True,
        timeout=15,
        check=False,
    )
    if res.returncode != 0:
        return None
    unfolded: list[str] = []
    for line in res.stdout.splitlines():
        if line.startswith(" ") and unfolded:
            unfolded[-1] += line[1:]
        else:
            unfolded.append(line)
    for line in unfolded:
        if line.lower().startswith("logonhours:: "):
            b64_val = line.split(":: ", 1)[1].strip()
            try:
                raw = base64.b64decode(b64_val)
                if len(raw) == 21:
                    return raw
            except Exception:
                return None
    return None


def _decode_logon_hours(raw_bytes: bytes | None) -> list[bool]:
    """Converte 21 bytes UTC (SAMPR_LOGON_HOURS) em 168 booleanos no horário local (Dom 00h..Sáb 23h)."""
    if raw_bytes is None or len(raw_bytes) != 21:
        return [True] * 168
    offset_hours = _local_utc_offset_hours()
    result: list[bool] = []
    for local_idx in range(168):
        utc_idx = (local_idx - offset_hours) % 168
        allowed = bool(raw_bytes[utc_idx // 8] & (1 << (utc_idx % 8)))
        result.append(allowed)
    return result


def _encode_logon_hours(hours: list[bool]) -> bytes:
    """Converte 168 booleanos em horário local para 21 bytes UTC no formato logonHours do AD/Samba."""
    offset_hours = _local_utc_offset_hours()
    buf = bytearray(21)
    for local_idx in range(168):
        if hours[local_idx]:
            utc_idx = (local_idx - offset_hours) % 168
            buf[utc_idx // 8] |= 1 << (utc_idx % 8)
    return bytes(buf)


def _resolve_group_sam_by_dn(group_dn: str) -> str:
    entries = _run_ldbsearch(["-b", group_dn, "-s", "base", "(objectClass=group)", "sAMAccountName", "cn"])
    if not entries:
        return ""
    return ((entries[0].get("samaccountname") or entries[0].get("cn") or [""])[0]).strip()


def _resolve_primary_group(base_dn: str, primary_gid: str) -> dict[str, str] | None:
    if not primary_gid:
        primary_gid = "513"
    entries = _run_ldbsearch(
        ["-b", base_dn, "-s", "sub", f"(&(objectClass=group)(primaryGroupToken={primary_gid}))", "dn", "cn", "sAMAccountName"]
    )
    if entries:
        dn = (entries[0].get("dn") or [""])[0].strip()
        name = ((entries[0].get("cn") or entries[0].get("samaccountname") or [""])[0]).strip()
        if dn and name:
            return {"dn": dn, "name": name}
    if primary_gid == "513":
        return {"dn": f"CN=Domain Users,CN=Users,{base_dn}", "name": "Domain Users"}
    return None
