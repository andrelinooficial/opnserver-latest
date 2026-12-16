"""Handler de reconciliação de horários de logon (logonHours) no Samba AD."""

from __future__ import annotations

from datetime import datetime
from pathlib import Path

from opnauthd.core import runner
from opnauthd.dispatcher import action
from opnauthd.core.samba import (
    _decode_logon_hours,
    _get_ad_domain_info,
    _read_user_logon_hours_raw,
    _resolve_samba_tool,
    _run_ldbsearch,
)



def _reconcile_ad_logon_hours(raw_auto_disabled_sams: list[object]) -> dict[str, object]:
    """Reconcilia contas de usuário com logonHours no sam.ldb desativando/reativando conforme horário local."""
    try:
        sam_ldb = Path("/var/lib/samba/private/sam.ldb")
        if not sam_ldb.exists():
            return {
                "ok": True,
                "skipped": True,
                "autoDisabledSams": [],
                "disabledNow": [],
                "enabledNow": [],
            }

        samba_tool_bin = _resolve_samba_tool()
        if not samba_tool_bin:
            return {"ok": False, "error": "Utilitário samba-tool indisponível."}

        _, _, base_dn = _get_ad_domain_info()
        now_local = datetime.now().astimezone()
        ad_day = (now_local.weekday() + 1) % 7  # 0=Dom .. 6=Sáb
        local_idx = ad_day * 24 + now_local.hour

        auto_disabled_set = {
            str(item or "").strip().lower()
            for item in raw_auto_disabled_sams
            if str(item or "").strip()
        }
        next_auto_disabled: set[str] = set()
        disabled_now: list[str] = []
        enabled_now: list[str] = []
        seen_sams: set[str] = set()

        entries = _run_ldbsearch(
            [
                "-b",
                base_dn,
                "-s",
                "sub",
                "(&(objectClass=user)(!(objectClass=computer))(logonHours=*))",
                "dn",
                "cn",
                "sAMAccountName",
                "userAccountControl",
                "isCriticalSystemObject",
            ]
        )

        for entry in entries:
            dn = (entry.get("dn") or [""])[0].strip()
            sam = (entry.get("samaccountname") or [""])[0].strip()
            cn = (entry.get("cn") or [""])[0].strip()
            if not dn or not sam:
                continue

            sam_low = sam.lower()
            seen_sams.add(sam_low)
            lower_dn = dn.lower()
            is_critical = (entry.get("iscriticalsystemobject") or [""])[0].strip().upper() == "TRUE"
            if (
                is_critical
                or sam_low in {"administrator", "guest", "krbtgt"}
                or cn.lower() in {"administrator", "guest", "krbtgt"}
                or sam_low.startswith("dns-")
                or f",cn=builtin,{base_dn.lower()}" in lower_dn
                or f",ou=domain controllers,{base_dn.lower()}" in lower_dn
            ):
                continue

            raw_lh = _read_user_logon_hours_raw(dn)
            hours_bool = _decode_logon_hours(raw_lh)
            is_allowed_now = bool(hours_bool[local_idx])

            uac_raw = (entry.get("useraccountcontrol") or ["512"])[0].strip()
            try:
                uac = int(uac_raw)
            except ValueError:
                uac = 512
            is_enabled = (uac & 0x2) == 0

            if not is_allowed_now:
                if is_enabled:
                    res = runner.run(
                        [samba_tool_bin, "user", "disable", sam],
                        capture_output=True,
                        text=True,
                        timeout=15,
                        check=False,
                    )
                    if res.returncode == 0:
                        next_auto_disabled.add(sam_low)
                        disabled_now.append(sam)
                elif sam_low in auto_disabled_set:
                    next_auto_disabled.add(sam_low)
            else:
                if not is_enabled and sam_low in auto_disabled_set:
                    res = runner.run(
                        [samba_tool_bin, "user", "enable", sam],
                        capture_output=True,
                        text=True,
                        timeout=15,
                        check=False,
                    )
                    if res.returncode == 0:
                        enabled_now.append(sam)
                    else:
                        next_auto_disabled.add(sam_low)

        # Se um usuário marcado no agendador teve logonHours removido (24/7 liberado), reativa automaticamente
        for orphan_sam in sorted(auto_disabled_set - seen_sams):
            orphan_entries = _run_ldbsearch(
                [
                    "-b",
                    base_dn,
                    "-s",
                    "sub",
                    f"(&(objectClass=user)(!(objectClass=computer))(sAMAccountName={_ldap_escape(orphan_sam)}))",
                    "dn",
                    "userAccountControl",
                ]
            )
            if not orphan_entries:
                continue
            uac_raw = (orphan_entries[0].get("useraccountcontrol") or ["512"])[0].strip()
            try:
                uac = int(uac_raw)
            except ValueError:
                uac = 512
            if (uac & 0x2) != 0:
                res = runner.run(
                    [samba_tool_bin, "user", "enable", orphan_sam],
                    capture_output=True,
                    text=True,
                    timeout=15,
                    check=False,
                )
                if res.returncode == 0:
                    enabled_now.append(orphan_sam)
                else:
                    next_auto_disabled.add(orphan_sam)

        return {
            "ok": True,
            "skipped": False,
            "autoDisabledSams": sorted(next_auto_disabled),
            "disabledNow": disabled_now,
            "enabledNow": enabled_now,
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}



# ---------------------------------------------------------------------------
# Registro de ações — AD Logon Hours
# ---------------------------------------------------------------------------


@action("reconcile_ad_logon_hours", domain="samba_ad", mutating=True, max_bytes=32768)
def handle_reconcile_ad_logon_hours(req: dict) -> dict:
    return _reconcile_ad_logon_hours(
        req.get("auto_disabled_sams") if isinstance(req.get("auto_disabled_sams"), list) else []
    )
