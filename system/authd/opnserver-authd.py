#!/usr/bin/env python3
"""Entrypoint fino do daemon privilegiado OPNServer (`opnserver-authd`).

Carrega o pacote modular `opnauthd` exclusivamente a partir de diretórios
absolutos e confiáveis (nunca relativos ao diretório de trabalho atual) para
evitar sequestro de import em processo root.
"""

from __future__ import annotations

import os
import sys
from pathlib import Path

# Caminho fixo de produção (instalado como root:root 0750/0640)
_PROD_LIB_DIR = Path("/usr/local/lib/opnserver-authd")
_LOCAL_LIB_DIR = Path(__file__).resolve().parent


def _configure_safe_sys_path() -> None:
    """Injeta apenas diretórios absolutos confiáveis e remove entradas relativas."""
    # Remove '' ou '.' que poderiam permitir import hijacking via CWD
    sys.path[:] = [p for p in sys.path if p not in ("", ".")]
    target = _PROD_LIB_DIR if (_PROD_LIB_DIR / "opnauthd").is_dir() else _LOCAL_LIB_DIR
    target_str = str(target)
    if target_str not in sys.path:
        sys.path.insert(0, target_str)


def main() -> int:
    _configure_safe_sys_path()
    from opnauthd.server import main as server_main

    return server_main()


if __name__ == "__main__":
    sys.exit(main())
