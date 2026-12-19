"""Motor puro-Python de leitura/escrita de arquivos SYSVOL de GPO (Registry.pol, GPT.INI, Drives.xml).

Implementa integralmente a especificação binária MS-GPREG (`PReg` v1) para `Registry.pol`,
o controle de versão de 32 bits (`user << 16 | machine`) em `GPT.INI`, o gerador/parser de
Group Policy Preferences (`Drives.xml`) e o merge canônico de extensões CSE (`gPC*ExtensionNames`).
"""

from __future__ import annotations

import os
import re
import struct
import tempfile
import uuid
import xml.etree.ElementTree as ET
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path

PREG_SIGNATURE = b"PReg"
PREG_VERSION = 1

REG_SZ = 1
REG_EXPAND_SZ = 2
REG_BINARY = 3
REG_DWORD = 4
REG_MULTI_SZ = 7
REG_QWORD = 11

# Extensões CSE oficiais da Microsoft exigidas pelo Windows 10/11 no gpupdate
CSE_MACHINE_REGISTRY = "[{35378EAC-683F-11D2-A89A-00C04FBBCFA2}{D02B1F72-3407-48AE-BA88-E8213C6761F1}]"
CSE_USER_REGISTRY = "[{35378EAC-683F-11D2-A89A-00C04FBBCFA2}{D02B1F73-3407-48AE-BA88-E8213C6761F1}]"
CSE_USER_DRIVES_GPP = (
    "[{00000000-0000-0000-0000-000000000000}{2EA1A81B-48E5-45E9-8BB7-A6E3AC170006}]"
    "[{5794DAFD-BE60-433F-88A2-1A31939AC01F}{2EA1A81B-48E5-45E9-8BB7-A6E3AC170006}]"
)

_CSE_BLOCK_RE = re.compile(r"\[(\{[0-9A-Fa-f-]{36}\})+\]")


@dataclass(frozen=True)
class RegistryPolEntry:
    """Representa uma entrada individual no arquivo binário Registry.pol."""

    key: str
    value: str
    reg_type: int
    data: bytes

    def as_dword(self) -> int | None:
        if self.reg_type == REG_DWORD and len(self.data) == 4:
            return struct.unpack("<I", self.data)[0]
        return None

    def as_str(self) -> str:
        if self.reg_type in (REG_SZ, REG_EXPAND_SZ):
            return self.data.decode("utf-16-le", errors="replace").rstrip("\x00")
        if self.reg_type == REG_DWORD and len(self.data) == 4:
            return str(struct.unpack("<I", self.data)[0])
        return self.data.hex()


def make_dword_entry(key: str, value: str, num: int) -> RegistryPolEntry:
    return RegistryPolEntry(
        key=key,
        value=value,
        reg_type=REG_DWORD,
        data=struct.pack("<I", int(num) & 0xFFFFFFFF),
    )


def make_sz_entry(key: str, value: str, text: str, *, expand: bool = False) -> RegistryPolEntry:
    encoded = (text + "\x00").encode("utf-16-le")
    return RegistryPolEntry(
        key=key,
        value=value,
        reg_type=REG_EXPAND_SZ if expand else REG_SZ,
        data=encoded,
    )


def make_qword_entry(key: str, value: str, num: int) -> RegistryPolEntry:
    return RegistryPolEntry(
        key=key,
        value=value,
        reg_type=REG_QWORD,
        data=struct.pack("<Q", int(num) & 0xFFFFFFFFFFFFFFFF),
    )


def make_multi_sz_entry(key: str, value: str, items: list[str]) -> RegistryPolEntry:
    cleaned = [str(item) for item in items if str(item)]
    encoded = ("\x00".join(cleaned) + "\x00\x00").encode("utf-16-le") if cleaned else "\x00\x00".encode("utf-16-le")
    return RegistryPolEntry(
        key=key,
        value=value,
        reg_type=REG_MULTI_SZ,
        data=encoded,
    )


def _read_utf16le_zstring(buf: bytes, offset: int) -> tuple[str, int]:
    """Lê uma string UTF-16LE terminada em NUL (0x00 0x00) a partir de `offset`."""
    pos = offset
    end = len(buf)
    while pos + 1 < end:
        if buf[pos] == 0 and buf[pos + 1] == 0:
            raw = buf[offset:pos]
            return raw.decode("utf-16-le", errors="replace"), pos + 2
        pos += 2
    raise ValueError("Registry.pol malformado: string UTF-16LE sem terminador NUL.")


