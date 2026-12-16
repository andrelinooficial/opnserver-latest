#!/usr/bin/env python3
"""Wrapper de compatibilidade legado para o daemon modular `opnserver-authd`.

A implementação monolítica de 8.220 linhas foi refatorada para o pacote
`system/authd/opnauthd/` (documentado em `docs/OPNArchitec/refatoracao.md`).
Este arquivo apenas delega ao entrypoint oficial para manter compatibilidade
com scripts ou invocações legadas.
"""

from __future__ import annotations

import sys
from pathlib import Path

_PROD_LIB_DIR = Path("/usr/local/lib/opnserver-authd")
_REPO_AUTHD_DIR = Path(__file__).resolve().parent.parent / "authd"


def main() -> int:
    sys.path[:] = [p for p in sys.path if p not in ("", ".")]
    target = _PROD_LIB_DIR if (_PROD_LIB_DIR / "opnauthd").is_dir() else _REPO_AUTHD_DIR
    target_str = str(target)
    if target_str not in sys.path:
        sys.path.insert(0, target_str)
    from opnauthd.server import main as server_main

    return server_main()


if __name__ == "__main__":
    sys.exit(main())
