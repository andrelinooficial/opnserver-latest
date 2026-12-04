#!/usr/bin/env python3
"""Daemon mínimo e restrito de autenticação PAM local do OPNServer.

Escuta exclusivamente no socket Unix /run/opnserver-auth/auth.sock (0660 root:dbopnserver)
para que o backend FastAPI (apiopnserver, sem root e com NoNewPrivileges=yes) possa
validar e alterar a senha apenas da conta local autorizada (`administrator`).
"""

from __future__ import annotations

import ctypes
import ctypes.util
import grp
import json
import os
import pwd
import socket
import subprocess
import sys
from pathlib import Path

SOCKET_PATH = Path(os.environ.get("OPNSERVER_AUTH_SOCKET", "/run/opnserver-auth/auth.sock"))
SOCKET_GROUP = os.environ.get("OPNSERVER_AUTH_GROUP", "dbopnserver")
ALLOWED_LOCAL_USER = "administrator"
DISALLOWED_SHELLS = {"/usr/sbin/nologin", "/sbin/nologin", "/bin/false"}


class _PamHandle(ctypes.Structure):
    pass


class _PamMessage(ctypes.Structure):
    _fields_ = [
        ("msg_style", ctypes.c_int),
        ("msg", ctypes.c_char_p),
    ]


class _PamResponse(ctypes.Structure):
    _fields_ = [
        ("resp", ctypes.c_char_p),
        ("resp_retcode", ctypes.c_int),
    ]


_CONV_FUNC = ctypes.CFUNCTYPE(
    ctypes.c_int,
    ctypes.c_int,
    ctypes.POINTER(ctypes.POINTER(_PamMessage)),
    ctypes.POINTER(ctypes.POINTER(_PamResponse)),
    ctypes.c_void_p,
)


class _PamConv(ctypes.Structure):
    _fields_ = [
        ("conv", _CONV_FUNC),
        ("appdata_ptr", ctypes.c_void_p),
    ]


def _load_pam_and_libc():
    libpam_path = ctypes.util.find_library("pam") or "libpam.so.0"
    libc_path = ctypes.util.find_library("c") or "libc.so.6"
    libpam = ctypes.CDLL(libpam_path)
    libc = ctypes.CDLL(libc_path)

    libc.calloc.restype = ctypes.c_void_p
    libc.calloc.argtypes = [ctypes.c_size_t, ctypes.c_size_t]
    libc.strdup.restype = ctypes.c_void_p
    libc.strdup.argtypes = [ctypes.c_char_p]

    libpam.pam_start.argtypes = [
        ctypes.c_char_p,
        ctypes.c_char_p,
        ctypes.POINTER(_PamConv),
        ctypes.POINTER(ctypes.POINTER(_PamHandle)),
    ]
    libpam.pam_start.restype = ctypes.c_int

    libpam.pam_authenticate.argtypes = [ctypes.POINTER(_PamHandle), ctypes.c_int]
    libpam.pam_authenticate.restype = ctypes.c_int

    libpam.pam_acct_mgmt.argtypes = [ctypes.POINTER(_PamHandle), ctypes.c_int]
    libpam.pam_acct_mgmt.restype = ctypes.c_int

    libpam.pam_end.argtypes = [ctypes.POINTER(_PamHandle), ctypes.c_int]
    libpam.pam_end.restype = ctypes.c_int

    return libpam, libc


_LIBPAM, _LIBC = _load_pam_and_libc()


def _validate_eligible_account(username: str) -> bool:
    """Garante defesa em profundidade: apenas `administrator` com UID >= 1000 e shell válido."""
    if username.strip().lower() != ALLOWED_LOCAL_USER:
        return False
    try:
        pw = pwd.getpwnam(ALLOWED_LOCAL_USER)
    except KeyError:
        return False
    if pw.pw_uid == 0 or pw.pw_uid < 1000:
        return False
    if pw.pw_shell in DISALLOWED_SHELLS:
        return False
    return True


