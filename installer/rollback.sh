#!/usr/bin/env bash
#
# OPNServer - Script Interativo de Rollback (Ubuntu Server 26.04)
#
# Lista os backups de atualização em /var/www/backups/update-*/ numerados de 1 a N,
# solicita ao administrador qual backup restaurar e restaura Frontend, SQLite e Backend.
#
set -uo pipefail

export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:${PATH:-}"

REPO_DIR="/opt/opnserver-latest"
LOG_FILE="${REPO_DIR}/rollback-log.txt"
BACKUP_ROOT="/var/www/backups"

WEB_ROOT="/var/www/html"
DB_DIR="/var/lib/opnserver"
DB_FILE="${DB_DIR}/opnserver.db"
DB_USER="dbopnserver"
DB_GROUP="dbopnserver"

APP_DIR="/opt/opnserver/backend"
ENV_FILE="/etc/opnserver/backend.env"
SERVICE_NAME="opnserver-backend.service"
HTTPS_PORT="8001"

TIMESTAMP="$(date '+%Y-%m-%d_%H-%M-%S')"
DETAIL_LOG="/tmp/opnserver-rollback-${TIMESTAMP}.log"
: > "${DETAIL_LOG}"

log() {
    local msg="[OPNServer Rollback] $*"
    printf '%s\n' "${msg}"
    printf '%s\n' "${msg}" >> "${DETAIL_LOG}"
}

fail() {
    local msg="[ERRO] $*"
    printf '%s\n' "${msg}" >&2
    printf '%s\n' "${msg}" >> "${DETAIL_LOG}"
    exit 1
}

# ---------------------------------------------------------------------------
# 1. Verificar privilégios
# ---------------------------------------------------------------------------
if [[ "${EUID}" -ne 0 ]]; then
    fail "Execute este script como root (ex.: sudo bash rollback.sh)."
fi

# ---------------------------------------------------------------------------
# 2. Localizar backups em /var/www/backups/update-*/
# ---------------------------------------------------------------------------
if [[ ! -d "${BACKUP_ROOT}" ]]; then
    fail "Diretório de backups não encontrado: ${BACKUP_ROOT}"
fi

mapfile -t BACKUPS < <(find "${BACKUP_ROOT}" -maxdepth 1 -mindepth 1 -type d -name 'update-*' | sort -r)

if [[ "${#BACKUPS[@]}" -eq 0 ]]; then
    fail "Nenhum backup de atualização (update-*) encontrado em ${BACKUP_ROOT}."
fi

echo ""
echo "=========================================================================="
echo " OPNServer - Restauração de Backup (Rollback)"
echo "=========================================================================="
echo " Backups disponíveis em ${BACKUP_ROOT}:"
echo ""

for i in "${!BACKUPS[@]}"; do
    idx=$((i + 1))
    bkp_path="${BACKUPS[$i]}"
    bkp_name="$(basename "${bkp_path}")"

    components=()
    [[ -f "${bkp_path}/html/index.html" ]] && components+=("Frontend")
    [[ -f "${bkp_path}/db/opnserver.db" ]] && components+=("SQLite")
    [[ -d "${bkp_path}/backend/app" ]] && components+=("Backend")

    if [[ "${#components[@]}" -gt 0 ]]; then
        comp_str="$(IFS=', '; echo "${components[*]}")"
    else
        comp_str="sem componentes reconhecidos"
    fi

    printf '  [%d] %s (%s)\n' "${idx}" "${bkp_name}" "${comp_str}"
done

echo "  [0] Cancelar"
echo ""

