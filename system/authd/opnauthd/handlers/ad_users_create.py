"""Handler de criação e exclusão de contas de usuário no Samba AD."""

from __future__ import annotations

import base64
import re
import shutil
from datetime import datetime, timedelta, timezone
from pathlib import Path

from opnauthd.core import runner
from opnauthd.dispatcher import action
from opnauthd.core.samba import (
    _encode_logon_hours,
    _format_samba_password_error,
    _get_ad_domain_info,
    _ldif_attr,
    _resolve_group_sam_by_dn,
    _resolve_samba_tool,
    _run_ldbmodify,
    _run_ldbsearch,
)



def _delete_ad_user(raw_dn: str) -> dict[str, object]:
    """Exclui uma conta de usuário real no Samba 4 AD DC (bloqueando contas críticas do sistema)."""
    try:
        _, _, base_dn = _get_ad_domain_info()
        clean_dn = raw_dn.strip()
        lower_dn = clean_dn.lower()

        if not clean_dn or not lower_dn.endswith(f",{base_dn.lower()}"):
            return {"ok": False, "error": "Distinguished Name do usuário fora do domínio."}

        if f",ou=domain controllers,{base_dn.lower()}" in lower_dn or f",cn=builtin,{base_dn.lower()}" in lower_dn:
            return {
                "ok": False,
                "error": "Não é permitido excluir contas internas ou de Controladores de Domínio.",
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

        protected_accounts = {"administrator", "guest", "krbtgt"}
        if (
            is_critical
            or user_sam.lower() in protected_accounts
            or user_cn.lower() in protected_accounts
            or user_sam.lower().startswith("dns-")
        ):
            return {
                "ok": False,
                "error": f"A conta '{user_sam or user_cn}' é protegida pelo sistema e não pode ser excluída.",
            }

        samba_tool_bin = _resolve_samba_tool()
        target_name = user_sam or user_cn
        if samba_tool_bin and target_name:
            res = runner.run(
                [samba_tool_bin, "user", "delete", target_name],
                capture_output=True,
                text=True,
                timeout=20,
                check=False,
            )
            if res.returncode == 0:
                return {
                    "ok": True,
                    "deletedDn": clean_dn,
                    "name": user_cn or target_name,
                    "samAccountName": user_sam,
                }
            tool_err = (res.stderr or res.stdout or "").strip()
        else:
            tool_err = ""

        # Fallback com ldbdel (bottom-up) caso o samba-tool não esteja disponível ou haja subobjetos
        ldbdel_bin = shutil.which("ldbdel") or "/usr/bin/ldbdel"
        if not Path(ldbdel_bin).is_file():
            return {
                "ok": False,
                "error": tool_err or "Falha ao excluir usuário: samba-tool/ldbdel indisponível.",
            }

        descendants = _run_ldbsearch(["-b", clean_dn, "-s", "sub", "(objectClass=*)", "dn"])
        dns_to_delete = [
            (item.get("dn") or [""])[0].strip()
            for item in descendants
            if (item.get("dn") or [""])[0].strip()
        ]
        dns_to_delete.sort(key=lambda d: len(d.split(",")), reverse=True)
        for target_dn in dns_to_delete:
            del_res = runner.run(
                [ldbdel_bin, "-H", "/var/lib/samba/private/sam.ldb", target_dn],
                capture_output=True,
                text=True,
                timeout=15,
                check=False,
            )
            if del_res.returncode != 0:
                err_msg = (del_res.stderr or del_res.stdout or "").strip()
                return {
                    "ok": False,
                    "error": err_msg or tool_err or f"ldbdel falhou ao remover '{target_dn}' (código {del_res.returncode}).",
                }

        return {
            "ok": True,
            "deletedDn": clean_dn,
            "name": user_cn or target_name,
            "samAccountName": user_sam,
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _create_ad_user(
    *,
    raw_parent_dn: str,
    first_name: str,
    initials: str,
    last_name: str,
    full_name: str,
    user_logon_name: str,
    sam_account_name: str,
    password: str,
    must_change_password: bool,
    cannot_change_password: bool,
    password_never_expires: bool,
    account_disabled: bool,
    template_dn: str = "",
    office: str = "",
    description: str = "",
    profile_path: str = "",
    script_path: str = "",
    home_directory: str = "",
    home_drive: str = "",
    logon_hours: list[object] | None = None,
    account_expires_never: bool = True,
    account_expires_date: str = "",
    member_of_dns: list[object] | None = None,
) -> dict[str, object]:
    """Cria um usuário real no Samba 4 AD DC em uma OU ou no contêiner padrão Users."""
    try:
        domain_name, _, base_dn = _get_ad_domain_info()
        clean_template_dn = template_dn.strip()
        if clean_template_dn:
            lower_tpl = clean_template_dn.lower()
            if (
                not lower_tpl.endswith(f",{base_dn.lower()}")
                or lower_tpl.startswith("cn=administrator,")
                or lower_tpl.startswith("cn=guest,")
                or lower_tpl.startswith("cn=krbtgt,")
                or ",cn=builtin," in lower_tpl
                or ",ou=domain controllers," in lower_tpl
            ):
                return {
                    "ok": False,
                    "error": "Não é permitido utilizar esta conta protegida como modelo de cópia.",
                }
            tpl_entries = _run_ldbsearch(
                [
                    "-b",
                    clean_template_dn,
                    "-s",
                    "base",
                    "(&(objectClass=user)(!(objectClass=computer)))",
                    "dn",
                    "sAMAccountName",
                    "isCriticalSystemObject",
                ]
            )
            if not tpl_entries:
                return {"ok": False, "error": "Usuário modelo informado não foi encontrado no Samba 4 AD DC."}
            tpl_entry = tpl_entries[0]
            tpl_sam = (tpl_entry.get("samaccountname") or [""])[0].strip().lower()
            tpl_critical = (tpl_entry.get("iscriticalsystemobject") or [""])[0].strip().upper() == "TRUE"
            if tpl_critical or tpl_sam in {"administrator", "guest", "krbtgt"} or tpl_sam.startswith("dns-"):
                return {
                    "ok": False,
                    "error": "Não é permitido utilizar esta conta crítica do sistema como modelo de cópia.",
                }
        clean_parent = raw_parent_dn.strip()
        if not clean_parent or clean_parent == "domain-root":
            target_parent = f"CN=Users,{base_dn}"
        else:
            is_valid_ou = clean_parent.upper().startswith("OU=")
            is_users_container = clean_parent.lower() == f"cn=users,{base_dn.lower()}"
            if (not is_valid_ou and not is_users_container) or not clean_parent.lower().endswith(f",{base_dn.lower()}"):
                return {
                    "ok": False,
                    "error": "Usuários só podem ser criados em Unidades Organizacionais (OU) ou na pasta padrão Users.",
                }
            target_parent = clean_parent

        if target_parent.lower() == f"ou=domain controllers,{base_dn.lower()}":
            return {
                "ok": False,
                "error": "Não é permitido criar contas de usuário comuns dentro da OU crítica 'Domain Controllers'.",
            }

        parent_entries = _run_ldbsearch(
            ["-b", target_parent, "-s", "base", "(|(objectClass=organizationalUnit)(objectClass=container))", "dn"]
        )
        if not parent_entries:
            return {"ok": False, "error": "Unidade Organizacional ou contêiner Users de destino não encontrado."}

        sam = sam_account_name.strip()
        if not re.match(r"^[a-zA-Z0-9][a-zA-Z0-9._-]{0,19}$", sam):
            return {
                "ok": False,
                "error": "O nome de logon (pré-Windows 2000) deve iniciar com letra ou número e ter até 20 caracteres ('.', '_' ou '-').",
            }

        logon = user_logon_name.strip() or sam
        if not re.match(r"^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$", logon):
            return {"ok": False, "error": "Nome de logon do usuário inválido (use apenas letras, números, '.', '_' ou '-')."}

        if not password or "\x00" in password or "\n" in password or "\r" in password:
            return {"ok": False, "error": "Senha inválida."}

        if must_change_password and cannot_change_password:
            return {
                "ok": False,
                "error": "As opções 'O usuário deve alterar a senha no próximo logon' e 'O usuário não pode alterar a senha' são incompatíveis.",
            }

        existing_user = _run_ldbsearch(
            ["-b", base_dn, "-s", "sub", f"(sAMAccountName={sam})", "dn"]
        )
        if existing_user:
            return {"ok": False, "error": f"Já existe uma conta com o logon '{sam}' no domínio."}

        target_upn = f"{logon}@{domain_name}"
        existing_upn = _run_ldbsearch(
            ["-b", base_dn, "-s", "sub", f"(userPrincipalName={target_upn})", "dn"]
        )
        if existing_upn:
            return {"ok": False, "error": f"Já existe uma conta com o UPN '{target_upn}' no domínio."}

        samba_tool_bin = _resolve_samba_tool()
        if not samba_tool_bin:
            return {"ok": False, "error": "Binário 'samba-tool' não encontrado no servidor."}

        suffix = f",{base_dn}"
        relative_ou = (
            target_parent[: -len(suffix)]
            if target_parent.lower().endswith(suffix.lower())
            else target_parent
        )

        clean_first = first_name.strip()
        clean_initials = initials.strip()[:6]
        clean_last = last_name.strip()
        clean_full = full_name.strip() or " ".join(p for p in (clean_first, clean_last) if p) or sam

        # `samba-tool user create` não aceita `--upn` (e `--initials` varia por versão),
        # portanto esses atributos são aplicados via `ldbmodify` logo após a criação.
        cmd = [
            samba_tool_bin,
            "user",
            "create",
            sam,
            password,
        ]
        if relative_ou and relative_ou.lower() != "cn=users":
            cmd.append(f"--userou={relative_ou}")
        if clean_first:
            cmd.append(f"--given-name={clean_first}")
        elif clean_full and not clean_last:
            cmd.append(f"--given-name={clean_full}")
        if clean_last:
            cmd.append(f"--surname={clean_last}")

        if must_change_password and not cannot_change_password and not password_never_expires:
            cmd.append("--must-change-at-next-login")

        res = runner.run(cmd, capture_output=True, text=True, timeout=25, check=False)
        if res.returncode != 0:
            err_msg = (res.stderr or res.stdout or "").strip()
            return {
                "ok": False,
                "error": _format_samba_password_error(
                    err_msg, f"samba-tool user create falhou (código {res.returncode})."
                ),
            }

        created_entries = _run_ldbsearch(
            [
                "-b",
                target_parent,
                "-s",
                "one",
                f"(sAMAccountName={sam})",
                "dn",
                "cn",
                "userPrincipalName",
                "displayName",
                "initials",
            ]
        )
        created_dn = (
            (created_entries[0].get("dn") or [""])[0]
            if created_entries
            else f"CN={clean_full},{target_parent}"
        )

        # Ajusta atributos não suportados diretamente pelo `samba-tool user create`
        # (como userPrincipalName customizado, displayName e initials).
        if created_entries:
            entry = created_entries[0]
            ldif_ops: list[str] = []
            current_upn = (entry.get("userprincipalname") or [""])[0]
            if current_upn.lower() != target_upn.lower():
                ldif_ops.append(f"replace: userPrincipalName\n{_ldif_attr('userPrincipalName', target_upn)}")
            current_display = (entry.get("displayname") or [""])[0]
            if clean_full and current_display != clean_full:
                ldif_ops.append(f"replace: displayName\n{_ldif_attr('displayName', clean_full)}")
            current_initials = (entry.get("initials") or [""])[0]
            if clean_initials and current_initials != clean_initials:
                ldif_ops.append(f"replace: initials\n{_ldif_attr('initials', clean_initials)}")

            if ldif_ops:
                ldif_body = "\n-\n".join(ldif_ops)
                ldif_payload = f"{_ldif_attr('dn', created_dn)}\nchangetype: modify\n{ldif_body}\n"
                _run_ldbmodify(ldif_payload)

        if cannot_change_password:
            # No AD/Samba, "User cannot change password" é aplicado via ACEs de negação (Deny)
            # do direito estendido User-Change-Password (ab721a53-1e2f-11d0-9819-00aa0040529b)
            # para Everyone (WD) e Principal Self (PS) no nTSecurityDescriptor do usuário.
            change_pwd_guid = "ab721a53-1e2f-11d0-9819-00aa0040529b"
            for trustee in ("WD", "PS"):
                acl_res = runner.run(
                    [
                        samba_tool_bin,
                        "dsacl",
                        "set",
                        "-H",
                        "/var/lib/samba/private/sam.ldb",
                        "--action=deny",
                        f"--objectdn={created_dn}",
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
                        "error": err_msg
                        or f"Usuário criado, mas falhou ao aplicar restrição 'O usuário não pode alterar a senha' ({trustee}, código {acl_res.returncode}).",
                    }

        if password_never_expires:
            exp_res = runner.run(
                [samba_tool_bin, "user", "setexpiry", sam, "--noexpiry"],
                capture_output=True,
                text=True,
                timeout=15,
                check=False,
            )
            if exp_res.returncode != 0:
                err_msg = (exp_res.stderr or exp_res.stdout or "").strip()
                return {
                    "ok": False,
                    "error": err_msg or f"Usuário criado, mas falhou ao definir senha que nunca expira (código {exp_res.returncode}).",
                }

        if account_disabled:
            dis_res = runner.run(
                [samba_tool_bin, "user", "disable", sam],
                capture_output=True,
                text=True,
                timeout=15,
                check=False,
            )
            if dis_res.returncode != 0:
                err_msg = (dis_res.stderr or dis_res.stdout or "").strip()
                return {
                    "ok": False,
                    "error": err_msg or f"Usuário criado, mas falhou ao desabilitar a conta (código {dis_res.returncode}).",
                }

        # Aplica atributos opcionais herdados de modelo (Copiar Usuário...)
        extra_ldif_ops: list[str] = []

        def _expand_tpl_username(val: str) -> str:
            return re.sub(r"%username%", sam, val, flags=re.IGNORECASE)

        def _has_unsafe_tpl_path(val: str) -> bool:
            if any(ord(c) < 32 for c in val):
                return True
            if any(ch in val for ch in ('"', "<", ">", "|", "*", "?")):
                return True
            return any(p == ".." for p in re.split(r"[\\/]+", val))

        clean_office = office.strip()
        clean_desc = description.strip()
        clean_profile = _expand_tpl_username(profile_path.strip())
        clean_script = _expand_tpl_username(script_path.strip())
        clean_home_dir = _expand_tpl_username(home_directory.strip())
        clean_home_drive = home_drive.strip().upper() if clean_home_dir else ""

        if clean_office:
            extra_ldif_ops.append(f"replace: physicalDeliveryOfficeName\n{_ldif_attr('physicalDeliveryOfficeName', clean_office)}")
        if clean_desc:
            extra_ldif_ops.append(f"replace: description\n{_ldif_attr('description', clean_desc)}")
        if clean_profile and not _has_unsafe_tpl_path(clean_profile) and re.match(r"^\\\\[^\\]+\\[^\\]+", clean_profile):
            extra_ldif_ops.append(f"replace: profilePath\n{_ldif_attr('profilePath', clean_profile)}")
        if (
            clean_script
            and not _has_unsafe_tpl_path(clean_script)
            and not clean_script.startswith(("\\", "/"))
            and ":" not in clean_script
        ):
            extra_ldif_ops.append(f"replace: scriptPath\n{_ldif_attr('scriptPath', clean_script)}")
        if clean_home_dir and not _has_unsafe_tpl_path(clean_home_dir):
            if clean_home_drive and re.match(r"^[D-Z]:$", clean_home_drive) and re.match(r"^\\\\[^\\]+\\[^\\]+", clean_home_dir):
                extra_ldif_ops.append(f"replace: homeDrive\n{_ldif_attr('homeDrive', clean_home_drive)}")
                extra_ldif_ops.append(f"replace: homeDirectory\n{_ldif_attr('homeDirectory', clean_home_dir)}")
            elif not clean_home_drive and (re.match(r"^\\\\[^\\]+\\[^\\]+", clean_home_dir) or re.match(r"^[A-Za-z]:\\", clean_home_dir)):
                extra_ldif_ops.append(f"replace: homeDirectory\n{_ldif_attr('homeDirectory', clean_home_dir)}")

        if isinstance(logon_hours, list) and len(logon_hours) == 168:
            lh_bools = [bool(x) for x in logon_hours]
            if not all(lh_bools):
                lh_bytes = _encode_logon_hours(lh_bools)
                lh_b64 = base64.b64encode(lh_bytes).decode("ascii")
                extra_ldif_ops.append(f"replace: logonHours\nlogonHours:: {lh_b64}")

        clean_exp_date = account_expires_date.strip()
        if not account_expires_never and re.match(r"^\d{4}-\d{2}-\d{2}$", clean_exp_date):
            try:
                parsed_day = datetime.strptime(clean_exp_date, "%Y-%m-%d")
                local_tz = datetime.now().astimezone().tzinfo
                end_of_day_utc = (
                    (parsed_day + timedelta(days=1))
                    .replace(hour=0, minute=0, second=0, microsecond=0, tzinfo=local_tz)
                    .astimezone(timezone.utc)
                )
                target_ft = int((end_of_day_utc.timestamp() + 11644473600) * 10_000_000)
                extra_ldif_ops.append(f"replace: accountExpires\naccountExpires: {target_ft}")
            except ValueError:
                pass

        if extra_ldif_ops:
            extra_body = "\n-\n".join(extra_ldif_ops)
            _run_ldbmodify(f"{_ldif_attr('dn', created_dn)}\nchangetype: modify\n{extra_body}\n")

        if isinstance(member_of_dns, list) and member_of_dns:
            seen_groups: set[str] = set()
            for raw_g in member_of_dns:
                g_dn = str(raw_g).strip()
                if not g_dn or not g_dn.lower().endswith(f",{base_dn.lower()}"):
                    continue
                if g_dn.lower() in seen_groups:
                    continue
                seen_groups.add(g_dn.lower())
                grp_sam = _resolve_group_sam_by_dn(g_dn)
                if not grp_sam:
                    continue
                add_res = runner.run(
                    [samba_tool_bin, "group", "addmembers", grp_sam, sam],
                    capture_output=True,
                    text=True,
                    timeout=15,
                    check=False,
                )
                if add_res.returncode != 0:
                    err_msg = (add_res.stderr or add_res.stdout or "").strip()
                    return {
                        "ok": False,
                        "error": err_msg or f"Usuário criado, mas falhou ao adicionar ao grupo '{grp_sam}'.",
                    }

        return {
            "ok": True,
            "dn": created_dn,
            "samAccountName": sam,
            "fullName": clean_full,
            "upn": target_upn,
            "parentDn": target_parent,
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}



# ---------------------------------------------------------------------------
# Registro de ações — AD Usuários (Criação e Exclusão)
# ---------------------------------------------------------------------------


@action("create_ad_user", domain="samba_ad", mutating=True, max_bytes=32768)
def handle_create_ad_user(req: dict) -> dict:
    return _create_ad_user(
        raw_parent_dn=str(req.get("parentDn", "")),
        first_name=str(req.get("firstName", "")),
        initials=str(req.get("initials", "")),
        last_name=str(req.get("lastName", "")),
        full_name=str(req.get("fullName", "")),
        user_logon_name=str(req.get("userLogonName", "")),
        sam_account_name=str(req.get("samAccountName", "")),
        password=str(req.get("password", "")),
        must_change_password=bool(req.get("mustChangePassword", True)),
        cannot_change_password=bool(req.get("cannotChangePassword", False)),
        password_never_expires=bool(req.get("passwordNeverExpires", False)),
        account_disabled=bool(req.get("accountDisabled", False)),
        template_dn=str(req.get("templateDn", "")),
        office=str(req.get("office", "")),
        description=str(req.get("description", "")),
        profile_path=str(req.get("profilePath", "")),
        script_path=str(req.get("scriptPath", "")),
        home_directory=str(req.get("homeDirectory", "")),
        home_drive=str(req.get("homeDrive", "")),
        logon_hours=req.get("logonHours") if isinstance(req.get("logonHours"), list) else None,
        account_expires_never=bool(req.get("accountExpiresNever", True)),
        account_expires_date=str(req.get("accountExpiresDate", "")),
        member_of_dns=req.get("memberOfDns") if isinstance(req.get("memberOfDns"), list) else None,
    )


@action("delete_ad_user", domain="samba_ad", mutating=True)
def handle_delete_ad_user(req: dict) -> dict:
    return _delete_ad_user(str(req.get("dn", "")))
