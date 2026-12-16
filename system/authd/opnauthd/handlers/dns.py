"""Handler de gerenciamento de zonas, registros, encaminhadores e testes DNS do Samba AD."""

from __future__ import annotations

import ipaddress
import os
import re
import secrets
import shutil
import socket
import struct
from pathlib import Path

from opnauthd.core import runner
from opnauthd.dispatcher import action
from opnauthd.core.samba import (
    _get_ad_domain_info,
    _resolve_samba_tool,
    _run_ldbsearch,
)



# ==============================================================================
# Samba Internal DNS — Helpers e Actions Seguras (V1)
# ==============================================================================

_DNS_ZONE_RE = re.compile(
    r"^(?=.{1,253}$)(?:[a-zA-Z0-9_](?:[a-zA-Z0-9_-]{0,61}[a-zA-Z0-9_])?\.)+"
    r"[a-zA-Z0-9-]{2,63}$"
)


_DNS_REVERSE_ZONE_RE = re.compile(
    r"^(?:\d{1,3}\.){1,3}in-addr\.arpa$",
    re.IGNORECASE,
)


_DNS_RECORD_NAME_RE = re.compile(
    r"^(?:@|\*|(?:[a-zA-Z0-9_*](?:[a-zA-Z0-9_*-]{0,61}[a-zA-Z0-9_*])?"
    r"(?:\.[a-zA-Z0-9_*](?:[a-zA-Z0-9_*-]{0,61}[a-zA-Z0-9_*])?)*))$",
)


_DNS_FQDN_TARGET_RE = re.compile(
    r"^(?=.{1,253}$)[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?"
    r"(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*\.?$"
)


_DNS_MUTABLE_TYPES = {"A", "CNAME", "PTR", "MX", "TXT"}


_DNS_PROTECTED_TYPES = {"SOA", "NS", "SRV"}


_DNS_AD_CRITICAL_PREFIXES = ("_ldap.", "_kerberos.", "_kpasswd.", "_gc.", "_msdcs.", "gc._msdcs")


def _validate_dns_zone_name(raw_zone: str) -> str:
    zone = raw_zone.strip().rstrip(".").lower()
    if not zone or zone.startswith("-") or any(ch in zone for ch in ("\r", "\n", "\0", " ", ";", "|", "&")):
        raise ValueError("Nome de zona DNS inválido.")
    if zone.endswith(".in-addr.arpa"):
        if not _DNS_REVERSE_ZONE_RE.match(zone):
            raise ValueError("Nome de zona reversa inválido. Use o padrão ex.: 1.168.192.in-addr.arpa.")
        octets = zone.replace(".in-addr.arpa", "").split(".")
        for oct_str in octets:
            val = int(oct_str)
            if val < 0 or val > 255:
                raise ValueError("Octeto inválido na zona reversa.")
        return zone
    if not _DNS_ZONE_RE.match(zone):
        raise ValueError("Nome de zona DNS inválido.")
    return zone


def _validate_dns_record_name(raw_name: str, zone: str) -> str:
    name = raw_name.strip()
    if not name:
        name = "@"
    if name.startswith("-") or any(ch in name for ch in ("\r", "\n", "\0", " ", ";", "|", "&", "$", "`")):
        raise ValueError("Nome de registro DNS inválido.")
    if len(name) > 253 or not _DNS_RECORD_NAME_RE.match(name):
        raise ValueError("Formato de nome de registro DNS inválido.")
    if zone.endswith(".in-addr.arpa") and name != "@":
        parts = name.split(".")
        if not all(part.isdigit() and 0 <= int(part) <= 255 for part in parts):
            raise ValueError("Em zonas reversas, o nome do registro PTR deve conter apenas octetos numéricos (0-255).")
    return name


