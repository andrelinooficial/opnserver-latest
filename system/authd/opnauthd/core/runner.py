"""Camada única e restrita de execução de comandos do sistema (`subprocess`).

Regras de segurança aplicadas em todas as execuções privilegiadas (root):
1. Nenhum handler pode importar `subprocess` diretamente — tudo passa por aqui.
2. `shell=True` é estritamente proibido (levanta `PermissionError`).
3. O comando deve ser sempre uma sequência (lista/tupla) de strings, nunca uma string única.
4. O binário executável deve pertencer explicitamente à `ALLOWED_BINARIES`.
5. Nenhum argumento pode conter byte nulo (`\\x00`).
"""

from __future__ import annotations

import os
import shutil
import subprocess
from collections.abc import Sequence
from pathlib import Path
from typing import Any

# Reexportados para compatibilidade sem que handlers precisem importar `subprocess`
TimeoutExpired = subprocess.TimeoutExpired
PIPE = subprocess.PIPE
STDOUT = subprocess.STDOUT
DEVNULL = subprocess.DEVNULL
CompletedProcess = subprocess.CompletedProcess

# Allowlist estrita de binários que o daemon privilegiado está autorizado a executar.
ALLOWED_BINARIES: frozenset[str] = frozenset(
    {
        # Autenticação local
        "chpasswd",
        # Hostname e serviços
        "hostname",
        "hostnamectl",
        "systemctl",
        "timedatectl",
        # Rede / Netplan / Conectividade / TLS / Firewall
        "ip",
        "ss",
        "netplan",
        "networkctl",
        "ping",
        "arping",
        "openssl",
        "nginx",
        "ufw",
        # Gerenciamento de pacotes (Roles)
        "apt-get",
        "apt-cache",
        "dpkg",
        "dpkg-query",
        "debconf-set-selections",
        # Samba AD / LDB / DNS
        "samba-tool",
        "samba_dnsupdate",
        "ldbsearch",
        "ldbmodify",
        "ldbdel",
        "ldbrename",
        "dig",
        "host",
        "nslookup",
        # File Server SMB / ACL POSIX
        "smbcontrol",
        "smbstatus",
        "testparm",
        "wbinfo",
        "setfacl",
        "getfacl",
    }
)

# Diretórios confiáveis para resolução de binários do sistema
_TRUSTED_BIN_DIRS: tuple[str, ...] = (
    "/usr/local/sbin",
    "/usr/local/bin",
    "/usr/sbin",
    "/usr/bin",
    "/sbin",
    "/bin",
)


def _validate_and_resolve_cmd(cmd: Sequence[str]) -> list[str]:
    """Valida a lista de argumentos e garante que o executável está na allowlist."""
    if isinstance(cmd, (str, bytes)) or not isinstance(cmd, Sequence) or len(cmd) == 0:
        raise ValueError("Comando deve ser uma lista não vazia de argumentos.")

    args = [str(part) for part in cmd]
    for part in args:
        if "\x00" in part:
            raise PermissionError("Argumento de comando contém byte nulo (NUL).")

    raw_bin = args[0].strip()
    if not raw_bin:
        raise PermissionError("Binário executável vazio não é permitido.")

    basename = Path(raw_bin).name
    if basename not in ALLOWED_BINARIES:
        raise PermissionError(f"Binário não autorizado pela allowlist do opnauthd: '{basename}'.")

    # Se veio caminho absoluto, garante que aponta para um diretório confiável
    if os.path.isabs(raw_bin):
        parent = str(Path(raw_bin).parent).replace("\\", "/")
        if parent not in _TRUSTED_BIN_DIRS:
            raise PermissionError(
                f"Caminho absoluto fora dos diretórios confiáveis do sistema: '{raw_bin}'."
            )
        return args

    # Se veio apenas o nome do binário, resolve de forma determinística
    resolved = shutil.which(basename, path=":".join(_TRUSTED_BIN_DIRS))
    if resolved:
        args[0] = resolved
    return args


def _assert_safe_kwargs(kwargs: dict[str, Any]) -> None:
    """Impede flags inseguras como `shell=True` ou `executable=...` arbitrário."""
    if kwargs.get("shell"):
        raise PermissionError("Execução com shell=True é estritamente proibida no opnauthd.")
    if "executable" in kwargs and kwargs["executable"] is not None:
        raise PermissionError("Parâmetro 'executable' customizado é proibido no opnauthd.")


def run(cmd: Sequence[str], *args: Any, **kwargs: Any) -> subprocess.CompletedProcess[Any]:
    """Wrapper seguro para `subprocess.run` com allowlist e `shell=False` obrigatório."""
    _assert_safe_kwargs(kwargs)
    safe_cmd = _validate_and_resolve_cmd(cmd)
    kwargs["shell"] = False
    return subprocess.run(safe_cmd, *args, **kwargs)


def Popen(cmd: Sequence[str], *args: Any, **kwargs: Any) -> subprocess.Popen[Any]:
    """Wrapper seguro para `subprocess.Popen` com allowlist e `shell=False` obrigatório."""
    _assert_safe_kwargs(kwargs)
    safe_cmd = _validate_and_resolve_cmd(cmd)
    kwargs["shell"] = False
    return subprocess.Popen(safe_cmd, *args, **kwargs)
