"""Handler de gerenciamento de grupos e listagem de principais no Samba AD."""

from __future__ import annotations

import re
import shutil
from pathlib import Path

from opnauthd.core import runner
from opnauthd.dispatcher import action
from opnauthd.core.samba import (
    _get_ad_domain_info,
    _ldif_attr,
    _resolve_group_sam_by_dn,
    _resolve_samba_tool,
    _run_ldbmodify,
    _run_ldbsearch,
)



def _list_ad_groups() -> dict[str, object]:
    """Lista todos os grupos do domínio Samba 4 AD DC para seleção em 'Membro de'."""
    try:
        _, _, base_dn = _get_ad_domain_info()
        entries = _run_ldbsearch(
            ["-b", base_dn, "-s", "sub", "(objectClass=group)", "dn", "cn", "sAMAccountName", "description"]
        )
        groups: list[dict[str, str]] = []
        for item in entries:
            dn = (item.get("dn") or [""])[0].strip()
            name = ((item.get("cn") or item.get("samaccountname") or [""])[0]).strip()
            sam = ((item.get("samaccountname") or [""])[0]).strip()
            desc = ((item.get("description") or [""])[0]).strip()
            if not dn or not name:
                continue
            groups.append({"dn": dn, "name": name, "samAccountName": sam, "description": desc})
        groups.sort(key=lambda g: g["name"].lower())
        return {"ok": True, "groups": groups}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _create_ad_group(
    *,
    raw_parent_dn: str,
    name: str,
    sam_account_name: str,
    group_scope: str,
    group_type: str,
    description: str = "",
) -> dict[str, object]:
    """Cria um grupo real (Security ou Distribution) no Samba 4 AD DC."""
    try:
        _, _, base_dn = _get_ad_domain_info()
        clean_parent = raw_parent_dn.strip()
        if not clean_parent or clean_parent == "domain-root":
            target_parent = f"CN=Users,{base_dn}"
        else:
            is_valid_ou = clean_parent.upper().startswith("OU=")
            is_users_container = clean_parent.lower() == f"cn=users,{base_dn.lower()}"
            if (not is_valid_ou and not is_users_container) or not clean_parent.lower().endswith(f",{base_dn.lower()}"):
                return {
                    "ok": False,
                    "error": "Grupos só podem ser criados em Unidades Organizacionais (OU) ou na pasta padrão Users.",
                }
            target_parent = clean_parent

        if target_parent.lower() == f"ou=domain controllers,{base_dn.lower()}":
            return {
                "ok": False,
                "error": "Não é permitido criar grupos dentro da OU crítica 'Domain Controllers'.",
            }

        parent_entries = _run_ldbsearch(
            ["-b", target_parent, "-s", "base", "(|(objectClass=organizationalUnit)(objectClass=container))", "dn"]
        )
        if not parent_entries:
            return {"ok": False, "error": "Unidade Organizacional ou contêiner Users de destino não encontrado."}

        clean_name = name.strip()
        if (
            not clean_name
            or len(clean_name) > 64
            or clean_name.startswith("-")
            or any(c in clean_name for c in ',=+<>;"/\\')
            or any(ord(c) < 32 for c in clean_name)
        ):
            return {"ok": False, "error": "Nome do grupo inválido."}

        clean_sam = (sam_account_name.strip() or clean_name).strip()
        if not re.match(r"^[a-zA-Z0-9][a-zA-Z0-9._ -]{0,63}$", clean_sam):
            return {
                "ok": False,
                "error": "Nome do grupo (pré-Windows 2000) inválido. Use letras, números, espaços, '.', '_' ou '-'.",
            }

        reserved_groups = {
            "domain admins",
            "enterprise admins",
            "schema admins",
            "administrators",
            "account operators",
            "server operators",
            "backup operators",
            "print operators",
            "replicator",
            "guests",
            "users",
            "krbtgt",
            "dnsadmins",
            "dnsupdateproxy",
            "domain users",
            "domain guests",
            "domain computers",
            "domain controllers",
        }
        if clean_name.lower() in reserved_groups or clean_sam.lower() in reserved_groups:
            return {
                "ok": False,
                "error": f"O nome '{clean_name}' é reservado pelo sistema e não pode ser utilizado.",
            }

        scope_norm_map = {
            "global": "Global",
            "domain": "Domain",
            "domain local": "Domain",
            "domainlocal": "Domain",
            "universal": "Universal",
        }
        mapped_scope = scope_norm_map.get(group_scope.strip().lower())
        if not mapped_scope:
            return {"ok": False, "error": "Escopo de grupo inválido (use Global, Domain local ou Universal)."}

        type_norm_map = {
            "security": "Security",
            "distribution": "Distribution",
        }
        mapped_type = type_norm_map.get(group_type.strip().lower())
        if not mapped_type:
            return {"ok": False, "error": "Tipo de grupo inválido (use Security ou Distribution)."}

        dup_sam = _run_ldbsearch(["-b", base_dn, "-s", "sub", f"(sAMAccountName={clean_sam})", "dn"])
        if dup_sam:
            return {"ok": False, "error": f"Já existe um objeto com o nome pré-Windows 2000 '{clean_sam}' no domínio."}

        dup_cn = _run_ldbsearch(["-b", target_parent, "-s", "one", f"(cn={clean_name})", "dn"])
        if dup_cn:
            return {"ok": False, "error": f"Já existe um grupo chamado '{clean_name}' neste local."}

        samba_tool_bin = _resolve_samba_tool()
        if not samba_tool_bin:
            return {"ok": False, "error": "Binário 'samba-tool' não encontrado no servidor."}

        suffix = f",{base_dn}"
        relative_ou = (
            target_parent[: -len(suffix)]
            if target_parent.lower().endswith(suffix.lower())
            else target_parent
        )

        cmd = [
            samba_tool_bin,
            "group",
            "add",
            clean_name,
            f"--group-scope={mapped_scope}",
            f"--group-type={mapped_type}",
        ]
        if relative_ou and relative_ou.lower() != "cn=users":
            cmd.append(f"--groupou={relative_ou}")
        clean_desc = description.strip()
        if clean_desc:
            cmd.append(f"--description={clean_desc}")

        res = runner.run(cmd, capture_output=True, text=True, timeout=20, check=False)
        if res.returncode != 0:
            err_msg = (res.stderr or res.stdout or "").strip()
            return {"ok": False, "error": err_msg or f"samba-tool group add falhou (código {res.returncode})."}

        created_entries = _run_ldbsearch(
            ["-b", target_parent, "-s", "one", f"(cn={clean_name})", "dn", "sAMAccountName"]
        )
        created_dn = (
            (created_entries[0].get("dn") or [""])[0].strip()
            if created_entries
            else f"CN={clean_name},{target_parent}"
        )

        if created_entries and clean_sam != clean_name:
            _run_ldbmodify(
                f"{_ldif_attr('dn', created_dn)}\nchangetype: modify\nreplace: sAMAccountName\n{_ldif_attr('sAMAccountName', clean_sam)}\n"
            )

        return {
            "ok": True,
            "dn": created_dn,
            "name": clean_name,
            "samAccountName": clean_sam,
            "groupScope": mapped_scope,
            "groupType": mapped_type,
            "parentDn": target_parent,
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _list_ad_principals() -> dict[str, object]:
    """Lista usuários, grupos e computadores do domínio para seleção de membros de grupo."""
    try:
        _, _, base_dn = _get_ad_domain_info()
        entries = _run_ldbsearch(
            [
                "-b",
                base_dn,
                "-s",
                "sub",
                "(|(objectClass=user)(objectClass=group))",
                "dn",
                "cn",
                "sAMAccountName",
                "objectClass",
                "description",
            ]
        )
        principals: list[dict[str, str]] = []
        for item in entries:
            dn = (item.get("dn") or [""])[0].strip()
            sam = (item.get("samaccountname") or [""])[0].strip()
            name = (item.get("cn") or item.get("samaccountname") or [""])[0].strip()
            if not dn or not name or not sam:
                continue
            classes = {c.lower() for c in item.get("objectclass", [])}
            if "computer" in classes:
                obj_type = "Computador"
            elif "group" in classes:
                obj_type = "Grupo de Segurança"
            else:
                obj_type = "Usuário"
            desc = (item.get("description") or [""])[0].strip()
            principals.append(
                {
                    "dn": dn,
                    "name": name,
                    "samAccountName": sam,
                    "type": obj_type,
                    "description": desc,
                }
            )
        principals.sort(key=lambda p: (p["type"], p["name"].lower()))
        return {"ok": True, "principals": principals}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _decode_group_type_flags(group_type_raw: str) -> tuple[str, str]:
    try:
        gt = int(group_type_raw)
    except ValueError:
        return "Global", "Security"
    is_security = (gt & 0x80000000) != 0 or gt < 0
    g_type = "Security" if is_security else "Distribution"
    if (gt & 0x4) != 0:
        g_scope = "Domain"
    elif (gt & 0x8) != 0:
        g_scope = "Universal"
    else:
        g_scope = "Global"
    return g_scope, g_type


def _resolve_principal_by_dn(member_dn: str) -> dict[str, str]:
    entries = _run_ldbsearch(
        ["-b", member_dn, "-s", "base", "(objectClass=*)", "dn", "cn", "sAMAccountName", "objectClass"]
    )
    if not entries:
        rdn_name = member_dn.split(",", 1)[0]
        if rdn_name.upper().startswith("CN="):
            rdn_name = rdn_name[3:]
        return {"dn": member_dn, "name": rdn_name, "samAccountName": rdn_name, "type": "Usuário"}
    entry = entries[0]
    name = (entry.get("cn") or entry.get("samaccountname") or [""])[0].strip()
    sam = (entry.get("samaccountname") or [""])[0].strip() or name
    classes = {c.lower() for c in entry.get("objectclass", [])}
    if "computer" in classes:
        obj_type = "Computador"
    elif "group" in classes:
        obj_type = "Grupo de Segurança"
    else:
        obj_type = "Usuário"
    return {"dn": member_dn, "name": name, "samAccountName": sam, "type": obj_type}


def _get_ad_group_details(raw_dn: str) -> dict[str, object]:
    """Lê atributos e membros reais de um grupo no Samba 4 AD DC."""
    try:
        _, _, base_dn = _get_ad_domain_info()
        clean_dn = raw_dn.strip()
        if not clean_dn or not clean_dn.lower().endswith(f",{base_dn.lower()}"):
            return {"ok": False, "error": "Distinguished Name do grupo fora do domínio."}

        entries = _run_ldbsearch(
            [
                "-b",
                clean_dn,
                "-s",
                "base",
                "(objectClass=group)",
                "dn",
                "cn",
                "sAMAccountName",
                "description",
                "mail",
                "groupType",
                "member",
                "memberOf",
                "isCriticalSystemObject",
            ]
        )
        if not entries:
            return {"ok": False, "error": "Grupo não encontrado no Samba 4 AD DC."}

        entry = entries[0]
        cn_val = (entry.get("cn") or [""])[0].strip()
        sam = (entry.get("samaccountname") or [""])[0].strip()
        g_scope, g_type = _decode_group_type_flags((entry.get("grouptype") or ["0"])[0].strip())
        is_critical = (entry.get("iscriticalsystemobject") or [""])[0].strip().upper() == "TRUE"

        members = [_resolve_principal_by_dn(m.strip()) for m in (entry.get("member") or []) if m.strip()]
        members.sort(key=lambda m: m["name"].lower())

        member_of_groups: list[dict[str, object]] = []
        for grp_dn in entry.get("memberof") or []:
            clean_g = grp_dn.strip()
            if not clean_g:
                continue
            g_name = clean_g.split(",", 1)[0]
            if g_name.upper().startswith("CN="):
                g_name = g_name[3:]
            member_of_groups.append({"dn": clean_g, "name": g_name, "isPrimary": False})
        member_of_groups.sort(key=lambda g: str(g["name"]).lower())

        return {
            "ok": True,
            "dn": clean_dn,
            "name": cn_val,
            "samAccountName": sam,
            "description": (entry.get("description") or [""])[0],
            "email": (entry.get("mail") or [""])[0],
            "groupScope": g_scope,
            "groupType": g_type,
            "isSystemGroup": is_critical or f",cn=builtin,{base_dn.lower()}" in clean_dn.lower(),
            "members": members,
            "memberOfGroups": member_of_groups,
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _update_ad_group(req: dict[str, object]) -> dict[str, object]:
    """Atualiza propriedades e membros reais de um grupo no Samba 4 AD DC."""
    try:
        _, _, base_dn = _get_ad_domain_info()
        clean_dn = str(req.get("dn", "")).strip()
        if not clean_dn or not clean_dn.lower().endswith(f",{base_dn.lower()}"):
            return {"ok": False, "error": "Distinguished Name do grupo fora do domínio."}

        entries = _run_ldbsearch(
            [
                "-b",
                clean_dn,
                "-s",
                "base",
                "(objectClass=group)",
                "dn",
                "cn",
                "sAMAccountName",
                "description",
                "mail",
                "member",
                "memberOf",
                "isCriticalSystemObject",
            ]
        )
        if not entries:
            return {"ok": False, "error": "Grupo não encontrado no Samba 4 AD DC."}

        entry = entries[0]
        current_sam = (entry.get("samaccountname") or [""])[0].strip()
        is_critical = (entry.get("iscriticalsystemobject") or [""])[0].strip().upper() == "TRUE"
        is_system_group = is_critical or f",cn=builtin,{base_dn.lower()}" in clean_dn.lower()

        new_sam = str(req.get("samAccountName", current_sam)).strip()
        if not re.match(r"^[a-zA-Z0-9][a-zA-Z0-9._ -]{0,63}$", new_sam):
            return {"ok": False, "error": "Nome do grupo (pré-Windows 2000) inválido."}

        if is_system_group and new_sam.lower() != current_sam.lower():
            return {"ok": False, "error": f"Não é permitido alterar o identificador do grupo protegido '{current_sam}'."}

        if new_sam.lower() != current_sam.lower():
            dup_sam = _run_ldbsearch(["-b", base_dn, "-s", "sub", f"(sAMAccountName={new_sam})", "dn"])
            if dup_sam and (dup_sam[0].get("dn") or [""])[0].strip().lower() != clean_dn.lower():
                return {"ok": False, "error": f"Já existe um objeto com o nome '{new_sam}' no domínio."}

        attr_map = [
            ("sAMAccountName", "samaccountname", new_sam),
            ("description", "description", str(req.get("description", "")).strip()),
            ("mail", "mail", str(req.get("email", "")).strip()),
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

        if ldif_ops:
            ldif_body = "\n-\n".join(ldif_ops)
            _run_ldbmodify(f"{_ldif_attr('dn', clean_dn)}\nchangetype: modify\n{ldif_body}\n")

        samba_tool_bin = _resolve_samba_tool()
        raw_member_dns = req.get("memberDns")
        if isinstance(raw_member_dns, list):
            if not samba_tool_bin:
                return {"ok": False, "error": "Binário 'samba-tool' não encontrado para atualizar membros."}
            current_members = {m.strip().lower(): m.strip() for m in (entry.get("member") or []) if m.strip()}
            desired_members: dict[str, str] = {}
            for raw_m in raw_member_dns:
                m_dn = str(raw_m).strip()
                if not m_dn or not m_dn.lower().endswith(f",{base_dn.lower()}"):
                    continue
                if m_dn.lower() == clean_dn.lower():
                    return {"ok": False, "error": "Não é permitido adicionar um grupo como membro de si mesmo."}
                desired_members[m_dn.lower()] = m_dn

            to_add = [dn for k, dn in desired_members.items() if k not in current_members]
            to_remove = [dn for k, dn in current_members.items() if k not in desired_members]

            protected_admin_groups = {"domain admins", "enterprise admins", "schema admins", "administrators"}
            for m_dn in to_remove:
                principal = _resolve_principal_by_dn(m_dn)
                m_sam = principal["samAccountName"]
                if current_sam.lower() in protected_admin_groups and m_sam.lower() == "administrator":
                    return {
                        "ok": False,
                        "error": f"Por segurança, não é permitido remover 'Administrator' do grupo '{current_sam}'.",
                    }
                rem_res = runner.run(
                    [samba_tool_bin, "group", "removemembers", new_sam, m_sam],
                    capture_output=True,
                    text=True,
                    timeout=15,
                    check=False,
                )
                if rem_res.returncode != 0:
                    err_msg = (rem_res.stderr or rem_res.stdout or "").strip()
                    return {"ok": False, "error": err_msg or f"Falha ao remover '{m_sam}' do grupo."}

            for m_dn in to_add:
                principal = _resolve_principal_by_dn(m_dn)
                m_sam = principal["samAccountName"]
                add_res = runner.run(
                    [samba_tool_bin, "group", "addmembers", new_sam, m_sam],
                    capture_output=True,
                    text=True,
                    timeout=15,
                    check=False,
                )
                if add_res.returncode != 0:
                    err_msg = (add_res.stderr or add_res.stdout or "").strip()
                    return {"ok": False, "error": err_msg or f"Falha ao adicionar '{m_sam}' ao grupo."}

        raw_member_of_dns = req.get("memberOfDns")
        if isinstance(raw_member_of_dns, list):
            if not samba_tool_bin:
                return {"ok": False, "error": "Binário 'samba-tool' não encontrado para atualizar grupos."}
            current_parents = {g.strip().lower(): g.strip() for g in (entry.get("memberof") or []) if g.strip()}
            desired_parents: dict[str, str] = {}
            for raw_g in raw_member_of_dns:
                g_dn = str(raw_g).strip()
                if not g_dn or not g_dn.lower().endswith(f",{base_dn.lower()}"):
                    continue
                if g_dn.lower() == clean_dn.lower():
                    return {"ok": False, "error": "Não é permitido adicionar um grupo como membro de si mesmo."}
                desired_parents[g_dn.lower()] = g_dn

            for g_dn in [dn for k, dn in desired_parents.items() if k not in current_parents]:
                g_sam = _resolve_group_sam_by_dn(g_dn)
                if not g_sam:
                    continue
                add_res = runner.run(
                    [samba_tool_bin, "group", "addmembers", g_sam, new_sam],
                    capture_output=True,
                    text=True,
                    timeout=15,
                    check=False,
                )
                if add_res.returncode != 0:
                    err_msg = (add_res.stderr or add_res.stdout or "").strip()
                    return {"ok": False, "error": err_msg or f"Falha ao adicionar grupo em '{g_sam}'."}

            for g_dn in [dn for k, dn in current_parents.items() if k not in desired_parents]:
                g_sam = _resolve_group_sam_by_dn(g_dn)
                if not g_sam:
                    continue
                rem_res = runner.run(
                    [samba_tool_bin, "group", "removemembers", g_sam, new_sam],
                    capture_output=True,
                    text=True,
                    timeout=15,
                    check=False,
                )
                if rem_res.returncode != 0:
                    err_msg = (rem_res.stderr or rem_res.stdout or "").strip()
                    return {"ok": False, "error": err_msg or f"Falha ao remover grupo de '{g_sam}'."}

        return _get_ad_group_details(clean_dn)
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _delete_ad_group(raw_dn: str) -> dict[str, object]:
    """Exclui um grupo real no Samba 4 AD DC (bloqueando grupos internos/críticos e grupos primários)."""
    try:
        _, _, base_dn = _get_ad_domain_info()
        clean_dn = raw_dn.strip()
        lower_dn = clean_dn.lower()

        if not clean_dn or not lower_dn.endswith(f",{base_dn.lower()}"):
            return {"ok": False, "error": "Distinguished Name do grupo fora do domínio."}

        if f",cn=builtin,{base_dn.lower()}" in lower_dn or f",ou=domain controllers,{base_dn.lower()}" in lower_dn:
            return {
                "ok": False,
                "error": "Não é permitido excluir grupos internos (Builtin) ou de Controladores de Domínio.",
            }

        entries = _run_ldbsearch(
            [
                "-b",
                clean_dn,
                "-s",
                "base",
                "(objectClass=group)",
                "dn",
                "cn",
                "sAMAccountName",
                "isCriticalSystemObject",
                "primaryGroupToken",
            ]
        )
        if not entries:
            return {"ok": False, "error": "Grupo não encontrado no Samba 4 AD DC."}

        entry = entries[0]
        grp_cn = (entry.get("cn") or [""])[0].strip()
        grp_sam = (entry.get("samaccountname") or [""])[0].strip()
        is_critical = (entry.get("iscriticalsystemobject") or [""])[0].strip().upper() == "TRUE"
        primary_token = (entry.get("primarygrouptoken") or [""])[0].strip()

        protected_groups = {
            "domain admins",
            "enterprise admins",
            "schema admins",
            "administrators",
            "account operators",
            "server operators",
            "backup operators",
            "print operators",
            "replicator",
            "guests",
            "users",
            "krbtgt",
            "dnsadmins",
            "dnsupdateproxy",
            "domain users",
            "domain guests",
            "domain computers",
            "domain controllers",
            "cert publishers",
            "ras and ias servers",
            "group policy creator owners",
            "read-only domain controllers",
            "enterprise read-only domain controllers",
            "allowed rodc password replication group",
            "denied rodc password replication group",
            "cloneable domain controllers",
            "protected users",
            "key admins",
            "enterprise key admins",
        }
        if (
            is_critical
            or grp_sam.lower() in protected_groups
            or grp_cn.lower() in protected_groups
        ):
            return {
                "ok": False,
                "error": f"O grupo '{grp_cn or grp_sam}' é protegido pelo sistema e não pode ser excluído.",
            }

        if primary_token and primary_token.isdigit():
            primary_holders = _run_ldbsearch(
                ["-b", base_dn, "-s", "sub", f"(&(objectClass=user)(primaryGroupID={primary_token}))", "dn"]
            )
            if primary_holders:
                return {
                    "ok": False,
                    "error": f"Não é permitido excluir o grupo '{grp_cn or grp_sam}' porque ele é o grupo primário de uma ou mais contas do domínio.",
                }

        samba_tool_bin = _resolve_samba_tool()
        target_name = grp_sam or grp_cn
        if samba_tool_bin and target_name:
            res = runner.run(
                [samba_tool_bin, "group", "delete", target_name],
                capture_output=True,
                text=True,
                timeout=20,
                check=False,
            )
            if res.returncode == 0:
                return {
                    "ok": True,
                    "deletedDn": clean_dn,
                    "name": grp_cn or target_name,
                    "samAccountName": grp_sam,
                }
            tool_err = (res.stderr or res.stdout or "").strip()
        else:
            tool_err = ""

        ldbdel_bin = shutil.which("ldbdel") or "/usr/bin/ldbdel"
        if not Path(ldbdel_bin).is_file():
            return {"ok": False, "error": tool_err or "Falha ao excluir grupo: samba-tool/ldbdel indisponível."}

        del_res = runner.run(
            [ldbdel_bin, "-H", "/var/lib/samba/private/sam.ldb", clean_dn],
            capture_output=True,
            text=True,
            timeout=15,
            check=False,
        )
        if del_res.returncode != 0:
            err_msg = (del_res.stderr or del_res.stdout or "").strip()
            return {"ok": False, "error": err_msg or tool_err or f"ldbdel falhou ao remover grupo (código {del_res.returncode})."}

        return {
            "ok": True,
            "deletedDn": clean_dn,
            "name": grp_cn or target_name,
            "samAccountName": grp_sam,
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}



# ---------------------------------------------------------------------------
# Registro de ações — AD Grupos e Principais
# ---------------------------------------------------------------------------


@action("list_ad_groups", domain="samba_ad", mutating=False)
def handle_list_ad_groups(_req: dict) -> dict:
    return _list_ad_groups()


@action("create_ad_group", domain="samba_ad", mutating=True)
def handle_create_ad_group(req: dict) -> dict:
    return _create_ad_group(
        raw_parent_dn=str(req.get("parentDn", "")),
        name=str(req.get("name", "")),
        sam_account_name=str(req.get("samAccountName", "")),
        group_scope=str(req.get("groupScope", "Global")),
        group_type=str(req.get("groupType", "Security")),
        description=str(req.get("description", "")),
    )


@action("list_ad_principals", domain="samba_ad", mutating=False)
def handle_list_ad_principals(_req: dict) -> dict:
    return _list_ad_principals()


@action("get_ad_group_details", domain="samba_ad", mutating=False)
def handle_get_ad_group_details(req: dict) -> dict:
    return _get_ad_group_details(str(req.get("dn", "")))


@action("update_ad_group", domain="samba_ad", mutating=True, max_bytes=32768)
def handle_update_ad_group(req: dict) -> dict:
    return _update_ad_group(req)


@action("delete_ad_group", domain="samba_ad", mutating=True)
def handle_delete_ad_group(req: dict) -> dict:
    return _delete_ad_group(str(req.get("dn", "")))