def _validate_dns_record_payload(
    rec_type: str,
    zone: str,
    name: str,
    raw_data: str,
    priority: object = None,
) -> tuple[str, int | None]:
    data = raw_data.strip()
    if not data or any(ch in data for ch in ("\r", "\n", "\0")):
        raise ValueError("Valor/destino do registro DNS inválido.")

    if rec_type == "A":
        if data.startswith("-"):
            raise ValueError("Endereço IPv4 inválido.")
        try:
            ip_obj = ipaddress.IPv4Address(data)
        except ValueError as exc:
            raise ValueError("Endereço IPv4 inválido para registro A.") from exc
        if ip_obj.is_unspecified or ip_obj.is_multicast or ip_obj.is_loopback:
            raise ValueError("Endereço IPv4 não permitido (loopback, multicast ou 0.0.0.0).")
        return str(ip_obj), None

    if rec_type == "CNAME":
        if name == "@":
            raise ValueError("Não é permitido criar registro CNAME na raiz (@) da zona.")
        if data.startswith("-") or not _DNS_FQDN_TARGET_RE.match(data):
            raise ValueError("Destino FQDN inválido para registro CNAME.")
        return data.rstrip("."), None

    if rec_type == "PTR":
        if not zone.endswith(".in-addr.arpa"):
            raise ValueError("Registros PTR devem ser criados em uma Zona de Pesquisa Inversa (in-addr.arpa).")
        if name == "@":
            raise ValueError("Informe o octeto do host para o registro PTR (ex.: 50).")
        if data.startswith("-") or not _DNS_FQDN_TARGET_RE.match(data):
            raise ValueError("Hostname FQDN de destino inválido para registro PTR.")
        return data.rstrip("."), None

    if rec_type == "MX":
        if data.startswith("-") or not _DNS_FQDN_TARGET_RE.match(data):
            raise ValueError("Servidor de e-mail FQDN inválido para registro MX.")
        try:
            prio = int(priority) if priority is not None else 10
        except (TypeError, ValueError) as exc:
            raise ValueError("Prioridade MX inválida.") from exc
        if prio < 0 or prio > 65535:
            raise ValueError("Prioridade MX deve estar entre 0 e 65535.")
        return data.rstrip("."), prio

    if rec_type == "TXT":
        if len(data) > 255:
            raise ValueError("Registro TXT excede o limite de 255 caracteres.")
        clean_txt = data.strip('"').strip()
        if not clean_txt:
            raise ValueError("Texto do registro TXT não pode ser vazio.")
        return clean_txt, None

    raise ValueError(f"Tipo de registro não suportado na V1: {rec_type}.")


def _get_dc_hostnames_lower() -> set[str]:
    """Obtém os nomes curtos/FQDN dos Controladores de Domínio no sam.ldb para proteção."""
    dc_names: set[str] = set()
    try:
        _, _, base_dn = _get_ad_domain_info()
        entries = _run_ldbsearch(
            [
                "-b",
                f"OU=Domain Controllers,{base_dn}",
                "-s",
                "one",
                "(objectClass=computer)",
                "cn",
                "dNSHostName",
            ]
        )
        for entry in entries:
            for val in entry.get("cn", []):
                if val.strip():
                    dc_names.add(val.strip().lower())
            for val in entry.get("dnshostname", []):
                if val.strip():
                    dc_names.add(val.strip().rstrip(".").lower())
    except Exception:
        pass
    host_short = socket.gethostname().split(".", 1)[0].strip().lower()
    if host_short:
        dc_names.add(host_short)
    return dc_names


def _is_protected_dns_zone(zone: str, domain_name: str) -> bool:
    z = zone.strip().rstrip(".").lower()
    dom = domain_name.strip().rstrip(".").lower()
    if not z:
        return True
    if z in {dom, f"_msdcs.{dom}", "rootdnsservers"}:
        return True
    if z.startswith("_msdcs.") or z in {"forestdnszones", "domaindnszones"}:
        return True
    return False


def _is_protected_dns_record(
    zone: str,
    name: str,
    rec_type: str,
    domain_name: str,
    dc_names: set[str],
) -> bool:
    z = zone.strip().rstrip(".").lower()
    n = (name or "@").strip().lower()
    t = rec_type.strip().upper()
    if t in _DNS_PROTECTED_TYPES:
        return True
    if z.startswith("_msdcs.") or z == f"_msdcs.{domain_name.lower()}":
        return True
    if n in {"_ldap", "_kerberos", "_kpasswd", "_gc", "_msdcs"} or n.startswith(_DNS_AD_CRITICAL_PREFIXES):
        return True
    if n in {"forestdnszones", "domaindnszones"}:
        return True
    if t == "A" and z == domain_name.lower():
        if n == "@" or n in dc_names:
            return True
    return False


def _run_samba_tool_dns(args: list[str], timeout_sec: int = 15) -> str:
    samba_bin = _resolve_samba_tool()
    if not samba_bin:
        raise RuntimeError("Binário 'samba-tool' não encontrado no servidor.")
    cmd = [samba_bin, "dns", *args, "-P"]
    res = runner.run(
        cmd,
        capture_output=True,
        text=True,
        timeout=timeout_sec,
        check=False,
    )
    if res.returncode != 0:
        err = (res.stderr or res.stdout or "").strip()
        raise RuntimeError(err or f"samba-tool dns falhou com código {res.returncode}.")
    return res.stdout or ""


