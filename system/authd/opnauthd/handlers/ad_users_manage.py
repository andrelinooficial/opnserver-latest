"""Handler de consulta, atualização, senha, status e movimentação de usuários no Samba AD."""

from __future__ import annotations

import base64
import re
import shutil
from datetime import datetime, timedelta, timezone
from pathlib import Path

from opnauthd.core import runner
from opnauthd.dispatcher import action
from opnauthd.core.samba import (
    _decode_logon_hours,
    _encode_logon_hours,
    _format_samba_password_error,
    _get_ad_domain_info,
    _has_cannot_change_password_acl,
    _ldif_attr,
    _read_user_logon_hours_raw,
    _resolve_group_sam_by_dn,
    _resolve_primary_group,
    _resolve_samba_tool,
    _run_ldbmodify,
    _run_ldbsearch,
)



def _get_ad_user_details(raw_dn: str) -> dict[str, object]:
    """Lê atributos detalhados de um usuário real no Samba 4 AD DC."""
    try:
        domain_name, netbios_name, base_dn = _get_ad_domain_info()
        clean_dn = raw_dn.strip()
        if not clean_dn or not clean_dn.lower().endswith(f",{base_dn.lower()}"):
            return {"ok": False, "error": "Distinguished Name do usuário fora do domínio."}

        entries = _run_ldbsearch(
            [
                "-b",
                clean_dn,
                "-s",
                "base",
                "(&(objectClass=user)(!(objectClass=computer)))",
                "dn",
                "cn",
                "givenName",
                "initials",
                "sn",
                "displayName",
                "description",
                "physicalDeliveryOfficeName",
                "telephoneNumber",
                "mail",
                "wWWHomePage",
                "userPrincipalName",
                "sAMAccountName",
                "userAccountControl",
                "pwdLastSet",
                "lockoutTime",
                "profilePath",
                "scriptPath",
                "homeDirectory",
                "homeDrive",
                "memberOf",
                "primaryGroupID",
                "accountExpires",
            ]
        )
        if not entries:
            return {"ok": False, "error": "Usuário não encontrado no Samba 4 AD DC."}

        entry = entries[0]
        cn_val = (entry.get("cn") or [""])[0].strip()
        sam = (entry.get("samaccountname") or [""])[0].strip()
        upn = (entry.get("userprincipalname") or [""])[0].strip()
        logon_prefix = upn.split("@", 1)[0] if "@" in upn else (upn or sam)
        upn_suffix = upn.split("@", 1)[1] if "@" in upn else domain_name

        uac_raw = (entry.get("useraccountcontrol") or ["0"])[0].strip()
        try:
            uac = int(uac_raw)
        except ValueError:
            uac = 0

        pwd_last_set = (entry.get("pwdlastset") or [""])[0].strip()
        lockout_raw = (entry.get("lockouttime") or ["0"])[0].strip()
        try:
            lockout_time = int(lockout_raw)
        except ValueError:
            lockout_time = 0

        samba_tool_bin = _resolve_samba_tool()
        cannot_change = _has_cannot_change_password_acl(samba_tool_bin, clean_dn)
        logon_hours = _decode_logon_hours(_read_user_logon_hours_raw(clean_dn))

        primary_gid = (entry.get("primarygroupid") or ["513"])[0].strip()
        primary_group = _resolve_primary_group(base_dn, primary_gid)

        acct_exp_raw = (entry.get("accountexpires") or ["0"])[0].strip()
        try:
            acct_exp_val = int(acct_exp_raw)
        except ValueError:
            acct_exp_val = 0
        if acct_exp_val <= 0 or acct_exp_val >= 9223372036854775807:
            acct_exp_never = True
            acct_exp_date = ""
        else:
            unix_ts = (acct_exp_val / 10_000_000) - 11644473600
            local_dt = datetime.fromtimestamp(unix_ts, tz=timezone.utc).astimezone()
            if local_dt.hour == 0 and local_dt.minute == 0 and local_dt.second == 0:
                acct_exp_date = (local_dt - timedelta(days=1)).strftime("%Y-%m-%d")
            else:
                acct_exp_date = local_dt.strftime("%Y-%m-%d")
            acct_exp_never = False
        member_of_groups: list[dict[str, object]] = []
        if primary_group:
            member_of_groups.append(
                {
                    "dn": primary_group["dn"],
                    "name": primary_group["name"],
                    "isPrimary": True,
                }
            )
        for grp_dn in entry.get("memberof") or []:
            clean_grp_dn = grp_dn.strip()
            if not clean_grp_dn:
                continue
            if primary_group and clean_grp_dn.lower() == primary_group["dn"].lower():
                continue
            grp_name = clean_grp_dn.split(",", 1)[0]
            if grp_name.upper().startswith("CN="):
                grp_name = grp_name[3:]
            member_of_groups.append(
                {
                    "dn": clean_grp_dn,
                    "name": grp_name,
                    "isPrimary": False,
                }
            )

        return {
            "ok": True,
            "dn": clean_dn,
            "cn": cn_val,
            "domainName": upn_suffix,
            "netbiosName": netbios_name,
            "firstName": (entry.get("givenname") or [""])[0],
            "initials": (entry.get("initials") or [""])[0],
            "lastName": (entry.get("sn") or [""])[0],
            "displayName": (entry.get("displayname") or [""])[0] or cn_val,
            "description": (entry.get("description") or [""])[0],
            "office": (entry.get("physicaldeliveryofficename") or [""])[0],
            "telephone": (entry.get("telephonenumber") or [""])[0],
            "email": (entry.get("mail") or [""])[0],
            "webPage": (entry.get("wwwhomepage") or [""])[0],
            "userLogonName": logon_prefix,
            "samAccountName": sam,
            "mustChangePassword": pwd_last_set == "0",
            "cannotChangePassword": cannot_change,
            "passwordNeverExpires": (uac & 0x10000) != 0,
            "accountDisabled": (uac & 0x2) != 0,
            "isLockedOut": lockout_time > 0 or (uac & 0x10) != 0,
            "logonHours": logon_hours,
            "profilePath": (entry.get("profilepath") or [""])[0],
            "scriptPath": (entry.get("scriptpath") or [""])[0],
            "homeDirectory": (entry.get("homedirectory") or [""])[0],
            "homeDrive": (entry.get("homedrive") or [""])[0],
            "primaryGroupName": primary_group["name"] if primary_group else "Domain Users",
            "memberOfGroups": member_of_groups,
            "accountExpiresNever": acct_exp_never,
            "accountExpiresDate": acct_exp_date,
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _update_ad_user(req: dict[str, object]) -> dict[str, object]:
    """Atualiza atributos das abas Geral e Conta de um usuário real no Samba 4 AD DC."""
    try:
        domain_name, _, base_dn = _get_ad_domain_info()
        clean_dn = str(req.get("dn", "")).strip()
        if not clean_dn or not clean_dn.lower().endswith(f",{base_dn.lower()}"):
            return {"ok": False, "error": "Distinguished Name do usuário fora do domínio."}

        entries = _run_ldbsearch(
            [
                "-b",
                clean_dn,
                "-s",
                "base",
                "(&(objectClass=user)(!(objectClass=computer)))",
                "dn",
                "cn",
                "givenName",
                "initials",
                "sn",
                "displayName",
                "description",
                "physicalDeliveryOfficeName",
                "telephoneNumber",
                "mail",
                "wWWHomePage",
                "userPrincipalName",
                "sAMAccountName",
                "userAccountControl",
                "pwdLastSet",
                "lockoutTime",
                "profilePath",
                "scriptPath",
                "homeDirectory",
                "homeDrive",
                "memberOf",
                "primaryGroupID",
                "accountExpires",
            ]
        )
        if not entries:
            return {"ok": False, "error": "Usuário não encontrado no Samba 4 AD DC."}

        entry = entries[0]
        current_sam = (entry.get("samaccountname") or [""])[0].strip()
        current_upn = (entry.get("userprincipalname") or [""])[0].strip()
        current_uac_raw = (entry.get("useraccountcontrol") or ["512"])[0].strip()
        try:
            current_uac = int(current_uac_raw)
        except ValueError:
            current_uac = 512
        current_pwd_last_set = (entry.get("pwdlastset") or [""])[0].strip()

        new_sam = str(req.get("samAccountName", current_sam)).strip()
        if not re.match(r"^[a-zA-Z0-9][a-zA-Z0-9._-]{0,19}$", new_sam):
            return {
                "ok": False,
                "error": "O nome de logon (pré-Windows 2000) deve iniciar com letra ou número e ter até 20 caracteres ('.', '_' ou '-').",
            }

        is_protected_sam = current_sam.lower() in {"administrator", "guest", "krbtgt"}
        if is_protected_sam and new_sam.lower() != current_sam.lower():
            return {
                "ok": False,
                "error": f"Não é permitido alterar o logon da conta protegida '{current_sam}'.",
            }

        new_logon = str(req.get("userLogonName", "")).strip() or new_sam
        if not re.match(r"^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$", new_logon):
            return {"ok": False, "error": "Nome de logon do usuário inválido (use apenas letras, números, '.', '_' ou '-')."}

        upn_domain = current_upn.split("@", 1)[1] if "@" in current_upn else domain_name
        new_upn = f"{new_logon}@{upn_domain}"

        if new_sam.lower() != current_sam.lower():
            dup_sam = _run_ldbsearch(["-b", base_dn, "-s", "sub", f"(sAMAccountName={new_sam})", "dn"])
            if dup_sam and (dup_sam[0].get("dn") or [""])[0].strip().lower() != clean_dn.lower():
                return {"ok": False, "error": f"Já existe uma conta com o logon '{new_sam}' no domínio."}

        if new_upn.lower() != current_upn.lower():
            dup_upn = _run_ldbsearch(["-b", base_dn, "-s", "sub", f"(userPrincipalName={new_upn})", "dn"])
            if dup_upn and (dup_upn[0].get("dn") or [""])[0].strip().lower() != clean_dn.lower():
                return {"ok": False, "error": f"Já existe uma conta com o UPN '{new_upn}' no domínio."}

        must_change = bool(req.get("mustChangePassword", False))
        cannot_change = bool(req.get("cannotChangePassword", False))
        pwd_never_expires = bool(req.get("passwordNeverExpires", False))
        account_disabled = bool(req.get("accountDisabled", False))
        unlock_account = bool(req.get("unlockAccount", False))

        if must_change and (cannot_change or pwd_never_expires):
            return {
                "ok": False,
                "error": "A opção 'O usuário deve alterar a senha no próximo logon' não pode ser combinada com 'Não pode alterar a senha' ou 'A senha nunca expira'.",
            }

        if current_sam.lower() == "administrator" and account_disabled:
            return {
                "ok": False,
                "error": "Não é permitido desabilitar a conta interna Administrator.",
            }

        raw_profile_path = str(req.get("profilePath", "")).strip()
        raw_script_path = str(req.get("scriptPath", "")).strip()
        raw_home_dir = str(req.get("homeDirectory", "")).strip()
        raw_home_drive = str(req.get("homeDrive", "")).strip().upper()

        # Expansão de %username% igual ao comportamento nativo do Windows Server ADUC
        def _expand_username(val: str) -> str:
            return re.sub(r"%username%", new_sam, val, flags=re.IGNORECASE)

        profile_path = _expand_username(raw_profile_path)
        script_path = _expand_username(raw_script_path)
        home_dir = _expand_username(raw_home_dir)
        home_drive = raw_home_drive

        def _has_unsafe_path_chars(val: str) -> bool:
            if any(ord(c) < 32 for c in val):
                return True
            if any(ch in val for ch in ('"', "<", ">", "|", "*", "?")):
                return True
            parts = re.split(r"[\\/]+", val)
            return any(p == ".." for p in parts)

        if profile_path:
            if _has_unsafe_path_chars(profile_path) or not re.match(r"^\\\\[^\\]+\\[^\\]+", profile_path):
                return {
                    "ok": False,
                    "error": "Caminho do perfil inválido. Utilize um caminho UNC válido (ex.: \\\\servidor\\perfis\\usuario).",
                }

        if script_path:
            if (
                _has_unsafe_path_chars(script_path)
                or script_path.startswith(("\\", "/"))
                or ":" in script_path
            ):
                return {
                    "ok": False,
                    "error": "Script de logon inválido. Informe apenas o caminho relativo ao compartilhamento NETLOGON (ex.: logon.bat).",
                }

        if not home_dir:
            home_drive = ""
        else:
            if _has_unsafe_path_chars(home_dir):
                return {"ok": False, "error": "Caminho da pasta base inválido."}
            if home_drive:
                if not re.match(r"^[D-Z]:$", home_drive):
                    return {"ok": False, "error": "Unidade de rede inválida para pasta base (use D: até Z:)."}
                if not re.match(r"^\\\\[^\\]+\\[^\\]+", home_dir):
                    return {
                        "ok": False,
                        "error": "Ao conectar uma unidade de rede na pasta base, informe um caminho UNC válido (ex.: \\\\servidor\\home\\usuario).",
                    }
            else:
                is_unc = bool(re.match(r"^\\\\[^\\]+\\[^\\]+", home_dir))
                is_win_local = bool(re.match(r"^[A-Za-z]:\\", home_dir))
                if not is_unc and not is_win_local:
                    return {
                        "ok": False,
                        "error": "Caminho local da pasta base inválido (ex.: C:\\Dados ou \\\\servidor\\pasta).",
                    }

        attr_map = [
            ("givenName", "givenname", str(req.get("firstName", "")).strip()),
            ("initials", "initials", str(req.get("initials", "")).strip()[:6]),
            ("sn", "sn", str(req.get("lastName", "")).strip()),
            ("displayName", "displayname", str(req.get("displayName", "")).strip()),
            ("description", "description", str(req.get("description", "")).strip()),
            ("physicalDeliveryOfficeName", "physicaldeliveryofficename", str(req.get("office", "")).strip()),
            ("telephoneNumber", "telephonenumber", str(req.get("telephone", "")).strip()),
            ("mail", "mail", str(req.get("email", "")).strip()),
            ("wWWHomePage", "wwwhomepage", str(req.get("webPage", "")).strip()),
            ("userPrincipalName", "userprincipalname", new_upn),
            ("sAMAccountName", "samaccountname", new_sam),
            ("profilePath", "profilepath", profile_path),
            ("scriptPath", "scriptpath", script_path),
            ("homeDirectory", "homedirectory", home_dir),
            ("homeDrive", "homedrive", home_drive),
        ]

        ldif_ops: list[str] = []
        for ldap_attr, entry_key, new_val in attr_map:
            old_val = (entry.get(entry_key) or [""])[0]
            if new_val == old_val:
                continue
            if new_val:
                ldif_ops.append(f"replace: {ldap_attr}\n{_ldif_attr(ldap_attr, new_val)}")
            elif old_val:
                ldif_ops.append(f"delete: {ldap_attr}")

        # Atualiza flags de userAccountControl (DONT_EXPIRE_PASSWD 0x10000 e ACCOUNTDISABLE 0x2)
        new_uac = current_uac
        if pwd_never_expires:
            new_uac |= 0x10000
        else:
            new_uac &= ~0x10000

        if account_disabled:
            new_uac |= 0x2
        else:
            new_uac &= ~0x2

        if new_uac != current_uac:
            ldif_ops.append(f"replace: userAccountControl\nuserAccountControl: {new_uac}")

        # Atualiza pwdLastSet conforme "O usuário deve alterar a senha no próximo logon"
        if must_change and current_pwd_last_set != "0":
            ldif_ops.append("replace: pwdLastSet\npwdLastSet: 0")
        elif not must_change and current_pwd_last_set == "0":
            ldif_ops.append("replace: pwdLastSet\npwdLastSet: -1")

        if unlock_account:
            ldif_ops.append("replace: lockoutTime\nlockoutTime: 0")

        acct_exp_never = bool(req.get("accountExpiresNever", True))
        acct_exp_date = str(req.get("accountExpiresDate", "")).strip()
        current_exp_raw = (entry.get("accountexpires") or ["0"])[0].strip()
        try:
            current_exp_int = int(current_exp_raw)
        except ValueError:
            current_exp_int = 0

        if not acct_exp_never:
            if is_protected_sam or current_sam.lower().startswith("dns-"):
                return {
                    "ok": False,
                    "error": f"Não é permitido definir data de vencimento para a conta protegida '{current_sam}'.",
                }
            if not re.match(r"^\d{4}-\d{2}-\d{2}$", acct_exp_date):
                return {"ok": False, "error": "Data de vencimento da conta inválida (use AAAA-MM-DD)."}
            try:
                parsed_day = datetime.strptime(acct_exp_date, "%Y-%m-%d")
            except ValueError:
                return {"ok": False, "error": "Data de vencimento da conta inválida."}
            local_tz = datetime.now().astimezone().tzinfo
            end_of_day_local = (parsed_day + timedelta(days=1)).replace(
                hour=0, minute=0, second=0, microsecond=0, tzinfo=local_tz
            )
            end_of_day_utc = end_of_day_local.astimezone(timezone.utc)
            target_filetime = int((end_of_day_utc.timestamp() + 11644473600) * 10_000_000)
            if current_exp_int != target_filetime:
                ldif_ops.append(f"replace: accountExpires\naccountExpires: {target_filetime}")
        else:
            if current_exp_int not in (0, 9223372036854775807):
                ldif_ops.append("replace: accountExpires\naccountExpires: 0")

        raw_logon_hours = req.get("logonHours")
        if isinstance(raw_logon_hours, list) and len(raw_logon_hours) == 168:
            hours_bool = [bool(item) for item in raw_logon_hours]
            cur_lh_bytes = _read_user_logon_hours_raw(clean_dn)
            if all(hours_bool):
                if cur_lh_bytes is not None:
                    ldif_ops.append("delete: logonHours")
            else:
                new_lh_bytes = _encode_logon_hours(hours_bool)
                if cur_lh_bytes != new_lh_bytes:
                    lh_b64 = base64.b64encode(new_lh_bytes).decode("ascii")
                    ldif_ops.append(f"replace: logonHours\nlogonHours:: {lh_b64}")

        if ldif_ops:
            ldif_body = "\n-\n".join(ldif_ops)
            ldif_payload = f"{_ldif_attr('dn', clean_dn)}\nchangetype: modify\n{ldif_body}\n"
            _run_ldbmodify(ldif_payload)

        # Atualiza ACL de "O usuário não pode alterar a senha" se houve mudança
        samba_tool_bin = _resolve_samba_tool()
        if samba_tool_bin:
            currently_cannot = _has_cannot_change_password_acl(samba_tool_bin, clean_dn)
            change_pwd_guid = "ab721a53-1e2f-11d0-9819-00aa0040529b"
            if cannot_change and not currently_cannot:
                for trustee in ("WD", "PS"):
                    acl_res = runner.run(
                        [
                            samba_tool_bin,
                            "dsacl",
                            "set",
                            "-H",
                            "/var/lib/samba/private/sam.ldb",
                            "--action=deny",
                            f"--objectdn={clean_dn}",
                            f"--sddl=(OD;;CR;{change_pwd_guid};;{trustee})",
                        ],
                        capture_output=True,
                        text=True,
                        timeout=15,
                        check=False,
                    )
                    if acl_res.returncode != 0:
                        err_msg = (acl_res.stderr or acl_res.stdout or "").strip()
                        return {
                            "ok": False,
                            "error": err_msg or f"Falha ao aplicar restrição de alteração de senha ({trustee}).",
                        }
            elif not cannot_change and currently_cannot:
                for trustee in ("WD", "PS"):
                    runner.run(
                        [
                            samba_tool_bin,
                            "dsacl",
                            "delete",
                            "-H",
                            "/var/lib/samba/private/sam.ldb",
                            f"--objectdn={clean_dn}",
                            f"--sddl=(OD;;CR;{change_pwd_guid};;{trustee})",
                        ],
                        capture_output=True,
                        text=True,
                        timeout=15,
                        check=False,
                    )

        # Atualiza participação em grupos (Membro de) se fornecido
        raw_member_of_dns = req.get("memberOfDns")
        if isinstance(raw_member_of_dns, list):
            if not samba_tool_bin:
                return {"ok": False, "error": "Binário 'samba-tool' não encontrado para atualizar grupos."}
            primary_gid = (entry.get("primarygroupid") or ["513"])[0].strip()
            primary_group = _resolve_primary_group(base_dn, primary_gid)
            primary_dn_lower = primary_group["dn"].lower() if primary_group else ""

            current_group_dns = {
                g.strip().lower(): g.strip()
                for g in (entry.get("memberof") or [])
                if g.strip() and g.strip().lower() != primary_dn_lower
            }
            desired_group_dns: dict[str, str] = {}
            for raw_g in raw_member_of_dns:
                g_dn = str(raw_g).strip()
                if not g_dn or not g_dn.lower().endswith(f",{base_dn.lower()}"):
                    continue
                if g_dn.lower() == primary_dn_lower:
                    continue
                desired_group_dns[g_dn.lower()] = g_dn

            to_add = [dn for k, dn in desired_group_dns.items() if k not in current_group_dns]
            to_remove = [dn for k, dn in current_group_dns.items() if k not in desired_group_dns]

            for grp_dn in to_add:
                grp_sam = _resolve_group_sam_by_dn(grp_dn)
                if not grp_sam:
                    return {"ok": False, "error": f"Grupo '{grp_dn}' não encontrado no Samba 4 AD DC."}
                add_res = runner.run(
                    [samba_tool_bin, "group", "addmembers", grp_sam, new_sam],
                    capture_output=True,
                    text=True,
                    timeout=15,
                    check=False,
                )
                if add_res.returncode != 0:
                    err_msg = (add_res.stderr or add_res.stdout or "").strip()
                    return {"ok": False, "error": err_msg or f"Falha ao adicionar usuário ao grupo '{grp_sam}'."}

            for grp_dn in to_remove:
                grp_sam = _resolve_group_sam_by_dn(grp_dn)
                if not grp_sam:
                    continue
                rem_res = runner.run(
                    [samba_tool_bin, "group", "removemembers", grp_sam, new_sam],
                    capture_output=True,
                    text=True,
                    timeout=15,
                    check=False,
                )
                if rem_res.returncode != 0:
                    err_msg = (rem_res.stderr or rem_res.stdout or "").strip()
                    return {"ok": False, "error": err_msg or f"Falha ao remover usuário do grupo '{grp_sam}'."}

        return _get_ad_user_details(clean_dn)
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _reset_ad_user_password(
    *,
    raw_dn: str,
    new_password: str,
    must_change_password: bool,
    unlock_account: bool,
) -> dict[str, object]:
    """Redefine a senha de um usuário real no Samba 4 AD DC com validações de segurança."""
    try:
        _, _, base_dn = _get_ad_domain_info()
        clean_dn = raw_dn.strip()
        lower_dn = clean_dn.lower()

        if not clean_dn or not lower_dn.endswith(f",{base_dn.lower()}"):
            return {"ok": False, "error": "Distinguished Name do usuário fora do domínio."}

        if f",ou=domain controllers,{base_dn.lower()}" in lower_dn or f",cn=builtin,{base_dn.lower()}" in lower_dn:
            return {
                "ok": False,
                "error": "Não é permitido redefinir a senha de contas internas ou de Controladores de Domínio.",
            }

        if not new_password or "\x00" in new_password or "\n" in new_password or "\r" in new_password:
            return {"ok": False, "error": "Nova senha inválida."}

        entries = _run_ldbsearch(
            [
                "-b",
                clean_dn,
                "-s",
                "base",
                "(&(objectClass=user)(!(objectClass=computer)))",
                "dn",
                "cn",
                "sAMAccountName",
                "userAccountControl",
            ]
        )
        if not entries:
            return {"ok": False, "error": "Usuário não encontrado no Samba 4 AD DC."}

        entry = entries[0]
        user_cn = (entry.get("cn") or [""])[0].strip()
        user_sam = (entry.get("samaccountname") or [""])[0].strip()
        uac_raw = (entry.get("useraccountcontrol") or ["0"])[0].strip()
        try:
            uac = int(uac_raw)
        except ValueError:
            uac = 0

        if (
            user_sam.lower() in {"krbtgt", "guest"}
            or user_cn.lower() in {"krbtgt", "guest"}
            or user_sam.lower().startswith("dns-")
        ):
            return {
                "ok": False,
                "error": f"A conta protegida '{user_sam or user_cn}' não pode ter a senha redefinida por esta interface.",
            }

        samba_tool_bin = _resolve_samba_tool()
        if not samba_tool_bin:
            return {"ok": False, "error": "Binário 'samba-tool' não encontrado no servidor."}

        if must_change_password:
            if (uac & 0x10000) != 0:
                return {
                    "ok": False,
                    "error": "Não é possível exigir troca de senha no próximo logon porque a opção 'A senha nunca expira' está ativa nesta conta.",
                }
            if _has_cannot_change_password_acl(samba_tool_bin, clean_dn):
                return {
                    "ok": False,
                    "error": "Não é possível exigir troca de senha no próximo logon porque a opção 'O usuário não pode alterar a senha' está ativa nesta conta.",
                }

        target_name = user_sam or user_cn
        cmd = [
            samba_tool_bin,
            "user",
            "setpassword",
            target_name,
            f"--newpassword={new_password}",
        ]
        if must_change_password:
            cmd.append("--must-change-at-next-login")

        res = runner.run(cmd, capture_output=True, text=True, timeout=20, check=False)
        if res.returncode != 0:
            err_msg = (res.stderr or res.stdout or "").strip()
            return {
                "ok": False,
                "error": _format_samba_password_error(
                    err_msg, f"samba-tool user setpassword falhou (código {res.returncode})."
                ),
            }

        if unlock_account:
            _run_ldbmodify(f"{_ldif_attr('dn', clean_dn)}\nchangetype: modify\nreplace: lockoutTime\nlockoutTime: 0\n")

        return {
            "ok": True,
            "dn": clean_dn,
            "samAccountName": user_sam,
            "name": user_cn or target_name,
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _set_ad_user_status(*, raw_dn: str, enabled: bool) -> dict[str, object]:
    """Ativa ou desativa rapidamente uma conta de usuário real no Samba 4 AD DC."""
    try:
        _, _, base_dn = _get_ad_domain_info()
        clean_dn = raw_dn.strip()
        lower_dn = clean_dn.lower()

        if not clean_dn or not lower_dn.endswith(f",{base_dn.lower()}"):
            return {"ok": False, "error": "Distinguished Name do usuário fora do domínio."}

        if f",ou=domain controllers,{base_dn.lower()}" in lower_dn or f",cn=builtin,{base_dn.lower()}" in lower_dn:
            return {
                "ok": False,
                "error": "Não é permitido alterar o estado de contas internas ou de Controladores de Domínio.",
            }

        entries = _run_ldbsearch(
            [
                "-b",
                clean_dn,
                "-s",
                "base",
                "(&(objectClass=user)(!(objectClass=computer)))",
                "dn",
                "cn",
                "sAMAccountName",
                "userAccountControl",
            ]
        )
        if not entries:
            return {"ok": False, "error": "Usuário não encontrado no Samba 4 AD DC."}

        entry = entries[0]
        user_cn = (entry.get("cn") or [""])[0].strip()
        user_sam = (entry.get("samaccountname") or [""])[0].strip()

        if user_sam.lower() == "krbtgt" or user_cn.lower() == "krbtgt" or user_sam.lower().startswith("dns-"):
            return {
                "ok": False,
                "error": f"A conta protegida '{user_sam or user_cn}' não pode ter o status alterado.",
            }

        if not enabled and (user_sam.lower() == "administrator" or user_cn.lower() == "administrator"):
            return {
                "ok": False,
                "error": "Não é permitido desabilitar a conta interna Administrator.",
            }

        samba_tool_bin = _resolve_samba_tool()
        target_name = user_sam or user_cn
        if samba_tool_bin and target_name:
            subcmd = "enable" if enabled else "disable"
            res = runner.run(
                [samba_tool_bin, "user", subcmd, target_name],
                capture_output=True,
                text=True,
                timeout=15,
                check=False,
            )
            if res.returncode != 0:
                err_msg = (res.stderr or res.stdout or "").strip()
                return {
                    "ok": False,
                    "error": err_msg or f"samba-tool user {subcmd} falhou (código {res.returncode}).",
                }
        else:
            uac_raw = (entry.get("useraccountcontrol") or ["512"])[0].strip()
            try:
                uac = int(uac_raw)
            except ValueError:
                uac = 512
            new_uac = (uac & ~0x2) if enabled else (uac | 0x2)
            _run_ldbmodify(f"{_ldif_attr('dn', clean_dn)}\nchangetype: modify\nreplace: userAccountControl\nuserAccountControl: {new_uac}\n")

        verify_entries = _run_ldbsearch(
            ["-b", clean_dn, "-s", "base", "(objectClass=user)", "userAccountControl"]
        )
        verified_uac = int((verify_entries[0].get("useraccountcontrol") or ["0"])[0]) if verify_entries else 0
        is_now_enabled = (verified_uac & 0x2) == 0
        if is_now_enabled != enabled:
            return {
                "ok": False,
                "error": "O comando foi executado, mas o atributo userAccountControl não refletiu o novo status no sam.ldb.",
            }

        return {
            "ok": True,
            "dn": clean_dn,
            "samAccountName": user_sam,
            "name": user_cn or target_name,
            "enabled": is_now_enabled,
            "userAccountControl": verified_uac,
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _move_ad_user(raw_dn: str, raw_target_ou_dn: str) -> dict[str, object]:
    """Move um usuário real do Samba 4 AD DC para uma OU ou para o contêiner padrão Users."""
    try:
        _, _, base_dn = _get_ad_domain_info()
        clean_dn = raw_dn.strip()
        target_ou = raw_target_ou_dn.strip()
        lower_dn = clean_dn.lower()
        lower_target = target_ou.lower()

        if not clean_dn or not lower_dn.endswith(f",{base_dn.lower()}"):
            return {"ok": False, "error": "Distinguished Name do usuário fora do domínio."}

        if f",ou=domain controllers,{base_dn.lower()}" in lower_dn or f",cn=builtin,{base_dn.lower()}" in lower_dn:
            return {
                "ok": False,
                "error": "Não é permitido mover contas internas ou de Controladores de Domínio.",
            }

        is_valid_ou = target_ou.upper().startswith("OU=") and lower_target.endswith(f",{base_dn.lower()}")
        is_users_container = lower_target == f"cn=users,{base_dn.lower()}"
        if not is_valid_ou and not is_users_container:
            return {
                "ok": False,
                "error": "O destino deve ser uma Unidade Organizacional (OU) válida ou a pasta padrão Users.",
            }

        if lower_target == f"ou=domain controllers,{base_dn.lower()}":
            return {
                "ok": False,
                "error": "Não é permitido mover contas de usuário comuns para a OU crítica 'Domain Controllers'.",
            }

        user_entries = _run_ldbsearch(
            [
                "-b",
                clean_dn,
                "-s",
                "base",
                "(&(objectClass=user)(!(objectClass=computer)))",
                "dn",
                "cn",
                "sAMAccountName",
                "isCriticalSystemObject",
            ]
        )
        if not user_entries:
            return {"ok": False, "error": "Usuário não encontrado no Samba 4 AD DC."}

        entry = user_entries[0]
        user_cn = (entry.get("cn") or [""])[0].strip()
        user_sam = (entry.get("samaccountname") or [""])[0].strip()
        is_critical = (entry.get("iscriticalsystemobject") or [""])[0].strip().upper() == "TRUE"
        if (
            is_critical
            or user_sam.lower() in {"administrator", "guest", "krbtgt"}
            or user_cn.lower() in {"administrator", "guest", "krbtgt"}
            or user_sam.lower().startswith("dns-")
        ):
            return {
                "ok": False,
                "error": f"A conta protegida '{user_sam or user_cn}' não pode ser movida.",
            }

        target_entries = _run_ldbsearch(
            [
                "-b",
                target_ou,
                "-s",
                "base",
                "(|(objectClass=organizationalUnit)(objectClass=container))",
                "dn",
            ]
        )
        if not target_entries:
            return {"ok": False, "error": "Unidade Organizacional ou pasta Users de destino não encontrada."}

        current_parent = clean_dn.split(",", 1)[1] if "," in clean_dn else ""
        if current_parent.lower() == lower_target:
            return {"ok": False, "error": "O usuário já está nesta localização."}

        rdn = clean_dn.split(",", 1)[0]
        new_dn = f"{rdn},{target_ou}"

        samba_tool_bin = _resolve_samba_tool()
        target_name = user_sam or user_cn
        suffix = f",{base_dn}"
        relative_target = (
            target_ou[: -len(suffix)]
            if lower_target.endswith(suffix.lower())
            else target_ou
        )
        if samba_tool_bin and target_name:
            res = runner.run(
                [samba_tool_bin, "user", "move", target_name, relative_target],
                capture_output=True,
                text=True,
                timeout=20,
                check=False,
            )
            if res.returncode == 0:
                return {
                    "ok": True,
                    "oldDn": clean_dn,
                    "newDn": new_dn,
                    "targetOuDn": target_ou,
                    "name": user_cn or target_name,
                }

        ldbrename_bin = shutil.which("ldbrename") or "/usr/bin/ldbrename"
        if not Path(ldbrename_bin).is_file():
            return {"ok": False, "error": "Falha ao mover usuário: samba-tool/ldbrename indisponível."}

        ren_res = runner.run(
            [ldbrename_bin, "-H", "/var/lib/samba/private/sam.ldb", clean_dn, new_dn],
            capture_output=True,
            text=True,
            timeout=20,
            check=False,
        )
        if ren_res.returncode != 0:
            err_msg = (ren_res.stderr or ren_res.stdout or "").strip()
            return {"ok": False, "error": err_msg or f"ldbrename falhou ao mover usuário (código {ren_res.returncode})."}

        return {
            "ok": True,
            "oldDn": clean_dn,
            "newDn": new_dn,
            "targetOuDn": target_ou,
            "name": user_cn or target_name,
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}



# ---------------------------------------------------------------------------
# Registro de ações — AD Usuários (Consulta, Atualização, Senha, Status, Move)
# ---------------------------------------------------------------------------


@action("get_ad_user_details", domain="samba_ad", mutating=False)
def handle_get_ad_user_details(req: dict) -> dict:
    return _get_ad_user_details(str(req.get("dn", "")))


@action("update_ad_user", domain="samba_ad", mutating=True, max_bytes=32768)
def handle_update_ad_user(req: dict) -> dict:
    return _update_ad_user(req)


@action("reset_ad_user_password", domain="samba_ad", mutating=True)
def handle_reset_ad_user_password(req: dict) -> dict:
    return _reset_ad_user_password(
        raw_dn=str(req.get("dn", "")),
        new_password=str(req.get("newPassword", "")),
        must_change_password=bool(req.get("mustChangePassword", False)),
        unlock_account=bool(req.get("unlockAccount", False)),
    )


@action("set_ad_user_status", domain="samba_ad", mutating=True)
def handle_set_ad_user_status(req: dict) -> dict:
    return _set_ad_user_status(
        raw_dn=str(req.get("dn", "")),
        enabled=bool(req.get("enabled", True)),
    )


@action("move_ad_user", domain="samba_ad", mutating=True)
def handle_move_ad_user(req: dict) -> dict:
    return _move_ad_user(
        str(req.get("dn", "")),
        str(req.get("targetOuDn", "")),
    )
