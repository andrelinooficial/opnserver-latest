#!/usr/bin/env bash
#
# OPNServer - Script Interativo de Rollback (Ubuntu Server 26.04)
#
# Lista os backups de atualização em /var/www/backups/update-*/ numerados de 1 a N,
# solicita ao administrador qual backup restaurar, valida integridade do SQLite,
# restaura SQLite, Frontend, Backend e Configs, valida /api/health e registra log
# em /var/log/rollback_opnserver_<data_hora>.log.
#
set -uo pipefail

export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:${PATH:-}"

REPO_DIR="/opt/opnserver-latest"
CURRENT_LINK="/opt/opnserver/current"
BACKUP_ROOT="/var/www/backups"

TIMESTAMP="$(date '+%Y-%m-%d_%H-%M-%S')"
LOG_FILE="/var/log/rollback_opnserver_${TIMESTAMP}.log"
DETAIL_LOG="/tmp/opnserver-rollback-detail-${TIMESTAMP}.log"

WEB_ROOT="/var/www/html"
DB_DIR="/var/lib/opnserver"
DB_FILE="${DB_DIR}/opnserver.db"
DB_USER="dbopnserver"
DB_GROUP="dbopnserver"

APP_DIR="/opt/opnserver/backend"
ENV_FILE="/etc/opnserver/backend.env"
NGINX_SITE="/etc/nginx/sites-available/opnserver"
SERVICE_NAME="opnserver-backend.service"
SERVICE_FILE="/etc/systemd/system/${SERVICE_NAME}"
HTTPS_PORT="8001"

mkdir -p /var/log
: > "${DETAIL_LOG}"

HAS_ERROR=0
HAS_WARNING=0

log() {
    local msg="[OPNServer Rollback] $*"
    printf '%s\n' "${msg}"
    printf '%s\n' "${msg}" >> "${DETAIL_LOG}"
}

warn() {
    local msg="[ATENCAO] $*"
    printf '%s\n' "${msg}" >&2
    printf '%s\n' "${msg}" >> "${DETAIL_LOG}"
    HAS_WARNING=1
}

