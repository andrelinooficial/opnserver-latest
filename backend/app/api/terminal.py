"""Endpoint WebSocket e metadados do Terminal interativo (PTY) do OPNServer."""

from __future__ import annotations

import asyncio
import codecs
import contextlib
import fcntl
import json
import os
import platform
import pwd
import signal
import socket
import struct
import termios
import time
from typing import Any
from urllib.parse import urlparse

from fastapi import APIRouter, Depends, HTTPException, WebSocket, WebSocketDisconnect, status
from sqlalchemy.orm import Session

from app.core.database import SessionLocal
from app.core.security import (
    SESSION_COOKIE_NAME,
    require_active_session,
    verify_session_token,
)
from app.integrations.authd_client import AUTH_SOCKET_PATH, call_authd
from app.models.settings import AuditLog

router = APIRouter(prefix="/terminal", tags=["terminal"])

_ALLOWED_TERMINAL_USERS = {"administrator", ".\\administrator"}
_MAX_ACTIVE_TERMINALS = 2
_MAX_WS_MESSAGE_BYTES = 65536
_IDLE_TIMEOUT_SECONDS = 900
_ACTIVE_TERMINAL_PIDS: set[int] = set()


def _is_authorized_terminal_user(session: dict[str, Any]) -> bool:
    sub = str(session.get("sub") or "").strip().lower()
    return sub in _ALLOWED_TERMINAL_USERS


def _ensure_terminal_admin(session: dict[str, Any]) -> None:
    if not _is_authorized_terminal_user(session):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Acesso ao terminal restrito ao usuário administrator.",
        )


def _is_valid_ws_origin(websocket: WebSocket) -> bool:
    """Proteção estrita contra Cross-Site WebSocket Hijacking (CSWSH)."""
    req_host = (websocket.headers.get("host") or "").lower()
    req_hostname = req_host.split(":", 1)[0]
    origin = (websocket.headers.get("origin") or "").strip()
    if not origin:
        return req_hostname in {"localhost", "127.0.0.1"}

    parsed_origin = urlparse(origin)
    origin_host = (parsed_origin.netloc or "").lower()
    origin_hostname = (parsed_origin.hostname or "").lower()
    if origin_host and req_host and (origin_host == req_host or origin_hostname == req_hostname):
        return True
    # Permite acesso local de desenvolvimento (localhost / 127.0.0.1 via Vite proxy)
    return origin_hostname in {"localhost", "127.0.0.1"} and (
        req_hostname in {"localhost", "127.0.0.1", "0.0.0.0"}
        or req_host.endswith(":8000")
    )


def _record_terminal_audit(
    username: str,
    operation: str,
    target: str,
    source_ip: str | None,
    result: str = "success",
) -> None:
    """Registra abertura/encerramento de sessão de terminal sem gravar teclas digitadas."""
    db: Session = SessionLocal()
    try:
        db.add(
            AuditLog(
                username=username[:128],
                module="terminal",
                operation=operation,
                target=target[:255],
                result=result,
                source_ip=source_ip,
            )
        )
        db.commit()
    finally:
        db.close()


def _request_pty_from_authd(cols: int, rows: int) -> tuple[dict[str, Any], int]:
    """Solicita ao daemon opnserver-authd um PTY com privilégios rebaixados para opnserver."""
    sock_path = str(AUTH_SOCKET_PATH)
    payload = (
        json.dumps(
            {
                "action": "open_pty",
                "username": "opnserver",
                "cols": cols,
                "rows": rows,
            }
        )
        + "\n"
    ).encode("utf-8")

    with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as client:
        client.settimeout(5.0)
        client.connect(sock_path)
        client.sendall(payload)
        raw_msg, fds, _, _ = socket.recv_fds(client, 4096, 1)

    if not fds:
        raise RuntimeError("Daemon de autenticação não retornou descritor PTY.")

    master_fd = fds[0]
    try:
        resp = json.loads(raw_msg.decode("utf-8").split("\n", 1)[0])
    except Exception as exc:
        os.close(master_fd)
        raise RuntimeError("Resposta inválida do daemon PTY.") from exc

    if not resp.get("ok"):
        os.close(master_fd)
        raise RuntimeError(str(resp.get("detail") or resp.get("error") or "Falha ao abrir PTY."))

    return resp, master_fd


def _terminate_pty_process(pid: int) -> None:
    """Solicita ao opnserver-authd o encerramento limpo do grupo de processos do PTY."""
    if pid <= 1:
        return
    try:
        call_authd({"action": "close_pty", "pid": pid}, timeout_sec=5.0)
        return
    except Exception:
        pass
    # Fallback best-effort caso o daemon esteja temporariamente indisponível
    with contextlib.suppress(ProcessLookupError, PermissionError):
        os.kill(pid, signal.SIGHUP)
    with contextlib.suppress(ProcessLookupError, PermissionError):
        os.kill(pid, signal.SIGKILL)


async def _write_all_nonblocking(fd: int, data: bytes) -> None:
    """Escreve todo o buffer no descritor não bloqueante sem perder bytes em colagens grandes."""
    view = memoryview(data)
    written = 0
    while written < len(view):
        try:
            n = os.write(fd, view[written:])
            if n <= 0:
                break
            written += n
        except BlockingIOError:
            await asyncio.sleep(0.005)


