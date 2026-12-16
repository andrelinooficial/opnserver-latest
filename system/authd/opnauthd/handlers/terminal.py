"""Handler privilegiado de abertura e encerramento de sessão PTY (`open_pty`, `close_pty`).

Segurança e estabilidade:
- Rebaixa privilégios no processo filho (`initgroups`, `setgid`, `setuid`) antes de `execve`.
- Mantém registro em memória apenas dos PIDs criados por `open_pty` para que `close_pty`
  nunca possa sinalizar PIDs arbitrários do sistema operacional.
- Inicia uma thread coletora (`os.waitpid`) por sessão PTY, impedindo o acúmulo de
  processos zumbis (`<defunct>`) mesmo com `SIGCHLD = SIG_DFL`.
"""

from __future__ import annotations

import contextlib
import fcntl
import os
import pty
import signal
import struct
import termios
import threading
import time

from opnauthd.core.accounts import (
    _resolve_eligible_account,
)
from opnauthd.dispatcher import action

_ACTIVE_PTY_LOCK = threading.Lock()
_ACTIVE_PTY_PIDS: dict[int, str] = {}


def _reap_pty_child(pid: int) -> None:
    """Aguarda o encerramento do processo filho PTY via waitpid para evitar zumbis."""
    try:
        while True:
            try:
                waited_pid, _ = os.waitpid(pid, 0)
                if waited_pid == pid:
                    break
            except InterruptedError:
                continue
            except ChildProcessError:
                break
    finally:
        with _ACTIVE_PTY_LOCK:
            _ACTIVE_PTY_PIDS.pop(pid, None)


def _register_pty_child(pid: int, username: str) -> None:
    """Registra o PID filho e inicia sua thread coletora (`waitpid`)."""
    with _ACTIVE_PTY_LOCK:
        _ACTIVE_PTY_PIDS[pid] = username
    reaper = threading.Thread(
        target=_reap_pty_child,
        args=(pid,),
        name=f"pty-reaper-{pid}",
        daemon=True,
    )
    reaper.start()


def _signal_pty_group(pid: int, sig: int) -> None:
    """Envia sinal ao grupo de processos do PTY (criado com setsid) com fallback seguro."""
    killpg = getattr(os, "killpg", None)
    if killpg is not None:
        try:
            killpg(pid, sig)
            return
        except ProcessLookupError:
            pass
    with contextlib.suppress(ProcessLookupError, PermissionError):
        os.kill(pid, sig)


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
    _register_pty_child(pid, pw.pw_name)
    return {
        "ok": True,
        "pid": pid,
        "username": pw.pw_name,
        "home": pw.pw_dir,
        "shell": pw.pw_shell,
    }, master_fd


def _close_pty_session(raw_pid: object) -> dict:
    """Encerra de forma segura o grupo de processos de um PTY previamente aberto por `open_pty`."""
    try:
        pid = int(raw_pid)  # type: ignore[arg-type]
    except (TypeError, ValueError):
        return {"ok": False, "detail": "PID de sessão PTY inválido."}

    if pid <= 1:
        return {"ok": False, "detail": "PID de sessão PTY inválido."}

    with _ACTIVE_PTY_LOCK:
        tracked = pid in _ACTIVE_PTY_PIDS

    # Segurança: nunca sinaliza PIDs que não tenham sido criados por este daemon
    if not tracked:
        return {"ok": True, "closed": False, "detail": "Sessão PTY já encerrada ou não registrada."}

    sighup = getattr(signal, "SIGHUP", signal.SIGTERM)
    sigkill = getattr(signal, "SIGKILL", signal.SIGTERM)
    _signal_pty_group(pid, sighup)
    _signal_pty_group(pid, signal.SIGTERM)

    # Aguarda brevemente o reaper recolher o processo antes de forçar SIGKILL
    deadline = time.monotonic() + 0.3
    while time.monotonic() < deadline:
        with _ACTIVE_PTY_LOCK:
            if pid not in _ACTIVE_PTY_PIDS:
                return {"ok": True, "closed": True, "pid": pid}
        time.sleep(0.05)

    with _ACTIVE_PTY_LOCK:
        still_alive = pid in _ACTIVE_PTY_PIDS
    if still_alive:
        _signal_pty_group(pid, sigkill)

    return {"ok": True, "closed": True, "pid": pid}


# ---------------------------------------------------------------------------
# Registro de ações — Terminal PTY
# ---------------------------------------------------------------------------


@action("open_pty", domain="terminal", mutating=True, returns_fd=True)
def handle_open_pty(req: dict) -> tuple[dict, int | None]:
    username = str(req.get("username", "")).strip()
    cols = req.get("cols", 100)
    rows = req.get("rows", 28)
    return _open_pty_session(username, cols, rows)


@action("close_pty", domain="terminal", mutating=True)
def handle_close_pty(req: dict) -> dict:
    return _close_pty_session(req.get("pid"))
