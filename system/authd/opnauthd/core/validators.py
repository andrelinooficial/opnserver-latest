"""Expressões regulares e validações compartilhadas entre os handlers do opnauthd."""

from __future__ import annotations

import re



_HOSTNAME_RE = re.compile(r"^[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$")
