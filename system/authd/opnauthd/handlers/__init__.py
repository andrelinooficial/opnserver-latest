"""Carregamento explícito de todos os handlers de domínio do `opnauthd`."""

from __future__ import annotations

import importlib

# Ordem explícita de módulos de domínio — importar cada módulo dispara os decoradores `@action`.
HANDLER_MODULES: tuple[str, ...] = (
    "opnauthd.handlers.pam_auth",
    "opnauthd.handlers.terminal",
    "opnauthd.handlers.system_host",
    "opnauthd.handlers.network",
    "opnauthd.handlers.roles",
    "opnauthd.handlers.ad_overview",
    "opnauthd.handlers.ad_ous",
    "opnauthd.handlers.ad_users_create",
    "opnauthd.handlers.ad_users_manage",
    "opnauthd.handlers.ad_logon_hours",
    "opnauthd.handlers.ad_groups",
    "opnauthd.handlers.ad_computers",
    "opnauthd.handlers.dns",
    "opnauthd.handlers.gpo",
    "opnauthd.handlers.fileserver_shares",
    "opnauthd.handlers.fileserver_acl",
)


def register_all_handlers() -> None:
    """Importa todos os módulos de handler para popular o registro do dispatcher."""
    for module_name in HANDLER_MODULES:
        importlib.import_module(module_name)
