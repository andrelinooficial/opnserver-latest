#!/usr/bin/env bash
#
# OPNServer - Script de Atualização em Produção (Ubuntu Server 26.04)
#
# Atualiza de forma segura uma instalação existente do OPNServer:
#   STEP 1: Backup completo de segurança (Frontend, SQLite com integrity_check, Backend e Configs)
#   STEP 2: Sincronização do repositório oficial em /opt/opnserver-latest/
#   STEP 3: Atualização do Frontend (/app -> /var/www/html/) e recarga do Nginx
#   STEP 4: Aplicação de migrações pendentes no Banco SQLite
#   STEP 5: Atualização do Backend FastAPI, dependências Python e reinício systemd
#   STEP 6: Verificação de saúde pós-atualização (serviços, SQLite e /api/health)
#   STEP 7: Registro completo em /var/log/update_opnserver_<data_hora>.log
#   STEP 8: Resumo na tela e status final (SUCESSO / ATENCAO / ERRO)
#
set -uo pipefail

export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:${PATH:-}"
export DEBIAN_FRONTEND=noninteractive

# ---------------------------------------------------------------------------
# Constantes de Produção (alinhadas ao install.sh e rollback.sh)
# ---------------------------------------------------------------------------
WRAPPER_URL="https://opnserver.com.br/install.sh"
REPO_URL="${OPNSERVER_REPO_URL:-}"
REPO_DIR="/opt/opnserver-latest"

TIMESTAMP="$(date '+%Y-%m-%d_%H-%M-%S')"
LOG_FILE="/var/log/update_opnserver_${TIMESTAMP}.log"
DETAIL_LOG="/tmp/opnserver-update-detail-${TIMESTAMP}.log"

WEB_ROOT="/var/www/html"
BACKUP_ROOT="/var/www/backups"
BACKUP_DIR="${BACKUP_ROOT}/update-${TIMESTAMP}"

DB_DIR="/var/lib/opnserver"
DB_FILE="${DB_DIR}/opnserver.db"
DB_GROUP="dbopnserver"
DB_USER="dbopnserver"
API_USER="apiopnserver"

APP_DIR="/opt/opnserver/backend"
ENV_FILE="/etc/opnserver/backend.env"
NGINX_SITE="/etc/nginx/sites-available/opnserver"
SERVICE_NAME="opnserver-backend.service"
SERVICE_FILE="/etc/systemd/system/${SERVICE_NAME}"
LOCAL_ADMIN_USER="opnserver"

HTTPS_PORT="8001"
PREV_COMMIT="desconhecido"
REPO_COMMIT="desconhecido"

declare -A STEP_STATUS
declare -A STEP_NAME
declare -A STEP_NOTES
VERIFY_REPORT=""
HAS_ERROR=0
HAS_WARNING=0

mkdir -p /var/log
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
            STEP_NOTES["${step_num}"]="Concluído com avisos — revise o log."
        else
            STEP_STATUS["${step_num}"]="OK"
            STEP_NOTES["${step_num}"]="Concluído com sucesso."
        fi
    else
        STEP_STATUS["${step_num}"]="ERRO"
        STEP_NOTES["${step_num}"]="FALHA NO STEP ${step_num}"
        HAS_ERROR=1
        log "[ERRO] Falha no STEP ${step_num} (${step_title})."
    fi
    rm -f "${step_tmp}"
}

# ---------------------------------------------------------------------------
# Pré-validação de privilégios
# ---------------------------------------------------------------------------
if [[ "${EUID}" -ne 0 ]]; then
    printf '[ERRO] Execute este script como root (ex.: sudo bash update.sh).\n' >&2
    exit 1
fi

