#!/usr/bin/env bash
#
# OPNServer - Script de Atualização em Produção (Ubuntu Server 26.04)
#
# Atualiza de forma segura uma instalação existente do OPNServer:
#   STEP 1: Atualiza o repositório /opt/opnserver-latest/ via Git
#   STEP 2: Realiza backup do Frontend, Backend e Banco SQLite (online backup)
#   STEP 3: Atualiza o Frontend (/app -> /var/www/html/) e recarrega o Nginx
#   STEP 4: Aplica migrações SQLite pendentes (database/migrations/*.sql)
#   STEP 5: Atualiza o Backend FastAPI, dependências Python e reinicia systemd
#   STEP 6: Verifica saúde dos serviços, banco e endpoints (/api/health)
#   STEP 7: Gera /opt/opnserver-latest/update-log.txt
#   STEP 8: Exibe resultado final no terminal (SUCESSO / ATENCAO / ERRO)
#
set -uo pipefail

export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:${PATH:-}"
export DEBIAN_FRONTEND=noninteractive

# ---------------------------------------------------------------------------
# Constantes
# ---------------------------------------------------------------------------
REPO_URL="https://github.com/andrelinooficial/opnserver-latest.git"
REPO_DIR="/opt/opnserver-latest"
LOG_FILE="${REPO_DIR}/update-log.txt"

WEB_ROOT="/var/www/html"
BACKUP_ROOT="/var/www/backups"

DB_DIR="/var/lib/opnserver"
DB_FILE="${DB_DIR}/opnserver.db"
DB_GROUP="dbopnserver"
DB_USER="dbopnserver"
API_USER="apiopnserver"

APP_DIR="/opt/opnserver/backend"
ENV_FILE="/etc/opnserver/backend.env"
SERVICE_NAME="opnserver-backend.service"

HTTPS_PORT="8001"
TIMESTAMP="$(date '+%Y-%m-%d_%H-%M-%S')"
REPO_COMMIT="desconhecido"

declare -A STEP_STATUS
declare -A STEP_NAME
declare -A STEP_NOTES
VERIFY_REPORT=""
HAS_ERROR=0
HAS_WARNING=0

DETAIL_LOG="/tmp/opnserver-update-${TIMESTAMP}.log"
: > "${DETAIL_LOG}"

log() {
    local msg="[OPNServer Update] $*"
    printf '%s\n' "${msg}"
    printf '%s\n' "${msg}" >> "${DETAIL_LOG}"
}

warn() {
    local msg="[ATENCAO] $*"
    printf '%s\n' "${msg}" >&2
    printf '%s\n' "${msg}" >> "${DETAIL_LOG}"
    HAS_WARNING=1
}

run_step() {
    local step_num="$1"
    local step_title="$2"
    local step_fn="$3"

    STEP_NAME["${step_num}"]="${step_title}"
    echo ""
    log "=========================================================="
    log "STEP ${step_num}: ${step_title}"
    log "=========================================================="

    local step_tmp="/tmp/opnserver-update-step-${step_num}-${TIMESTAMP}.log"
    if ( set -Eeuo pipefail; "${step_fn}" ) > >(tee -a "${DETAIL_LOG}" "${step_tmp}") 2>&1; then
        if grep -q '^\[ATENCAO\]' "${step_tmp}" 2>/dev/null; then
            STEP_STATUS["${step_num}"]="ATENCAO"
            STEP_NOTES["${step_num}"]="Concluído com avisos."
        else
            STEP_STATUS["${step_num}"]="OK"
            STEP_NOTES["${step_num}"]="Concluído com sucesso."
        fi
    else
        STEP_STATUS["${step_num}"]="ERRO"
        STEP_NOTES["${step_num}"]="REVISE STEP ${step_num}"
        HAS_ERROR=1
        log "[ERRO] Falha no STEP ${step_num} (${step_title}). REVISE STEP ${step_num}."
    fi
    rm -f "${step_tmp}"
}

# ---------------------------------------------------------------------------
# Pré-validação
# ---------------------------------------------------------------------------
if [[ "${EUID}" -ne 0 ]]; then
    printf '[ERRO] Execute este script como root (ex.: sudo bash update.sh).\n' >&2
    exit 1
fi