def _parse_samba_dns_zones(raw_output: str) -> tuple[list[dict], list[dict]]:
    forward_zones: list[dict] = []
    reverse_zones: list[dict] = []
    current: dict[str, object] = {}

    def _flush() -> None:
        nonlocal current
        name = str(current.get("name") or "").strip().rstrip(".")
        if not name or name.lower() == "rootdnsservers":
            current = {}
            return
        is_reverse = bool(current.get("is_reverse")) or name.lower().endswith(".in-addr.arpa") or name.lower().endswith(".ip6.arpa")
        zone_obj = {
            "name": name,
            "kind": "reverse" if is_reverse else "forward",
            "backend": "SAMBA_INTERNAL",
            "is_ad_integrated": bool(current.get("is_ad_integrated", True)),
        }
        if is_reverse:
            reverse_zones.append(zone_obj)
        else:
            forward_zones.append(zone_obj)
        current = {}

    for line in raw_output.splitlines():
        stripped = line.strip()
        if not stripped:
            continue
        if stripped.startswith("pszZoneName"):
            _flush()
            _, val = stripped.split(":", 1)
            current["name"] = val.strip()
        elif stripped.startswith("fReverse"):
            _, val = stripped.split(":", 1)
            current["is_reverse"] = val.strip().upper() in {"TRUE", "1", "YES"}
        elif stripped.startswith("fDsIntegrated"):
            _, val = stripped.split(":", 1)
            current["is_ad_integrated"] = val.strip().upper() in {"TRUE", "1", "YES"}
    _flush()

    forward_zones.sort(key=lambda z: str(z["name"]).lower())
    reverse_zones.sort(key=lambda z: str(z["name"]).lower())
    return forward_zones, reverse_zones


def _parse_samba_dns_records(
    raw_output: str,
    zone: str,
    domain_name: str,
    dc_names: set[str],
) -> list[dict]:
    records: list[dict] = []
    current_name = "@"
    name_header_re = re.compile(r"^Name=([^,]*),\s*Records=\d+,\s*children=\d+", re.IGNORECASE)
    ttl_re = re.compile(r"ttl=(\d+)", re.IGNORECASE)

    for line in raw_output.splitlines():
        stripped = line.strip()
        if not stripped:
            continue
        m_name = name_header_re.match(stripped)
        if m_name:
            parsed_name = m_name.group(1).strip()
            current_name = parsed_name if parsed_name else "@"
            continue

        if ":" not in stripped:
            continue
        rec_type_raw, rest = stripped.split(":", 1)
        rec_type = rec_type_raw.strip().upper()
        if rec_type not in {"A", "AAAA", "CNAME", "MX", "NS", "TXT", "SRV", "PTR", "SOA"}:
            continue

        ttl_val = 900
        m_ttl = ttl_re.search(rest)
        if m_ttl:
            try:
                ttl_val = int(m_ttl.group(1))
            except ValueError:
                ttl_val = 900

        # Remove sufixo de metadados "(flags=..., serial=..., ttl=...)"
        value_part = re.sub(r"\(flags=.*\)$", "", rest.strip()).strip()
        if rec_type == "MX":
            # Formato Samba: "mail.empresa.local. (10)"
            m_mx = re.match(r"^(.*?)\s*\((\d+)\)\s*$", value_part)
            if m_mx:
                host = m_mx.group(1).strip().rstrip(".")
                prio = m_mx.group(2).strip()
                display_data = f"{prio} {host}"
            else:
                display_data = value_part.rstrip(".")
        elif rec_type in {"CNAME", "PTR", "NS"}:
            display_data = value_part.rstrip(".")
        elif rec_type == "TXT":
            display_data = value_part.strip().strip('"')
        else:
            display_data = value_part

        is_prot = _is_protected_dns_record(zone, current_name, rec_type, domain_name, dc_names)
        rec_id = f"{rec_type}:{current_name}:{display_data}"
        records.append(
            {
                "id": rec_id,
                "zone": zone,
                "name": current_name,
                "type": rec_type,
                "data": display_data,
                "ttl": ttl_val,
                "timestamp": "Estático / AD",
                "protected": is_prot,
            }
        )

    return records


def _detect_primary_ipv4() -> str:
    try:
        res = runner.run(
            ["ip", "-4", "-o", "addr", "show", "scope", "global"],
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
        )
        for line in (res.stdout or "").splitlines():
            m = re.search(r"\binet\s+(\d+\.\d+\.\d+\.\d+)/", line)
            if m:
                return m.group(1)
    except Exception:
        pass
    return "127.0.0.1"


