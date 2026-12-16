"""Handler de gerenciamento de contas de computador no Samba AD."""

from __future__ import annotations

import secrets
import shutil
from pathlib import Path

from opnauthd.core import runner
from opnauthd.dispatcher import action
from opnauthd.core.samba import (
    _get_ad_domain_info,
    _ldif_attr,
    _resolve_group_sam_by_dn,
    _resolve_primary_group,
    _resolve_samba_tool,
    _run_ldbmodify,
    _run_ldbsearch,
)



def _move_ad_computer(raw_dn: str, raw_target_ou_dn: str) -> dict[str, object]:
    """Move um computador real no Samba 4 AD DC para uma Unidade Organizacional (OU)."""
    try:
        _, _, base_dn = _get_ad_domain_info()
        clean_dn = raw_dn.strip()
        target_ou = raw_target_ou_dn.strip()

        if not clean_dn or not clean_dn.lower().endswith(f",{base_dn.lower()}"):
            return {"ok": False, "error": "Distinguished Name do computador fora do domínio."}
        is_valid_ou = target_ou.upper().startswith("OU=")
        is_default_computers = target_ou.lower() == f"cn=computers,{base_dn.lower()}"
        if (not is_valid_ou and not is_default_computers) or not target_ou.lower().endswith(f",{base_dn.lower()}"):
            return {
                "ok": False,
                "error": "O destino deve ser uma Unidade Organizacional (OU=...) ou a pasta padrão Computers.",
            }
        if target_ou.lower() == f"ou=domain controllers,{base_dn.lower()}":
            return {
                "ok": False,
                "error": "Não é permitido mover estações diretamente para a OU crítica 'Domain Controllers'.",
            }

        comp_entries = _run_ldbsearch(
            ["-b", clean_dn, "-s", "base", "(objectClass=computer)", "dn", "cn", "sAMAccountName"]
        )
        if not comp_entries:
            return {"ok": False, "error": "Computador não encontrado no Samba 4 AD DC."}

        ou_entries = _run_ldbsearch(
            ["-b", target_ou, "-s", "base", "(|(objectClass=organizationalUnit)(objectClass=container))", "dn"]
        )
        if not ou_entries:
            return {"ok": False, "error": "Contêiner ou Unidade Organizacional de destino não encontrada."}

        current_parent = clean_dn.split(",", 1)[1].strip() if "," in clean_dn else ""
        if current_parent.lower() == target_ou.lower():
            return {"ok": False, "error": "O computador já está nesta Unidade Organizacional."}

        rdn = clean_dn.split(",", 1)[0].strip()
        new_dn = f"{rdn},{target_ou}"
        comp_cn = (
            (comp_entries[0].get("cn") or [""])[0]
            or (comp_entries[0].get("samaccountname") or [""])[0].rstrip("$")
        ).strip()

        samba_tool_bin = _resolve_samba_tool()
        if samba_tool_bin and comp_cn:
            res = runner.run(
                [samba_tool_bin, "computer", "move", comp_cn, target_ou],
                capture_output=True,
                text=True,
                timeout=20,
                check=False,
            )
            if res.returncode == 0:
                return {"ok": True, "oldDn": clean_dn, "newDn": new_dn, "targetOuDn": target_ou}

        ldbrename_bin = shutil.which("ldbrename") or "/usr/bin/ldbrename"
        if not Path(ldbrename_bin).is_file():
            return {"ok": False, "error": "Falha ao mover computador: samba-tool/ldbrename indisponível."}

        ren_res = runner.run(
            [ldbrename_bin, "-H", "/var/lib/samba/private/sam.ldb", clean_dn, new_dn],
            capture_output=True,
            text=True,
            timeout=20,
            check=False,
        )
        if ren_res.returncode != 0:
            err_msg = (ren_res.stderr or ren_res.stdout or "").strip()
            return {"ok": False, "error": err_msg or f"ldbrename falhou com código {ren_res.returncode}."}

        return {"ok": True, "oldDn": clean_dn, "newDn": new_dn, "targetOuDn": target_ou}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _delete_ad_computer(raw_dn: str) -> dict[str, object]:
    """Exclui uma conta de computador real no Samba 4 AD DC (bloqueando Domain Controllers)."""
    try:
        _, _, base_dn = _get_ad_domain_info()
        clean_dn = raw_dn.strip()

        if not clean_dn or not clean_dn.lower().endswith(f",{base_dn.lower()}"):
            return {"ok": False, "error": "Distinguished Name do computador fora do domínio."}

        if f",ou=domain controllers,{base_dn.lower()}" in clean_dn.lower():
            return {
                "ok": False,
                "error": "Não é permitido excluir um Controlador de Domínio (Domain Controller).",
            }

        comp_entries = _run_ldbsearch(
            [
                "-b",
                clean_dn,
                "-s",
                "base",
                "(objectClass=computer)",
                "dn",
                "cn",
                "sAMAccountName",
                "userAccountControl",
                "serverReferenceBL",
            ]
        )
        if not comp_entries:
            return {"ok": False, "error": "Computador não encontrado no Samba 4 AD DC."}

        entry = comp_entries[0]
        comp_cn = (entry.get("cn") or [""])[0].strip()
        comp_sam = (entry.get("samaccountname") or [""])[0].strip()
        uac_raw = (entry.get("useraccountcontrol") or ["0"])[0].strip()
        try:
            uac = int(uac_raw)
        except ValueError:
            uac = 0

        # ADS_UF_SERVER_TRUST_ACCOUNT (0x2000) ou serverReferenceBL indicam um Domain Controller
        if (uac & 0x2000) != 0 or bool(entry.get("serverreferencebl")):
            return {
                "ok": False,
                "error": "Não é permitido excluir um Controlador de Domínio (Domain Controller).",
            }

        samba_tool_bin = _resolve_samba_tool()
        target_name = comp_sam or comp_cn
        if samba_tool_bin and target_name:
            res = runner.run(
                [samba_tool_bin, "computer", "delete", target_name],
                capture_output=True,
                text=True,
                timeout=20,
                check=False,
            )
            if res.returncode == 0:
                return {"ok": True, "deletedDn": clean_dn, "name": comp_cn or target_name}

        # Fallback com ldbdel (bottom-up para remover eventuais subobjetos como serviceConnectionPoint)
        ldbdel_bin = shutil.which("ldbdel") or "/usr/bin/ldbdel"
        if not Path(ldbdel_bin).is_file():
            return {
                "ok": False,
                "error": "Falha ao excluir computador: samba-tool/ldbdel indisponível.",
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
                    "error": err_msg or f"ldbdel falhou ao remover '{target_dn}' (código {del_res.returncode}).",
                }

        return {"ok": True, "deletedDn": clean_dn, "name": comp_cn or target_name}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _load_validated_computer_entry(
    raw_dn: str, *, require_non_dc: bool = False
) -> tuple[str, str, dict[str, list[str]], bool] | dict[str, object]:
    """Valida DN de computador no domínio e carrega seus atributos do Samba 4 AD DC."""
    _, _, base_dn = _get_ad_domain_info()
    clean_dn = raw_dn.strip()
    lower_dn = clean_dn.lower()

    if not clean_dn or not lower_dn.endswith(f",{base_dn.lower()}"):
        return {"ok": False, "error": "Distinguished Name do computador fora do domínio."}

    entries = _run_ldbsearch(
        [
            "-b",
            clean_dn,
            "-s",
            "base",
            "(objectClass=computer)",
            "dn",
            "cn",
            "sAMAccountName",
            "dNSHostName",
            "description",
            "location",
            "operatingSystem",
            "operatingSystemVersion",
            "operatingSystemServicePack",
            "userAccountControl",
            "primaryGroupID",
            "memberOf",
            "servicePrincipalName",
            "serverReferenceBL",
            "whenCreated",
            "whenChanged",
        ]
    )
    if not entries:
        return {"ok": False, "error": "Computador não encontrado no Samba 4 AD DC."}

    entry = entries[0]
    uac_raw = (entry.get("useraccountcontrol") or ["0"])[0].strip()
    try:
        uac = int(uac_raw)
    except ValueError:
        uac = 0

    is_dc = (
        f",ou=domain controllers,{base_dn.lower()}" in lower_dn
        or (uac & 0x2000) != 0
        or bool(entry.get("serverreferencebl"))
    )
    if require_non_dc and is_dc:
        return {
            "ok": False,
            "error": "Não é permitido executar esta operação em um Controlador de Domínio (Domain Controller).",
        }

    return base_dn, clean_dn, entry, is_dc