# ===========================================================================
# STEP 1: Atualizar repositório oficial em /opt/opnserver-latest/
# ===========================================================================
step_1_update_repo() {
    command -v git >/dev/null 2>&1 || { echo "Git não encontrado. Execute install.sh primeiro."; return 1; }

    if [[ -d "${REPO_DIR}/.git" ]]; then
        log "Atualizando repositório em ${REPO_DIR}..."
        git -C "${REPO_DIR}" fetch --depth 1 origin main
        git -C "${REPO_DIR}" reset --hard origin/main
    else
        log "Repositório Git não encontrado em ${REPO_DIR}. Clonando novamente..."
        mkdir -p "${BACKUP_ROOT}"
        if [[ -d "${REPO_DIR}" ]]; then
            mv "${REPO_DIR}" "${BACKUP_ROOT}/repo-update-bkp-${TIMESTAMP}"
        fi
        git clone --depth 1 "${REPO_URL}" "${REPO_DIR}"
    fi

    [[ -f "${REPO_DIR}/app/index.html" ]] || { echo "Frontend build ausente em ${REPO_DIR}/app/."; return 1; }
    [[ -d "${REPO_DIR}/backend" ]] || { echo "Diretório backend ausente em ${REPO_DIR}/backend."; return 1; }

    REPO_COMMIT="$(git -C "${REPO_DIR}" log -1 --oneline 2>/dev/null || echo 'desconhecido')"
    log "Repositório atualizado para commit: ${REPO_COMMIT}"
}

# ===========================================================================
# STEP 2: Backup de segurança (Frontend, SQLite e Backend)
# ===========================================================================
step_2_backup() {
    local bkp_base="${BACKUP_ROOT}/update-${TIMESTAMP}"
    mkdir -p "${bkp_base}/html" "${bkp_base}/db" "${bkp_base}/backend"

    if [[ -d "${WEB_ROOT}" ]] && [[ -n "$(find "${WEB_ROOT}" -mindepth 1 -maxdepth 1 -print -quit 2>/dev/null)" ]]; then
        log "Fazendo backup do Frontend (${WEB_ROOT})..."
        cp -a "${WEB_ROOT}/." "${bkp_base}/html/"
    fi

    if [[ -f "${DB_FILE}" ]]; then
        log "Fazendo backup online do SQLite (${DB_FILE})..."
        sqlite3 "${DB_FILE}" ".backup '${bkp_base}/db/opnserver.db'"
    else
        warn "Banco SQLite não encontrado em ${DB_FILE} para backup."
    fi

    if [[ -d "${APP_DIR}/app" ]]; then
        log "Fazendo backup do código do Backend (${APP_DIR}/app)..."
        cp -a "${APP_DIR}/app" "${bkp_base}/backend/"
        [[ -f "${APP_DIR}/requirements.txt" ]] && cp -a "${APP_DIR}/requirements.txt" "${bkp_base}/backend/"
    fi

    log "Backups salvos em ${bkp_base}"
}

# ===========================================================================
# STEP 3: Atualizar Frontend (/app -> /var/www/html/) e recarregar Nginx
# ===========================================================================
step_3_update_frontend() {
    command -v nginx >/dev/null 2>&1 || { echo "Nginx não instalado. Execute install.sh primeiro."; return 1; }

    local app_src="${REPO_DIR}/app"
    [[ -f "${app_src}/index.html" ]] || { echo "Build do frontend não encontrado em ${app_src}."; return 1; }

    log "Limpando arquivos antigos de ${WEB_ROOT} e publicando nova versão..."
    mkdir -p "${WEB_ROOT}"
    find "${WEB_ROOT}" -mindepth 1 -maxdepth 1 -exec rm -rf -- {} +
    cp -a "${app_src}/." "${WEB_ROOT}/"

    if getent group www-data >/dev/null 2>&1; then
        chown -R root:www-data "${WEB_ROOT}"
    else
        chown -R root:root "${WEB_ROOT}"
    fi
    find "${WEB_ROOT}" -type d -exec chmod 755 {} +
    find "${WEB_ROOT}" -type f -exec chmod 644 {} +

    log "Validando e recarregando Nginx..."
    nginx -t
    if systemctl is-active --quiet nginx; then
        systemctl reload nginx
    else
        systemctl restart nginx
    fi
    systemctl is-active --quiet nginx || { echo "Nginx não está ativo após atualização."; return 1; }
    log "Frontend atualizado com sucesso."
}