fail() {
    local msg="[ERRO] $*"
    printf '%s\n' "${msg}" >&2
    printf '%s\n' "${msg}" >> "${DETAIL_LOG}"
    rm -f "${DETAIL_LOG}"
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
    [[ -d "${bkp_path}/config" ]] && components+=("Config")

    if [[ "${#components[@]}" -gt 0 ]]; then
        comp_str="$(IFS=', '; echo "${components[*]}")"
    else
        comp_str="sem componentes reconhecidos"
    fi

    commit_info=""
    if [[ -f "${bkp_path}/manifest.txt" ]]; then
        prev_v="$(grep '^prev_version=' "${bkp_path}/manifest.txt" | cut -d= -f2- || true)"
        prev_c="$(grep '^prev_commit=' "${bkp_path}/manifest.txt" | cut -d= -f2- || true)"
        if [[ -n "${prev_v}" && "${prev_v}" != "desconhecida" ]]; then
            commit_info=" | versão: ${prev_v}"
        elif [[ -n "${prev_c}" && "${prev_c}" != "desconhecido" ]]; then
            commit_info=" | commit: ${prev_c}"
        fi
    fi

    printf '  [%d] %s (%s%s)\n' "${idx}" "${bkp_name}" "${comp_str}" "${commit_info}"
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

# 4.0 Validar integridade do backup antes de parar qualquer serviço (Samba nunca é alterado)
if [[ ! -f "${SELECTED_BACKUP}/html/index.html" || ! -d "${SELECTED_BACKUP}/backend/app" ]]; then
    fail "O backup '${SELECTED_NAME}' está incompleto (frontend ou backend ausente). Rollback abortado sem alterar o servidor."
fi

if [[ -f "${SELECTED_BACKUP}/db/opnserver.db" ]]; then
    local_integrity="$(sqlite3 "${SELECTED_BACKUP}/db/opnserver.db" "PRAGMA integrity_check;" 2>/dev/null || echo 'failed')"
    if [[ "${local_integrity}" != "ok" ]]; then
        fail "O banco de backup '${SELECTED_BACKUP}/db/opnserver.db' falhou no integrity_check (${local_integrity}). Rollback abortado sem alterar o servidor."
    fi
    log "Integridade do backup SQLite confirmada (PRAGMA integrity_check = ok)."
fi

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
    warn "Backup selecionado não contém db/opnserver.db; banco atual mantido."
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
    warn "Backup selecionado não contém html/index.html; frontend atual mantido."
fi

# 4.3 Restaurar Release Atômica (/opt/opnserver/current) ou Backend Legado
PREV_RELEASE_DIR=""
if [[ -f "${SELECTED_BACKUP}/manifest.txt" ]]; then
    PREV_RELEASE_DIR="$(grep '^prev_release=' "${SELECTED_BACKUP}/manifest.txt" | cut -d= -f2- || true)"
fi

if [[ -n "${PREV_RELEASE_DIR}" && -d "${PREV_RELEASE_DIR}/backend/app" ]]; then
    log "Restaurando symlink atômico ${CURRENT_LINK} -> ${PREV_RELEASE_DIR}..."
    ln -sfn "${PREV_RELEASE_DIR}" "${CURRENT_LINK}"
    if [[ -f "${CURRENT_LINK}/scripts/opnserver-cli.sh" ]]; then
        install -o root -g root -m 0755 "${CURRENT_LINK}/scripts/opnserver-cli.sh" "/usr/local/bin/opnserver"
    fi
    log "Release atômica restaurada com sucesso (sem depender de pip/PyPI)."
elif [[ -d "${SELECTED_BACKUP}/backend/app" ]]; then
    log "Restaurando Backend em ${APP_DIR}..."
    rm -rf "${APP_DIR}/app"
    cp -a "${SELECTED_BACKUP}/backend/app" "${APP_DIR}/app"
    if [[ -f "${SELECTED_BACKUP}/backend/requirements.txt" ]]; then
        cp -a "${SELECTED_BACKUP}/backend/requirements.txt" "${APP_DIR}/requirements.txt"
    fi

    REQ_RESTORE=""
    if [[ -f "${SELECTED_BACKUP}/backend/requirements.freeze.txt" ]]; then
        REQ_RESTORE="${SELECTED_BACKUP}/backend/requirements.freeze.txt"
    elif [[ -f "${APP_DIR}/requirements.txt" ]]; then
        REQ_RESTORE="${APP_DIR}/requirements.txt"
    fi

    if [[ -n "${REQ_RESTORE}" ]]; then
        if [[ ! -x "${APP_DIR}/.venv/bin/pip" ]]; then
            log "Recriando virtualenv em ${APP_DIR}/.venv..."
            python3 -m venv "${APP_DIR}/.venv"
        fi
        log "Restaurando dependências Python a partir de $(basename "${REQ_RESTORE}")..."
        if ! "${APP_DIR}/.venv/bin/pip" install --no-cache-dir -r "${REQ_RESTORE}" --quiet; then
            warn "Não foi possível reinstalar todas as dependências via pip (verifique conectividade/cache); mantendo pacotes atuais do .venv."
        fi
    fi

    chown -R root:"${DB_GROUP}" "${APP_DIR}"
    chmod -R o-rwx "${APP_DIR}"
    log "Backend e dependências restaurados com sucesso."
else
    warn "Backup selecionado não contém backend/app; backend atual mantido."
fi

# 4.4 Restaurar Configurações (quando presentes no backup)
if [[ -d "${SELECTED_BACKUP}/config" ]]; then
    if [[ -f "${SELECTED_BACKUP}/config/backend.env" ]]; then
        cp -a "${SELECTED_BACKUP}/config/backend.env" "${ENV_FILE}"
        chown root:"${DB_GROUP}" "${ENV_FILE}"
        chmod 0640 "${ENV_FILE}"
    fi
    if [[ -f "${SELECTED_BACKUP}/config/opnserver" ]]; then
        cp -a "${SELECTED_BACKUP}/config/opnserver" "${NGINX_SITE}"
        ln -sfn "${NGINX_SITE}" "/etc/nginx/sites-enabled/opnserver"
    fi
    if [[ -f "${SELECTED_BACKUP}/config/${SERVICE_NAME}" ]]; then
        cp -a "${SELECTED_BACKUP}/config/${SERVICE_NAME}" "${SERVICE_FILE}"
    fi
    if [[ -f "${SELECTED_BACKUP}/config/opnserver-authd.py" ]]; then
        install -d -o root -g root -m 0755 "/usr/local/libexec"
        install -o root -g root -m 0750 "${SELECTED_BACKUP}/config/opnserver-authd.py" "/usr/local/libexec/opnserver-authd.py"
    fi
    if [[ -d "${SELECTED_BACKUP}/config/opnserver-authd-lib" ]]; then
        rm -rf "/usr/local/lib/opnserver-authd"
        cp -a "${SELECTED_BACKUP}/config/opnserver-authd-lib" "/usr/local/lib/opnserver-authd"
        chown -R root:root "/usr/local/lib/opnserver-authd"
        find "/usr/local/lib/opnserver-authd" -type d -exec chmod 0750 {} +
        find "/usr/local/lib/opnserver-authd" -type f -exec chmod 0640 {} +
    else
        rm -rf "/usr/local/lib/opnserver-authd"
    fi
    if [[ -f "${SELECTED_BACKUP}/config/opnserver-authd.service" ]]; then
        install -o root -g root -m 0644 "${SELECTED_BACKUP}/config/opnserver-authd.service" "/etc/systemd/system/opnserver-authd.service"
    fi
    if [[ -f "${SELECTED_BACKUP}/config/pam-opnserver" ]]; then
        install -o root -g root -m 0644 "${SELECTED_BACKUP}/config/pam-opnserver" "/etc/pam.d/opnserver"
    fi
    log "Configurações (backend.env / Nginx / systemd / authd / PAM) restauradas."
fi

# ---------------------------------------------------------------------------
# 5. Reiniciar serviços e validar saúde
# ---------------------------------------------------------------------------
log "Reiniciando opnserver-authd, ${SERVICE_NAME} e Nginx..."
systemctl daemon-reload
if systemctl list-unit-files opnserver-authd.service >/dev/null 2>&1; then
    systemctl restart opnserver-authd.service 2>&1 | tee -a "${DETAIL_LOG}" || true
fi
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
if [[ "${PROBE_HOST}" == "0.0.0.0" ]]; then
    PROBE_HOST="127.0.0.1"
fi

log "Aguardando backend e proxy HTTPS responderem em /api/health (até 15s)..."
HEALTH_LOCAL_OK=0
HEALTH_HTTPS_OK=0
for _ in $(seq 1 15); do
    if [[ "${HEALTH_LOCAL_OK}" -eq 0 ]] && curl -fsS --max-time 3 "http://${PROBE_HOST}:${LISTEN_PORT}/api/health" >/dev/null 2>&1; then
        HEALTH_LOCAL_OK=1
    fi
    if [[ "${HEALTH_HTTPS_OK}" -eq 0 ]] && curl -kfsS --max-time 3 "https://127.0.0.1:${HTTPS_PORT}/api/health" >/dev/null 2>&1; then
        HEALTH_HTTPS_OK=1
    fi
    if [[ "${HEALTH_LOCAL_OK}" -eq 1 && "${HEALTH_HTTPS_OK}" -eq 1 ]]; then
        break
    fi
    sleep 1
done

if [[ "${HEALTH_LOCAL_OK}" -eq 1 ]]; then
    log "Healthcheck Local (:${LISTEN_PORT}/api/health): OK"
else
    log "[ERRO] Backend não respondeu em http://${PROBE_HOST}:${LISTEN_PORT}/api/health"
    HAS_ERROR=1
fi

if [[ "${HEALTH_HTTPS_OK}" -eq 1 ]]; then
    log "Healthcheck HTTPS (:${HTTPS_PORT}/api/health): OK"
else
    log "[ERRO] Proxy HTTPS não respondeu em https://127.0.0.1:${HTTPS_PORT}/api/health"
    HAS_ERROR=1
fi

# ---------------------------------------------------------------------------
# 6. Gravar log de rollback em /var/log/
# ---------------------------------------------------------------------------
FINAL_STATUS="SUCESSO"
if [[ "${HAS_ERROR}" -ne 0 ]]; then
    FINAL_STATUS="ERRO"
elif [[ "${HAS_WARNING}" -ne 0 ]]; then
    FINAL_STATUS="ATENCAO"
fi

{
    echo "=========================================================================="
    echo " OPNServer - Relatório de Rollback"
    echo "=========================================================================="
    echo "Data/Hora          : $(date '+%Y-%m-%d %H:%M:%S %Z')"
    echo "Backup Restaurado  : ${SELECTED_BACKUP}"
    echo "Status             : ${FINAL_STATUS}"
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
if [[ "${HAS_ERROR}" -ne 0 ]]; then
    echo " STATUS FINAL : ERRO"
    echo "--------------------------------------------------------------------------"
    echo " Ocorreram falhas durante o rollback de ${SELECTED_NAME}."
    echo " Consulte o log completo em: ${LOG_FILE}"
    echo "=========================================================================="
    exit 1
elif [[ "${HAS_WARNING}" -ne 0 ]]; then
    echo " STATUS FINAL : ATENCAO (revise o log para verificar os avisos)"
    echo "--------------------------------------------------------------------------"
    echo " Rollback concluído com avisos para: ${SELECTED_NAME}"
    echo " Acesso HTTPS : https://${FINAL_IP}:${HTTPS_PORT}"
    echo " Log completo : ${LOG_FILE}"
    echo "=========================================================================="
    exit 0
else
    echo " STATUS FINAL : SUCESSO"
    echo "--------------------------------------------------------------------------"
    echo " Rollback concluído para: ${SELECTED_NAME}"
    echo " Acesso HTTPS : https://${FINAL_IP}:${HTTPS_PORT}"
    echo " Log completo : ${LOG_FILE}"
    echo "=========================================================================="
    exit 0
fi