def _probe_local_dns_domain(domain_name: str) -> tuple[bool, str]:
    """Executa consulta DNS UDP real em 127.0.0.1:53 para validar resolução do domínio AD."""
    clean_domain = domain_name.strip().rstrip(".")
    if not clean_domain:
        return False, "Domínio AD não identificado."

    try:
        tx_id = secrets.randbits(16)
        header = struct.pack("!HHHHHH", tx_id, 0x0100, 1, 0, 0, 0)
        qname = b"".join(
            bytes([len(label)]) + label.encode("ascii")
            for label in clean_domain.split(".")
            if label
        ) + b"\x00"
        question = qname + struct.pack("!HH", 1, 1)  # QTYPE=A, QCLASS=IN
        packet = header + question

        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as udp_sock:
            udp_sock.settimeout(2.0)
            udp_sock.sendto(packet, ("127.0.0.1", 53))
            resp, _ = udp_sock.recvfrom(512)

        if len(resp) < 12:
            return False, "Resposta DNS local incompleta."
        resp_id, flags, _qdcount, ancount, _nscount, _arcount = struct.unpack("!HHHHHH", resp[:12])
        rcode = flags & 0x000F
        if resp_id != tx_id:
            return False, "ID de transação DNS divergente."
        if rcode != 0:
            return False, f"Samba Internal DNS retornou RCODE={rcode} para {clean_domain}."
        if ancount < 1:
            return False, f"Domínio {clean_domain} sem registros A na resposta local."
        return True, f"Resolução funcional de {clean_domain} OK ({ancount} registro(s))."
    except Exception as exc:
        return False, f"Falha na resolução DNS local de {clean_domain}: {exc}"


def _check_samba_dns_status(domain_name: str = "") -> tuple[str, bool, bool, str]:
    service_active = False
    try:
        res = runner.run(
            ["systemctl", "is-active", "samba-ad-dc"],
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
        )
        service_active = (res.stdout or "").strip() == "active"
    except Exception:
        service_active = False

    if not service_active:
        return "Parado", False, False, "Serviço samba-ad-dc parado."

    # Confirma se a porta 53 TCP local está respondendo no Samba Internal DNS
    try:
        with socket.create_connection(("127.0.0.1", 53), timeout=2.0):
            pass
    except OSError:
        return "Falha", False, False, "Porta 53 (DNS) não está respondendo em 127.0.0.1."

    if domain_name:
        res_ok, res_detail = _probe_local_dns_domain(domain_name)
        if not res_ok:
            return "Falha", False, False, res_detail
        return "Ativo", True, True, res_detail

    return "Ativo", True, True, "Porta 53 ativa em 127.0.0.1."