# ===========================================================================
# STEP 4: Aplicar migrações pendentes no Banco SQLite
# ===========================================================================
step_4_update_sqlite() {
    command -v sqlite3 >/dev/null 2>&1 || { echo "sqlite3 não instalado. Execute install.sh primeiro."; return 1; }

    if [[ ! -f "${DB_FILE}" ]]; then
        log "Banco ${DB_FILE} não encontrado; inicializando diretório..."
        install -d -o "${DB_USER}" -g "${DB_GROUP}" -m 0770 "${DB_DIR}"
    fi

    local migrations_dir="${REPO_DIR}/database/migrations"
    [[ -d "${migrations_dir}" ]] || { echo "Diretório de migrações não encontrado: ${migrations_dir}"; return 1; }

    local applied_count=0
    local skipped_count=0

    local has_migrations_table
    has_migrations_table="$(sqlite3 "${DB_FILE}" "SELECT count(*) FROM sqlite_master WHERE type='table' AND name='schema_migrations';" 2>/dev/null || echo 0)"

    for mig_file in $(find "${migrations_dir}" -maxdepth 1 -type f -name '*.sql' | sort); do
        local mig_name
        mig_name="$(basename "${mig_file}" .sql)"

        local already_applied="0"
        if [[ "${has_migrations_table}" == "1" ]]; then
            already_applied="$(sqlite3 "${DB_FILE}" "SELECT count(*) FROM schema_migrations WHERE version='${mig_name}';" 2>/dev/null || echo 0)"
        fi

        if [[ "${already_applied}" == "0" ]]; then
            log "Aplicando migração pendente: ${mig_name}..."
            sqlite3 "${DB_FILE}" < "${mig_file}"
            sqlite3 "${DB_FILE}" "INSERT OR IGNORE INTO schema_migrations (version) VALUES ('${mig_name}');"
            has_migrations_table="1"
            applied_count=$((applied_count + 1))
        else
            log "Migração já aplicada (ignorada): ${mig_name}"
            skipped_count=$((skipped_count + 1))
        fi
    done

    sqlite3 "${DB_FILE}" "PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;" >/dev/null
    chown "${DB_USER}:${DB_GROUP}" "${DB_DIR}"/opnserver.db*
    chmod 0660 "${DB_DIR}"/opnserver.db*

    log "SQLite atualizado (${applied_count} aplicada(s), ${skipped_count} já existente(s))."
}

# ===========================================================================
# STEP 5: Atualizar Backend FastAPI, dependências Python e reiniciar serviço
# ===========================================================================
step_5_update_backend() {
    local src_backend="${REPO_DIR}/backend"
    [[ -d "${src_backend}/app" ]] || { echo "Código do backend não encontrado em ${src_backend}/app."; return 1; }
    [[ -f "${src_backend}/requirements.txt" ]] || { echo "requirements.txt não encontrado em ${src_backend}."; return 1; }

    install -d -o root -g "${DB_GROUP}" -m 0755 "${APP_DIR}"

    log "Atualizando código do backend em ${APP_DIR} (preservando .venv)..."
    rm -rf "${APP_DIR}/app"
    cp -a "${src_backend}/app" "${APP_DIR}/app"
    cp -a "${src_backend}/requirements.txt" "${APP_DIR}/requirements.txt"

    if [[ ! -x "${APP_DIR}/.venv/bin/pip" ]]; then
        log "Virtualenv não encontrado; criando em ${APP_DIR}/.venv..."
        python3 -m venv "${APP_DIR}/.venv"
    fi

    log "Atualizando dependências Python em ${APP_DIR}/.venv..."
    "${APP_DIR}/.venv/bin/pip" install --upgrade pip --quiet
    "${APP_DIR}/.venv/bin/pip" install --no-cache-dir -r "${APP_DIR}/requirements.txt" --quiet

    chown -R root:"${DB_GROUP}" "${APP_DIR}"
    chmod -R o-rwx "${APP_DIR}"

    # Preserva backend.env existente; cria padrão de produção apenas se ausente
    if [[ ! -f "${ENV_FILE}" ]]; then
        warn "Arquivo ${ENV_FILE} não encontrado; criando configuração padrão de produção."
        install -d -o root -g "${DB_GROUP}" -m 0750 "/etc/opnserver"
        cat > "${ENV_FILE}" <<EOF
OPNSERVER_DB_PATH=${DB_FILE}
OPNSERVER_HOST=127.0.0.1
OPNSERVER_PORT=8000
EOF
        chown root:"${DB_GROUP}" "${ENV_FILE}"
        chmod 0640 "${ENV_FILE}"
    fi

    log "Reiniciando serviço ${SERVICE_NAME}..."
    systemctl daemon-reload
    systemctl restart "${SERVICE_NAME}"

    sleep 2
    if ! systemctl is-active --quiet "${SERVICE_NAME}"; then
        journalctl -u "${SERVICE_NAME}" -n 30 --no-pager >&2 || true
        return 1
    fi
    log "Serviço ${SERVICE_NAME} reiniciado com sucesso."
}