def _verify_pam_password(username: str, password: str) -> bool:
    if not _validate_eligible_account(username) or not password:
        return False

    pw_bytes = password.encode("utf-8")

    @_CONV_FUNC
    def _conv(num_msg, msg_ptr, resp_ptr, _appdata):
        if num_msg <= 0:
            return 19  # PAM_CONV_ERR
        resp_array_ptr = _LIBC.calloc(num_msg, ctypes.sizeof(_PamResponse))
        if not resp_array_ptr:
            return 12  # PAM_BUF_ERR
        resp_array = ctypes.cast(resp_array_ptr, ctypes.POINTER(_PamResponse))
        for i in range(num_msg):
            style = msg_ptr[i].contents.msg_style
            if style in (1, 2):  # PAM_PROMPT_ECHO_OFF / PAM_PROMPT_ECHO_ON
                resp_array[i].resp = _LIBC.strdup(pw_bytes)
                resp_array[i].resp_retcode = 0
        resp_ptr[0] = resp_array
        return 0

    pamh = ctypes.POINTER(_PamHandle)()
    conv = _PamConv(_conv, None)
    rc = _LIBPAM.pam_start(b"login", ALLOWED_LOCAL_USER.encode("utf-8"), ctypes.byref(conv), ctypes.byref(pamh))
    if rc != 0:
        return False
    try:
        auth_rc = _LIBPAM.pam_authenticate(pamh, 0)
        if auth_rc != 0:
            return False
        acct_rc = _LIBPAM.pam_acct_mgmt(pamh, 0)
        return acct_rc == 0
    finally:
        _LIBPAM.pam_end(pamh, rc)


def _change_local_password(username: str, current_password: str, new_password: str) -> tuple[bool, str]:
    if not _validate_eligible_account(username):
        return False, "Conta não autorizada."
    if not _verify_pam_password(username, current_password):
        return False, "Senha atual incorreta."
    if not new_password or "\n" in new_password or "\r" in new_password or "\x00" in new_password:
        return False, "Nova senha contém caracteres inválidos."

    proc = subprocess.run(
        ["/usr/sbin/chpasswd"],
        input=f"{ALLOWED_LOCAL_USER}:{new_password}\n",
        text=True,
        capture_output=True,
        timeout=10,
        check=False,
    )
    if proc.returncode != 0:
        return False, "Falha ao atualizar senha no sistema."
    return True, "Senha atualizada com sucesso."


def _handle_request(raw_data: bytes) -> dict:
    try:
        req = json.loads(raw_data.decode("utf-8"))
    except Exception:
        return {"ok": False, "error": "Payload inválido."}

    if not isinstance(req, dict):
        return {"ok": False, "error": "Payload inválido."}

    action = str(req.get("action", "")).strip()
    username = str(req.get("username", "")).strip()

    if action == "verify":
        password = str(req.get("password", ""))
        ok = _verify_pam_password(username, password)
        return {"ok": ok}

    if action == "passwd":
        current_password = str(req.get("currentPassword", ""))
        new_password = str(req.get("newPassword", ""))
        ok, msg = _change_local_password(username, current_password, new_password)
        return {"ok": ok, "detail": msg}

    return {"ok": False, "error": "Ação não suportada."}


def main() -> int:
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
    srv.listen(16)

    while True:
        conn, _ = srv.accept()
        with conn:
            conn.settimeout(5.0)
            chunks: list[bytes] = []
            total = 0
            while total < 8192:
                chunk = conn.recv(4096)
                if not chunk:
                    break
                chunks.append(chunk)
                total += len(chunk)
                if b"\n" in chunk:
                    break
            raw = b"".join(chunks).split(b"\n", 1)[0]
            resp = _handle_request(raw)
            conn.sendall((json.dumps(resp) + "\n").encode("utf-8"))


if __name__ == "__main__":
    sys.exit(main())