# ===========================================================================
# STEP 1: Backup completo de segurança antes de alterar qualquer arquivo
# ===========================================================================
step_1_backup() {
    mkdir -p "${BACKUP_DIR}/html" "${BACKUP_DIR}/db" "${BACKUP_DIR}/backend" "${BACKUP_DIR}/config"
    chmod 700 "${BACKUP_DIR}"

    if [[ -d "${REPO_DIR}/.git" ]]; then
        PREV_COMMIT="$(git -C "${REPO_DIR}" log -1 --oneline 2>/dev/null || echo 'desconhecido')"
    fi

    if [[ -d "${WEB_ROOT}" ]] && [[ -n "$(find "${WEB_ROOT}" -mindepth 1 -maxdepth 1 -print -quit 2>/dev/null)" ]]; then
        log "Fazendo backup do Frontend (${WEB_ROOT})..."
        cp -a "${WEB_ROOT}/." "${BACKUP_DIR}/html/"
    else
        warn "Frontend atual não encontrado em ${WEB_ROOT} para backup."
    fi

    if [[ -f "${DB_FILE}" ]]; then
        command -v sqlite3 >/dev/null 2>&1 || { echo "sqlite3 não encontrado para backup seguro do banco."; return 1; }
        log "Fazendo backup online consistente do SQLite (${DB_FILE})..."
        sqlite3 "${DB_FILE}" ".backup '${BACKUP_DIR}/db/opnserver.db'"
        local integrity
        integrity="$(sqlite3 "${BACKUP_DIR}/db/opnserver.db" "PRAGMA integrity_check;" 2>/dev/null || echo 'failed')"
        [[ "${integrity}" == "ok" ]] || { echo "Falha na verificação de integridade do backup SQLite: ${integrity}"; return 1; }
        log "Integridade do backup SQLite confirmada (PRAGMA integrity_check = ok)."
    else
        warn "Banco SQLite não encontrado em ${DB_FILE} para backup."
    fi

    if [[ -d "${APP_DIR}/app" ]]; then
        log "Fazendo backup do código do Backend (${APP_DIR}/app)..."
        cp -a "${APP_DIR}/app" "${BACKUP_DIR}/backend/"
        if [[ -f "${APP_DIR}/requirements.txt" ]]; then
            cp -a "${APP_DIR}/requirements.txt" "${BACKUP_DIR}/backend/"
        fi
        if [[ -x "${APP_DIR}/.venv/bin/pip" ]]; then
            "${APP_DIR}/.venv/bin/pip" freeze > "${BACKUP_DIR}/backend/requirements.freeze.txt" 2>/dev/null || true
        fi
    else
        warn "Backend atual não encontrado em ${APP_DIR}/app para backup."
    fi

    log "Fazendo backup dos arquivos de configuração (Nginx, env, systemd, authd, PAM)..."
    if [[ -f "${ENV_FILE}" ]]; then cp -a "${ENV_FILE}" "${BACKUP_DIR}/config/"; fi
    if [[ -f "${NGINX_SITE}" ]]; then cp -a "${NGINX_SITE}" "${BACKUP_DIR}/config/"; fi
    if [[ -f "${SERVICE_FILE}" ]]; then cp -a "${SERVICE_FILE}" "${BACKUP_DIR}/config/"; fi
    if [[ -f "/usr/local/libexec/opnserver-authd.py" ]]; then cp -a "/usr/local/libexec/opnserver-authd.py" "${BACKUP_DIR}/config/"; fi
    if [[ -d "/usr/local/lib/opnserver-authd" ]]; then cp -a "/usr/local/lib/opnserver-authd" "${BACKUP_DIR}/config/opnserver-authd-lib"; fi
    if [[ -f "/etc/systemd/system/opnserver-authd.service" ]]; then cp -a "/etc/systemd/system/opnserver-authd.service" "${BACKUP_DIR}/config/"; fi
    if [[ -f "/etc/pam.d/opnserver" ]]; then cp -a "/etc/pam.d/opnserver" "${BACKUP_DIR}/config/pam-opnserver"; fi

    cat > "${BACKUP_DIR}/manifest.txt" <<EOF
timestamp=${TIMESTAMP}
prev_commit=${PREV_COMMIT}
web_root=${WEB_ROOT}
db_file=${DB_FILE}
app_dir=${APP_DIR}
EOF

    log "Backup completo salvo em ${BACKUP_DIR}"
}