# ===========================================================================
# STEP 6: Verificar integridade pós-atualização
# ===========================================================================
check_item() {
    local label="$1"
    local status="$2"
    local detail="$3"
    VERIFY_REPORT+="$(printf '  [%-7s] %-38s %s\n' "${status}" "${label}" "${detail}")"$'\n'
}

step_6_verify_update() {
    VERIFY_REPORT=""

    local listen_host="127.0.0.1"
    local listen_port="8000"
    if [[ -f "${ENV_FILE}" ]]; then
        listen_host="$(grep '^OPNSERVER_HOST=' "${ENV_FILE}" | cut -d= -f2- | tr -d '[:space:]' || echo '127.0.0.1')"
        listen_port="$(grep '^OPNSERVER_PORT=' "${ENV_FILE}" | cut -d= -f2- | tr -d '[:space:]' || echo '8000')"
    fi
    local probe_host="${listen_host}"
    [[ "${probe_host}" == "0.0.0.0" ]] && probe_host="127.0.0.1"

    if systemctl is-active --quiet nginx; then
        check_item "Nginx" "OK" "$(nginx -v 2>&1)"
    else
        check_item "Nginx" "ERRO" "Serviço inativo"
    fi

    if [[ -f "${WEB_ROOT}/index.html" ]]; then
        check_item "Frontend (/var/www/html/index.html)" "OK" "Publicado"
    else
        check_item "Frontend (/var/www/html/index.html)" "ERRO" "Ausente"
    fi

    if [[ -f "${DB_FILE}" ]]; then
        local tables_cnt
        tables_cnt="$(sqlite3 "${DB_FILE}" "SELECT count(*) FROM sqlite_master WHERE type='table';" 2>/dev/null || echo 0)"
        check_item "SQLite (${DB_FILE})" "OK" "${tables_cnt} tabelas"
    else
        check_item "SQLite (${DB_FILE})" "ERRO" "Banco ausente"
    fi

    if systemctl is-active --quiet "${SERVICE_NAME}"; then
        check_item "Backend (${SERVICE_NAME})" "OK" "Escutando em ${listen_host}:${listen_port}"
    else
        check_item "Backend (${SERVICE_NAME})" "ERRO" "Serviço inativo"
    fi

    if curl -fsS "http://${probe_host}:${listen_port}/api/health" >/dev/null 2>&1; then
        check_item "Healthcheck Local (:${listen_port})" "OK" "Respondendo"
    else
        check_item "Healthcheck Local (:${listen_port})" "ERRO" "Sem resposta"
    fi

    if curl -kfsS "https://127.0.0.1:${HTTPS_PORT}/api/health" >/dev/null 2>&1; then
        check_item "Healthcheck HTTPS (:${HTTPS_PORT})" "OK" "Respondendo via Nginx"
    else
        check_item "Healthcheck HTTPS (:${HTTPS_PORT})" "ERRO" "Sem resposta via Nginx"
    fi

    printf '%s' "${VERIFY_REPORT}"
}