def _build_default_computer_spns(comp_cn: str, dns_host: str) -> list[str]:
    """Constrói os SPNs padrão de uma estação ingressada no domínio caso não haja backup prévio."""
    candidates: list[str] = []
    for prefix in ("HOST", "RestrictedKrbHost"):
        if comp_cn:
            candidates.append(f"{prefix}/{comp_cn}")
        if dns_host:
            candidates.append(f"{prefix}/{dns_host}")
    deduped: list[str] = []
    seen: set[str] = set()
    for spn in candidates:
        low = spn.lower()
        if low not in seen:
            seen.add(low)
            deduped.append(spn)
    return deduped


def _extract_ldif_b64_fields(raw_ldif: str, target_fields: set[str]) -> dict[str, str]:
    """Extrai valores base64 (::) de saída LDIF sem tentar decodificar bytes binários como UTF-8."""
    unfolded_lines: list[str] = []
    for raw_line in raw_ldif.splitlines():
        if raw_line.startswith(" ") and unfolded_lines:
            unfolded_lines[-1] += raw_line[1:]
        else:
            unfolded_lines.append(raw_line)

    wanted = {f.lower() for f in target_fields}
    result: dict[str, str] = {}
    for line in unfolded_lines:
        if ":: " in line:
            key, val = line.split(":: ", 1)
            low_key = key.strip().lower()
            if low_key in wanted:
                result[low_key] = val.strip()
    return result