def parse_registry_pol(raw: bytes) -> list[RegistryPolEntry]:
    """Decodifica bytes de um arquivo Registry.pol (formato PReg v1)."""
    if not raw:
        return []
    if len(raw) < 8 or raw[:4] != PREG_SIGNATURE:
        raise ValueError("Assinatura inválida em Registry.pol (esperado 'PReg').")
    version = struct.unpack("<I", raw[4:8])[0]
    if version != PREG_VERSION:
        raise ValueError(f"Versão não suportada de Registry.pol: {version}.")

    entries: list[RegistryPolEntry] = []
    offset = 8
    total = len(raw)
    lbracket = "[".encode("utf-16-le")
    rbracket = "]".encode("utf-16-le")
    semicolon = ";".encode("utf-16-le")

    while offset < total:
        if raw[offset : offset + 2] != lbracket:
            raise ValueError(f"Registry.pol malformado na posição {offset}: esperado '['.")
        offset += 2

        key, offset = _read_utf16le_zstring(raw, offset)
        if raw[offset : offset + 2] != semicolon:
            raise ValueError(f"Registry.pol malformado após key na posição {offset}.")
        offset += 2

        value, offset = _read_utf16le_zstring(raw, offset)
        if raw[offset : offset + 2] != semicolon:
            raise ValueError(f"Registry.pol malformado após value na posição {offset}.")
        offset += 2

        if offset + 4 > total:
            raise ValueError("Registry.pol truncado ao ler reg_type.")
        reg_type = struct.unpack("<I", raw[offset : offset + 4])[0]
        offset += 4
        if raw[offset : offset + 2] != semicolon:
            raise ValueError(f"Registry.pol malformado após reg_type na posição {offset}.")
        offset += 2

        if offset + 4 > total:
            raise ValueError("Registry.pol truncado ao ler size.")
        size = struct.unpack("<I", raw[offset : offset + 4])[0]
        offset += 4
        if raw[offset : offset + 2] != semicolon:
            raise ValueError(f"Registry.pol malformado após size na posição {offset}.")
        offset += 2

        if offset + size > total:
            raise ValueError("Registry.pol truncado ao ler data.")
        data = raw[offset : offset + size]
        offset += size

        if raw[offset : offset + 2] != rbracket:
            raise ValueError(f"Registry.pol malformado na posição {offset}: esperado ']'.")
        offset += 2

        entries.append(RegistryPolEntry(key=key, value=value, reg_type=reg_type, data=data))

    return entries


def build_registry_pol(entries: list[RegistryPolEntry]) -> bytes:
    """Serializa uma lista de entradas no formato binário oficial Registry.pol (PReg v1)."""
    out = bytearray()
    out.extend(PREG_SIGNATURE)
    out.extend(struct.pack("<I", PREG_VERSION))

    lbracket = "[".encode("utf-16-le")
    rbracket = "]".encode("utf-16-le")
    semicolon = ";".encode("utf-16-le")

    for entry in entries:
        out.extend(lbracket)
        out.extend((entry.key + "\x00").encode("utf-16-le"))
        out.extend(semicolon)
        out.extend((entry.value + "\x00").encode("utf-16-le"))
        out.extend(semicolon)
        out.extend(struct.pack("<I", int(entry.reg_type) & 0xFFFFFFFF))
        out.extend(semicolon)
        out.extend(struct.pack("<I", len(entry.data)))
        out.extend(semicolon)
        out.extend(entry.data)
        out.extend(rbracket)

    return bytes(out)


def read_registry_pol(path: Path) -> list[RegistryPolEntry]:
    if not path.is_file():
        return []
    return parse_registry_pol(path.read_bytes())


def write_bytes_atomic(path: Path, payload: bytes, mode: int = 0o644) -> None:
    """Escreve arquivo no SYSVOL de forma atômica (arquivo temporário + os.replace)."""
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(prefix=f".{path.name}.", dir=str(path.parent))
    try:
        with os.fdopen(fd, "wb") as fh:
            fh.write(payload)
            fh.flush()
            os.fsync(fh.fileno())
        os.chmod(tmp_name, mode)
        os.replace(tmp_name, path)
    except Exception:
        try:
            os.unlink(tmp_name)
        except OSError:
            pass
        raise


def write_registry_pol_atomic(path: Path, entries: list[RegistryPolEntry]) -> None:
    write_bytes_atomic(path, build_registry_pol(entries), mode=0o644)


def decode_gpo_version(version_number: int) -> tuple[int, int]:
    """Retorna (user_version, machine_version) de um versionNumber AD de 32 bits."""
    v = max(0, int(version_number))
    return (v >> 16) & 0xFFFF, v & 0xFFFF


def encode_gpo_version(user_version: int, machine_version: int) -> int:
    """Codifica (user_version, machine_version) em inteiro de 32 bits (user << 16 | machine)."""
    return ((int(user_version) & 0xFFFF) << 16) | (int(machine_version) & 0xFFFF)


def bump_gpo_version(
    current_version: int,
    *,
    bump_user: bool = False,
    bump_machine: bool = False,
) -> int:
    user_v, mach_v = decode_gpo_version(current_version)
    if bump_user:
        user_v = (user_v + 1) & 0xFFFF
        if user_v == 0:
            user_v = 1
    if bump_machine:
        mach_v = (mach_v + 1) & 0xFFFF
        if mach_v == 0:
            mach_v = 1
    return encode_gpo_version(user_v, mach_v)