# ---------------------------------------------------------------------------
# 3. Interação com o administrador para escolha do backup
# ---------------------------------------------------------------------------
CHOICE=""
while true; do
    read -r -p "Escolha um backup para restaurar (1-${#BACKUPS[@]}, ou 0 para cancelar): " CHOICE
    if [[ "${CHOICE}" == "0" ]]; then
        log "Operação cancelada pelo administrador."
        rm -f "${DETAIL_LOG}"
        exit 0
    fi
    if [[ "${CHOICE}" =~ ^[0-9]+$ ]] && (( CHOICE >= 1 && CHOICE <= ${#BACKUPS[@]} )); then
        break
    fi
    echo "Opção inválida. Digite um número entre 1 e ${#BACKUPS[@]} (ou 0 para cancelar)."
done

SELECTED_BACKUP="${BACKUPS[$((CHOICE - 1))]}"
SELECTED_NAME="$(basename "${SELECTED_BACKUP}")"

echo ""
read -r -p "Confirma a restauração de '${SELECTED_NAME}'? Isso substituirá a versão atual [s/N]: " CONFIRM
if [[ ! "${CONFIRM}" =~ ^[sSyY]$ ]]; then
    log "Restauração cancelada pelo administrador."
    rm -f "${DETAIL_LOG}"
    exit 0
fi

# ---------------------------------------------------------------------------
# 4. Executar restauração
# ---------------------------------------------------------------------------
echo ""
log "Iniciando rollback usando: ${SELECTED_BACKUP}"
HAS_ERROR=0

log "Parando serviço ${SERVICE_NAME}..."
systemctl stop "${SERVICE_NAME}" 2>&1 | tee -a "${DETAIL_LOG}" || true

# 4.1 Restaurar Banco SQLite
if [[ -f "${SELECTED_BACKUP}/db/opnserver.db" ]]; then
    log "Restaurando banco SQLite em ${DB_FILE}..."
    install -d -o "${DB_USER}" -g "${DB_GROUP}" -m 0770 "${DB_DIR}"
    rm -f "${DB_FILE}-wal" "${DB_FILE}-shm"
    cp -a "${SELECTED_BACKUP}/db/opnserver.db" "${DB_FILE}"
    sqlite3 "${DB_FILE}" "PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;" >/dev/null
    chown "${DB_USER}:${DB_GROUP}" "${DB_DIR}"/opnserver.db*
    chmod 0660 "${DB_DIR}"/opnserver.db*
    log "SQLite restaurado com sucesso."
else
    log "[ATENCAO] Backup selecionado não contém db/opnserver.db; banco atual mantido."
fi

# 4.2 Restaurar Frontend
if [[ -f "${SELECTED_BACKUP}/html/index.html" ]]; then
    log "Restaurando Frontend em ${WEB_ROOT}..."
    mkdir -p "${WEB_ROOT}"
    find "${WEB_ROOT}" -mindepth 1 -maxdepth 1 -exec rm -rf -- {} +
    cp -a "${SELECTED_BACKUP}/html/." "${WEB_ROOT}/"
    if getent group www-data >/dev/null 2>&1; then
        chown -R root:www-data "${WEB_ROOT}"
    else
        chown -R root:root "${WEB_ROOT}"
    fi
    find "${WEB_ROOT}" -type d -exec chmod 755 {} +
    find "${WEB_ROOT}" -type f -exec chmod 644 {} +
    log "Frontend restaurado com sucesso."
else
    log "[ATENCAO] Backup selecionado não contém html/index.html; frontend atual mantido."
fi

# 4.3 Restaurar Backend
if [[ -d "${SELECTED_BACKUP}/backend/app" ]]; then
    log "Restaurando Backend em ${APP_DIR}..."
    rm -rf "${APP_DIR}/app"
    cp -a "${SELECTED_BACKUP}/backend/app" "${APP_DIR}/app"
    if [[ -f "${SELECTED_BACKUP}/backend/requirements.txt" ]]; then
        cp -a "${SELECTED_BACKUP}/backend/requirements.txt" "${APP_DIR}/requirements.txt"
    fi
    chown -R root:"${DB_GROUP}" "${APP_DIR}"
    chmod -R o-rwx "${APP_DIR}"
    log "Backend restaurado com sucesso."
else
    log "[ATENCAO] Backup selecionado não contém backend/app; backend atual mantido."
fi

# ---------------------------------------------------------------------------
# 5. Reiniciar serviços e validar saúde
# ---------------------------------------------------------------------------
log "Reiniciando ${SERVICE_NAME} e Nginx..."
systemctl daemon-reload
if ! systemctl start "${SERVICE_NAME}"; then
    log "[ERRO] Falha ao iniciar ${SERVICE_NAME}."
    journalctl -u "${SERVICE_NAME}" -n 30 --no-pager 2>&1 | tee -a "${DETAIL_LOG}" || true
    HAS_ERROR=1
fi

if nginx -t 2>&1 | tee -a "${DETAIL_LOG}"; then
    systemctl reload nginx 2>&1 | tee -a "${DETAIL_LOG}" || systemctl restart nginx 2>&1 | tee -a "${DETAIL_LOG}"
else
    log "[ERRO] Falha na validação do Nginx (nginx -t)."
    HAS_ERROR=1
fi

sleep 2

LISTEN_HOST="127.0.0.1"
LISTEN_PORT="8000"
if [[ -f "${ENV_FILE}" ]]; then
    LISTEN_HOST="$(grep '^OPNSERVER_HOST=' "${ENV_FILE}" | cut -d= -f2- | tr -d '[:space:]' || echo '127.0.0.1')"
    LISTEN_PORT="$(grep '^OPNSERVER_PORT=' "${ENV_FILE}" | cut -d= -f2- | tr -d '[:space:]' || echo '8000')"
fi
PROBE_HOST="${LISTEN_HOST}"
[[ "${PROBE_HOST}" == "0.0.0.0" ]] && PROBE_HOST="127.0.0.1"

if curl -fsS "http://${PROBE_HOST}:${LISTEN_PORT}/api/health" >/dev/null 2>&1; then
    log "Healthcheck Local (:${LISTEN_PORT}/api/health): OK"
else
    log "[ERRO] Backend não respondeu em http://${PROBE_HOST}:${LISTEN_PORT}/api/health"
    HAS_ERROR=1
fi

if curl -kfsS "https://127.0.0.1:${HTTPS_PORT}/api/health" >/dev/null 2>&1; then
    log "Healthcheck HTTPS (:${HTTPS_PORT}/api/health): OK"
else
    log "[ERRO] Proxy HTTPS não respondeu em https://127.0.0.1:${HTTPS_PORT}/api/health"
    HAS_ERROR=1
fi

# ---------------------------------------------------------------------------
# 6. Gravar log de rollback
# ---------------------------------------------------------------------------
mkdir -p "${REPO_DIR}"
{
    echo "=========================================================================="
    echo " OPNServer - Relatório de Rollback"
    echo "=========================================================================="
    echo "Data/Hora          : $(date '+%Y-%m-%d %H:%M:%S %Z')"
    echo "Backup Restaurado  : ${SELECTED_BACKUP}"
    echo "Status             : $([[ ${HAS_ERROR} -eq 0 ]] && echo 'SUCESSO' || echo 'ERRO')"
    echo ""
    echo "--------------------------------------------------------------------------"
    echo " LOG DETALHADO"
    echo "--------------------------------------------------------------------------"
    cat "${DETAIL_LOG}"
} > "${LOG_FILE}"
chmod 0644 "${LOG_FILE}"
rm -f "${DETAIL_LOG}"

FINAL_IP="$(hostname -I 2>/dev/null | awk '{print $1}')"
[[ -n "${FINAL_IP}" ]] || FINAL_IP="127.0.0.1"

echo ""
echo "=========================================================================="
if [[ "${HAS_ERROR}" -eq 0 ]]; then
    echo " STATUS FINAL: SUCESSO"
    echo "--------------------------------------------------------------------------"
    echo " Rollback concluído para: ${SELECTED_NAME}"
    echo " Acesso HTTPS : https://${FINAL_IP}:${HTTPS_PORT}"
    echo " Log completo : ${LOG_FILE}"
    echo "=========================================================================="
    exit 0
else
    echo " STATUS FINAL: ERRO"
    echo "--------------------------------------------------------------------------"
    echo " Ocorreram falhas durante o rollback de ${SELECTED_NAME}."
    echo " Consulte o log completo em: ${LOG_FILE}"
    echo "=========================================================================="
    exit 1
fi