def _get_dns_overview() -> dict[str, object]:
    try:
        domain_name, _, _ = _get_ad_domain_info()
        status_label, dns_ok, res_ok, res_detail = _check_samba_dns_status(domain_name)
        server_name = socket.gethostname().split(".", 1)[0].strip().upper() or "OPNSERVER"
        server_ip = _detect_primary_ipv4()

        raw_zones = _run_samba_tool_dns(["zonelist", "127.0.0.1"])
        forward_zones, reverse_zones = _parse_samba_dns_zones(raw_zones)
        return {
            "ok": True,
            "server_name": server_name,
            "server_ip": server_ip,
            "domain": domain_name,
            "service_status": status_label,
            "dns_healthy": dns_ok,
            "resolution_ok": res_ok,
            "resolution_detail": res_detail,
            "forward_zones": forward_zones,
            "reverse_zones": reverse_zones,
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _list_dns_records(raw_zone: str) -> dict[str, object]:
    try:
        zone = _validate_dns_zone_name(raw_zone)
        domain_name, _, _ = _get_ad_domain_info()
        dc_names = _get_dc_hostnames_lower()
        raw_records = _run_samba_tool_dns(["query", "127.0.0.1", zone, "@", "ALL"], timeout_sec=20)
        records = _parse_samba_dns_records(raw_records, zone, domain_name, dc_names)
        return {"ok": True, "zone": zone, "records": records}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _create_dns_zone(raw_name: str, raw_kind: str) -> dict[str, object]:
    try:
        kind = raw_kind.strip().lower()
        if kind not in {"forward", "reverse"}:
            raise ValueError("Tipo de zona inválido. Use 'forward' ou 'reverse'.")
        zone = _validate_dns_zone_name(raw_name)
        if kind == "reverse" and not zone.endswith(".in-addr.arpa"):
            raise ValueError("Zonas reversas devem terminar com '.in-addr.arpa'.")
        if kind == "forward" and zone.endswith(".in-addr.arpa"):
            raise ValueError("Zonas diretas não podem usar sufixo '.in-addr.arpa'.")

        _run_samba_tool_dns(["zonecreate", "127.0.0.1", zone])
        return {
            "ok": True,
            "zone": {
                "name": zone,
                "kind": kind,
                "backend": "SAMBA_INTERNAL",
                "is_ad_integrated": True,
            },
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _delete_dns_zone(raw_name: str) -> dict[str, object]:
    try:
        zone = _validate_dns_zone_name(raw_name)
        domain_name, _, _ = _get_ad_domain_info()
        if _is_protected_dns_zone(zone, domain_name):
            return {
                "ok": False,
                "status_code": 403,
                "error": f"A zona '{zone}' é crítica para o Active Directory e não pode ser excluída.",
            }
        _run_samba_tool_dns(["zonedelete", "127.0.0.1", zone])
        return {"ok": True, "zone": zone}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _format_samba_record_data(rec_type: str, clean_data: str, priority: int | None) -> str:
    if rec_type == "MX":
        return f"{clean_data} {priority if priority is not None else 10}"
    return clean_data


def _try_create_associated_ptr(
    forward_zone: str,
    host_name: str,
    ipv4_str: str,
) -> tuple[bool, str]:
    """Tenta criar o registro PTR correspondente se houver zona reversa compatível."""
    octets = ipv4_str.split(".")
    if len(octets) != 4:
        return False, "IPv4 inválido para PTR."
    candidates = [
        (f"{octets[2]}.{octets[1]}.{octets[0]}.in-addr.arpa", octets[3]),
        (f"{octets[1]}.{octets[0]}.in-addr.arpa", f"{octets[3]}.{octets[2]}"),
        (f"{octets[0]}.in-addr.arpa", f"{octets[3]}.{octets[2]}.{octets[1]}"),
    ]
    raw_zones = _run_samba_tool_dns(["zonelist", "127.0.0.1"])
    _, reverse_zones = _parse_samba_dns_zones(raw_zones)
    existing_reverse = {str(z["name"]).lower() for z in reverse_zones}

    fqdn = forward_zone if host_name == "@" else f"{host_name}.{forward_zone}"
    for rev_zone, ptr_name in candidates:
        if rev_zone.lower() in existing_reverse:
            _run_samba_tool_dns(["add", "127.0.0.1", rev_zone, ptr_name, "PTR", fqdn])
            return True, f"PTR criado em {rev_zone} ({ptr_name} -> {fqdn})."

    return False, "Nenhuma zona de pesquisa inversa compatível encontrada para este IP."


def _create_dns_record(
    raw_zone: str,
    raw_name: str,
    raw_type: str,
    raw_data: str,
    priority: object = None,
    create_ptr: bool = False,
) -> dict[str, object]:
    try:
        zone = _validate_dns_zone_name(raw_zone)
        rec_type = raw_type.strip().upper()
        if rec_type not in _DNS_MUTABLE_TYPES:
            return {
                "ok": False,
                "status_code": 403,
                "error": f"Tipo de registro '{rec_type}' não é permitido para criação manual na V1.",
            }

        name = _validate_dns_record_name(raw_name, zone)
        domain_name, _, _ = _get_ad_domain_info()
        dc_names = _get_dc_hostnames_lower()
        if _is_protected_dns_record(zone, name, rec_type, domain_name, dc_names):
            return {
                "ok": False,
                "status_code": 403,
                "error": "Este nome/registro pertence à infraestrutura crítica do Active Directory e está protegido.",
            }

        clean_data, clean_prio = _validate_dns_record_payload(rec_type, zone, name, raw_data, priority)
        samba_data = _format_samba_record_data(rec_type, clean_data, clean_prio)
        _run_samba_tool_dns(["add", "127.0.0.1", zone, name, rec_type, samba_data])

        ptr_created = False
        ptr_message = ""
        if rec_type == "A" and create_ptr:
            try:
                ptr_created, ptr_message = _try_create_associated_ptr(zone, name, clean_data)
            except Exception as ptr_exc:
                ptr_created = False
                ptr_message = f"Registro A criado, mas falhou ao criar PTR: {ptr_exc}"

        display_data = f"{clean_prio} {clean_data}" if rec_type == "MX" and clean_prio is not None else clean_data
        return {
            "ok": True,
            "ptrCreated": ptr_created,
            "ptrMessage": ptr_message,
            "record": {
                "id": f"{rec_type}:{name}:{display_data}",
                "zone": zone,
                "name": name,
                "type": rec_type,
                "data": display_data,
                "ttl": 900,
                "timestamp": "Estático / AD",
                "protected": False,
            },
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _update_dns_record(
    raw_zone: str,
    raw_name: str,
    raw_type: str,
    raw_old_data: str,
    raw_new_data: str,
    old_priority: object = None,
    new_priority: object = None,
) -> dict[str, object]:
    try:
        zone = _validate_dns_zone_name(raw_zone)
        rec_type = raw_type.strip().upper()
        if rec_type not in _DNS_MUTABLE_TYPES:
            return {
                "ok": False,
                "status_code": 403,
                "error": f"Tipo de registro '{rec_type}' é protegido e somente leitura na V1.",
            }

        name = _validate_dns_record_name(raw_name, zone)
        domain_name, _, _ = _get_ad_domain_info()
        dc_names = _get_dc_hostnames_lower()
        if _is_protected_dns_record(zone, name, rec_type, domain_name, dc_names):
            return {
                "ok": False,
                "status_code": 403,
                "error": "Registro crítico do Active Directory protegido contra alteração.",
            }

        old_clean_data, old_clean_prio = _validate_dns_record_payload(rec_type, zone, name, raw_old_data, old_priority)
        new_clean_data, new_clean_prio = _validate_dns_record_payload(rec_type, zone, name, raw_new_data, new_priority)
        old_samba_data = _format_samba_record_data(rec_type, old_clean_data, old_clean_prio)
        new_samba_data = _format_samba_record_data(rec_type, new_clean_data, new_clean_prio)

        _run_samba_tool_dns(["update", "127.0.0.1", zone, name, rec_type, old_samba_data, new_samba_data])
        display_data = f"{new_clean_prio} {new_clean_data}" if rec_type == "MX" and new_clean_prio is not None else new_clean_data
        return {
            "ok": True,
            "record": {
                "id": f"{rec_type}:{name}:{display_data}",
                "zone": zone,
                "name": name,
                "type": rec_type,
                "data": display_data,
                "ttl": 900,
                "timestamp": "Estático / AD",
                "protected": False,
            },
        }
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _delete_dns_record(
    raw_zone: str,
    raw_name: str,
    raw_type: str,
    raw_data: str,
    priority: object = None,
) -> dict[str, object]:
    try:
        zone = _validate_dns_zone_name(raw_zone)
        rec_type = raw_type.strip().upper()
        if rec_type not in _DNS_MUTABLE_TYPES:
            return {
                "ok": False,
                "status_code": 403,
                "error": f"Registros do tipo '{rec_type}' são protegidos e não podem ser excluídos.",
            }

        name = _validate_dns_record_name(raw_name, zone)
        domain_name, _, _ = _get_ad_domain_info()
        dc_names = _get_dc_hostnames_lower()
        if _is_protected_dns_record(zone, name, rec_type, domain_name, dc_names):
            return {
                "ok": False,
                "status_code": 403,
                "error": "Registro crítico do Active Directory protegido contra exclusão.",
            }

        clean_data, clean_prio = _validate_dns_record_payload(rec_type, zone, name, raw_data, priority)
        samba_data = _format_samba_record_data(rec_type, clean_data, clean_prio)
        _run_samba_tool_dns(["delete", "127.0.0.1", zone, name, rec_type, samba_data])
        return {"ok": True, "zone": zone, "name": name, "type": rec_type, "data": clean_data}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _get_dns_forwarders() -> dict[str, object]:
    try:
        smb_conf = Path("/etc/samba/smb.conf")
        if not smb_conf.exists():
            raise RuntimeError("Arquivo /etc/samba/smb.conf não encontrado.")
        forwarders: list[str] = []
        in_global = False
        for line in smb_conf.read_text(encoding="utf-8", errors="replace").splitlines():
            stripped = line.strip()
            if not stripped or stripped.startswith(("#", ";")):
                continue
            if stripped.startswith("[") and stripped.endswith("]"):
                in_global = stripped.lower() == "[global]"
                continue
            if in_global and "=" in stripped:
                k, v = [x.strip() for x in stripped.split("=", 1)]
                if k.lower() == "dns forwarder":
                    for token in re.split(r"[\s,]+", v.strip()):
                        if token:
                            forwarders.append(token)
                    break
        return {"ok": True, "forwarders": forwarders}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}


def _update_dns_forwarders(raw_forwarders: list[object]) -> dict[str, object]:
    smb_conf = Path("/etc/samba/smb.conf")
    if not smb_conf.exists():
        return {"ok": False, "error": "Arquivo /etc/samba/smb.conf não encontrado."}

    clean_ips: list[str] = []
    seen: set[str] = set()
    try:
        for item in raw_forwarders:
            val = str(item or "").strip()
            if not val:
                continue
            if any(ch in val for ch in ("\r", "\n", "\0", "[", "]")):
                raise ValueError("Caracteres inválidos no endereço do encaminhador DNS.")
            ip_obj = ipaddress.ip_address(val)
            if ip_obj.is_unspecified or ip_obj.is_multicast:
                raise ValueError(f"Endereço IP não permitido como encaminhador DNS: {val}")
            ip_str = str(ip_obj)
            if ip_str not in seen:
                seen.add(ip_str)
                clean_ips.append(ip_str)
        if len(clean_ips) > 6:
            raise ValueError("Informe no máximo 6 encaminhadores DNS.")
    except ValueError as exc:
        return {"ok": False, "error": str(exc)}

    original_text = smb_conf.read_text(encoding="utf-8", errors="replace")
    lines = original_text.splitlines()
    new_lines: list[str] = []
    in_global = False
    replaced = False
    global_end_idx: int | None = None
    forwarder_value = " ".join(clean_ips)

    for idx, line in enumerate(lines):
        stripped = line.strip()
        if stripped.startswith("[") and stripped.endswith("]"):
            if in_global and not replaced:
                global_end_idx = len(new_lines)
            in_global = stripped.lower() == "[global]"
            new_lines.append(line)
            continue
        if in_global and "=" in stripped and not stripped.startswith(("#", ";")):
            k, _ = stripped.split("=", 1)
            if k.strip().lower() == "dns forwarder":
                if not replaced:
                    new_lines.append(f"\tdns forwarder = {forwarder_value}" if forwarder_value else "\t# dns forwarder =")
                    replaced = True
                continue
        new_lines.append(line)

    if not replaced:
        insert_at = global_end_idx if global_end_idx is not None else len(new_lines)
        new_lines.insert(insert_at, f"\tdns forwarder = {forwarder_value}" if forwarder_value else "\t# dns forwarder =")

    updated_text = "\n".join(new_lines) + "\n"
    tmp_path = smb_conf.with_name(".smb.conf.opnserver.tmp")

    try:
        tmp_path.write_text(updated_text, encoding="utf-8")
        os.chmod(tmp_path, 0o644)
        os.replace(tmp_path, smb_conf)

        # Validação sintática obrigatória do Samba antes de aplicar
        testparm_bin = shutil.which("testparm") or "/usr/bin/testparm"
        if Path(testparm_bin).is_file():
            tp = runner.run(
                [testparm_bin, "-s"],
                capture_output=True,
                text=True,
                timeout=10,
                check=False,
            )
            if tp.returncode != 0:
                raise RuntimeError((tp.stderr or tp.stdout or "testparm -s falhou").strip())

        smbcontrol_bin = shutil.which("smbcontrol") or "/usr/bin/smbcontrol"
        reloaded = False
        if Path(smbcontrol_bin).is_file():
            for target in ("all", "smbd"):
                rc = runner.run(
                    [smbcontrol_bin, target, "reload-config"],
                    capture_output=True,
                    text=True,
                    timeout=10,
                    check=False,
                )
                if rc.returncode == 0:
                    reloaded = True
        if not reloaded:
            runner.run(
                ["systemctl", "reload-or-restart", "samba-ad-dc"],
                capture_output=True,
                text=True,
                timeout=20,
                check=False,
            )

        _, dns_ok, _, _ = _check_samba_dns_status()
        if not dns_ok:
            raise RuntimeError("O serviço DNS do Samba não respondeu na porta 53 após o recarregamento.")

        return {"ok": True, "forwarders": clean_ips}
    except Exception as exc:
        # Rollback automático para preservar o Controlador de Domínio
        try:
            tmp_path.write_text(original_text, encoding="utf-8")
            os.chmod(tmp_path, 0o644)
            os.replace(tmp_path, smb_conf)
            runner.run(["systemctl", "reload-or-restart", "samba-ad-dc"], capture_output=True, timeout=15, check=False)
        except Exception:
            pass
        return {"ok": False, "error": f"Falha ao atualizar encaminhadores (rollback aplicado): {exc}"}


def _dns_lookup_test(raw_query: str, raw_type: str) -> dict[str, object]:
    query = raw_query.strip()
    rec_type = raw_type.strip().upper()
    if not query or query.startswith("-") or any(ch in query for ch in ("\r", "\n", "\0", " ", ";", "|", "&", "$", "`")):
        return {"ok": False, "error": "Consulta DNS inválida."}
    if rec_type not in {"A", "CNAME", "PTR", "MX", "TXT", "NS", "SRV"}:
        return {"ok": False, "error": "Tipo de consulta não suportado."}

    try:
        is_ipv4 = False
        try:
            ipaddress.IPv4Address(query)
            is_ipv4 = True
        except ValueError:
            is_ipv4 = False

        if not is_ipv4 and not _DNS_FQDN_TARGET_RE.match(query):
            return {"ok": False, "error": "Informe um hostname/FQDN ou endereço IPv4 válido."}

        dig_bin = shutil.which("dig")
        if dig_bin:
            args = [dig_bin, "+short", "+time=2", "+tries=1", "@127.0.0.1"]
            if is_ipv4 or rec_type == "PTR":
                args.extend(["-x", query])
            else:
                args.extend([query, rec_type])
            res = runner.run(args, capture_output=True, text=True, timeout=6, check=False)
            if res.returncode != 0:
                return {"ok": False, "error": (res.stderr or res.stdout or "Falha na consulta DNS.").strip()}
            answers = [line.strip() for line in (res.stdout or "").splitlines() if line.strip()]
            return {"ok": True, "query": query, "recordType": "PTR" if is_ipv4 else rec_type, "answers": answers}

        nslookup_bin = shutil.which("nslookup")
        if nslookup_bin:
            args = [nslookup_bin, f"-type={'PTR' if is_ipv4 else rec_type}", query, "127.0.0.1"]
            res = runner.run(args, capture_output=True, text=True, timeout=6, check=False)
            output = (res.stdout or res.stderr or "").strip()
            answers = [line.strip() for line in output.splitlines() if line.strip()]
            return {"ok": True, "query": query, "recordType": "PTR" if is_ipv4 else rec_type, "answers": answers}

        # Fallback nativo Python (suporta A e PTR básico)
        if is_ipv4:
            host, _, _ = socket.gethostbyaddr(query)
            return {"ok": True, "query": query, "recordType": "PTR", "answers": [host]}
        infos = socket.getaddrinfo(query, None, socket.AF_INET)
        ips = sorted({str(info[4][0]) for info in infos})
        return {"ok": True, "query": query, "recordType": "A", "answers": ips}
    except Exception as exc:
        return {"ok": False, "error": str(exc)}



# ---------------------------------------------------------------------------
# Registro de ações — DNS do Samba AD
# ---------------------------------------------------------------------------


@action("get_dns_overview", domain="dns", mutating=False)
def handle_get_dns_overview(_req: dict) -> dict:
    return _get_dns_overview()


@action("list_dns_records", domain="dns", mutating=False)
def handle_list_dns_records(req: dict) -> dict:
    return _list_dns_records(str(req.get("zone", "")))


@action("create_dns_zone", domain="dns", mutating=True)
def handle_create_dns_zone(req: dict) -> dict:
    return _create_dns_zone(
        raw_name=str(req.get("name", "")),
        raw_kind=str(req.get("kind", "forward")),
    )


@action("delete_dns_zone", domain="dns", mutating=True)
def handle_delete_dns_zone(req: dict) -> dict:
    return _delete_dns_zone(str(req.get("name", "")))


@action("create_dns_record", domain="dns", mutating=True)
def handle_create_dns_record(req: dict) -> dict:
    return _create_dns_record(
        raw_zone=str(req.get("zone", "")),
        raw_name=str(req.get("name", "")),
        raw_type=str(req.get("type", "")),
        raw_data=str(req.get("data", "")),
        priority=req.get("priority"),
        create_ptr=bool(req.get("createPtr", False)),
    )


@action("update_dns_record", domain="dns", mutating=True)
def handle_update_dns_record(req: dict) -> dict:
    return _update_dns_record(
        raw_zone=str(req.get("zone", "")),
        raw_name=str(req.get("name", "")),
        raw_type=str(req.get("type", "")),
        raw_old_data=str(req.get("oldData", "")),
        raw_new_data=str(req.get("newData", "")),
        old_priority=req.get("oldPriority"),
        new_priority=req.get("newPriority"),
    )


@action("delete_dns_record", domain="dns", mutating=True)
def handle_delete_dns_record(req: dict) -> dict:
    return _delete_dns_record(
        raw_zone=str(req.get("zone", "")),
        raw_name=str(req.get("name", "")),
        raw_type=str(req.get("type", "")),
        raw_data=str(req.get("data", "")),
        priority=req.get("priority"),
    )


@action("get_dns_forwarders", domain="dns", mutating=False)
def handle_get_dns_forwarders(_req: dict) -> dict:
    return _get_dns_forwarders()


@action("update_dns_forwarders", domain="dns", mutating=True)
def handle_update_dns_forwarders(req: dict) -> dict:
    forwarders = req.get("forwarders")
    return _update_dns_forwarders(forwarders if isinstance(forwarders, list) else [])


@action("dns_lookup_test", domain="dns", mutating=False)
def handle_dns_lookup_test(req: dict) -> dict:
    return _dns_lookup_test(
        raw_query=str(req.get("query", "")),
        raw_type=str(req.get("recordType", "A")),
    )
