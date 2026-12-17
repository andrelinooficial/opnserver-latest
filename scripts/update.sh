#!/usr/bin/env bash
#
# OPNServer - Script de Atualização em Produção (Ubuntu Server 26.04 LTS)
#
# Fluxo seguro (Aud002):
#   1. Backup completo de segurança (Frontend, SQLite online + integrity_check, Configs e versão atual)
#   2. Download e verificação SHA-256 da nova release (ou --version / --channel / --branch / --source-dir)
#   3. Staging atômico em /opt/opnserver/releases/vX.Y.Z + switch atômico /opt/opnserver/current
#   4. Validação pós-atualização (/api/health + authd) com rollback automático em caso de falha
#   5. Relatório completo em /var/log/update_opnserver_<data_hora>.log
#
set -euo pipefail

export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:${PATH:-}"

CURRENT_LINK="/opt/opnserver/current"
LEGACY_APP_DIR="/opt/opnserver/backend"
WEB_ROOT="/var/www/html"
BACKUP_ROOT="/var/www/backups"

DB_DIR="/var/lib/opnserver"
DB_FILE="${DB_DIR}/opnserver.db"
ENV_FILE="/etc/opnserver/backend.env"
NGINX_SITE="/etc/nginx/sites-available/opnserver"
SERVICE_NAME="opnserver-backend.service"
SERVICE_FILE="/etc/systemd/system/${SERVICE_NAME}"

TIMESTAMP="$(date '+%Y-%m-%d_%H-%M-%S')"
BACKUP_DIR="${BACKUP_ROOT}/update-${TIMESTAMP}"
LOG_FILE="/var/log/update_opnserver_${TIMESTAMP}.log"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" && pwd)"

log() {
    printf '[OPNServer Update] %s\n' "$*" | tee -a "${LOG_FILE}"
}

err() {
    printf '[ERRO] %s\n' "$*" | tee -a "${LOG_FILE}" >&2
}

usage() {
    cat <<'EOF'
OPNServer - Atualização em Produção

Uso:
  sudo opnserver update
  sudo opnserver update --version v1.0.1
  sudo opnserver update --channel beta
  sudo opnserver update --branch develop
  sudo opnserver update --source-dir /caminho/local
EOF
}

perform_backup() {
    mkdir -p "${BACKUP_DIR}/html" "${BACKUP_DIR}/db" "${BACKUP_DIR}/backend" "${BACKUP_DIR}/config"
    chmod 0700 "${BACKUP_DIR}"

    local prev_release="" prev_version="desconhecida"
    if [[ -L "${CURRENT_LINK}" ]]; then
        prev_release="$(readlink -f "${CURRENT_LINK}" || true)"
        [[ -f "${CURRENT_LINK}/VERSION" ]] && prev_version="$(tr -d '[:space:]' < "${CURRENT_LINK}/VERSION")"
    fi

    if [[ -d "${WEB_ROOT}" ]] && [[ -n "$(find "${WEB_ROOT}" -mindepth 1 -maxdepth 1 -print -quit 2>/dev/null)" ]]; then
        log "Fazendo backup do Frontend (${WEB_ROOT})..."
        cp -a "${WEB_ROOT}/." "${BACKUP_DIR}/html/"
    fi

    if [[ -f "${DB_FILE}" ]]; then
        command -v sqlite3 >/dev/null 2>&1 || { err "sqlite3 não encontrado para backup seguro do banco."; return 1; }
        log "Fazendo backup online consistente do SQLite (${DB_FILE})..."
        sqlite3 "${DB_FILE}" ".backup '${BACKUP_DIR}/db/opnserver.db'"
        local integrity
        integrity="$(sqlite3 "${BACKUP_DIR}/db/opnserver.db" "PRAGMA integrity_check;" 2>/dev/null || echo 'failed')"
        [[ "${integrity}" == "ok" ]] || { err "Backup SQLite falhou no integrity_check: ${integrity}"; return 1; }
        log "Integridade do backup SQLite confirmada (PRAGMA integrity_check = ok)."
    fi

    local active_backend=""
    if [[ -d "${CURRENT_LINK}/backend/app" ]]; then
        active_backend="${CURRENT_LINK}/backend"
    elif [[ -d "${LEGACY_APP_DIR}/app" ]]; then
        active_backend="${LEGACY_APP_DIR}"
    fi
    if [[ -n "${active_backend}" ]]; then
        log "Fazendo backup do código do Backend (${active_backend}/app)..."
        cp -a "${active_backend}/app" "${BACKUP_DIR}/backend/"
        [[ -f "${active_backend}/requirements.txt" ]] && cp -a "${active_backend}/requirements.txt" "${BACKUP_DIR}/backend/"
        if [[ -x "${active_backend}/.venv/bin/pip" ]]; then
            "${active_backend}/.venv/bin/pip" freeze > "${BACKUP_DIR}/backend/requirements.freeze.txt" 2>/dev/null || true
        fi
    fi

    log "Fazendo backup das configurações (Nginx, backend.env, systemd, authd, PAM)..."
    [[ -f "${ENV_FILE}" ]] && cp -a "${ENV_FILE}" "${BACKUP_DIR}/config/"
    [[ -f "${NGINX_SITE}" ]] && cp -a "${NGINX_SITE}" "${BACKUP_DIR}/config/"
    [[ -f "${SERVICE_FILE}" ]] && cp -a "${SERVICE_FILE}" "${BACKUP_DIR}/config/"
    [[ -f "/usr/local/libexec/opnserver-authd.py" ]] && cp -a "/usr/local/libexec/opnserver-authd.py" "${BACKUP_DIR}/config/"
    [[ -d "/usr/local/lib/opnserver-authd" ]] && cp -a "/usr/local/lib/opnserver-authd" "${BACKUP_DIR}/config/opnserver-authd-lib"
    [[ -f "/etc/systemd/system/opnserver-authd.service" ]] && cp -a "/etc/systemd/system/opnserver-authd.service" "${BACKUP_DIR}/config/"
    [[ -f "/etc/pam.d/opnserver" ]] && cp -a "/etc/pam.d/opnserver" "${BACKUP_DIR}/config/pam-opnserver"

    cat > "${BACKUP_DIR}/manifest.txt" <<EOF
timestamp=${TIMESTAMP}
prev_version=${prev_version}
prev_release=${prev_release}
web_root=${WEB_ROOT}
db_file=${DB_FILE}
EOF

    log "Backup completo salvo em ${BACKUP_DIR} (versão anterior: ${prev_version})."
}