def _run_ldbmodify_with_controls(ldif_text: str, controls: list[str]) -> None:
    """Executa ldbmodify contra sam.ldb passando controles LDB específicos (ex.: bypass_password_hash)."""
    sam_ldb = Path("/var/lib/samba/private/sam.ldb")
    if not sam_ldb.exists():
        raise RuntimeError("Samba 4 AD DC ainda não foi promovido neste servidor.")
    ldb_bin = shutil.which("ldbmodify") or "/usr/bin/ldbmodify"
    if not Path(ldb_bin).is_file():
        raise RuntimeError("Utilitário 'ldbmodify' (ldb-tools) não encontrado no servidor.")
    cmd = [ldb_bin, "-H", str(sam_ldb)]
    for ctrl in controls:
        cmd.extend(["--controls", ctrl])
    res = runner.run(
        cmd,
        input=ldif_text,
        capture_output=True,
        text=True,
        timeout=15,
        check=False,
    )
    if res.returncode != 0:
        err_msg = (res.stderr or res.stdout or "").strip()
        raise RuntimeError(err_msg or f"ldbmodify falhou com código {res.returncode}.")


def _read_computer_trust_secrets(samba_tool_bin: str, target_name: str) -> dict[str, str]:
    """Lê unicodePwd e supplementalCredentials em base64 via samba-tool user getpassword."""
    res = runner.run(
        [
            samba_tool_bin,
            "user",
            "getpassword",
            target_name,
            "--attributes=unicodePwd,supplementalCredentials",
        ],
        capture_output=True,
        text=True,
        timeout=15,
        check=False,
    )
    if res.returncode != 0:
        err_msg = (res.stderr or res.stdout or "").strip()
        raise RuntimeError(err_msg or f"samba-tool user getpassword falhou (código {res.returncode}).")
    return _extract_ldif_b64_fields(res.stdout, {"unicodePwd", "supplementalCredentials"})


