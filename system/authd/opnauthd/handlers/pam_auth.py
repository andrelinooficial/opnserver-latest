"""Handler privilegiado de autenticação PAM local e troca de senha (verify, passwd)."""

from __future__ import annotations

import ctypes
import ctypes.util
import os
import threading

from opnauthd.core import runner
from opnauthd.dispatcher import action
from opnauthd.core.accounts import (
    _resolve_eligible_account,
)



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


_PAM_LOCK = threading.Lock()
_LIBPAM = None
_LIBC = None


def _get_pam_and_libc():
    """Carrega libpam e libc sob demanda (thread-safe), evitando falha de import fora do Linux."""
    global _LIBPAM, _LIBC
    if _LIBPAM is not None and _LIBC is not None:
        return _LIBPAM, _LIBC
    with _PAM_LOCK:
        if _LIBPAM is None or _LIBC is None:
            _LIBPAM, _LIBC = _load_pam_and_libc()
    return _LIBPAM, _LIBC


def _verify_pam_password(username: str, password: str) -> bool:
    pw = _resolve_eligible_account(username)
    if pw is None or not password:
        return False

    libpam, libc = _get_pam_and_libc()
    pw_bytes = password.encode("utf-8")

    @_CONV_FUNC
    def _conv(num_msg, msg_ptr, resp_ptr, _appdata):
        if num_msg <= 0:
            return 19  # PAM_CONV_ERR
        resp_array_ptr = libc.calloc(num_msg, ctypes.sizeof(_PamResponse))
        if not resp_array_ptr:
            return 12  # PAM_BUF_ERR
        resp_array = ctypes.cast(resp_array_ptr, ctypes.POINTER(_PamResponse))
        for i in range(num_msg):
            style = msg_ptr[i].contents.msg_style
            if style in (1, 2):  # PAM_PROMPT_ECHO_OFF / PAM_PROMPT_ECHO_ON
                resp_array[i].resp = libc.strdup(pw_bytes)
                resp_array[i].resp_retcode = 0
        resp_ptr[0] = resp_array
        return 0

    pamh = ctypes.POINTER(_PamHandle)()
    conv = _PamConv(_conv, None)
    pam_service = b"opnserver" if os.path.isfile("/etc/pam.d/opnserver") else b"login"
    rc = libpam.pam_start(pam_service, pw.pw_name.encode("utf-8"), ctypes.byref(conv), ctypes.byref(pamh))
    if rc != 0:
        return False
    try:
        auth_rc = libpam.pam_authenticate(pamh, 0)
        if auth_rc != 0:
            return False
        acct_rc = libpam.pam_acct_mgmt(pamh, 0)
        return acct_rc == 0
    finally:
        libpam.pam_end(pamh, rc)


def _change_local_password(username: str, current_password: str, new_password: str) -> tuple[bool, str]:
    pw = _resolve_eligible_account(username)
    if pw is None:
        return False, "Conta não autorizada."
    if not _verify_pam_password(pw.pw_name, current_password):
        return False, "Senha atual incorreta."
    if not new_password or "\n" in new_password or "\r" in new_password or "\x00" in new_password:
        return False, "Nova senha contém caracteres inválidos."

    proc = runner.run(
        ["/usr/sbin/chpasswd"],
        input=f"{pw.pw_name}:{new_password}\n",
        text=True,
        capture_output=True,
        timeout=10,
        check=False,
    )
    if proc.returncode != 0:
        return False, "Falha ao atualizar senha no sistema."
    return True, "Senha atualizada com sucesso."



# ---------------------------------------------------------------------------
# Registro de ações — PAM / Autenticação Local
# ---------------------------------------------------------------------------


@action("verify", domain="pam", mutating=False)
def handle_verify(req: dict) -> dict:
    username = str(req.get("username", "")).strip()
    password = str(req.get("password", ""))
    return {"ok": _verify_pam_password(username, password)}


@action("passwd", domain="pam", mutating=True)
def handle_passwd(req: dict) -> dict:
    username = str(req.get("username", "")).strip()
    current_password = str(req.get("currentPassword", ""))
    new_password = str(req.get("newPassword", ""))
    ok, msg = _change_local_password(username, current_password, new_password)
    return {"ok": ok, "detail": msg}
