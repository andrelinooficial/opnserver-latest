"""Validação de elegibilidade de contas locais Linux (grupo opnadmin) para o opnauthd."""

from __future__ import annotations

import grp
import pwd
import re



ALLOWED_LOCAL_USER = "opnserver"


ALLOWED_LOCAL_GROUP = "opnadmin"


DISALLOWED_SHELLS = {"/usr/sbin/nologin", "/sbin/nologin", "/bin/false", "/usr/bin/false"}


_LOCAL_USERNAME_RE = re.compile(r"^[a-z_][a-z0-9_-]{0,31}$")


_BLOCKED_LOCAL_ACCOUNTS = {
    "root",
    "apiopnserver",
    "dbopnserver",
    "www-data",
    "nobody",
    "systemd-network",
    "systemd-resolve",
    "daemon",
    "bin",
    "sys",
    "sync",
    "games",
    "man",
    "lp",
    "mail",
    "news",
    "uucp",
    "proxy",
    "backup",
    "list",
    "irc",
    "_apt",
    "sshd",
    "messagebus",
    "polkitd",
}


def _is_local_passwd_user(clean_username: str) -> bool:
    """Garante que a conta existe localmente em /etc/passwd (impede contas externas via NSS/winbind)."""
    try:
        with open("/etc/passwd", "r", encoding="utf-8", errors="ignore") as fh:
            for line in fh:
                if line.startswith(f"{clean_username}:"):
                    return True
    except OSError:
        return False
    return False


def _resolve_eligible_account(username: str) -> pwd.struct_passwd | None:
    """Defesa em profundidade: aceita apenas usuários locais do Ubuntu (/etc/passwd) no grupo `opnadmin`, UID >= 1000 e shell válido."""
    clean_user = username.strip().lower()
    if clean_user.startswith(".\\"):
        clean_user = clean_user[2:].strip()
    if not clean_user or not _LOCAL_USERNAME_RE.fullmatch(clean_user):
        return None
    if clean_user in _BLOCKED_LOCAL_ACCOUNTS:
        return None
    if not _is_local_passwd_user(clean_user):
        return None
    try:
        pw = pwd.getpwnam(clean_user)
        opnadmin_grp = grp.getgrnam(ALLOWED_LOCAL_GROUP)
    except KeyError:
        return None
    if pw.pw_uid == 0 or pw.pw_uid < 1000:
        return None
    if pw.pw_shell in DISALLOWED_SHELLS:
        return None
    if pw.pw_gid != opnadmin_grp.gr_gid and pw.pw_name not in opnadmin_grp.gr_mem:
        return None
    return pw


def _validate_eligible_account(username: str) -> bool:
    return _resolve_eligible_account(username) is not None