def read_gpt_ini_version(gpt_ini_path: Path) -> int:
    if not gpt_ini_path.is_file():
        return 0
    for line in gpt_ini_path.read_text(encoding="utf-8", errors="replace").splitlines():
        stripped = line.strip()
        if stripped.lower().startswith("version="):
            raw_val = stripped.split("=", 1)[1].strip()
            if raw_val.isdigit():
                return int(raw_val)
    return 0


def write_gpt_ini_atomic(gpt_ini_path: Path, version_number: int) -> None:
    """Atualiza GPT.INI com quebra de linha CRLF esperada pelo cliente Windows."""
    lines: list[str] = []
    if gpt_ini_path.is_file():
        lines = gpt_ini_path.read_text(encoding="utf-8", errors="replace").splitlines()

    updated = False
    has_general = False
    new_lines: list[str] = []
    for line in lines:
        stripped = line.strip()
        if stripped.lower() == "[general]":
            has_general = True
            new_lines.append("[General]")
        elif stripped.lower().startswith("version="):
            new_lines.append(f"Version={int(version_number)}")
            updated = True
        else:
            new_lines.append(line)

    if not has_general:
        new_lines = ["[General]", f"Version={int(version_number)}"]
    elif not updated:
        new_lines.append(f"Version={int(version_number)}")

    content = ("\r\n".join(new_lines) + "\r\n").encode("utf-8")
    write_bytes_atomic(gpt_ini_path, content, mode=0o644)


def merge_cse_guids(existing: str, required_blocks: list[str]) -> str:
    """Mescla blocos CSE `[{GUID}{GUID}]` sem duplicatas e em ordem canônica."""
    blocks: list[str] = []
    seen: set[str] = set()
    for source in [existing, *required_blocks]:
        if not source:
            continue
        for match in _CSE_BLOCK_RE.finditer(source):
            blk = match.group(0).upper()
            if blk not in seen:
                seen.add(blk)
                blocks.append(blk)
    blocks.sort()
    return "".join(blocks)


@dataclass(frozen=True)
class DriveMapItem:
    letter: str
    path: str
    label: str = ""
    reconnect: bool = True
    action: str = "U"  # U=Update (recomendado), C=Create, R=Replace, D=Delete


def parse_drives_xml(path: Path) -> list[DriveMapItem]:
    """Lê mapeamentos de unidade de User/Preferences/Drives/Drives.xml."""
    if not path.is_file():
        return []
    try:
        root = ET.fromstring(path.read_bytes())
    except ET.ParseError:
        return []

    items: list[DriveMapItem] = []
    for drive_el in root.findall("Drive"):
        props = drive_el.find("Properties")
        if props is None:
            continue
        letter = (props.attrib.get("letter") or "").strip().upper().rstrip(":")
        unc_path = (props.attrib.get("path") or "").strip()
        label = (props.attrib.get("label") or "").strip()
        persistent = props.attrib.get("persistent", "1") == "1"
        act = (props.attrib.get("action") or "U").strip().upper()
        if letter and unc_path:
            items.append(
                DriveMapItem(
                    letter=letter,
                    path=unc_path,
                    label=label,
                    reconnect=persistent,
                    action=act if act in {"U", "C", "R", "D"} else "U",
                )
            )
    return items


def build_drives_xml(items: list[DriveMapItem]) -> bytes:
    """Gera XML oficial de Group Policy Preferences (Drive Maps) para Windows 10/11."""
    root = ET.Element("Drives", {"clsid": "{8FDDCC1A-0C3C-43cd-A6B4-71A6DF20DA8C}"})
    now_str = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")
    for item in items:
        letter = item.letter.strip().upper().rstrip(":")
        drive_el = ET.SubElement(
            root,
            "Drive",
            {
                "clsid": "{935D1B74-9CB8-4e3c-9914-7DD559B7A417}",
                "name": f"{letter}:",
                "status": f"{letter}:",
                "image": "2",
                "changed": now_str,
                "uid": "{" + str(uuid.uuid4()).upper() + "}",
            },
        )
        ET.SubElement(
            drive_el,
            "Properties",
            {
                "action": item.action if item.action in {"U", "C", "R", "D"} else "U",
                "thisDrive": "NOCHANGE",
                "allDrives": "NOCHANGE",
                "userName": "",
                "path": item.path.strip(),
                "label": item.label.strip(),
                "persistent": "1" if item.reconnect else "0",
                "useLetter": "1",
                "letter": letter,
            },
        )
    xml_body = ET.tostring(root, encoding="utf-8", xml_declaration=True)
    return xml_body + b"\r\n"


def write_drives_xml_atomic(path: Path, items: list[DriveMapItem]) -> None:
    write_bytes_atomic(path, build_drives_xml(items), mode=0o644)