# ===========================================================================
# STEP 2: Sincronizar repositório oficial em /opt/opnserver-latest/
# ===========================================================================
resolve_repo_url() {
    if [[ -n "${REPO_URL}" ]]; then
        printf '%s\n' "${REPO_URL}"
        return 0
    fi

    local wrapper_body=""
    if command -v curl >/dev/null 2>&1; then
        wrapper_body="$(curl -fsSL "${WRAPPER_URL}" 2>/dev/null || true)"
    fi

    local detected=""
    if [[ -n "${wrapper_body}" ]]; then
        detected="$(printf '%s\n' "${wrapper_body}" | sed -nE 's|.*(https://github\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+)(\.git)?.*|\1.git|p' | head -n1 || true)"

        if [[ -z "${detected}" ]]; then
            detected="$(printf '%s\n' "${wrapper_body}" | sed -nE 's|.*https://raw\.githubusercontent\.com/([A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+)/.*|https://github.com/\1.git|p' | head -n1 || true)"
        fi
    fi

    if [[ "${detected}" =~ ^https://github\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+\.git$ ]]; then
        printf '%s\n' "${detected}"
        return 0
    fi

    if [[ -d "${REPO_DIR}/.git" ]]; then
        detected="$(git -C "${REPO_DIR}" remote get-url origin 2>/dev/null || true)"
        if [[ -n "${detected}" ]]; then
            printf '%s\n' "${detected}"
            return 0
        fi
    fi

    return 1
}

step_2_sync_repo() {
    command -v git >/dev/null 2>&1 || { echo "Git não encontrado. Execute install.sh primeiro."; return 1; }

    REPO_URL="$(resolve_repo_url || true)"
    [[ -n "${REPO_URL}" ]] || {
        echo "Não foi possível resolver a URL do repositório via ${WRAPPER_URL} nem pelo origin local."
        return 1
    }

    if [[ -d "${REPO_DIR}/.git" ]]; then
        local current_origin
        current_origin="$(git -C "${REPO_DIR}" remote get-url origin 2>/dev/null || true)"
        if [[ "${current_origin}" != "${REPO_URL}" ]]; then
            log "Atualizando remote origin para ${REPO_URL}..."
            git -C "${REPO_DIR}" remote set-url origin "${REPO_URL}"
        fi
        log "Sincronizando repositório oficial (${REPO_URL}) em ${REPO_DIR}..."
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

    [[ -f "${REPO_DIR}/app/index.html" ]] || { echo "Frontend build ausente em ${REPO_DIR}/app/index.html."; return 1; }
    [[ -d "${REPO_DIR}/backend/app" ]] || { echo "Código do backend ausente em ${REPO_DIR}/backend/app."; return 1; }
    [[ -d "${REPO_DIR}/database/migrations" ]] || { echo "Diretório de migrações ausente em ${REPO_DIR}/database/migrations."; return 1; }

    REPO_COMMIT="$(git -C "${REPO_DIR}" log -1 --oneline 2>/dev/null || echo 'desconhecido')"
    log "Commit anterior : ${PREV_COMMIT}"
    log "Commit atual    : ${REPO_COMMIT}"
}

# ===========================================================================
# STEP 3: Atualizar Frontend (/app -> /var/www/html/) e recarregar Nginx
# ===========================================================================
step_3_update_frontend() {
    command -v nginx >/dev/null 2>&1 || { echo "Nginx não instalado. Execute install.sh primeiro."; return 1; }

    local app_src="${REPO_DIR}/app"
    [[ -f "${app_src}/index.html" ]] || { echo "Build do frontend não encontrado em ${app_src}."; return 1; }

    log "Publicando nova versão do painel web em ${WEB_ROOT}..."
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

    log "Validando configuração e recarregando Nginx..."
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
        log "Banco ${DB_FILE} não encontrado; preparando diretório..."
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

    if [[ ! -f "${ENV_FILE}" ]]; then
        warn "Arquivo ${ENV_FILE} não encontrado; criando configuração padrão de produção."
        install -d -o root -g "${DB_GROUP}" -m 0750 "/etc/opnserver"
        local session_secret
        session_secret="$(openssl rand -hex 32)"
        cat > "${ENV_FILE}" <<EOF
OPNSERVER_DB_PATH=${DB_FILE}
OPNSERVER_HOST=127.0.0.1
OPNSERVER_PORT=8000
OPNSERVER_SESSION_SECRET=${session_secret}
EOF
        chown root:"${DB_GROUP}" "${ENV_FILE}"
        chmod 0640 "${ENV_FILE}"
    elif ! grep -q '^OPNSERVER_SESSION_SECRET=' "${ENV_FILE}"; then
        printf 'OPNSERVER_SESSION_SECRET=%s\n' "$(openssl rand -hex 32)" >> "${ENV_FILE}"
    fi

    if ! dpkg -s bash-completion >/dev/null 2>&1; then
        log "Instalando bash-completion para autocompletar no Terminal..."
        DEBIAN_FRONTEND=noninteractive apt-get -o DPkg::Lock::Timeout=120 install -y --no-install-recommends bash-completion >/dev/null 2>&1 || true
    fi

    if ! dpkg -s iputils-ping >/dev/null 2>&1; then
        log "Instalando iputils-ping para validação de conectividade de rede..."
        DEBIAN_FRONTEND=noninteractive apt-get -o DPkg::Lock::Timeout=120 install -y --no-install-recommends iputils-ping >/dev/null 2>&1 || true
    fi

    if [[ -f "${REPO_DIR}/system/authd/opnserver-authd.py" && -d "${REPO_DIR}/system/authd/opnauthd" && -f "${REPO_DIR}/system/systemd/opnserver-authd.service" ]]; then
        log "Atualizando daemon privilegiado modular (opnserver-authd)..."
        # Pré-validação antes de tocar no daemon em produção: se falhar, aborta sem derrubar o login
        if ! python3 -m compileall -q "${REPO_DIR}/system/authd/opnauthd" "${REPO_DIR}/system/authd/opnserver-authd.py"; then
            err "Falha de compilação no pacote opnauthd. Atualização abortada antes de reiniciar o daemon."
            return 1
        fi
        if ! PYTHONPATH="${REPO_DIR}/system/authd" python3 -c "from opnauthd.handlers import register_all_handlers; register_all_handlers()"; then
            err "Falha ao registrar handlers do opnauthd. Atualização abortada antes de reiniciar o daemon."
            return 1
        fi

        if [[ -f "${REPO_DIR}/system/pam/opnserver" ]]; then
            install -o root -g root -m 0644 "${REPO_DIR}/system/pam/opnserver" "/etc/pam.d/opnserver"
        fi
        install -d -o root -g root -m 0755 "/usr/local/libexec"
        install -d -o root -g root -m 0750 "/usr/local/lib/opnserver-authd"
        rm -rf "/usr/local/lib/opnserver-authd/opnauthd.new"
        cp -a "${REPO_DIR}/system/authd/opnauthd" "/usr/local/lib/opnserver-authd/opnauthd.new"
        chown -R root:root "/usr/local/lib/opnserver-authd/opnauthd.new"
        find "/usr/local/lib/opnserver-authd/opnauthd.new" -type d -exec chmod 0750 {} +
        find "/usr/local/lib/opnserver-authd/opnauthd.new" -type f -exec chmod 0640 {} +
        rm -rf "/usr/local/lib/opnserver-authd/opnauthd"
        mv "/usr/local/lib/opnserver-authd/opnauthd.new" "/usr/local/lib/opnserver-authd/opnauthd"

        install -o root -g root -m 0750 "${REPO_DIR}/system/authd/opnserver-authd.py" "/usr/local/libexec/opnserver-authd.py"
        install -o root -g root -m 0644 "${REPO_DIR}/system/systemd/opnserver-authd.service" "/etc/systemd/system/opnserver-authd.service"
        systemctl daemon-reload
        systemctl enable opnserver-authd.service
        systemctl restart opnserver-authd.service
        for _ in 1 2 3 4 5; do
            [[ -S "/run/opnserver-auth/auth.sock" ]] && break
            sleep 1
        done
        if ! systemctl is-active --quiet opnserver-authd.service; then
            journalctl -u opnserver-authd.service -n 20 --no-pager >&2 || true
            return 1
        fi
    fi

    if [[ -f "${SERVICE_FILE}" ]]; then
        sed -i 's/^ProtectHome=yes/ProtectHome=no/' "${SERVICE_FILE}"
        sed -i 's/^Restart=on-failure/Restart=always/' "${SERVICE_FILE}"
        if ! grep -q '^StartLimitIntervalSec=' "${SERVICE_FILE}"; then
            sed -i '/^\[Unit\]/a StartLimitIntervalSec=60\nStartLimitBurst=10' "${SERVICE_FILE}"
        fi
        if ! grep -q '^LimitNOFILE=' "${SERVICE_FILE}"; then
            sed -i '/^RestartSec=/a LimitNOFILE=65536\nMemoryHigh=384M\nMemoryMax=512M' "${SERVICE_FILE}"
        fi
        if grep -q '^ExecStart=.*uvicorn' "${SERVICE_FILE}" && ! grep -q -- '--workers' "${SERVICE_FILE}"; then
            sed -i 's|^ExecStart=\(.*uvicorn.*\)|ExecStart=\1 --workers 1|' "${SERVICE_FILE}"
        fi
        if grep -q '^ReadWritePaths=' "${SERVICE_FILE}" && ! grep -q "/var/lib/samba/sysvol" "${SERVICE_FILE}"; then
            sed -i "s|^ReadWritePaths=.*|ReadWritePaths=${DB_DIR} -/home/${LOCAL_ADMIN_USER} -/srv/shares -/var/lib/samba/sysvol|" "${SERVICE_FILE}"
        fi
    fi

    if getent group "opnadmin" >/dev/null 2>&1; then
        install -d -o root -g "opnadmin" -m 2770 "/srv/shares"
        if command -v setfacl >/dev/null 2>&1; then
            setfacl -m "g:opnadmin:rwx,d:g:opnadmin:rwx,u:${API_USER}:rwx,d:u:${API_USER}:rwx" "/srv/shares" || true
            if [[ -d "/var/lib/samba/sysvol" ]]; then
                setfacl -m "g:opnadmin:rx,u:${API_USER}:rx" "/var/lib/samba" || true
                setfacl -R -m "g:opnadmin:rwx,d:g:opnadmin:rwx,u:${API_USER}:rwx,d:u:${API_USER}:rwx" "/var/lib/samba/sysvol" || true
            fi
        fi
    fi

    if id -u "${LOCAL_ADMIN_USER}" >/dev/null 2>&1 && [[ -d "/home/${LOCAL_ADMIN_USER}" ]]; then
        chown "${LOCAL_ADMIN_USER}:${DB_GROUP}" "/home/${LOCAL_ADMIN_USER}"
        chmod 0750 "/home/${LOCAL_ADMIN_USER}"
        for folder_name in "Área de Trabalho" "Documentos" "Downloads" "Imagens" "Vídeos"; do
            if [[ -d "/home/${LOCAL_ADMIN_USER}/${folder_name}" ]]; then
                chown "${LOCAL_ADMIN_USER}:${DB_GROUP}" "/home/${LOCAL_ADMIN_USER}/${folder_name}"
                chmod 2775 "/home/${LOCAL_ADMIN_USER}/${folder_name}"
            fi
        done
    fi

    log "Reiniciando serviço ${SERVICE_NAME}..."
    systemctl daemon-reload
    systemctl restart "${SERVICE_NAME}"

    sleep 2
    if ! systemctl is-active --quiet "${SERVICE_NAME}"; then
        journalctl -u "${SERVICE_NAME}" -n 30 --no-pager >&2 || true
        return 1
    fi

    local nginx_site="/etc/nginx/sites-available/opnserver"
    local nginx_changed=0
    if [[ -f "${nginx_site}" ]] && ! grep -q 'proxy_set_header Upgrade' "${nginx_site}"; then
        log "Habilitando suporte a WebSocket no Nginx (${nginx_site})..."
        if grep -q 'proxy_http_version 1.1;' "${nginx_site}"; then
            sed -i '/proxy_http_version 1.1;/a \        proxy_set_header Upgrade $http_upgrade;\n        proxy_set_header Connection "upgrade";\n        proxy_read_timeout 3600s;' "${nginx_site}"
        else
            sed -i '/proxy_pass /a \        proxy_http_version 1.1;\n        proxy_set_header Upgrade $http_upgrade;\n        proxy_set_header Connection "upgrade";\n        proxy_read_timeout 3600s;' "${nginx_site}"
        fi
        nginx_changed=1
    fi
    if [[ -f "${nginx_site}" ]] && ! grep -q 'client_max_body_size' "${nginx_site}"; then
        sed -i '/location \/api\/ {/a \        client_max_body_size 64m;' "${nginx_site}"
        nginx_changed=1
    fi
    if [[ -f "${nginx_site}" ]] && ! grep -q 'proxy_connect_timeout' "${nginx_site}"; then
        sed -i '/proxy_read_timeout /i \        proxy_connect_timeout 15s;\n        proxy_send_timeout 120s;' "${nginx_site}"
        nginx_changed=1
    fi
    if [[ "${nginx_changed}" -eq 1 ]] && nginx -t >/dev/null 2>&1; then
        systemctl reload nginx
    fi

    # AUD-010: Garante logrotate do Nginx e teto de disco do journald em servidores atualizados
    if [[ ! -f "/etc/logrotate.d/opnserver" ]]; then
        cat > "/etc/logrotate.d/opnserver" <<'EOF'
/var/log/nginx/opnserver-access.log
/var/log/nginx/opnserver-error.log {
    daily
    rotate 14
    maxsize 50M
    missingok
    notifempty
    compress
    delaycompress
    sharedscripts
    postrotate
        [ -s /run/nginx.pid ] && kill -USR1 "$(cat /run/nginx.pid)" 2>/dev/null || true
    endscript
}
EOF
        chmod 0644 "/etc/logrotate.d/opnserver"
    fi
    if [[ ! -f "/etc/systemd/journald.conf.d/opnserver.conf" ]]; then
        install -d -o root -g root -m 0755 "/etc/systemd/journald.conf.d"
        cat > "/etc/systemd/journald.conf.d/opnserver.conf" <<'EOF'
[Journal]
SystemMaxUse=500M
MaxRetentionSec=30day
EOF
        chmod 0644 "/etc/systemd/journald.conf.d/opnserver.conf"
        systemctl restart systemd-journald || true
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
    if [[ "${probe_host}" == "0.0.0.0" ]]; then
        probe_host="127.0.0.1"
    fi

    if systemctl is-active --quiet nginx && [[ -f "${WEB_ROOT}/index.html" ]]; then
        check_item "Webserver Nginx (:8001 HTTPS)" "OK" "$(nginx -v 2>&1)"
    else
        check_item "Webserver Nginx (:8001 HTTPS)" "ERRO" "Inativo ou index.html ausente"
    fi

    if [[ -f "${DB_FILE}" ]]; then
        local tables_cnt
        tables_cnt="$(sqlite3 "${DB_FILE}" "SELECT count(*) FROM sqlite_master WHERE type='table';" 2>/dev/null || echo 0)"
        check_item "Banco SQLite" "OK" "${DB_FILE} (${tables_cnt} tabelas)"
    else
        check_item "Banco SQLite" "ERRO" "Banco ausente"
    fi

    if systemctl is-active --quiet "${SERVICE_NAME}"; then
        check_item "API FastAPI (${SERVICE_NAME})" "OK" "Escutando em ${listen_host}:${listen_port}"
    else
        check_item "API FastAPI (${SERVICE_NAME})" "ERRO" "Serviço inativo"
    fi

    if curl -fsS "http://${probe_host}:${listen_port}/api/health" >/dev/null 2>&1; then
        check_item "Healthcheck API (:${listen_port})" "OK" "Respondendo"
    else
        check_item "Healthcheck API (:${listen_port})" "ERRO" "Sem resposta"
    fi

    if curl -kfsS "https://127.0.0.1:${HTTPS_PORT}/api/health" >/dev/null 2>&1; then
        check_item "Proxy HTTPS (:${HTTPS_PORT}/api/health)" "OK" "Painel conectado à API"
    else
        check_item "Proxy HTTPS (:${HTTPS_PORT}/api/health)" "ERRO" "Sem resposta via Nginx"
    fi

    if id -u "${LOCAL_ADMIN_USER}" >/dev/null 2>&1; then
        check_item "Usuário Local Ubuntu" "OK" "${LOCAL_ADMIN_USER} preservado"
    else
        check_item "Usuário Local Ubuntu" "ATENCAO" "Usuário ${LOCAL_ADMIN_USER} não encontrado"
        HAS_WARNING=1
    fi

    printf '%s' "${VERIFY_REPORT}"
}

# ===========================================================================
# STEP 7: Registrar log completo em /var/log/update_opnserver_<data_hora>.log
# ===========================================================================
step_7_write_log() {
    local server_ip
    server_ip="$(hostname -I 2>/dev/null | awk '{print $1}')"
    [[ -n "${server_ip}" ]] || server_ip="127.0.0.1"

    {
        echo "=========================================================================="
        echo " OPNServer - Relatório de Atualização em Produção"
        echo "=========================================================================="
        echo "Data/Hora       : $(date '+%Y-%m-%d %H:%M:%S %Z')"
        echo "Hostname        : $(hostname 2>/dev/null || echo 'desconhecido')"
        echo "IP do Servidor  : ${server_ip}"
        echo "Commit Anterior : ${PREV_COMMIT}"
        echo "Commit Atual    : ${REPO_COMMIT}"
        echo "Backup Gerado   : ${BACKUP_DIR}"
        echo "URL do Painel   : https://${server_ip}:${HTTPS_PORT}"
        echo ""
        echo "--------------------------------------------------------------------------"
        echo " 1. STATUS DAS ETAPAS (STEP 1 a STEP 6)"
        echo "--------------------------------------------------------------------------"
        for s in 1 2 3 4 5 6; do
            local st="${STEP_STATUS[${s}]:-NAO EXECUTADO}"
            local nm="${STEP_NAME[${s}]:-Desconhecido}"
            local nt="${STEP_NOTES[${s}]:-}"
            printf 'STEP %d [%-7s] - %s' "${s}" "${st}" "${nm}"
            if [[ -n "${nt}" ]]; then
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
            echo "Virtualenv não encontrado em ${APP_DIR}/.venv"
        fi
        echo ""
        echo "--------------------------------------------------------------------------"
        echo " 4. LOG DETALHADO DA ATUALIZAÇÃO"
        echo "--------------------------------------------------------------------------"
        cat "${DETAIL_LOG}"
    } > "${LOG_FILE}"

    chmod 0644 "${LOG_FILE}"
    rm -f "${DETAIL_LOG}"
}

# ---------------------------------------------------------------------------
# Execução sequencial oficial (1 a 8)
# ---------------------------------------------------------------------------
run_step 1 "Backup completo de segurança (Frontend, SQLite, Backend e Configs)" step_1_backup
run_step 2 "Sincronização do repositório oficial em /opt/opnserver-latest/" step_2_sync_repo
run_step 3 "Atualização do Frontend (/app -> /var/www/html/) e Nginx" step_3_update_frontend
run_step 4 "Aplicação de migrações pendentes no banco SQLite" step_4_update_sqlite
run_step 5 "Atualização do Backend FastAPI e reinício do serviço" step_5_update_backend
run_step 6 "Verificação de saúde pós-atualização" step_6_verify_update

STEP_NAME[7]="Registro do log em ${LOG_FILE}"
if step_7_write_log; then
    STEP_STATUS[7]="OK"
else
    STEP_STATUS[7]="ERRO"
    HAS_ERROR=1
    printf '[ERRO] Falha ao gravar o log em %s.\n' "${LOG_FILE}" >&2
fi

# ===========================================================================
# STEP 8: Resumo na tela e status final
# ===========================================================================
FINAL_IP="$(hostname -I 2>/dev/null | awk '{print $1}')"
[[ -n "${FINAL_IP}" ]] || FINAL_IP="127.0.0.1"

echo ""
echo "=========================================================================="
echo " RESUMO DA ATUALIZAÇÃO — OPNServer"
echo "=========================================================================="
for s in 1 2 3 4 5 6 7; do
    printf '  STEP %d [%-7s] %s\n' "${s}" "${STEP_STATUS[${s}]:-NAO EXEC}" "${STEP_NAME[${s}]:-}"
done
echo "--------------------------------------------------------------------------"

if [[ "${HAS_ERROR}" -ne 0 ]]; then
    echo " STATUS FINAL : ERRO"
    echo " Ocorreram falhas durante a atualização. Verifique os passos com [ERRO]:"
    for s in 1 2 3 4 5 6 7; do
        if [[ "${STEP_STATUS[${s}]:-}" == "ERRO" ]]; then
            echo "   -> Problema no STEP ${s}: ${STEP_NAME[${s}]:-}"
        fi
    done
    echo " Backup prévio: ${BACKUP_DIR}"
    echo " Para restaurar: sudo bash ${REPO_DIR}/scripts/rollback.sh"
    echo " Log completo : ${LOG_FILE}"
    echo "=========================================================================="
    exit 1
elif [[ "${HAS_WARNING}" -ne 0 ]]; then
    echo " STATUS FINAL : ATENCAO (revise o log para verificar os avisos)"
    for s in 1 2 3 4 5 6 7; do
        if [[ "${STEP_STATUS[${s}]:-}" == "ATENCAO" ]]; then
            echo "   -> Atenção no STEP ${s}: ${STEP_NAME[${s}]:-}"
        fi
    done
    echo " Commit       : ${REPO_COMMIT}"
    echo " Backup salvo : ${BACKUP_DIR}"
    echo " Painel Web   : https://${FINAL_IP}:${HTTPS_PORT}"
    echo " Log completo : ${LOG_FILE}"
    echo "=========================================================================="
    exit 0
else
    echo " STATUS FINAL : SUCESSO"
    echo " OPNServer atualizado com sucesso!"
    echo " Commit       : ${REPO_COMMIT}"
    echo " Backup salvo : ${BACKUP_DIR}"
    echo " Painel Web   : https://${FINAL_IP}:${HTTPS_PORT}"
    echo " Log completo : ${LOG_FILE}"
    echo "=========================================================================="
    exit 0
fi
