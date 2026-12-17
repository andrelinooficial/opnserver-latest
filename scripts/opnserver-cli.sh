#!/usr/bin/env bash
#
# OPNServer - CLI Administrativo (/usr/local/bin/opnserver)
#
set -euo pipefail

CURRENT_LINK="/opt/opnserver/current"
LEGACY_REPO="/opt/opnserver-latest"
HTTPS_PORT="8001"

resolve_scripts_dir() {
    if [[ -d "${CURRENT_LINK}/scripts" ]]; then
        printf '%s\n' "${CURRENT_LINK}/scripts"
    elif [[ -d "${LEGACY_REPO}/scripts" ]]; then
        printf '%s\n' "${LEGACY_REPO}/scripts"
    else
        printf '[ERRO] Diretório de scripts do OPNServer não encontrado.\n' >&2
        exit 1
    fi
}

cmd_version() {
    if [[ -f "${CURRENT_LINK}/VERSION" ]]; then
        printf 'OPNServer %s (%s)\n' "$(tr -d '[:space:]' < "${CURRENT_LINK}/VERSION")" "$(readlink -f "${CURRENT_LINK}")"
    elif [[ -d "${LEGACY_REPO}/.git" ]]; then
        printf 'OPNServer legacy (%s)\n' "$(git -C "${LEGACY_REPO}" log -1 --oneline 2>/dev/null || echo 'desconhecido')"
    else
        printf 'OPNServer (versão desconhecida)\n'
    fi
}

cmd_status() {
    echo "=========================================================================="
    echo " OPNServer — Status do Sistema"
    echo "=========================================================================="
    printf '  Versão   : '
    cmd_version

    local svc state
    for svc in nginx opnserver-authd.service opnserver-backend.service; do
        if systemctl is-active --quiet "${svc}"; then
            state="ATIVO"
        else
            state="INATIVO"
        fi
        printf '  %-26s : %s\n' "${svc}" "${state}"
    done

    if [[ -S /run/opnserver-auth/auth.sock ]]; then
        printf '  %-26s : OK (/run/opnserver-auth/auth.sock)\n' "Socket authd"
    else
        printf '  %-26s : AUSENTE\n' "Socket authd"
    fi

    local health=""
    if health="$(curl -kfsS --max-time 3 "https://127.0.0.1:${HTTPS_PORT}/api/health" 2>/dev/null)"; then
        printf '  %-26s : OK (%s)\n' "Healthcheck HTTPS :${HTTPS_PORT}" "${health}"
    else
        printf '  %-26s : ERRO (sem resposta em https://127.0.0.1:%s/api/health)\n' "Healthcheck HTTPS :${HTTPS_PORT}" "${HTTPS_PORT}"
    fi
    echo "=========================================================================="
}

cmd_logs() {
    local target="${1:-backend}"
    case "${target}" in
        backend)
            journalctl -u opnserver-backend.service -n 80 --no-pager
            ;;
        authd)
            journalctl -u opnserver-authd.service -n 80 --no-pager
            ;;
        nginx)
            tail -n 80 /var/log/nginx/opnserver-error.log 2>/dev/null || echo "Log Nginx não encontrado."
            ;;
        *)
            printf 'Uso: opnserver logs [backend|authd|nginx]\n' >&2
            exit 2
            ;;
    esac
}

usage() {
    cat <<'EOF'
OPNServer - CLI Administrativo

Uso:
  sudo opnserver status
  sudo opnserver version
  sudo opnserver update [--version vX.Y.Z] [--channel stable|beta]
  sudo opnserver rollback
  sudo opnserver logs [backend|authd|nginx]
EOF
}

main() {
    local subcmd="${1:-help}"
    shift || true

    case "${subcmd}" in
        version|-v|--version)
            cmd_version
            ;;
        status)
            cmd_status
            ;;
        update)
            [[ "${EUID}" -eq 0 ]] || { printf '[ERRO] Execute com sudo: sudo opnserver update\n' >&2; exit 1; }
            exec bash "$(resolve_scripts_dir)/update.sh" "$@"
            ;;
        rollback)
            [[ "${EUID}" -eq 0 ]] || { printf '[ERRO] Execute com sudo: sudo opnserver rollback\n' >&2; exit 1; }
            exec bash "$(resolve_scripts_dir)/rollback.sh" "$@"
            ;;
        logs)
            cmd_logs "$@"
            ;;
        help|-h|--help)
            usage
            ;;
        *)
            printf '[ERRO] Comando desconhecido: %s\n\n' "${subcmd}" >&2
            usage >&2
            exit 2
            ;;
    esac
}

main "$@"
