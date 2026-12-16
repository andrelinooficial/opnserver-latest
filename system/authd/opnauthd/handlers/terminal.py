"""Handler privilegiado de abertura de sessão PTY com rebaixamento de privilégios (open_pty)."""

from __future__ import annotations

import fcntl
import os
import pty
import struct
import termios

from opnauthd.dispatcher import action
from opnauthd.core.accounts import (
    _resolve_eligible_account,
)



def _open_pty_session(username: str, cols: int, rows: int) -> tuple[dict, int | None]:
    """Abre um PTY interativo rebaixando privilégios para o usuário local autorizado."""
    pw = _resolve_eligible_account(username)
    if pw is None:
        return {"ok": False, "detail": "Conta não autorizada para terminal."}, None
    safe_cols = max(10, min(300, int(cols)))
    safe_rows = max(5, min(120, int(rows)))

    master_fd, slave_fd = pty.openpty()
    try:
        winsize = struct.pack("HHHH", safe_rows, safe_cols, 0, 0)
        fcntl.ioctl(slave_fd, termios.TIOCSWINSZ, winsize)
    except OSError:
        pass

    pid = os.fork()
    if pid == 0:
        try:
            os.close(master_fd)
            os.setsid()
            fcntl.ioctl(slave_fd, termios.TIOCSCTTY, 0)
            os.dup2(slave_fd, 0)
            os.dup2(slave_fd, 1)
            os.dup2(slave_fd, 2)
            if slave_fd > 2:
                os.close(slave_fd)

            os.initgroups(pw.pw_name, pw.pw_gid)
            os.setgid(pw.pw_gid)
            os.setuid(pw.pw_uid)

            if os.getuid() == 0 or os.geteuid() == 0 or os.getuid() != pw.pw_uid:
                os._exit(1)

            clean_env = {
                "HOME": pw.pw_dir,
                "USER": pw.pw_name,
                "LOGNAME": pw.pw_name,
                "SHELL": pw.pw_shell,
                "TERM": "xterm-256color",
                "LANG": "C.UTF-8",
                "PATH": "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
            }
            target_cwd = pw.pw_dir if os.path.isdir(pw.pw_dir) else "/"
            os.chdir(target_cwd)
            os.execve(pw.pw_shell, [pw.pw_shell, "-i", "-l"], clean_env)
        except Exception:
            os._exit(1)

    os.close(slave_fd)
    return {
        "ok": True,
        "pid": pid,
        "username": pw.pw_name,
        "home": pw.pw_dir,
        "shell": pw.pw_shell,
    }, master_fd



# ---------------------------------------------------------------------------
# Registro de ações — Terminal PTY
# ---------------------------------------------------------------------------


@action("open_pty", domain="terminal", mutating=True, returns_fd=True)
def handle_open_pty(req: dict) -> tuple[dict, int | None]:
    username = str(req.get("username", "")).strip()
    cols = req.get("cols", 100)
    rows = req.get("rows", 28)
    return _open_pty_session(username, cols, rows)