main() {
    if [[ "${EUID}" -ne 0 ]]; then
        printf '[ERRO] Execute como root (ex.: sudo opnserver update).\n' >&2
        exit 1
    fi

    for arg in "$@"; do
        if [[ "${arg}" == "-h" || "${arg}" == "--help" ]]; then
            usage
            exit 0
        fi
    done

    mkdir -p /var/log
    : > "${LOG_FILE}"
    chmod 0640 "${LOG_FILE}"

    log "=========================================================="
    log "Iniciando atualização segura do OPNServer..."
    log "=========================================================="

    perform_backup

    local installer="${SCRIPT_DIR}/install.sh"
    if [[ ! -f "${installer}" && -f "${CURRENT_LINK}/scripts/install.sh" ]]; then
        installer="${CURRENT_LINK}/scripts/install.sh"
    fi
    [[ -f "${installer}" ]] || { err "Instalador base install.sh não encontrado."; exit 1; }

    local extra_args=()
    local has_source_dir=0
    local a
    for a in "$@"; do
        if [[ "${a}" == "--source-dir" ]]; then
            has_source_dir=1
            break
        fi
    done
    if [[ "${has_source_dir}" -eq 0 ]]; then
        extra_args+=(--remote)
    fi

    log "Aplicando nova release de forma atômica via ${installer}..."
    if bash "${installer}" "${extra_args[@]}" "$@" 2>&1 | tee -a "${LOG_FILE}"; then
        local new_ver="desconhecida"
        [[ -f "${CURRENT_LINK}/VERSION" ]] && new_ver="$(tr -d '[:space:]' < "${CURRENT_LINK}/VERSION")"
        echo ""
        echo "=========================================================================="
        echo " ATUALIZAÇÃO CONCLUÍDA COM SUCESSO — OPNServer (${new_ver})"
        echo " Backup prévio : ${BACKUP_DIR}"
        echo " Rollback      : sudo opnserver rollback"
        echo " Log completo  : ${LOG_FILE}"
        echo "=========================================================================="
        exit 0
    else
        echo ""
        echo "=========================================================================="
        echo " ERRO NA ATUALIZAÇÃO — OPNServer"
        echo " Backup prévio : ${BACKUP_DIR}"
        echo " Para restaurar: sudo opnserver rollback"
        echo " Log completo  : ${LOG_FILE}"
        echo "=========================================================================="
        exit 1
    fi
}

main "$@"