# ===========================================================================
# STEP 7: Gerar /opt/opnserver-latest/update-log.txt
# ===========================================================================
step_7_generate_log() {
    mkdir -p "${REPO_DIR}"
    local server_ip
    server_ip="$(hostname -I 2>/dev/null | awk '{print $1}')"
    [[ -n "${server_ip}" ]] || server_ip="127.0.0.1"

    {
        echo "=========================================================================="
        echo " OPNServer - Relatório de Atualização"
        echo "=========================================================================="
        echo "Data/Hora      : $(date '+%Y-%m-%d %H:%M:%S %Z')"
        echo "Hostname       : $(hostname 2>/dev/null || echo 'desconhecido')"
        echo "IP do Servidor : ${server_ip}"
        echo "Commit Atual   : ${REPO_COMMIT}"
        echo ""
        echo "--------------------------------------------------------------------------"
        echo " 1. STATUS DOS STEPs EXECUTADOS"
        echo "--------------------------------------------------------------------------"
        for s in 1 2 3 4 5 6; do
            local st="${STEP_STATUS[${s}]:-NAO EXECUTADO}"
            local nm="${STEP_NAME[${s}]:-Desconhecido}"
            local nt="${STEP_NOTES[${s}]:-}"
            printf 'STEP %d [%-7s] - %s' "${s}" "${st}" "${nm}"
            if [[ "${st}" == "ERRO" ]]; then
                printf ' --> REVISE STEP %d' "${s}"
            elif [[ -n "${nt}" ]]; then
                printf ' (%s)' "${nt}"
            fi
            printf '\n'
        done
        echo ""
        echo "--------------------------------------------------------------------------"
        echo " 2. VERIFICAÇÃO PÓS-ATUALIZAÇÃO (STEP 6)"
        echo "--------------------------------------------------------------------------"
        printf '%s' "${VERIFY_REPORT}"
        echo ""
        echo "--------------------------------------------------------------------------"
        echo " 3. PACOTES PYTHON ATUAIS (.venv)"
        echo "--------------------------------------------------------------------------"
        if [[ -x "${APP_DIR}/.venv/bin/pip" ]]; then
            "${APP_DIR}/.venv/bin/pip" list 2>/dev/null || echo "Falha ao listar pacotes pip"
        else
            echo "Virtualenv não encontrado."
        fi
        echo ""
        echo "--------------------------------------------------------------------------"
        echo " 4. LOG DETALHADO DA ATUALIZAÇÃO"
        echo "--------------------------------------------------------------------------"
        cat "${DETAIL_LOG}"
    } > "${LOG_FILE}"

    chmod 0644 "${LOG_FILE}"
    rm -f "${DETAIL_LOG}"
    log "Log de atualização salvo em ${LOG_FILE}."
}

# ---------------------------------------------------------------------------
# Execução sequencial
# ---------------------------------------------------------------------------
run_step 1 "Atualizar repositório em /opt/opnserver-latest/" step_1_update_repo
run_step 2 "Backup de segurança (Frontend, SQLite e Backend)" step_2_backup
run_step 3 "Atualizar Frontend (/app -> /var/www/html/) e Nginx" step_3_update_frontend
run_step 4 "Aplicar migrações pendentes no SQLite" step_4_update_sqlite
run_step 5 "Atualizar Backend FastAPI e reiniciar serviço" step_5_update_backend
run_step 6 "Verificar integridade pós-atualização" step_6_verify_update

STEP_NAME[7]="Gerar log de atualização em /opt/opnserver-latest/update-log.txt"
if step_7_generate_log; then
    STEP_STATUS[7]="OK"
else
    STEP_STATUS[7]="ERRO"
    HAS_ERROR=1
    printf '[ERRO] Falha ao gerar %s. REVISE STEP 7.\n' "${LOG_FILE}" >&2
fi

# ===========================================================================
# STEP 8: Resultado final no terminal
# ===========================================================================
FINAL_IP="$(hostname -I 2>/dev/null | awk '{print $1}')"
[[ -n "${FINAL_IP}" ]] || FINAL_IP="127.0.0.1"

echo ""
echo "=========================================================================="
if [[ "${HAS_ERROR}" -ne 0 ]]; then
    echo " STATUS FINAL: ERRO"
    echo "--------------------------------------------------------------------------"
    echo " Ocorreram falhas durante a atualização do OPNServer."
    for s in 1 2 3 4 5 6 7; do
        if [[ "${STEP_STATUS[${s}]:-}" == "ERRO" ]]; then
            echo "   -> REVISE STEP ${s}: ${STEP_NAME[${s}]:-}"
        fi
    done
    echo ""
    echo " Consulte o log completo em: ${LOG_FILE}"
    echo "=========================================================================="
    exit 1
elif [[ "${HAS_WARNING}" -ne 0 ]]; then
    echo " STATUS FINAL: ATENCAO"
    echo "--------------------------------------------------------------------------"
    echo " Atualização concluída com avisos."
    echo " Acesso HTTPS : https://${FINAL_IP}:${HTTPS_PORT}"
    echo " Log completo : ${LOG_FILE}"
    echo "=========================================================================="
    exit 0
else
    echo " STATUS FINAL: SUCESSO"
    echo "--------------------------------------------------------------------------"
    echo " OPNServer atualizado com sucesso!"
    echo " Commit       : ${REPO_COMMIT}"
    echo " Acesso HTTPS : https://${FINAL_IP}:${HTTPS_PORT}"
    echo " Log completo : ${LOG_FILE}"
    echo "=========================================================================="
    exit 0
fi
