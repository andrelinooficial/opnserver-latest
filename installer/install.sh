#!/usr/bin/env bash
#
# OPNServer - Instalador Unificado de Produção (Ubuntu Server 26.04 Minimal)
#
# Executa a instalação completa por etapas (STEP 1 a STEP 9):
#   STEP 1: Atualiza repositórios e garante Git instalado
#   STEP 2: Clona o repositório oficial em /opt/opnserver-latest/
#   STEP 3: Instala Nginx, publica /app em /var/www/html/ e configura porta 8001
#   STEP 4: Gera certificado SSL autoassinado e ativa HTTPS na porta 8001
#   STEP 5: Instala SQLite, cria usuários/grupos e aplica schema inicial
#   STEP 6: Implanta backend FastAPI em /opt/opnserver/backend (127.0.0.1:8000)
#   STEP 7: Compara requisitos do OPNServer com os recursos instalados
#   STEP 8: Gera /opt/opnserver-latest/log.txt com versões e status dos STEPs
#   STEP 9: Exibe resultado final no terminal (SUCESSO / ATENCAO / ERRO)
#
set -uo pipefail

export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:${PATH:-}"
export DEBIAN_FRONTEND=noninteractive

# ---------------------------------------------------------------------------
# Constantes de Produção
# ---------------------------------------------------------------------------
REPO_URL="https://github.com/andrelinooficial/opnserver-latest.git"
REPO_DIR="/opt/opnserver-latest"
LOG_FILE="${REPO_DIR}/log.txt"

WEB_ROOT="/var/www/html"
BACKUP_ROOT="/var/www/backups"

SSL_DIR="/etc/nginx/ssl"
SSL_CERT="${SSL_DIR}/opnserver.crt"
SSL_KEY="${SSL_DIR}/opnserver.key"
NGINX_SITE="/etc/nginx/sites-available/opnserver"
NGINX_LINK="/etc/nginx/sites-enabled/opnserver"

DB_DIR="/var/lib/opnserver"
DB_FILE="${DB_DIR}/opnserver.db"
DB_GROUP="dbopnserver"
DB_USER="dbopnserver"
API_USER="apiopnserver"

APP_DIR="/opt/opnserver/backend"
ENV_DIR="/etc/opnserver"
ENV_FILE="${ENV_DIR}/backend.env"
SERVICE_NAME="opnserver-backend.service"
SERVICE_FILE="/etc/systemd/system/${SERVICE_NAME}"

LISTEN_HOST="127.0.0.1"
LISTEN_PORT="8000"
HTTPS_PORT="8001"

TIMESTAMP="$(date '+%Y-%m-%d_%H-%M-%S')"
SERVER_IP=""

# Rastreamento de status por STEP (1..9)
declare -A STEP_STATUS
declare -A STEP_NAME
declare -A STEP_NOTES
COMPARE_REPORT=""
HAS_ERROR=0
HAS_WARNING=0
APT_UPDATED=0

# Buffer temporário de execução para log detalhado
DETAIL_LOG="/tmp/opnserver-install-${TIMESTAMP}.log"
: > "${DETAIL_LOG}"

log() {
    local msg="[OPNServer] $*"
    printf '%s\n' "${msg}"
    printf '%s\n' "${msg}" >> "${DETAIL_LOG}"
}

warn() {
    local msg="[ATENCAO] $*"
    printf '%s\n' "${msg}" >&2
    printf '%s\n' "${msg}" >> "${DETAIL_LOG}"
    HAS_WARNING=1
}

apt_update_once() {
    if [[ "${APT_UPDATED}" -eq 0 ]]; then
        log "Atualizando índices de pacotes APT..."
        apt-get update -qq
        APT_UPDATED=1
    fi
}