def _set_ad_computer_status(
    *,
    raw_dn: str,
    enabled: bool,
    restore_trust: dict[str, object] | None = None,
    restore_spns: list[object] | None = None,
) -> dict[str, object]:
    """Ativa ou desativa uma conta de computador no Samba 4 AD DC com backup/restauração reversível da chave de confiança."""
    try:
        loaded = _load_validated_computer_entry(raw_dn, require_non_dc=True)
        if isinstance(loaded, dict):
            return loaded
        _, clean_dn, entry, _ = loaded

        comp_cn = (entry.get("cn") or [""])[0].strip()
        comp_sam = (entry.get("samaccountname") or [""])[0].strip()
        dns_host = (entry.get("dnshostname") or [""])[0].strip()
        existing_spns = [
            s.strip() for s in (entry.get("serviceprincipalname") or []) if s and s.strip()
        ]
        target_name = comp_sam or comp_cn

        samba_tool_bin = _resolve_samba_tool()
        if not samba_tool_bin or not target_name:
            return {"ok": False, "error": "Utilitário samba-tool ou sAMAccountName indisponível."}

        if not enabled:
            # 1. Backup obrigatório da chave de confiança atual antes de desativar/rotacionar
            secrets_b64 = _read_computer_trust_secrets(samba_tool_bin, target_name)
            unicode_pwd_b64 = secrets_b64.get("unicodepwd", "")
            supp_creds_b64 = secrets_b64.get("supplementalcredentials", "")
            if not unicode_pwd_b64:
                return {
                    "ok": False,
                    "error": "Não foi possível obter unicodePwd da conta de computador para backup seguro.",
                }

            pwd_last_set_entries = _run_ldbsearch(
                ["-b", clean_dn, "-s", "base", "(objectClass=computer)", "pwdLastSet"]
            )
            pwd_last_set = (
                (pwd_last_set_entries[0].get("pwdlastset") or [""])[0].strip()
                if pwd_last_set_entries
                else ""
            )

            # 2. Rotaciona unicodePwd com senha aleatória forte para derrubar imediatamente Netlogon/Kerberos no Samba 4
            random_secret = f"{secrets.token_urlsafe(24)}Aa1!"
            pw_res = runner.run(
                [samba_tool_bin, "user", "setpassword", target_name, f"--newpassword={random_secret}"],
                capture_output=True,
                text=True,
                timeout=20,
                check=False,
            )
            if pw_res.returncode != 0:
                err_msg = (pw_res.stderr or pw_res.stdout or "").strip()
                return {
                    "ok": False,
                    "error": err_msg or f"Falha ao rotacionar senha da máquina ao desativar (código {pw_res.returncode}).",
                }

            # 3. Marca bit 0x2 (ADS_UF_ACCOUNTDISABLE) por último e confirma no sam.ldb
            res = runner.run(
                [samba_tool_bin, "user", "disable", target_name],
                capture_output=True,
                text=True,
                timeout=15,
                check=False,
            )
            if res.returncode != 0:
                err_msg = (res.stderr or res.stdout or "").strip()
                return {
                    "ok": False,
                    "error": err_msg or f"samba-tool user disable falhou (código {res.returncode}).",
                }

            # 4. Suspende SPNs também no sam.ldb
            if existing_spns:
                try:
                    _run_ldbmodify(
                        f"{_ldif_attr('dn', clean_dn)}\nchangetype: modify\ndelete: servicePrincipalName\n"
                    )
                except Exception:
                    pass

            # 5. Verificação final obrigatória de userAccountControl no sam.ldb
            verify_entries = _run_ldbsearch(
                ["-b", clean_dn, "-s", "base", "(objectClass=computer)", "userAccountControl"]
            )
            verified_uac = int((verify_entries[0].get("useraccountcontrol") or ["0"])[0]) if verify_entries else 0
            if (verified_uac & 0x2) == 0:
                return {
                    "ok": False,
                    "error": f"userAccountControl não refletiu o bloqueio (0x2) no sam.ldb (valor atual: {verified_uac}).",
                }

            return {
                "ok": True,
                "dn": clean_dn,
                "name": comp_cn or target_name,
                "samAccountName": comp_sam,
                "enabled": False,
                "trustBackup": {
                    "unicodePwdB64": unicode_pwd_b64,
                    "supplementalCredentialsB64": supp_creds_b64,
                    "pwdLastSet": pwd_last_set,
                    "spns": existing_spns,
                },
            }

        # Reativação (enabled = True)
        res = runner.run(
            [samba_tool_bin, "user", "enable", target_name],
            capture_output=True,
            text=True,
            timeout=15,
            check=False,
        )
        if res.returncode != 0:
            err_msg = (res.stderr or res.stdout or "").strip()
            return {
                "ok": False,
                "error": err_msg or f"samba-tool user enable falhou (código {res.returncode}).",
            }

        verify_entries = _run_ldbsearch(
            ["-b", clean_dn, "-s", "base", "(objectClass=computer)", "userAccountControl"]
        )
        verified_uac = int((verify_entries[0].get("useraccountcontrol") or ["0"])[0]) if verify_entries else 0
        if (verified_uac & 0x2) != 0:
            return {
                "ok": False,
                "error": "userAccountControl não refletiu a reativação no sam.ldb.",
            }

        # Limpa eventual lockoutTime acumulado
        try:
            _run_ldbmodify(
                f"{_ldif_attr('dn', clean_dn)}\nchangetype: modify\nreplace: lockoutTime\nlockoutTime: 0\n"
            )
        except Exception:
            pass

        # Restaura unicodePwd + supplementalCredentials + pwdLastSet usando DSDB_CONTROL_BYPASS_PASSWORD_HASH_OID
        trust_data = restore_trust if isinstance(restore_trust, dict) else {}
        unicode_b64 = str(trust_data.get("unicodePwdB64") or "").strip()
        supp_b64 = str(trust_data.get("supplementalCredentialsB64") or "").strip()
        saved_pwd_last_set = str(trust_data.get("pwdLastSet") or "").strip()

        if unicode_b64:
            mods = [f"replace: unicodePwd\nunicodePwd:: {unicode_b64}"]
            if supp_b64:
                mods.append(f"replace: supplementalCredentials\nsupplementalCredentials:: {supp_b64}")
            if saved_pwd_last_set and saved_pwd_last_set.isdigit():
                mods.append(f"replace: pwdLastSet\npwdLastSet: {saved_pwd_last_set}")

            ldif_restore = f"{_ldif_attr('dn', clean_dn)}\nchangetype: modify\n" + "\n-\n".join(mods) + "\n"
            _run_ldbmodify_with_controls(
                ldif_restore,
                ["local_oid:1.3.6.1.4.1.7165.4.3.12:0"],
            )

            # Confirma byte-a-byte que unicodePwd foi restaurado no sam.ldb
            verified_secrets = _read_computer_trust_secrets(samba_tool_bin, target_name)
            if verified_secrets.get("unicodepwd", "") != unicode_b64:
                return {
                    "ok": False,
                    "error": "A conta foi habilitada, mas a restauração de unicodePwd no sam.ldb não pôde ser confirmada.",
                }

        # Restaura SPNs (do trustBackup, restore_spns legado ou padrão)
        spn_candidates: list[object] = []
        if isinstance(trust_data.get("spns"), list):
            spn_candidates.extend(trust_data.get("spns") or [])
        if restore_spns:
            spn_candidates.extend(restore_spns)

        cleaned_restore: list[str] = []
        seen_restore: set[str] = set()
        for item in spn_candidates:
            spn_val = str(item or "").strip()
            if not spn_val or any(ch in spn_val for ch in ("\r", "\n", "\x00")):
                continue
            low = spn_val.lower()
            if low not in seen_restore:
                seen_restore.add(low)
                cleaned_restore.append(spn_val)

        if not cleaned_restore and not existing_spns:
            cleaned_restore = _build_default_computer_spns(comp_cn, dns_host)

        existing_lower = {s.lower() for s in existing_spns}
        missing_spns = [s for s in cleaned_restore if s.lower() not in existing_lower]
        if missing_spns:
            spn_lines = "\n".join(_ldif_attr("servicePrincipalName", s) for s in missing_spns)
            _run_ldbmodify(
                f"{_ldif_attr('dn', clean_dn)}\nchangetype: modify\nadd: servicePrincipalName\n{spn_lines}\n"
            )

        return {
            "ok": True,
            "dn": clean_dn,
            "name": comp_cn or target_name,
            "samAccountName": comp_sam,
            "enabled": True,
            "trustRestored": bool(unicode_b64),
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _reset_ad_computer_account(raw_dn: str) -> dict[str, object]:
    """Redefine a senha da conta de computador para o padrão inicial do AD (preservando SID, OU e grupos)."""
    try:
        loaded = _load_validated_computer_entry(raw_dn, require_non_dc=True)
        if isinstance(loaded, dict):
            return loaded
        _, clean_dn, entry, _ = loaded

        comp_cn = (entry.get("cn") or [""])[0].strip()
        comp_sam = (entry.get("samaccountname") or [""])[0].strip()
        target_name = comp_sam or comp_cn
        if not target_name:
            return {"ok": False, "error": "Conta de computador sem sAMAccountName ou CN válido."}

        samba_tool_bin = _resolve_samba_tool()
        if not samba_tool_bin:
            return {"ok": False, "error": "Utilitário samba-tool indisponível para redefinir a conta de computador."}

        base_machine_name = (comp_cn or comp_sam.rstrip("$")).strip()
        initial_password = base_machine_name[:14].lower()
        if not initial_password:
            return {"ok": False, "error": "Não foi possível derivar a senha inicial padrão da máquina."}

        res = runner.run(
            [samba_tool_bin, "user", "setpassword", target_name, f"--newpassword={initial_password}"],
            capture_output=True,
            text=True,
            timeout=20,
            check=False,
        )
        if res.returncode != 0:
            err_msg = (res.stderr or res.stdout or "").strip()
            return {
                "ok": False,
                "error": err_msg or f"samba-tool user setpassword falhou (código {res.returncode}).",
            }

        # Limpa eventual lockoutTime residual para permitir novo ingresso ao domínio
        try:
            _run_ldbmodify(
                f"{_ldif_attr('dn', clean_dn)}\nchangetype: modify\nreplace: lockoutTime\nlockoutTime: 0\n"
            )
        except Exception:
            pass

        return {
            "ok": True,
            "dn": clean_dn,
            "name": comp_cn or target_name,
            "samAccountName": comp_sam,
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _get_ad_computer_details(raw_dn: str) -> dict[str, object]:
    """Retorna detalhes completos e participação em grupos de um computador no Samba 4 AD DC."""
    try:
        loaded = _load_validated_computer_entry(raw_dn, require_non_dc=False)
        if isinstance(loaded, dict):
            return loaded
        base_dn, clean_dn, entry, is_dc = loaded

        comp_cn = (entry.get("cn") or [""])[0].strip()
        comp_sam = (entry.get("samaccountname") or [""])[0].strip()
        dns_host = (entry.get("dnshostname") or [""])[0].strip()
        description = (entry.get("description") or [""])[0].strip()
        location = (entry.get("location") or [""])[0].strip()
        os_name = (entry.get("operatingsystem") or [""])[0].strip()
        os_version = (entry.get("operatingsystemversion") or [""])[0].strip()
        os_sp = (entry.get("operatingsystemservicepack") or [""])[0].strip()
        when_created = (entry.get("whencreated") or [""])[0].strip()
        when_changed = (entry.get("whenchanged") or [""])[0].strip()
        primary_gid = (entry.get("primarygroupid") or ["515"])[0].strip()

        uac_raw = (entry.get("useraccountcontrol") or ["4096"])[0].strip()
        try:
            uac = int(uac_raw)
        except ValueError:
            uac = 4096
        enabled = (uac & 0x2) == 0

        primary_group = _resolve_primary_group(base_dn, primary_gid)
        if not primary_group and primary_gid == "515":
            primary_group = {"dn": f"CN=Domain Computers,CN=Users,{base_dn}", "name": "Domain Computers"}
        elif not primary_group and primary_gid == "516":
            primary_group = {"dn": f"CN=Domain Controllers,CN=Users,{base_dn}", "name": "Domain Controllers"}

        member_of: list[dict[str, object]] = []
        seen_dns: set[str] = set()
        if primary_group:
            seen_dns.add(primary_group["dn"].lower())
            member_of.append({
                "dn": primary_group["dn"],
                "name": primary_group["name"],
                "isPrimary": True,
            })

        for group_dn in entry.get("memberof") or []:
            g_dn = group_dn.strip()
            if not g_dn or g_dn.lower() in seen_dns:
                continue
            seen_dns.add(g_dn.lower())
            g_entries = _run_ldbsearch(["-b", g_dn, "-s", "base", "(objectClass=group)", "cn", "sAMAccountName"])
            g_name = g_dn.split(",", 1)[0].replace("CN=", "", 1)
            if g_entries:
                g_name = ((g_entries[0].get("cn") or g_entries[0].get("samaccountname") or [g_name])[0]).strip()
            member_of.append({"dn": g_dn, "name": g_name, "isPrimary": False})

        return {
            "ok": True,
            "computer": {
                "dn": clean_dn,
                "name": comp_cn or comp_sam.rstrip("$"),
                "samAccountName": comp_sam,
                "dnsHostName": dns_host,
                "description": description,
                "location": location,
                "operatingSystem": os_name,
                "operatingSystemVersion": os_version,
                "operatingSystemServicePack": os_sp,
                "enabled": enabled,
                "isDomainController": is_dc,
                "primaryGroupId": primary_gid,
                "primaryGroupDn": primary_group["dn"] if primary_group else "",
                "primaryGroupName": primary_group["name"] if primary_group else "",
                "memberOf": member_of,
                "whenCreated": when_created,
                "whenChanged": when_changed,
            },
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _update_ad_computer(req: dict[str, object]) -> dict[str, object]:
    """Atualiza descrição, localização e grupos (Membro de) de um computador no Samba 4 AD DC."""
    try:
        raw_dn = str(req.get("dn", ""))
        loaded = _load_validated_computer_entry(raw_dn, require_non_dc=False)
        if isinstance(loaded, dict):
            return loaded
        base_dn, clean_dn, entry, is_dc = loaded

        comp_cn = (entry.get("cn") or [""])[0].strip()
        comp_sam = (entry.get("samaccountname") or [""])[0].strip()
        primary_gid = (entry.get("primarygroupid") or ["515"])[0].strip()
        primary_group = _resolve_primary_group(base_dn, primary_gid)
        primary_dn_lower = primary_group["dn"].lower() if primary_group else ""

        new_desc = str(req.get("description", "")).strip() if "description" in req else None
        new_loc = str(req.get("location", "")).strip() if "location" in req else None

        ldif_mods: list[str] = []
        for attr_name, new_val, old_key in [
            ("description", new_desc, "description"),
            ("location", new_loc, "location"),
        ]:
            if new_val is None:
                continue
            old_val = (entry.get(old_key) or [""])[0].strip()
            if new_val == old_val:
                continue
            if new_val:
                ldif_mods.append(f"replace: {attr_name}\n{_ldif_attr(attr_name, new_val)}")
            elif old_val:
                ldif_mods.append(f"delete: {attr_name}")

        if ldif_mods:
            ldif_body = f"{_ldif_attr('dn', clean_dn)}\nchangetype: modify\n" + "\n-\n".join(ldif_mods) + "\n"
            _run_ldbmodify(ldif_body)

        if "memberOfDns" in req and isinstance(req.get("memberOfDns"), list):
            if is_dc:
                return {
                    "ok": False,
                    "error": "Não é permitido alterar os grupos de um Controlador de Domínio (Domain Controller).",
                }
            samba_tool_bin = _resolve_samba_tool()
            if not samba_tool_bin:
                return {"ok": False, "error": "samba-tool indisponível para atualizar grupos do computador."}
            if not comp_sam:
                return {"ok": False, "error": "Computador sem sAMAccountName válido para associação de grupos."}

            desired_dns: dict[str, str] = {}
            for raw_g_dn in req.get("memberOfDns") or []:
                g_dn = str(raw_g_dn).strip()
                if not g_dn:
                    continue
                if not g_dn.lower().endswith(f",{base_dn.lower()}"):
                    return {"ok": False, "error": f"Grupo fora do domínio: {g_dn}"}
                if g_dn.lower() == primary_dn_lower:
                    continue
                desired_dns[g_dn.lower()] = g_dn

            current_dns: dict[str, str] = {}
            for raw_g_dn in entry.get("memberof") or []:
                g_dn = raw_g_dn.strip()
                if g_dn and g_dn.lower() != primary_dn_lower:
                    current_dns[g_dn.lower()] = g_dn

            for g_lower, g_dn in desired_dns.items():
                if g_lower not in current_dns:
                    grp_sam = _resolve_group_sam_by_dn(g_dn)
                    if not grp_sam:
                        return {"ok": False, "error": f"Grupo não encontrado: {g_dn}"}
                    res = runner.run(
                        [samba_tool_bin, "group", "addmembers", grp_sam, comp_sam],
                        capture_output=True,
                        text=True,
                        timeout=15,
                        check=False,
                    )
                    if res.returncode != 0:
                        err_msg = (res.stderr or res.stdout or "").strip()
                        return {"ok": False, "error": err_msg or f"Falha ao adicionar computador ao grupo {grp_sam}."}

            for g_lower, g_dn in current_dns.items():
                if g_lower not in desired_dns:
                    grp_sam = _resolve_group_sam_by_dn(g_dn)
                    if not grp_sam:
                        continue
                    res = runner.run(
                        [samba_tool_bin, "group", "removemembers", grp_sam, comp_sam],
                        capture_output=True,
                        text=True,
                        timeout=15,
                        check=False,
                    )
                    if res.returncode != 0:
                        err_msg = (res.stderr or res.stdout or "").strip()
                        return {"ok": False, "error": err_msg or f"Falha ao remover computador do grupo {grp_sam}."}

        return {
            "ok": True,
            "dn": clean_dn,
            "name": comp_cn or comp_sam.rstrip("$"),
            "samAccountName": comp_sam,
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}



# ---------------------------------------------------------------------------
# Registro de ações — AD Computadores
# ---------------------------------------------------------------------------


@action("move_ad_computer", domain="samba_ad", mutating=True)
def handle_move_ad_computer(req: dict) -> dict:
    return _move_ad_computer(
        str(req.get("dn", "")),
        str(req.get("targetOuDn", "")),
    )


@action("delete_ad_computer", domain="samba_ad", mutating=True)
def handle_delete_ad_computer(req: dict) -> dict:
    return _delete_ad_computer(str(req.get("dn", "")))


@action("set_ad_computer_status", domain="samba_ad", mutating=True, max_bytes=32768)
def handle_set_ad_computer_status(req: dict) -> dict:
    return _set_ad_computer_status(
        raw_dn=str(req.get("dn", "")),
        enabled=bool(req.get("enabled", True)),
        restore_trust=req.get("restore_trust") if isinstance(req.get("restore_trust"), dict) else None,
        restore_spns=req.get("restore_spns") if isinstance(req.get("restore_spns"), list) else None,
    )


@action("reset_ad_computer_account", domain="samba_ad", mutating=True)
def handle_reset_ad_computer_account(req: dict) -> dict:
    return _reset_ad_computer_account(str(req.get("dn", "")))


@action("get_ad_computer_details", domain="samba_ad", mutating=False)
def handle_get_ad_computer_details(req: dict) -> dict:
    return _get_ad_computer_details(str(req.get("dn", "")))


@action("update_ad_computer", domain="samba_ad", mutating=True, max_bytes=32768)
def handle_update_ad_computer(req: dict) -> dict:
    return _update_ad_computer(req)
