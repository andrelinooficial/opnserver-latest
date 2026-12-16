"""Servidor de socket Unix do `opnserver-authd`.

Responsabilidades exclusivas deste módulo:
- Criar e proteger `/run/opnserver-auth/auth.sock` (`0660 root:dbopnserver`).
- Validar o processo chamador via `SO_PEERCRED` (apenas `apiopnserver` e `root`).
- Atender conexões concorrentes com `ThreadPoolExecutor` limitado (evitando que
  operações lentas de Samba/Netplan bloqueiem o login PAM).
- Enviar descritores de arquivo (PTY) via `socket.send_fds` quando aplicável.
"""

from __future__ import annotations

import grp
import json
import os
import pwd
import signal
import socket
import struct
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from opnauthd.core.audit import emit_audit_event
from opnauthd.core.smb import _ensure_smb_global_fastshare_options
from opnauthd.dispatcher import PeerCred, dispatch_raw
from opnauthd.handlers import register_all_handlers
from opnauthd.handlers.network import recover_pending_network_rollback
from opnauthd.protocol import ABSOLUTE_MAX_PAYLOAD_BYTES, fail

SOCKET_PATH = Path(os.environ.get("OPNSERVER_AUTH_SOCKET", "/run/opnserver-auth/auth.sock"))
SOCKET_GROUP = os.environ.get("OPNSERVER_AUTH_GROUP", "dbopnserver")
ALLOWED_BACKEND_USER = os.environ.get("OPNSERVER_BACKEND_USER", "apiopnserver")
MAX_WORKERS = int(os.environ.get("OPNSERVER_AUTHD_WORKERS", "8"))


def _resolve_allowed_uids() -> set[int]:
    """Resolve os UIDs autorizados a se conectar ao socket privilegiado."""
    custom = os.environ.get("OPNSERVER_AUTH_ALLOWED_UIDS", "").strip()
    if custom:
        uids: set[int] = set()
        for part in custom.split(","):
            part = part.strip()
            if part.isdigit():
                uids.add(int(part))
        if uids:
            return uids

    allowed = {0}  # root (diagnóstico local / smoke tests)
    try:
        allowed.add(pwd.getpwnam(ALLOWED_BACKEND_USER).pw_uid)
    except KeyError:
        pass
    return allowed


def _extract_peer_cred(conn: socket.socket) -> PeerCred:
    """Extrai (pid, uid, gid) do processo conectado via SO_PEERCRED (Linux)."""
    so_peercred = getattr(socket, "SO_PEERCRED", None)
    if so_peercred is None:
        return PeerCred()
    try:
        raw = conn.getsockopt(socket.SOL_SOCKET, so_peercred, struct.calcsize("3i"))
        pid, uid, gid = struct.unpack("3i", raw)
        return PeerCred(pid=pid, uid=uid, gid=gid)
    except OSError:
        return PeerCred()


def _read_request_line(conn: socket.socket) -> bytes | None:
    """Lê uma linha delimitada por `\\n` respeitando o teto absoluto de payload."""
    chunks: list[bytes] = []
    total = 0
    cap = ABSOLUTE_MAX_PAYLOAD_BYTES + 1
    while total < cap:
        chunk = conn.recv(4096)
        if not chunk:
            break
        chunks.append(chunk)
        total += len(chunk)
        if b"\n" in chunk:
            break
    data = b"".join(chunks)
    if b"\n" in data:
        return data.split(b"\n", 1)[0]
    return data


def _handle_connection(conn: socket.socket, allowed_uids: set[int]) -> None:
    """Processa uma única conexão de cliente no pool de workers."""
    with conn:
        conn.settimeout(5.0)
        peer = _extract_peer_cred(conn)

        # Defesa em profundidade: além da permissão 0660 do socket, valida o UID real do chamador.
        if peer.uid is not None and peer.uid not in allowed_uids:
            emit_audit_event(
                event="peer_uid_rejected",
                action="<socket_connect>",
                domain="security",
                mutating=False,
                peer_uid=peer.uid,
                peer_pid=peer.pid,
                ok=False,
                detail=f"UID {peer.uid} não autorizado a utilizar opnserver-authd.",
            )
            payload = (json.dumps(fail("Processo cliente não autorizado.", status_code=403)) + "\n").encode("utf-8")
            try:
                conn.sendall(payload)
            except OSError:
                pass
            return

        try:
            raw = _read_request_line(conn)
        except OSError:
            return

        if not raw:
            return

        resp, fd_to_send = dispatch_raw(raw, peer=peer)
        payload = (json.dumps(resp) + "\n").encode("utf-8")
        try:
            if fd_to_send is not None:
                try:
                    socket.send_fds(conn, [payload], [fd_to_send])
                finally:
                    os.close(fd_to_send)
            else:
                conn.sendall(payload)
        except OSError:
            if fd_to_send is not None:
                try:
                    os.close(fd_to_send)
                except OSError:
                    pass


def main() -> int:
    """Inicializa handlers, socket Unix e loop de atendimento concorrente."""
    # Mantém SIG_DFL em SIGCHLD para que subprocess, apt-get e dpkg-preconfigure
    # consigam aguardar filhos com waitpid() sem falhar com ECHILD.
    if hasattr(signal, "SIGCHLD"):
        signal.signal(signal.SIGCHLD, signal.SIG_DFL)

    register_all_handlers()
    allowed_uids = _resolve_allowed_uids()

    SOCKET_PATH.parent.mkdir(parents=True, exist_ok=True)
    if SOCKET_PATH.exists():
        SOCKET_PATH.unlink()

    srv = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    srv.bind(str(SOCKET_PATH))
    try:
        gid = grp.getgrnam(SOCKET_GROUP).gr_gid
        os.chown(SOCKET_PATH, 0, gid)
        os.chown(SOCKET_PATH.parent, 0, gid)
    except KeyError:
        pass
    os.chmod(SOCKET_PATH.parent, 0o750)
    os.chmod(SOCKET_PATH, 0o660)
    srv.listen(32)

    try:
        recover_pending_network_rollback()
    except Exception:
        pass

    try:
        _ensure_smb_global_fastshare_options()
    except Exception:
        pass

    with ThreadPoolExecutor(max_workers=MAX_WORKERS, thread_name_prefix="authd-worker") as pool:
        while True:
            conn, _ = srv.accept()
            pool.submit(_handle_connection, conn, allowed_uids)


if __name__ == "__main__":
    sys.exit(main())