# Executa um STEP isolado para capturar falhas sem impedir STEP 7, 8 e 9
run_step() {
    local step_num="$1"
    local step_title="$2"
    local step_fn="$3"

    STEP_NAME["${step_num}"]="${step_title}"
    echo ""
    log "=========================================================="
    log "STEP ${step_num}: ${step_title}"
    log "=========================================================="

    local step_tmp="/tmp/opnserver-step-${step_num}-${TIMESTAMP}.log"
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
# Pré-validação de privilégios e sistema operacional
# ---------------------------------------------------------------------------
if [[ "${EUID}" -ne 0 ]]; then
    printf '[ERRO] Execute este script como root (ex.: sudo bash install.sh).\n' >&2
    exit 1
fi

if [[ -r /etc/os-release ]]; then
    # shellcheck disable=SC1091
    . /etc/os-release
    if [[ "${ID:-}" != "ubuntu" ]]; then
        warn "Distribuição detectada (${PRETTY_NAME:-desconhecida}). Este instalador foi projetado para Ubuntu Server 26.04."
    fi
fi

# ===========================================================================
# STEP 1: Atualizar repositórios e verificar/instalar Git
# ===========================================================================
step_1_prepare_git() {
    apt_update_once

    local pkgs=()
    command -v git >/dev/null 2>&1 || pkgs+=(git)
    command -v curl >/dev/null 2>&1 || pkgs+=(curl)
    dpkg -s ca-certificates >/dev/null 2>&1 || pkgs+=(ca-certificates)

    if [[ "${#pkgs[@]}" -gt 0 ]]; then
        log "Instalando pacotes base: ${pkgs[*]}..."
        apt-get install -y --no-install-recommends "${pkgs[@]}"
    else
        log "Git, curl e ca-certificates já estão instalados."
    fi

    log "Versão do Git: $(git --version)"
}

# ===========================================================================
# STEP 2: Criar /opt/opnserver-latest/ e clonar repositório oficial
# ===========================================================================
step_2_clone_repo() {
    mkdir -p "${BACKUP_ROOT}"

    if [[ -d "${REPO_DIR}" ]]; then
        if [[ -n "$(find "${REPO_DIR}" -mindepth 1 -maxdepth 1 -print -quit 2>/dev/null)" ]]; then
            local repo_bkp="${BACKUP_ROOT}/repo-bkp-${TIMESTAMP}"
            log "Diretório ${REPO_DIR} já existe com conteúdo. Movendo para ${repo_bkp}..."
            mv "${REPO_DIR}" "${repo_bkp}"
        else
            rmdir "${REPO_DIR}" || true
        fi
    fi

    mkdir -p "${REPO_DIR}"
    log "Clonando ${REPO_URL} em ${REPO_DIR}..."
    git clone --depth 1 "${REPO_URL}" "${REPO_DIR}"

    [[ -d "${REPO_DIR}/app" ]] || { echo "Diretório ${REPO_DIR}/app não encontrado."; return 1; }
    [[ -f "${REPO_DIR}/app/index.html" ]] || { echo "Arquivo ${REPO_DIR}/app/index.html não encontrado."; return 1; }
    [[ -d "${REPO_DIR}/backend" ]] || { echo "Diretório ${REPO_DIR}/backend não encontrado."; return 1; }
    log "Repositório clonado com sucesso em ${REPO_DIR}."
}

# ===========================================================================
# STEP 3: Instalar Nginx, publicar /app em /var/www/html/ e configurar porta 8001
# ===========================================================================
step_3_setup_nginx_frontend() {
    if ! command -v nginx >/dev/null 2>&1; then
        apt_update_once
        log "Instalando Nginx..."
        apt-get install -y --no-install-recommends nginx
    else
        log "Nginx já está instalado: $(nginx -v 2>&1)"
    fi

    mkdir -p "${WEB_ROOT}" "${BACKUP_ROOT}" "${SSL_DIR}"

    # Remove/move HTML padrão do Nginx para backup antes de publicar /app
    if [[ -n "$(find "${WEB_ROOT}" -mindepth 1 -maxdepth 1 -print -quit 2>/dev/null)" ]]; then
        local html_bkp="${BACKUP_ROOT}/html-bkp-${TIMESTAMP}"
        log "Removendo conteúdo padrão de ${WEB_ROOT} (backup em ${html_bkp})..."
        mkdir -p "${html_bkp}"
        find "${WEB_ROOT}" -mindepth 1 -maxdepth 1 -exec mv -t "${html_bkp}" -- {} +
    fi

    local app_src="${REPO_DIR}/app"
    [[ -f "${app_src}/index.html" ]] || { echo "Build do frontend não encontrado em ${app_src}."; return 1; }

    log "Copiando conteúdo de ${app_src} para ${WEB_ROOT}..."
    cp -a "${app_src}/." "${WEB_ROOT}/"

    if getent group www-data >/dev/null 2>&1; then
        chown -R root:www-data "${WEB_ROOT}"
    else
        chown -R root:root "${WEB_ROOT}"
    fi
    find "${WEB_ROOT}" -type d -exec chmod 755 {} +
    find "${WEB_ROOT}" -type f -exec chmod 644 {} +

    log "Configurando Nginx na porta HTTPS ${HTTPS_PORT} com proxy /api/ -> ${LISTEN_HOST}:${LISTEN_PORT}..."
    cat > "${NGINX_SITE}" <<EOF
server {
    listen ${HTTPS_PORT} ssl;
    listen [::]:${HTTPS_PORT} ssl;

    server_name _;

    root ${WEB_ROOT};
    index index.html;

    ssl_certificate ${SSL_CERT};
    ssl_certificate_key ${SSL_KEY};

    ssl_protocols TLSv1.2 TLSv1.3;

    access_log /var/log/nginx/opnserver-access.log;
    error_log /var/log/nginx/opnserver-error.log;

    location /api/ {
        proxy_pass http://${LISTEN_HOST}:${LISTEN_PORT};
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
    }

    location / {
        try_files \$uri \$uri/ /index.html;
    }

    location ~ /\. {
        deny all;
    }
}
EOF

    rm -f /etc/nginx/sites-enabled/default
    ln -sfn "${NGINX_SITE}" "${NGINX_LINK}"

    if command -v ufw >/dev/null 2>&1 && ufw status | grep -q "Status: active"; then
        ufw allow "${HTTPS_PORT}/tcp" >/dev/null
        log "Porta TCP ${HTTPS_PORT} liberada no UFW."
    fi
}

# ===========================================================================
# STEP 4: Gerar certificado SSL autoassinado e ativar HTTPS na porta 8001
# ===========================================================================
step_4_setup_ssl() {
    if ! command -v openssl >/dev/null 2>&1; then
        apt_update_once
        log "Instalando OpenSSL..."
        apt-get install -y --no-install-recommends openssl
    fi

    mkdir -p "${SSL_DIR}"
    chmod 700 "${SSL_DIR}"

    SERVER_IP="$(hostname -I 2>/dev/null | awk '{print $1}')"
    if [[ -z "${SERVER_IP}" ]]; then
        SERVER_IP="127.0.0.1"
    fi

    if [[ ! -f "${SSL_CERT}" || ! -f "${SSL_KEY}" ]]; then
        log "Gerando certificado HTTPS autoassinado para IP ${SERVER_IP}..."
        openssl req -x509 -nodes -days 825 \
            -newkey rsa:3072 \
            -keyout "${SSL_KEY}" \
            -out "${SSL_CERT}" \
            -subj "/CN=OPNServer" \
            -addext "subjectAltName=IP:${SERVER_IP},DNS:localhost"
        chmod 600 "${SSL_KEY}"
        chmod 644 "${SSL_CERT}"
    else
        log "Certificado SSL já existente em ${SSL_DIR}; mantendo arquivos atuais."
    fi

    log "Validando configuração do Nginx..."
    nginx -t
    systemctl enable nginx
    systemctl restart nginx

    systemctl is-active --quiet nginx || { echo "Nginx não iniciou corretamente."; return 1; }
    log "HTTPS ativo em https://${SERVER_IP}:${HTTPS_PORT}"
}

# ===========================================================================
# STEP 5: Instalar SQLite, configurar usuários/grupos e aplicar schema inicial
# ===========================================================================
step_5_setup_sqlite_users() {
    if command -v sqlite3 >/dev/null 2>&1 && dpkg -s libsqlite3-0 >/dev/null 2>&1; then
        log "SQLite já instalado: $(sqlite3 --version)"
    else
        apt_update_once
        log "Instalando SQLite (sqlite3 e libsqlite3-0)..."
        apt-get install -y --no-install-recommends sqlite3 libsqlite3-0
        log "SQLite instalado: $(sqlite3 --version)"
    fi

    if ! getent group "${DB_GROUP}" >/dev/null 2>&1; then
        log "Criando grupo de sistema '${DB_GROUP}'..."
        groupadd --system "${DB_GROUP}"
    fi

    if ! id -u "${DB_USER}" >/dev/null 2>&1; then
        log "Criando usuário de sistema '${DB_USER}'..."
        useradd --system \
            --gid "${DB_GROUP}" \
            --home-dir "${DB_DIR}" \
            --shell /usr/sbin/nologin \
            --comment "OPNServer SQLite Owner" \
            "${DB_USER}"
    fi

    if ! id -u "${API_USER}" >/dev/null 2>&1; then
        log "Criando usuário de sistema '${API_USER}' (privilégio mínimo)..."
        useradd --system \
            --gid "${DB_GROUP}" \
            --home-dir "${APP_DIR}" \
            --shell /usr/sbin/nologin \
            --comment "OPNServer FastAPI Service" \
            "${API_USER}"
    else
        usermod -aG "${DB_GROUP}" "${API_USER}"
    fi

    log "Preparando diretório de dados ${DB_DIR}..."
    install -d -o "${DB_USER}" -g "${DB_GROUP}" -m 0770 "${DB_DIR}"

    local migration_file="${REPO_DIR}/database/migrations/001_initial_schema.sql"
    [[ -f "${migration_file}" ]] || { echo "Migração inicial não encontrada em ${migration_file}."; return 1; }

    log "Aplicando migração ${migration_file}..."
    sqlite3 "${DB_FILE}" < "${migration_file}"
    sqlite3 "${DB_FILE}" "PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;" >/dev/null

    chown "${DB_USER}:${DB_GROUP}" "${DB_DIR}"/opnserver.db*
    chmod 0660 "${DB_DIR}"/opnserver.db*

    log "SQLite pronto em ${DB_FILE}. Tabelas: $(sqlite3 "${DB_FILE}" '.tables')"
}

# ===========================================================================
# STEP 6: Implantar Backend FastAPI em produção (127.0.0.1:8000)
# ===========================================================================
step_6_setup_backend() {
    [[ -f "${DB_FILE}" ]] || { echo "Banco SQLite não encontrado em ${DB_FILE}."; return 1; }
    [[ -d "${REPO_DIR}/backend" ]] || { echo "Diretório ${REPO_DIR}/backend não encontrado."; return 1; }

    apt_update_once
    log "Instalando Python 3, venv e pip..."
    apt-get install -y --no-install-recommends python3 python3-venv python3-pip

    install -d -o root -g "${DB_GROUP}" -m 0755 "/opt/opnserver"
    log "Copiando backend para ${APP_DIR}..."
    rm -rf "${APP_DIR}"
    cp -a "${REPO_DIR}/backend" "${APP_DIR}"

    log "Criando virtualenv e instalando dependências Python..."
    python3 -m venv "${APP_DIR}/.venv"
    "${APP_DIR}/.venv/bin/pip" install --upgrade pip --quiet
    "${APP_DIR}/.venv/bin/pip" install --no-cache-dir -r "${APP_DIR}/requirements.txt" --quiet

    chown -R root:"${DB_GROUP}" "${APP_DIR}"
    chmod -R o-rwx "${APP_DIR}"

    install -d -o root -g "${DB_GROUP}" -m 0750 "${ENV_DIR}"
    cat > "${ENV_FILE}" <<EOF
OPNSERVER_DB_PATH=${DB_FILE}
OPNSERVER_HOST=${LISTEN_HOST}
OPNSERVER_PORT=${LISTEN_PORT}
EOF
    chown root:"${DB_GROUP}" "${ENV_FILE}"
    chmod 0640 "${ENV_FILE}"

    log "Configurando serviço systemd (${SERVICE_NAME})..."
    cat > "${SERVICE_FILE}" <<EOF
[Unit]
Description=OPNServer FastAPI Backend
After=network.target

[Service]
Type=simple
User=${API_USER}
Group=${DB_GROUP}
WorkingDirectory=${APP_DIR}
EnvironmentFile=${ENV_FILE}
ExecStart=${APP_DIR}/.venv/bin/uvicorn app.main:app --host \${OPNSERVER_HOST} --port \${OPNSERVER_PORT}
Restart=on-failure
RestartSec=3

NoNewPrivileges=yes
PrivateTmp=yes
ProtectSystem=strict
ProtectHome=yes
ReadWritePaths=${DB_DIR}

[Install]
WantedBy=multi-user.target
EOF

    systemctl daemon-reload
    systemctl enable "${SERVICE_NAME}"
    systemctl restart "${SERVICE_NAME}"

    sleep 2
    if ! systemctl is-active --quiet "${SERVICE_NAME}"; then
        journalctl -u "${SERVICE_NAME}" -n 30 --no-pager >&2 || true
        return 1
    fi

    local health_local
    health_local="$(curl -fsS "http://${LISTEN_HOST}:${LISTEN_PORT}/api/health")"
    log "Backend local ativo (${LISTEN_HOST}:${LISTEN_PORT}): ${health_local}"

    if systemctl is-active --quiet nginx; then
        local health_proxy
        health_proxy="$(curl -kfsS "https://127.0.0.1:${HTTPS_PORT}/api/health")"
        log "Proxy HTTPS (:${HTTPS_PORT}/api/health): ${health_proxy}"
    fi
}

# ===========================================================================
# STEP 7: Comparar requisitos definidos do OPNServer com recursos instalados
# ===========================================================================
check_req() {
    local label="$1"
    local status="$2"
    local detail="$3"
    COMPARE_REPORT+="$(printf '  [%-7s] %-38s %s\n' "${status}" "${label}" "${detail}")"$'\n'
}

step_7_verify_requirements() {
    COMPARE_REPORT=""

    # Sistema operacional
    if [[ -r /etc/os-release ]]; then
        . /etc/os-release
        if [[ "${ID:-}" == "ubuntu" ]]; then
            check_req "Sistema Operacional" "OK" "${PRETTY_NAME:-Ubuntu}"
        else
            check_req "Sistema Operacional" "ATENCAO" "${PRETTY_NAME:-Desconhecido} (esperado Ubuntu 26.04)"
            HAS_WARNING=1
        fi
    fi

    # Utilitários base
    if command -v git >/dev/null 2>&1; then
        check_req "Git" "OK" "$(git --version)"
    else
        check_req "Git" "ERRO" "Não instalado"
    fi

    if command -v nginx >/dev/null 2>&1 && systemctl is-active --quiet nginx; then
        check_req "Nginx (porta ${HTTPS_PORT} HTTPS)" "OK" "$(nginx -v 2>&1)"
    else
        check_req "Nginx (porta ${HTTPS_PORT} HTTPS)" "ERRO" "Inativo ou não instalado"
    fi

    if [[ -f "${SSL_CERT}" && -f "${SSL_KEY}" ]]; then
        check_req "Certificado SSL Autoassinado" "OK" "${SSL_CERT}"
    else
        check_req "Certificado SSL Autoassinado" "ERRO" "Ausente em ${SSL_DIR}"
    fi

    if [[ -f "${WEB_ROOT}/index.html" ]]; then
        check_req "Frontend Build (/var/www/html)" "OK" "index.html presente"
    else
        check_req "Frontend Build (/var/www/html)" "ERRO" "index.html ausente"
    fi

    if command -v sqlite3 >/dev/null 2>&1 && [[ -f "${DB_FILE}" ]]; then
        local tables_cnt
        tables_cnt="$(sqlite3 "${DB_FILE}" "SELECT count(*) FROM sqlite_master WHERE type='table';" 2>/dev/null || echo 0)"
        check_req "SQLite (${DB_FILE})" "OK" "$(sqlite3 --version | awk '{print $1}') (${tables_cnt} tabelas)"
    else
        check_req "SQLite (${DB_FILE})" "ERRO" "Banco ou sqlite3 ausente"
    fi

    if id -u "${API_USER}" >/dev/null 2>&1 && getent group "${DB_GROUP}" >/dev/null 2>&1; then
        check_req "Usuários/Grupos de Serviço" "OK" "user=${API_USER}, group=${DB_GROUP}"
    else
        check_req "Usuários/Grupos de Serviço" "ERRO" "Usuário ou grupo ausente"
    fi

    if systemctl is-active --quiet "${SERVICE_NAME}"; then
        check_req "Backend FastAPI (${SERVICE_NAME})" "OK" "Escutando em ${LISTEN_HOST}:${LISTEN_PORT}"
    else
        check_req "Backend FastAPI (${SERVICE_NAME})" "ERRO" "Serviço inativo"
    fi

    # Comparação com requirements.txt
    if [[ -x "${APP_DIR}/.venv/bin/pip" && -f "${REPO_DIR}/backend/requirements.txt" ]]; then
        local pip_freeze
        pip_freeze="$("${APP_DIR}/.venv/bin/pip" list --format=freeze 2>/dev/null || true)"
        while IFS= read -r req_line; do
            [[ -z "${req_line}" || "${req_line}" =~ ^# ]] && continue
            local pkg_name
            pkg_name="$(printf '%s' "${req_line}" | sed -E 's/[<>=!~].*//')"
            local installed_ver
            installed_ver="$(printf '%s\n' "${pip_freeze}" | grep -i "^${pkg_name}==" | head -n1 | cut -d= -f3 || true)"
            if [[ -n "${installed_ver}" ]]; then
                check_req "Python pkg: ${pkg_name}" "OK" "v${installed_ver} (req: ${req_line})"
            else
                check_req "Python pkg: ${pkg_name}" "ERRO" "Não instalado (req: ${req_line})"
            fi
        done < "${REPO_DIR}/backend/requirements.txt"
    else
        check_req "Dependências Python (.venv)" "ERRO" "Virtualenv ou requirements.txt ausente"
    fi

    if curl -kfsS "https://127.0.0.1:${HTTPS_PORT}/api/health" >/dev/null 2>&1; then
        check_req "Healthcheck HTTPS (:8001/api/health)" "OK" "Respondendo normalmente"
    else
        check_req "Healthcheck HTTPS (:8001/api/health)" "ERRO" "Sem resposta via Nginx HTTPS"
    fi

    printf '%s' "${COMPARE_REPORT}"
}

# ===========================================================================
# STEP 8: Gerar /opt/opnserver-latest/log.txt
# ===========================================================================
step_8_generate_log() {
    mkdir -p "${REPO_DIR}"
    local server_ip_display="${SERVER_IP:-$(hostname -I 2>/dev/null | awk '{print $1}')}"
    [[ -n "${server_ip_display}" ]] || server_ip_display="127.0.0.1"

    {
        echo "=========================================================================="
        echo " OPNServer - Relatório de Instalação em Produção"
        echo "=========================================================================="
        echo "Data/Hora      : $(date '+%Y-%m-%d %H:%M:%S %Z')"
        echo "Hostname       : $(hostname 2>/dev/null || echo 'desconhecido')"
        echo "IP do Servidor : ${server_ip_display}"
        echo "Sistema        : $(grep '^PRETTY_NAME=' /etc/os-release 2>/dev/null | cut -d= -f2- | tr -d '"' || uname -a)"
        echo "Kernel         : $(uname -r)"
        echo "URL de Acesso  : https://${server_ip_display}:${HTTPS_PORT}"
        echo ""
        echo "--------------------------------------------------------------------------"
        echo " 1. STATUS DOS STEPs EXECUTADOS"
        echo "--------------------------------------------------------------------------"
        for s in 1 2 3 4 5 6 7; do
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
        echo " 2. VERSÕES DE PROGRAMAS, UTILITÁRIOS E BIBLIOTECAS INSTALADAS"
        echo "--------------------------------------------------------------------------"
        echo "git      : $(git --version 2>/dev/null || echo 'não instalado')"
        echo "nginx    : $(nginx -v 2>&1 || echo 'não instalado')"
        echo "openssl  : $(openssl version 2>/dev/null || echo 'não instalado')"
        echo "sqlite3  : $(sqlite3 --version 2>/dev/null || echo 'não instalado')"
        echo "python3  : $(python3 --version 2>/dev/null || echo 'não instalado')"
        echo "curl     : $(curl --version 2>/dev/null | head -n1 || echo 'não instalado')"
        echo ""
        echo "Bibliotecas Python (.venv):"
        if [[ -x "${APP_DIR}/.venv/bin/pip" ]]; then
            "${APP_DIR}/.venv/bin/pip" list 2>/dev/null || echo "Falha ao listar pacotes pip"
        else
            echo "Virtualenv não encontrado em ${APP_DIR}/.venv"
        fi
        echo ""
        echo "--------------------------------------------------------------------------"
        echo " 3. COMPARAÇÃO DE REQUISITOS OPNSERVER VS RECURSOS INSTALADOS (STEP 7)"
        echo "--------------------------------------------------------------------------"
        printf '%s' "${COMPARE_REPORT}"
        echo ""
        echo "--------------------------------------------------------------------------"
        echo " 4. LOG DETALHADO DA EXECUÇÃO"
        echo "--------------------------------------------------------------------------"
        cat "${DETAIL_LOG}"
    } > "${LOG_FILE}"

    chmod 0644 "${LOG_FILE}"
    rm -f "${DETAIL_LOG}"
    log "Arquivo de log gerado em ${LOG_FILE}."
}

# ---------------------------------------------------------------------------
# Execução sequencial dos STEPs 1 a 9
# ---------------------------------------------------------------------------
run_step 1 "Atualizar repositórios e verificar/instalar Git" step_1_prepare_git
run_step 2 "Clonar repositório oficial em /opt/opnserver-latest/" step_2_clone_repo
run_step 3 "Instalar Nginx, publicar /app e configurar porta 8001" step_3_setup_nginx_frontend
run_step 4 "Gerar certificado SSL autoassinado e ativar HTTPS (:8001)" step_4_setup_ssl
run_step 5 "Instalar SQLite, usuários/grupos e aplicar schema inicial" step_5_setup_sqlite_users
run_step 6 "Implantar backend FastAPI em produção (127.0.0.1:8000)" step_6_setup_backend
run_step 7 "Comparar requisitos do OPNServer com recursos instalados" step_7_verify_requirements

STEP_NAME[8]="Gerar log de instalação em /opt/opnserver-latest/log.txt"
if step_8_generate_log; then
    STEP_STATUS[8]="OK"
else
    STEP_STATUS[8]="ERRO"
    HAS_ERROR=1
    printf '[ERRO] Falha ao gerar %s. REVISE STEP 8.\n' "${LOG_FILE}" >&2
fi

# ===========================================================================
# STEP 9: Exibir resultado final no terminal do usuário
# ===========================================================================
FINAL_IP="${SERVER_IP:-$(hostname -I 2>/dev/null | awk '{print $1}')}"
[[ -n "${FINAL_IP}" ]] || FINAL_IP="127.0.0.1"

echo ""
echo "=========================================================================="
if [[ "${HAS_ERROR}" -ne 0 ]]; then
    echo " STATUS FINAL: ERRO"
    echo "--------------------------------------------------------------------------"
    echo " Ocorreram falhas durante a instalação do OPNServer."
    for s in 1 2 3 4 5 6 7 8; do
        if [[ "${STEP_STATUS[${s}]:-}" == "ERRO" ]]; then
            echo "   -> REVISE STEP ${s}: ${STEP_NAME[${s}]:-}"
        fi
    done
    echo ""
    echo " Consulte o log completo para diagnóstico:"
    echo "   ${LOG_FILE}"
    echo "=========================================================================="
    exit 1
elif [[ "${HAS_WARNING}" -ne 0 ]]; then
    echo " STATUS FINAL: ATENCAO"
    echo "--------------------------------------------------------------------------"
    echo " A instalação foi concluída, mas há avisos que devem ser verificados."
    echo " Acesse: https://${FINAL_IP}:${HTTPS_PORT}"
    echo " Consulte o log completo em:"
    echo "   ${LOG_FILE}"
    echo "=========================================================================="
    exit 0
else
    echo " STATUS FINAL: SUCESSO"
    echo "--------------------------------------------------------------------------"
    echo " OPNServer instalado e pronto para produção!"
    echo " Acesso HTTPS : https://${FINAL_IP}:${HTTPS_PORT}"
    echo " Backend API  : ${LISTEN_HOST}:${LISTEN_PORT} (via Nginx /api/)"
    echo " Log completo : ${LOG_FILE}"
    echo "=========================================================================="
    exit 0
fi
