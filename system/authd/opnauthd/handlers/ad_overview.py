"""Handler de visão geral e listagem de objetos do Active Directory (Samba AD)."""

from __future__ import annotations

from opnauthd.dispatcher import action
from opnauthd.core.samba import (
    _get_ad_domain_info,
    _run_ldbsearch,
)



def _get_ad_overview() -> dict[str, object]:
    """Consulta a árvore real de contêineres e OUs do Samba 4 AD DC."""
    try:
        domain_name, netbios_name, base_dn = _get_ad_domain_info()
        entries = _run_ldbsearch(
            [
                "-b",
                base_dn,
                "-s",
                "one",
                "(|(objectClass=container)(objectClass=organizationalUnit)(objectClass=builtinDomain))",
                "dn",
                "cn",
                "ou",
                "name",
                "objectClass",
            ]
        )
        priority_order = {
            "builtin": 0,
            "computers": 1,
            "domain controllers": 2,
            "foreignsecurityprincipals": 3,
            "managed service accounts": 4,
            "users": 5,
        }
        containers: list[dict[str, object]] = []
        ou_nodes_by_dn: dict[str, dict[str, object]] = {}
        for entry in entries:
            dn = (entry.get("dn") or [""])[0].strip()
            if not dn or dn.lower() == base_dn.lower():
                continue
            name = (
                (entry.get("name") or [""])[0]
                or (entry.get("ou") or [""])[0]
                or (entry.get("cn") or [""])[0]
                or dn.split(",", 1)[0]
            ).strip()
            classes = {c.lower() for c in entry.get("objectclass", [])}
            if "builtindomain" in classes or name.lower() == "builtin":
                kind = "builtin"
            elif dn.upper().startswith("OU=DOMAIN CONTROLLERS,"):
                kind = "dc"
            elif "organizationalunit" in classes:
                kind = "ou"
            else:
                kind = "container"
            node: dict[str, object] = {"dn": dn, "name": name, "kind": kind, "children": []}
            containers.append(node)
            if kind in ("ou", "dc"):
                ou_nodes_by_dn[dn.lower()] = node

        # Popula recursivamente OUs filhas (OU=... dentro de outra OU=...)
        all_ous = _run_ldbsearch(
            ["-b", base_dn, "-s", "sub", "(objectClass=organizationalUnit)", "dn", "ou", "name"]
        )
        for entry in all_ous:
            dn = (entry.get("dn") or [""])[0].strip()
            if not dn or dn.lower() == base_dn.lower() or dn.lower() in ou_nodes_by_dn:
                continue
            name = (
                (entry.get("name") or [""])[0]
                or (entry.get("ou") or [""])[0]
                or dn.split(",", 1)[0]
            ).strip()
            ou_nodes_by_dn[dn.lower()] = {"dn": dn, "name": name, "kind": "ou", "children": []}

        for dn_lower, node in ou_nodes_by_dn.items():
            if "," not in dn_lower:
                continue
            parent_dn_lower = dn_lower.split(",", 1)[1].strip()
            if parent_dn_lower != base_dn.lower() and parent_dn_lower in ou_nodes_by_dn:
                parent_children = ou_nodes_by_dn[parent_dn_lower].get("children")
                if isinstance(parent_children, list):
                    parent_children.append(node)

        def _sort_children(node_list: list[dict[str, object]]) -> None:
            for n in node_list:
                ch = n.get("children")
                if isinstance(ch, list) and ch:
                    ch.sort(key=lambda item: str(item.get("name", "")).lower())
                    _sort_children(ch)

        _sort_children(containers)
        containers.sort(key=lambda c: (priority_order.get(str(c["name"]).lower(), 50), str(c["name"]).lower()))
        return {
            "ok": True,
            "domainName": domain_name,
            "netbiosName": netbios_name,
            "baseDn": base_dn,
            "containers": containers,
            "savestates": [],
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _get_ad_objects(raw_dn: str) -> dict[str, object]:
    """Lista objetos reais (usuários, grupos, computadores, OUs) de um contêiner AD."""
    try:
        _, _, base_dn = _get_ad_domain_info()
        clean_dn = raw_dn.strip()
        if not clean_dn or clean_dn == "domain-root":
            target_dn = base_dn
        elif "DC=" not in clean_dn.upper():
            target_dn = f"{clean_dn},{base_dn}"
        else:
            target_dn = clean_dn

        if not target_dn.lower().endswith(base_dn.lower()):
            return {"ok": False, "error": "Distinguished Name fora do domínio configurado."}

        entries = _run_ldbsearch(
            [
                "-b",
                target_dn,
                "-s",
                "one",
                "(objectClass=*)",
                "dn",
                "cn",
                "ou",
                "name",
                "sAMAccountName",
                "objectClass",
                "description",
                "userAccountControl",
                "dNSHostName",
            ]
        )

        type_rank = {
            "Unidade Organizacional": 0,
            "Contêiner": 1,
            "Usuário": 2,
            "Grupo de Segurança": 3,
            "Computador": 4,
        }
        objects: list[dict[str, object]] = []
        for entry in entries:
            dn = (entry.get("dn") or [""])[0].strip()
            if not dn or dn.lower() == target_dn.lower():
                continue
            classes = {c.lower() for c in entry.get("objectclass", [])}
            if "computer" in classes:
                obj_type = "Computador"
            elif "person" in classes or "user" in classes:
                obj_type = "Usuário"
            elif "group" in classes:
                obj_type = "Grupo de Segurança"
            elif "organizationalunit" in classes:
                obj_type = "Unidade Organizacional"
            else:
                obj_type = "Contêiner"

            name = (
                (entry.get("cn") or [""])[0]
                or (entry.get("ou") or [""])[0]
                or (entry.get("name") or [""])[0]
                or (entry.get("samaccountname") or [""])[0]
                or dn.split(",", 1)[0]
            ).strip()

            description = (entry.get("description") or [""])[0].strip()
            if not description and obj_type == "Computador":
                description = (entry.get("dnshostname") or [""])[0].strip()

            sam_val = (entry.get("samaccountname") or [""])[0].strip()
            item: dict[str, object] = {
                "dn": dn,
                "name": name,
                "type": obj_type,
                "description": description,
            }
            if sam_val:
                item["samAccountName"] = sam_val
            uac_vals = entry.get("useraccountcontrol") or []
            if uac_vals:
                try:
                    uac = int(uac_vals[0])
                    item["enabled"] = (uac & 2) == 0
                except ValueError:
                    pass
            objects.append(item)

        objects.sort(key=lambda o: (type_rank.get(str(o["type"]), 9), str(o["name"]).lower()))
        return {"ok": True, "objects": objects}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}



# ---------------------------------------------------------------------------
# Registro de ações — AD Overview / Objetos
# ---------------------------------------------------------------------------


@action("get_ad_overview", domain="samba_ad", mutating=False)
def handle_get_ad_overview(_req: dict) -> dict:
    return _get_ad_overview()


@action("get_ad_objects", domain="samba_ad", mutating=False)
def handle_get_ad_objects(req: dict) -> dict:
    dn = str(req.get("dn", "")).strip()
    return _get_ad_objects(dn)