@router.get("/session")
def get_terminal_session(
    session: dict[str, Any] = Depends(require_active_session),
) -> dict[str, Any]:
    """Retorna metadados da sessão de terminal disponível para o administrador."""
    _ensure_terminal_admin(session)
    try:
        pw = pwd.getpwnam("administrator")
        cwd = pw.pw_dir
        shell = pw.pw_shell
    except KeyError:
        cwd = "/home/administrator"
        shell = "/bin/bash"

    return {
        "connected": AUTH_SOCKET_PATH.exists(),
        "username": "administrator",
        "hostname": platform.node() or "opnserver",
        "cwd": cwd,
        "shell": shell,
        "os_release": platform.platform(),
    }


@router.websocket("/ws")
async def terminal_websocket(websocket: WebSocket) -> None:
    """Ponte WebSocket autenticada para o PTY interativo do usuário administrator."""
    if not _is_valid_ws_origin(websocket):
        await websocket.close(code=1008, reason="Origem WebSocket não autorizada.")
        return

    token = websocket.cookies.get(SESSION_COOKIE_NAME, "")
    session = verify_session_token(token)
    if not session or not _is_authorized_terminal_user(session):
        await websocket.close(code=1008, reason="Sessão administrativa obrigatória.")
        return

    if len(_ACTIVE_TERMINAL_PIDS) >= _MAX_ACTIVE_TERMINALS:
        await websocket.close(
            code=1008,
            reason="Limite máximo de sessões simultâneas de terminal atingido.",
        )
        return

    cols_param = websocket.query_params.get("cols", "100")
    rows_param = websocket.query_params.get("rows", "28")
    try:
        cols = max(10, min(300, int(cols_param)))
        rows = max(5, min(120, int(rows_param)))
    except ValueError:
        cols, rows = 100, 28

    client_ip = websocket.client.host if websocket.client else None
    username = str(session.get("sub") or ".\\administrator")

    try:
        pty_meta, master_fd = _request_pty_from_authd(cols, rows)
    except Exception as exc:
        _record_terminal_audit(
            username, "terminal_open", "pty", client_ip, result="denied"
        )
        await websocket.close(code=1011, reason=str(exc)[:120])
        return

    pid = int(pty_meta.get("pid", 0))
    _ACTIVE_TERMINAL_PIDS.add(pid)
    _record_terminal_audit(username, "terminal_open", f"pid:{pid}", client_ip)

    await websocket.accept()
    os.set_blocking(master_fd, False)
    loop = asyncio.get_running_loop()
    last_activity = time.monotonic()
    closed = asyncio.Event()
    output_queue: asyncio.Queue[bytes | None] = asyncio.Queue()
    utf8_decoder = codecs.getincrementaldecoder("utf-8")(errors="replace")

    def _on_pty_readable() -> None:
        nonlocal last_activity
        try:
            data = os.read(master_fd, 4096)
            if not data:
                output_queue.put_nowait(None)
                closed.set()
                return
            last_activity = time.monotonic()
            output_queue.put_nowait(data)
        except BlockingIOError:
            return
        except OSError:
            output_queue.put_nowait(None)
            closed.set()

    loop.add_reader(master_fd, _on_pty_readable)

    async def _pty_sender() -> None:
        while True:
            chunk = await output_queue.get()
            if chunk is None:
                tail = utf8_decoder.decode(b"", final=True)
                if tail:
                    with contextlib.suppress(Exception):
                        await websocket.send_text(tail)
                with contextlib.suppress(Exception):
                    await websocket.close(code=1000, reason="Shell encerrado")
                break
            text = utf8_decoder.decode(chunk, final=False)
            if text:
                await websocket.send_text(text)

    async def _idle_watchdog() -> None:
        while not closed.is_set():
            await asyncio.sleep(15)
            if time.monotonic() - last_activity > _IDLE_TIMEOUT_SECONDS:
                with contextlib.suppress(Exception):
                    await websocket.send_text(
                        "\r\n\x1b[33m[Sessão encerrada por inatividade.]\x1b[0m\r\n"
                    )
                    await websocket.close(code=1000, reason="Idle timeout")
                closed.set()
                output_queue.put_nowait(None)
                break

    sender_task = asyncio.create_task(_pty_sender())
    watchdog_task = asyncio.create_task(_idle_watchdog())

    try:
        while not closed.is_set():
            raw = await websocket.receive_text()
            if len(raw) > _MAX_WS_MESSAGE_BYTES:
                continue
            last_activity = time.monotonic()
            try:
                msg = json.loads(raw)
            except json.JSONDecodeError:
                continue
            if not isinstance(msg, dict):
                continue

            msg_type = msg.get("type")
            if msg_type == "input":
                text_data = msg.get("data")
                if isinstance(text_data, str) and text_data:
                    await _write_all_nonblocking(
                        master_fd, text_data.encode("utf-8", errors="ignore")
                    )
            elif msg_type == "resize":
                try:
                    new_cols = max(10, min(300, int(msg.get("cols", cols))))
                    new_rows = max(5, min(120, int(msg.get("rows", rows))))
                    winsize = struct.pack("HHHH", new_rows, new_cols, 0, 0)
                    fcntl.ioctl(master_fd, termios.TIOCSWINSZ, winsize)
                except (TypeError, ValueError, OSError):
                    continue
    except WebSocketDisconnect:
        pass
    finally:
        closed.set()
        output_queue.put_nowait(None)
        sender_task.cancel()
        watchdog_task.cancel()
        with contextlib.suppress(Exception):
            loop.remove_reader(master_fd)
        with contextlib.suppress(OSError):
            os.close(master_fd)
        _terminate_pty_process(pid)
        _ACTIVE_TERMINAL_PIDS.discard(pid)
        _record_terminal_audit(username, "terminal_close", f"pid:{pid}", client_ip)
