"""Handler de gerenciamento de Unidades Organizacionais (OUs) no Samba AD."""

from __future__ import annotations

import re
import shutil
from pathlib import Path

from opnauthd.core import runner
from opnauthd.dispatcher import action
from opnauthd.core.samba import (
    _get_ad_domain_info,
    _ldif_attr,
    _resolve_samba_tool,
    _run_ldbmodify,
    _run_ldbsearch,
)



_OU_INVALID_CHARS_RE = re.compile(r'[,=\\/"<>#;+\x00-\x1f]')


def _create_ad_ou(raw_name: str, raw_parent_dn: str, raw_description: str = "") -> dict[str, object]:
    """Cria uma Unidade Organizacional real no Samba 4 AD DC (apenas na raiz ou dentro de outra OU)."""
    try:
        _, _, base_dn = _get_ad_domain_info()
        ou_name = raw_name.strip()
        if not ou_name or len(ou_name) > 64:
            return {"ok": False, "error": "Nome da Unidade Organizacional inválido (1 a 64 caracteres)."}
        if _OU_INVALID_CHARS_RE.search(ou_name):
            return {
                "ok": False,
                "error": "O nome da OU não pode conter os caracteres , = \\ / \" < > # ; +",
            }

        clean_parent = raw_parent_dn.strip()
        if not clean_parent or clean_parent == "domain-root":
            target_parent = base_dn
        else:
            if not clean_parent.upper().startswith("OU="):
                return {
                    "ok": False,
                    "error": "Unidades Organizacionais só podem ser criadas na raiz da floresta ou dentro de outra OU (nunca em contêineres padrão como Users/Computers/Builtin).",
                }
            if not clean_parent.lower().endswith(f",{base_dn.lower()}"):
                return {"ok": False, "error": "OU pai fora do domínio provisionado."}
            target_parent = clean_parent

        samba_tool_bin = _resolve_samba_tool()
        if not samba_tool_bin:
            return {"ok": False, "error": "Binário 'samba-tool' não encontrado no servidor."}

        new_ou_dn = f"OU={ou_name},{target_parent}"
        cmd = [samba_tool_bin, "ou", "create", new_ou_dn]
        desc = raw_description.strip()
        if desc:
            cmd.append(f"--description={desc[:255]}")

        res = runner.run(cmd, capture_output=True, text=True, timeout=20, check=False)
        if res.returncode != 0:
            err_msg = (res.stderr or res.stdout or "").strip()
            return {"ok": False, "error": err_msg or f"samba-tool ou create falhou (código {res.returncode})."}

        return {"ok": True, "dn": new_ou_dn, "name": ou_name}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _delete_ad_ou(raw_dn: str, force_subtree: bool = True) -> dict[str, object]:
    """Exclui uma OU real no Samba 4 AD DC (inclusive com sub-OUs e objetos internos)."""
    try:
        _, _, base_dn = _get_ad_domain_info()
        clean_dn = raw_dn.strip()
        if not clean_dn.upper().startswith("OU=") or not clean_dn.lower().endswith(f",{base_dn.lower()}"):
            return {
                "ok": False,
                "error": "Apenas Unidades Organizacionais (OU=...) dentro do domínio provisionado podem ser excluídas.",
            }

        if clean_dn.lower() == f"ou=domain controllers,{base_dn.lower()}":
            return {
                "ok": False,
                "error": "A OU crítica 'Domain Controllers' não pode ser excluída.",
            }

        existing = _run_ldbsearch(["-b", clean_dn, "-s", "base", "(objectClass=organizationalUnit)", "dn"])
        if not existing:
            return {"ok": False, "error": "Unidade Organizacional não encontrada no Samba 4 AD DC."}

        samba_tool_bin = _resolve_samba_tool()
        if samba_tool_bin:
            cmd = [samba_tool_bin, "ou", "delete", clean_dn]
            if force_subtree:
                cmd.append("--force-subtree-delete")
            res = runner.run(cmd, capture_output=True, text=True, timeout=30, check=False)
            if res.returncode == 0:
                return {"ok": True, "deletedDn": clean_dn}
            # Se --force-subtree-delete não for suportado ou falhar por filhos, faz fallback bottom-up com ldbdel
            err_text = (res.stderr or res.stdout or "").strip()
            if not force_subtree:
                return {"ok": False, "error": err_text or f"samba-tool ou delete falhou (código {res.returncode})."}

        ldbdel_bin = shutil.which("ldbdel") or "/usr/bin/ldbdel"
        if not Path(ldbdel_bin).is_file():
            return {"ok": False, "error": "Utilitário 'ldbdel' não encontrado para remoção recursiva da OU."}

        descendants = _run_ldbsearch(["-b", clean_dn, "-s", "sub", "(objectClass=*)", "dn"])
        dns_to_delete = [
            (entry.get("dn") or [""])[0].strip()
            for entry in descendants
            if (entry.get("dn") or [""])[0].strip()
        ]
        # Ordena do mais profundo para a raiz da OU para remover filhos antes dos pais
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
                err_out = (del_res.stderr or del_res.stdout or "").strip()
                return {
                    "ok": False,
                    "error": err_out or f"Falha ao remover objeto '{target_dn}' durante exclusão da OU.",
                }

        return {"ok": True, "deletedDn": clean_dn}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _get_ad_ou_details(raw_dn: str) -> dict[str, object]:
    """Lê atributos reais (name/ou e description) de uma Unidade Organizacional no Samba 4 AD DC."""
    try:
        _, _, base_dn = _get_ad_domain_info()
        clean_dn = raw_dn.strip()
        if (
            not clean_dn
            or not clean_dn.upper().startswith("OU=")
            or not clean_dn.lower().endswith(f",{base_dn.lower()}")
        ):
            return {"ok": False, "error": "Distinguished Name da Unidade Organizacional inválido."}

        entries = _run_ldbsearch(
            [
                "-b",
                clean_dn,
                "-s",
                "base",
                "(objectClass=organizationalUnit)",
                "dn",
                "ou",
                "name",
                "description",
            ]
        )
        if not entries:
            return {"ok": False, "error": "Unidade Organizacional não encontrada no Samba 4 AD DC."}

        entry = entries[0]
        ou_name = (entry.get("ou") or entry.get("name") or [""])[0].strip()
        description = (entry.get("description") or [""])[0]
        is_dc_ou = clean_dn.lower() == f"ou=domain controllers,{base_dn.lower()}"

        return {
            "ok": True,
            "dn": clean_dn,
            "name": ou_name,
            "description": description,
            "isDomainControllers": is_dc_ou,
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _update_ad_ou(*, raw_dn: str, raw_name: str, raw_description: str) -> dict[str, object]:
    """Renomeia (apenas a OU clicada) e/ou atualiza a descrição de uma OU real no Samba 4 AD DC."""
    try:
        _, _, base_dn = _get_ad_domain_info()
        clean_dn = raw_dn.strip()
        if (
            not clean_dn
            or not clean_dn.upper().startswith("OU=")
            or not clean_dn.lower().endswith(f",{base_dn.lower()}")
        ):
            return {"ok": False, "error": "Distinguished Name da Unidade Organizacional inválido."}

        entries = _run_ldbsearch(
            [
                "-b",
                clean_dn,
                "-s",
                "base",
                "(objectClass=organizationalUnit)",
                "dn",
                "ou",
                "name",
                "description",
            ]
        )
        if not entries:
            return {"ok": False, "error": "Unidade Organizacional não encontrada no Samba 4 AD DC."}

        entry = entries[0]
        current_name = (entry.get("ou") or entry.get("name") or [""])[0].strip()
        current_desc = (entry.get("description") or [""])[0]
        is_dc_ou = clean_dn.lower() == f"ou=domain controllers,{base_dn.lower()}"

        new_name = raw_name.strip()
        if not new_name:
            return {"ok": False, "error": "Informe o nome da Unidade Organizacional."}
        if len(new_name) > 64 or any(c in new_name for c in ',=+<>;"/\\') or any(ord(c) < 32 for c in new_name):
            return {"ok": False, "error": "Nome de Unidade Organizacional inválido."}

        if is_dc_ou and new_name.lower() != current_name.lower():
            return {
                "ok": False,
                "error": "Não é permitido renomear a Unidade Organizacional crítica 'Domain Controllers'.",
            }

        new_desc = raw_description.strip()
        target_dn = clean_dn

        # 1. Atualiza descrição se alterada
        if new_desc != current_desc:
            if new_desc:
                op_line = f"replace: description\n{_ldif_attr('description', new_desc)}"
            else:
                op_line = "delete: description"
            _run_ldbmodify(f"{_ldif_attr('dn', clean_dn)}\nchangetype: modify\n{op_line}\n")

        # 2. Renomeia apenas a OU clicada (sem alterar nomes das sub-OUs/objetos internos)
        if new_name != current_name:
            if "," not in clean_dn:
                return {"ok": False, "error": "Não foi possível determinar o contêiner pai da OU."}
            parent_dn = clean_dn.split(",", 1)[1]
            candidate_dn = f"OU={new_name},{parent_dn}"

            existing = _run_ldbsearch(["-b", parent_dn, "-s", "one", f"(ou={new_name})", "dn"])
            if existing and (existing[0].get("dn") or [""])[0].strip().lower() != clean_dn.lower():
                return {
                    "ok": False,
                    "error": f"Já existe uma Unidade Organizacional chamada '{new_name}' neste local.",
                }

            ldbrename_bin = shutil.which("ldbrename") or "/usr/bin/ldbrename"
            if not Path(ldbrename_bin).is_file():
                return {"ok": False, "error": "Utilitário 'ldbrename' (ldb-tools) não encontrado no servidor."}

            ren_res = runner.run(
                [ldbrename_bin, "-H", "/var/lib/samba/private/sam.ldb", clean_dn, candidate_dn],
                capture_output=True,
                text=True,
                timeout=20,
                check=False,
            )
            if ren_res.returncode != 0:
                err_msg = (ren_res.stderr or ren_res.stdout or "").strip()
                return {
                    "ok": False,
                    "error": err_msg or f"ldbrename falhou ao renomear OU (código {ren_res.returncode}).",
                }
            target_dn = candidate_dn

        details = _get_ad_ou_details(target_dn)
        if not details.get("ok"):
            return details
        details["oldDn"] = clean_dn
        details["newDn"] = target_dn
        return details
    except Exception as exc:
        return {"ok": False, "error": str(exc)}



# ---------------------------------------------------------------------------
# Registro de ações — AD OUs
# ---------------------------------------------------------------------------


@action("create_ad_ou", domain="samba_ad", mutating=True)
def handle_create_ad_ou(req: dict) -> dict:
    return _create_ad_ou(
        str(req.get("name", "")),
        str(req.get("parentDn", "")),
        str(req.get("description", "")),
    )


@action("delete_ad_ou", domain="samba_ad", mutating=True)
def handle_delete_ad_ou(req: dict) -> dict:
    return _delete_ad_ou(
        str(req.get("dn", "")),
        bool(req.get("forceSubtree", True)),
    )


@action("get_ad_ou_details", domain="samba_ad", mutating=False)
def handle_get_ad_ou_details(req: dict) -> dict:
    return _get_ad_ou_details(str(req.get("dn", "")))


@action("update_ad_ou", domain="samba_ad", mutating=True)
def handle_update_ad_ou(req: dict) -> dict:
    return _update_ad_ou(
        raw_dn=str(req.get("dn", "")),
        raw_name=str(req.get("name", "")),
        raw_description=str(req.get("description", "")),
    )
