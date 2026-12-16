#!/usr/bin/env bash
#
# OPNServer - Instalador Unificado de Produção (Ubuntu Server 26.04 Minimal)
#
# Executa a instalação completa na ordem oficial (STEP 1 a STEP 9):
#   STEP 1: Instalação de dependências (Git, Nginx, Python e SQLite)
#   STEP 2: Clonagem e preparação do projeto em /opt/opnserver-latest/
#   STEP 3: Configuração do webserver (SSL, publicação do frontend e permissões)
#   STEP 4: Configurações de rede (porta 8001 HTTPS externa e porta 8000 API interna)
#   STEP 5: Preparação do banco de dados SQLite (usuários de serviço, tabelas e permissões)
#   STEP 6: API e Painel Web (FastAPI + systemd conectado ao proxy /api/ do Nginx)
#   STEP 7: Criação do usuário administrador local no Ubuntu (opnserver) e senha aleatória
#   STEP 8: Registro completo do log em /var/log/install_opnserver_<data_hora>.log
#   STEP 9: Resumo na tela e status final (SUCESSO / ATENCAO / ERRO por etapa)
#
set -uo pipefail

export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:${PATH:-}"
export DEBIAN_FRONTEND=noninteractive

# ---------------------------------------------------------------------------
# Constantes de Produção
# ---------------------------------------------------------------------------
WRAPPER_URL="https://opnserver.com.br/install.sh"
REPO_URL="${OPNSERVER_REPO_URL:-}"
REPO_DIR="/opt/opnserver-latest"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

TIMESTAMP="$(date '+%Y-%m-%d_%H-%M-%S')"
LOG_FILE="/var/log/install_opnserver_${TIMESTAMP}.log"
DETAIL_LOG="/tmp/opnserver-install-detail-${TIMESTAMP}.log"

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

LOCAL_ADMIN_USER="opnserver"
LOCAL_ADMIN_GROUP="opnadmin"
LOCAL_ADMIN_PASS=""

SERVER_IP=""

# Rastreamento de status por STEP (1..8)
declare -A STEP_STATUS
declare -A STEP_NAME
declare -A STEP_NOTES
VERIFY_REPORT=""
HAS_ERROR=0
HAS_WARNING=0
APT_UPDATED=0

mkdir -p /var/log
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

wait_for_apt_locks() {
    command -v fuser >/dev/null 2>&1 || return 0
    local waited=0
    local max_wait=300
    while fuser /var/lib/dpkg/lock-frontend /var/lib/dpkg/lock /var/lib/apt/lists/lock >/dev/null 2>&1; do
        if [[ "${waited}" -eq 0 ]]; then
            log "Aguardando processo em segundo plano liberar o lock de pacotes (/var/lib/dpkg/lock-frontend)..."
        fi
        if [[ "${waited}" -ge "${max_wait}" ]]; then
            warn "Tempo limite (${max_wait}s) aguardando lock APT; tentando prosseguir com DPkg::Lock::Timeout."
            break
        fi
        sleep 5
        waited=$((waited + 5))
    done
}

apt_update_once() {
    if [[ "${APT_UPDATED}" -eq 0 ]]; then
        wait_for_apt_locks
        log "Atualizando índices de pacotes APT..."
        apt-get -o DPkg::Lock::Timeout=120 update -qq
        APT_UPDATED=1
    fi
}

# Executa cada STEP de forma isolada para registrar falhas sem impedir o log e resumo final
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
    local step_rc=0
    ( set -Eeuo pipefail; "${step_fn}" ) > >(tee -a "${DETAIL_LOG}" "${step_tmp}") 2>&1
    step_rc=$?

    if [[ "${step_rc}" -eq 0 ]]; then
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

# ---------------------------------------------------------------------------
# Pré-validação de Timezone e Data/Hora (antes dos STEPs)
# ---------------------------------------------------------------------------
ensure_timezone_and_time() {
    local target_tz="${OPNSERVER_TIMEZONE:-America/Sao_Paulo}"
    local current_tz=""

    if command -v timedatectl >/dev/null 2>&1; then
        current_tz="$(timedatectl show -p Timezone --value 2>/dev/null || true)"
    fi
    if [[ -z "${current_tz}" && -r /etc/timezone ]]; then
        current_tz="$(tr -d '[:space:]' < /etc/timezone 2>/dev/null || true)"
    fi

    if [[ "${current_tz}" == "${target_tz}" ]]; then
        log "Timezone já configurado corretamente: ${current_tz}."
    else
        log "Timezone atual (${current_tz:-não definido}) difere de ${target_tz}. Atualizando..."
        if command -v timedatectl >/dev/null 2>&1 && timedatectl set-timezone "${target_tz}" 2>/dev/null; then
            log "Timezone atualizado para ${target_tz}."
        elif [[ -f "/usr/share/zoneinfo/${target_tz}" ]]; then
            ln -sfn "/usr/share/zoneinfo/${target_tz}" /etc/localtime
            printf '%s\n' "${target_tz}" > /etc/timezone
            log "Timezone atualizado para ${target_tz} (via /etc/localtime)."
        else
            warn "Não foi possível definir o timezone para ${target_tz} automaticamente."
        fi
    fi

    if command -v timedatectl >/dev/null 2>&1; then
        timedatectl set-ntp true 2>/dev/null || true
        local ntp_synced=""
        ntp_synced="$(timedatectl show -p NTPSynchronized --value 2>/dev/null || echo 'no')"
        if [[ "${ntp_synced}" != "yes" ]]; then
            systemctl restart systemd-timesyncd 2>/dev/null || true
            sleep 2
            ntp_synced="$(timedatectl show -p NTPSynchronized --value 2>/dev/null || echo 'no')"
        fi

        local now_str=""
        now_str="$(date '+%Y-%m-%d %H:%M:%S %Z (%z)')"
        if [[ "${ntp_synced}" == "yes" ]]; then
            log "Data/hora e sincronização NTP verificadas: ${now_str}."
        else
            warn "Data/hora atual: ${now_str} (NTP ainda não sincronizado; verifique porta UDP 123 se necessário)."
        fi
    else
        log "Data/hora atual do sistema: $(date '+%Y-%m-%d %H:%M:%S %Z (%z)')."
    fi
}

ensure_timezone_and_time

# ===========================================================================
# STEP 1: Instalação de dependências (Git, Nginx, Python e SQLite)
# ===========================================================================
step_1_install_dependencies() {
    apt_update_once

    local required_pkgs=(
        git
        curl
        ca-certificates
        nginx
        openssl
        python3
        python3-venv
        python3-pip
        sqlite3
        libsqlite3-0
        bash-completion
        iputils-ping
    )

    local missing_pkgs=()
    for pkg in "${required_pkgs[@]}"; do
        if ! dpkg -s "${pkg}" >/dev/null 2>&1; then
            missing_pkgs+=("${pkg}")
        fi
    done

    if [[ "${#missing_pkgs[@]}" -gt 0 ]]; then
        wait_for_apt_locks
        log "Instalando dependências: ${missing_pkgs[*]} (aguardando lock APT se necessário)..."
        apt-get -o DPkg::Lock::Timeout=120 install -y --no-install-recommends "${missing_pkgs[@]}"
    else
        log "Todas as dependências base (Git, Nginx, Python, SQLite e OpenSSL) já estão instaladas."
    fi

    for cmd_req in git nginx python3 sqlite3; do
        command -v "${cmd_req}" >/dev/null 2>&1 || {
            echo "Dependência obrigatória '${cmd_req}' não encontrada após instalação."
            return 1
        }
    done

    log "Git     : $(git --version)"
    log "Nginx   : $(nginx -v 2>&1)"
    log "Python  : $(python3 --version)"
    log "SQLite  : $(sqlite3 --version)"
}

# ===========================================================================
# STEP 2: Clonagem e preparação do projeto
# ===========================================================================
resolve_repo_url() {
    if [[ -n "${REPO_URL}" ]]; then
        printf '%s\n' "${REPO_URL}"
        return 0
    fi

    local wrapper_body=""
    wrapper_body="$(curl -fsSL "${WRAPPER_URL}" 2>/dev/null || true)"

    local detected=""
    if [[ -n "${wrapper_body}" ]]; then
        # 1) URL explícita de repositório GitHub (com ou sem .git)
        detected="$(printf '%s\n' "${wrapper_body}" | sed -nE 's|.*(https://github\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+)(\.git)?.*|\1.git|p' | head -n1 || true)"

        # 2) URL raw.githubusercontent.com/<owner>/<repo>/...
        if [[ -z "${detected}" ]]; then
            detected="$(printf '%s\n' "${wrapper_body}" | sed -nE 's|.*https://raw\.githubusercontent\.com/([A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+)/.*|https://github.com/\1.git|p' | head -n1 || true)"
        fi
    fi

    if [[ "${detected}" =~ ^https://github\.com/[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+\.git$ ]]; then
        printf '%s\n' "${detected}"
        return 0
    fi

    if [[ -d "${SCRIPT_DIR}/../.git" ]]; then
        detected="$(git -C "${SCRIPT_DIR}/.." remote get-url origin 2>/dev/null || true)"
        if [[ -n "${detected}" ]]; then
            printf '%s\n' "${detected}"
            return 0
        fi
    fi

    return 1
}

step_2_clone_project() {
    REPO_URL="$(resolve_repo_url || true)"
    [[ -n "${REPO_URL}" ]] || {
        echo "Não foi possível resolver o repositório via ${WRAPPER_URL}. Execute via 'curl -fsSL ${WRAPPER_URL} | sudo bash' ou defina OPNSERVER_REPO_URL."
        return 1
    }

    mkdir -p "${BACKUP_ROOT}"

    if [[ -d "${REPO_DIR}" ]]; then
        if [[ -n "$(find "${REPO_DIR}" -mindepth 1 -maxdepth 1 -print -quit 2>/dev/null)" ]]; then
            local repo_bkp="${BACKUP_ROOT}/repo-bkp-${TIMESTAMP}"
            log "Diretório ${REPO_DIR} já existe com conteúdo. Movendo backup para ${repo_bkp}..."
            mv "${REPO_DIR}" "${repo_bkp}"
        else
            rmdir "${REPO_DIR}" || true
        fi
    fi

    mkdir -p "${REPO_DIR}"
    log "Clonando ${REPO_URL} em ${REPO_DIR}..."
    git clone --depth 1 "${REPO_URL}" "${REPO_DIR}"

    [[ -f "${REPO_DIR}/app/index.html" ]] || { echo "Build do frontend não encontrado em ${REPO_DIR}/app/index.html."; return 1; }
    [[ -d "${REPO_DIR}/backend" ]] || { echo "Diretório ${REPO_DIR}/backend não encontrado."; return 1; }
    [[ -f "${REPO_DIR}/database/migrations/001_initial_schema.sql" ]] || { echo "Migração SQLite não encontrada em ${REPO_DIR}/database/migrations/001_initial_schema.sql."; return 1; }

    log "Projeto clonado e validado com sucesso em ${REPO_DIR}."
}

# ===========================================================================
# STEP 3: Configurar webserver (SSL, cópia dos arquivos e permissões)
# ===========================================================================
step_3_configure_webserver() {
    mkdir -p "${WEB_ROOT}" "${BACKUP_ROOT}" "${SSL_DIR}"
    chmod 700 "${SSL_DIR}"

    SERVER_IP="$(hostname -I 2>/dev/null | awk '{print $1}')"
    if [[ -z "${SERVER_IP}" ]]; then
        SERVER_IP="127.0.0.1"
    fi

    if [[ ! -f "${SSL_CERT}" || ! -f "${SSL_KEY}" ]]; then
        log "Gerando certificado SSL autoassinado para IP ${SERVER_IP}..."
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

    if [[ -n "$(find "${WEB_ROOT}" -mindepth 1 -maxdepth 1 -print -quit 2>/dev/null)" ]]; then
        local html_bkp="${BACKUP_ROOT}/html-bkp-${TIMESTAMP}"
        log "Movendo conteúdo anterior de ${WEB_ROOT} para ${html_bkp}..."
        mkdir -p "${html_bkp}"
        find "${WEB_ROOT}" -mindepth 1 -maxdepth 1 -exec mv -t "${html_bkp}" -- {} +
    fi

    log "Publicando arquivos do painel web em ${WEB_ROOT}..."
    cp -a "${REPO_DIR}/app/." "${WEB_ROOT}/"

    if getent group www-data >/dev/null 2>&1; then
        chown -R root:www-data "${WEB_ROOT}"
    else
        chown -R root:root "${WEB_ROOT}"
    fi
    find "${WEB_ROOT}" -type d -exec chmod 755 {} +
    find "${WEB_ROOT}" -type f -exec chmod 644 {} +

    log "Configurando VirtualHost Nginx em ${NGINX_SITE} (HTTPS :${HTTPS_PORT})..."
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
        client_max_body_size 64m;
        proxy_pass http://${LISTEN_HOST}:${LISTEN_PORT};
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_connect_timeout 15s;
        proxy_send_timeout 120s;
        proxy_read_timeout 3600s;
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

    log "Validando configuração e iniciando Nginx..."
    nginx -t
    systemctl enable nginx
    systemctl restart nginx
    systemctl is-active --quiet nginx || { echo "Nginx não iniciou corretamente."; return 1; }

    # AUD-010: Rotação de logs Nginx e teto de uso do journald para evitar disco cheio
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

    install -d -o root -g root -m 0755 "/etc/systemd/journald.conf.d"
    cat > "/etc/systemd/journald.conf.d/opnserver.conf" <<'EOF'
[Journal]
SystemMaxUse=500M
MaxRetentionSec=30day
EOF
    chmod 0644 "/etc/systemd/journald.conf.d/opnserver.conf"
    systemctl restart systemd-journald || true

    log "Webserver configurado e ativo em https://${SERVER_IP}:${HTTPS_PORT}"
}

# ===========================================================================
# STEP 4: Configurações de rede (porta 8001 HTTPS e porta 8000 API interna)
# ===========================================================================
step_4_configure_network() {
    if command -v ufw >/dev/null 2>&1; then
        if ufw status | grep -q "Status: active"; then
            log "UFW ativo. Aplicando regras mínimas de menor privilégio..."
            ufw allow "${HTTPS_PORT}/tcp" comment "OPNServer HTTPS Web Panel" >/dev/null

            log "Restringindo porta ${LISTEN_PORT}/tcp (API FastAPI) exclusivamente ao loopback interno..."
            ufw allow in on lo to any port "${LISTEN_PORT}" proto tcp comment "OPNServer Internal API" >/dev/null
            if ufw status numbered | grep -qE "\b${LISTEN_PORT}/tcp\b.*ALLOW IN" && ! ufw status | grep -qE "${LISTEN_PORT}/tcp.*on lo"; then
                warn "Verifique as regras do UFW para garantir que a porta ${LISTEN_PORT} não esteja exposta externamente."
            fi

            # Detecta interface e sub-rede LAN para restringir portas AD/DNS/SMB/DHCP apenas à rede local
            local primary_iface=""
            local iface_cidr=""
            local lan_cidr=""
            primary_iface="$(ip -4 route show default 2>/dev/null | awk '{for(i=1;i<=NF;i++) if($i=="dev"){print $(i+1); exit}}')"
            if [[ -n "${primary_iface}" ]]; then
                iface_cidr="$(ip -4 -o addr show dev "${primary_iface}" scope global 2>/dev/null | awk '{print $4; exit}')"
            fi
            if [[ -n "${iface_cidr}" ]] && command -v python3 >/dev/null 2>&1; then
                lan_cidr="$(python3 -c "import ipaddress, sys; print(ipaddress.ip_interface(sys.argv[1]).network)" "${iface_cidr}" 2>/dev/null || true)"
            fi

            local allowed_nets=()
            if [[ -n "${lan_cidr}" ]]; then
                allowed_nets=("${lan_cidr}")
            else
                allowed_nets=("10.0.0.0/8" "172.16.0.0/12" "192.168.0.0/16")
            fi

            local ad_ports=(
                "53/tcp:OPNServer Samba DNS TCP"
                "53/udp:OPNServer Samba DNS UDP"
                "88/tcp:OPNServer Kerberos TCP"
                "88/udp:OPNServer Kerberos UDP"
                "123/udp:OPNServer NTP/W32Time"
                "135/tcp:OPNServer RPC Endpoint Mapper"
                "137/udp:OPNServer NetBIOS Name"
                "138/udp:OPNServer NetBIOS Datagram"
                "139/tcp:OPNServer NetBIOS Session"
                "389/tcp:OPNServer LDAP TCP"
                "389/udp:OPNServer CLDAP UDP"
                "445/tcp:OPNServer SMB/CIFS"
                "464/tcp:OPNServer Kerberos kpasswd TCP"
                "464/udp:OPNServer Kerberos kpasswd UDP"
                "636/tcp:OPNServer LDAPS"
                "3268/tcp:OPNServer Global Catalog"
                "3269/tcp:OPNServer Global Catalog SSL"
                "49152:65535/tcp:OPNServer AD RPC Dynamic"
                "67/udp:OPNServer Kea DHCPv4"
            )

            log "Liberando portas necessárias do AD DC/DNS/SMB/DHCP apenas para sub-rede local (${allowed_nets[*]})..."
            local net_cidr entry spec proto port comment
            for net_cidr in "${allowed_nets[@]}"; do
                for entry in "${ad_ports[@]}"; do
                    spec="${entry%%:*}"
                    comment="${entry#*:}"
                    port="${spec%/*}"
                    proto="${spec#*/}"
                    if [[ -n "${primary_iface}" && -n "${lan_cidr}" ]]; then
                        ufw allow in on "${primary_iface}" from "${net_cidr}" to any port "${port}" proto "${proto}" comment "${comment}" >/dev/null
                    else
                        ufw allow from "${net_cidr}" to any port "${port}" proto "${proto}" comment "${comment}" >/dev/null
                    fi
                done
            done
        else
            log "UFW instalado, porém inativo. Regra aplicada apenas quando ativado; porta ${LISTEN_PORT} vinculada a ${LISTEN_HOST}."
        fi
    else
        log "UFW não instalado. A porta ${HTTPS_PORT} (Nginx HTTPS) e a porta ${LISTEN_PORT} (API interna em ${LISTEN_HOST}) seguem a política de rede do host."
    fi

    if ss -lntp 2>/dev/null | grep -q ":${HTTPS_PORT}"; then
        log "Porta ${HTTPS_PORT} (HTTPS) confirmada em escuta no Nginx."
    else
        warn "Porta ${HTTPS_PORT} ainda não apareceu em escuta via ss."
    fi
}

# ===========================================================================
# STEP 5: Preparar banco de dados SQLite (tabelas e permissões)
# ===========================================================================
step_5_prepare_database() {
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

    local migrations_dir="${REPO_DIR}/database/migrations"
    [[ -d "${migrations_dir}" ]] || { echo "Diretório de migrações não encontrado em ${migrations_dir}."; return 1; }

    local has_migrations_table
    has_migrations_table="$(sqlite3 "${DB_FILE}" "SELECT count(*) FROM sqlite_master WHERE type='table' AND name='schema_migrations';" 2>/dev/null || echo 0)"

    local applied_count=0
    local mig_file
    for mig_file in $(find "${migrations_dir}" -maxdepth 1 -type f -name '*.sql' | sort); do
        local mig_name
        mig_name="$(basename "${mig_file}" .sql)"

        local already_applied="0"
        if [[ "${has_migrations_table}" == "1" ]]; then
            already_applied="$(sqlite3 "${DB_FILE}" "SELECT count(*) FROM schema_migrations WHERE version='${mig_name}';" 2>/dev/null || echo 0)"
        fi

        if [[ "${already_applied}" == "0" ]]; then
            log "Aplicando migração SQLite: ${mig_name}..."
            sqlite3 "${DB_FILE}" < "${mig_file}"
            sqlite3 "${DB_FILE}" "INSERT OR IGNORE INTO schema_migrations (version) VALUES ('${mig_name}');"
            has_migrations_table="1"
            applied_count=$((applied_count + 1))
        else
            log "Migração já aplicada (ignorada): ${mig_name}"
        fi
    done

    sqlite3 "${DB_FILE}" "PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;" >/dev/null

    chown "${DB_USER}:${DB_GROUP}" "${DB_DIR}"/opnserver.db*
    chmod 0660 "${DB_DIR}"/opnserver.db*

    local tables
    tables="$(sqlite3 "${DB_FILE}" '.tables')"
    [[ -n "${tables}" ]] || { echo "Nenhuma tabela encontrada em ${DB_FILE}."; return 1; }
    log "Banco SQLite pronto em ${DB_FILE} (${applied_count} migração(ões) aplicada(s)). Tabelas: ${tables}"
}

# ===========================================================================
# STEP 6: API e Painel Web (configura FastAPI e conecta frontend à API)
# ===========================================================================
step_6_setup_api_and_panel() {
    [[ -f "${DB_FILE}" ]] || { echo "Banco SQLite não encontrado em ${DB_FILE}."; return 1; }
    [[ -d "${REPO_DIR}/backend" ]] || { echo "Diretório ${REPO_DIR}/backend não encontrado."; return 1; }

    install -d -o root -g "${DB_GROUP}" -m 0755 "/opt/opnserver"
    log "Copiando código da API FastAPI para ${APP_DIR}..."
    rm -rf "${APP_DIR}"
    cp -a "${REPO_DIR}/backend" "${APP_DIR}"

    log "Criando virtualenv e instalando dependências Python..."
    python3 -m venv "${APP_DIR}/.venv"
    "${APP_DIR}/.venv/bin/pip" install --upgrade pip --quiet
    "${APP_DIR}/.venv/bin/pip" install --no-cache-dir -r "${APP_DIR}/requirements.txt" --quiet

    chown -R root:"${DB_GROUP}" "${APP_DIR}"
    chmod -R o-rwx "${APP_DIR}"

    install -d -o root -g "${DB_GROUP}" -m 0750 "${ENV_DIR}"
    local session_secret
    session_secret="$(openssl rand -hex 32)"
    cat > "${ENV_FILE}" <<EOF
OPNSERVER_DB_PATH=${DB_FILE}
OPNSERVER_HOST=${LISTEN_HOST}
OPNSERVER_PORT=${LISTEN_PORT}
OPNSERVER_SESSION_SECRET=${session_secret}
EOF
    chown root:"${DB_GROUP}" "${ENV_FILE}"
    chmod 0640 "${ENV_FILE}"

    if [[ -f "${REPO_DIR}/system/authd/opnserver-authd.py" && -d "${REPO_DIR}/system/authd/opnauthd" && -f "${REPO_DIR}/system/systemd/opnserver-authd.service" ]]; then
        log "Instalando daemon privilegiado modular (opnserver-authd)..."
        if [[ -f "${REPO_DIR}/system/pam/opnserver" ]]; then
            install -o root -g root -m 0644 "${REPO_DIR}/system/pam/opnserver" "/etc/pam.d/opnserver"
        fi
        # Pré-validação de sintaxe e registro de handlers antes de instalar
        python3 -m compileall -q "${REPO_DIR}/system/authd/opnauthd" "${REPO_DIR}/system/authd/opnserver-authd.py"
        PYTHONPATH="${REPO_DIR}/system/authd" python3 -c "from opnauthd.handlers import register_all_handlers; register_all_handlers()"

        install -d -o root -g root -m 0755 "/usr/local/libexec"
        install -d -o root -g root -m 0750 "/usr/local/lib/opnserver-authd"
        rm -rf "/usr/local/lib/opnserver-authd/opnauthd"
        cp -a "${REPO_DIR}/system/authd/opnauthd" "/usr/local/lib/opnserver-authd/opnauthd"
        chown -R root:root "/usr/local/lib/opnserver-authd"
        find "/usr/local/lib/opnserver-authd" -type d -exec chmod 0750 {} +
        find "/usr/local/lib/opnserver-authd" -type f -exec chmod 0640 {} +

        install -o root -g root -m 0750 "${REPO_DIR}/system/authd/opnserver-authd.py" "/usr/local/libexec/opnserver-authd.py"
        install -o root -g root -m 0644 "${REPO_DIR}/system/systemd/opnserver-authd.service" "/etc/systemd/system/opnserver-authd.service"
        systemctl daemon-reload
        systemctl enable opnserver-authd.service
        systemctl restart opnserver-authd.service
    fi

    log "Configurando serviço systemd (${SERVICE_NAME})..."
    cat > "${SERVICE_FILE}" <<EOF
[Unit]
Description=OPNServer FastAPI Backend
After=network.target opnserver-authd.service
StartLimitIntervalSec=60
StartLimitBurst=10

[Service]
Type=simple
User=${API_USER}
Group=${DB_GROUP}
WorkingDirectory=${APP_DIR}
EnvironmentFile=${ENV_FILE}
# Mantido explicitamente com --workers 1 pois _ACTIVE_TERMINAL_PIDS, jobs do Explorer
# e o worker de logonHours mantêm estado em memória no processo FastAPI.
ExecStart=${APP_DIR}/.venv/bin/uvicorn app.main:app --host \${OPNSERVER_HOST} --port \${OPNSERVER_PORT} --workers 1
Restart=always
RestartSec=3
LimitNOFILE=65536
MemoryHigh=384M
MemoryMax=512M

NoNewPrivileges=yes
PrivateTmp=yes
ProtectSystem=strict
ProtectHome=no
ReadWritePaths=${DB_DIR} -/home/${LOCAL_ADMIN_USER} -/srv/shares -/var/lib/samba/sysvol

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
    log "API FastAPI ativa (${LISTEN_HOST}:${LISTEN_PORT}): ${health_local}"

    local health_proxy
    health_proxy="$(curl -kfsS "https://127.0.0.1:${HTTPS_PORT}/api/health")"
    log "Frontend conectado à API via Nginx HTTPS (:${HTTPS_PORT}/api/health): ${health_proxy}"
}

# ===========================================================================
# STEP 7: Criar grupo opnadmin e usuário administrador local no Ubuntu (opnserver)
# ===========================================================================
generate_initial_password() {
    if command -v python3 >/dev/null 2>&1; then
        python3 - <<'PY'
import secrets

upper = "ABCDEFGHJKMNPQRSTUVWXYZ"
lower = "abcdefghjkmnpqrstuvwxyz"
digits = "23456789"
pool = upper + lower + digits

chars = [
    secrets.choice(upper),
    secrets.choice(lower),
    secrets.choice(digits),
]
chars.extend(secrets.choice(pool) for _ in range(7))
secrets.SystemRandom().shuffle(chars)
print("".join(chars))
PY
    else
        local p_up p_lo p_dg p_rest
        p_up="$(tr -dc 'ABCDEFGHJKMNPQRSTUVWXYZ' </dev/urandom | head -c 1)"
        p_lo="$(tr -dc 'abcdefghjkmnpqrstuvwxyz' </dev/urandom | head -c 1)"
        p_dg="$(tr -dc '23456789' </dev/urandom | head -c 1)"
        p_rest="$(tr -dc 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789' </dev/urandom | head -c 7)"
        printf '%s%s%s%s\n' "${p_up}" "${p_lo}" "${p_dg}" "${p_rest}"
    fi
}

step_7_create_local_admin() {
    if ! getent group "${LOCAL_ADMIN_GROUP}" >/dev/null 2>&1; then
        log "Criando grupo restrito '${LOCAL_ADMIN_GROUP}' no Ubuntu..."
        groupadd "${LOCAL_ADMIN_GROUP}"
    else
        log "Grupo restrito '${LOCAL_ADMIN_GROUP}' já existe no sistema."
    fi

    if id -u "${LOCAL_ADMIN_USER}" >/dev/null 2>&1; then
        log "Usuário local '${LOCAL_ADMIN_USER}' já existe no sistema."
        usermod -g "${LOCAL_ADMIN_GROUP}" "${LOCAL_ADMIN_USER}"
    else
        log "Criando usuário local '${LOCAL_ADMIN_USER}' vinculado ao grupo '${LOCAL_ADMIN_GROUP}'..."
        useradd -m -g "${LOCAL_ADMIN_GROUP}" -s /bin/bash -c "OPNServer Local Administrator" "${LOCAL_ADMIN_USER}"
    fi

    [[ -n "${LOCAL_ADMIN_PASS}" ]] || {
        echo "Senha inicial não foi gerada em memória."
        return 1
    }
    printf '%s:%s\n' "${LOCAL_ADMIN_USER}" "${LOCAL_ADMIN_PASS}" | chpasswd

    if id -nG "${LOCAL_ADMIN_USER}" | tr ' ' '\n' | grep -qx "sudo"; then
        gpasswd -d "${LOCAL_ADMIN_USER}" sudo >/dev/null 2>&1 || true
        log "Usuário '${LOCAL_ADMIN_USER}' removido do grupo 'sudo' (acesso restrito ao grupo '${LOCAL_ADMIN_GROUP}')."
    fi
    log "Usuário '${LOCAL_ADMIN_USER}' vinculado ao grupo restrito '${LOCAL_ADMIN_GROUP}' (sem acesso sudo)."

    local admin_home="/home/${LOCAL_ADMIN_USER}"
    install -d -o "${LOCAL_ADMIN_USER}" -g "${DB_GROUP}" -m 0750 "${admin_home}"
    local folder_name
    for folder_name in "Área de Trabalho" "Documentos" "Downloads" "Imagens" "Vídeos"; do
        local target_dir="${admin_home}/${folder_name}"
        if [[ ! -d "${target_dir}" ]]; then
            install -d -o "${LOCAL_ADMIN_USER}" -g "${DB_GROUP}" -m 2775 "${target_dir}"
        else
            chown "${LOCAL_ADMIN_USER}:${DB_GROUP}" "${target_dir}"
            chmod 2775 "${target_dir}"
        fi
    done
    log "Pastas nativas do usuário preparadas em ${admin_home} (arquivos existentes preservados)."

    install -d -o root -g "${LOCAL_ADMIN_GROUP}" -m 2770 "/srv/shares"
    if command -v setfacl >/dev/null 2>&1; then
        setfacl -m "g:${LOCAL_ADMIN_GROUP}:rwx,d:g:${LOCAL_ADMIN_GROUP}:rwx,u:${API_USER}:rwx,d:u:${API_USER}:rwx" "/srv/shares" || true
        if [[ -d "/var/lib/samba/sysvol" ]]; then
            setfacl -m "g:${LOCAL_ADMIN_GROUP}:rx,u:${API_USER}:rx" "/var/lib/samba" || true
            setfacl -R -m "g:${LOCAL_ADMIN_GROUP}:rwx,d:g:${LOCAL_ADMIN_GROUP}:rwx,u:${API_USER}:rwx,d:u:${API_USER}:rwx" "/var/lib/samba/sysvol" || true
        fi
    fi
    log "Diretório padrão de compartilhamentos /srv/shares configurado para o grupo '${LOCAL_ADMIN_GROUP}'."

    if systemctl is-active --quiet "${SERVICE_NAME}"; then
        systemctl restart "${SERVICE_NAME}"
    fi

    log "Usuário administrador local '${LOCAL_ADMIN_USER}' configurado com sucesso."
}

# ===========================================================================
# Verificação de integridade dos componentes para compor o log e resumo
# ===========================================================================
add_verify_row() {
    local label="$1"
    local status="$2"
    local detail="$3"
    VERIFY_REPORT+="$(printf '  [%-7s] %-38s %s\n' "${status}" "${label}" "${detail}")"$'\n'
}

collect_verification_report() {
    VERIFY_REPORT=""

    if command -v git >/dev/null 2>&1; then
        add_verify_row "Git" "OK" "$(git --version)"
    else
        add_verify_row "Git" "ERRO" "Não instalado"
    fi

    if systemctl is-active --quiet nginx && [[ -f "${WEB_ROOT}/index.html" ]]; then
        add_verify_row "Webserver Nginx (:8001 HTTPS)" "OK" "$(nginx -v 2>&1)"
    else
        add_verify_row "Webserver Nginx (:8001 HTTPS)" "ERRO" "Inativo ou index.html ausente"
    fi

    if [[ -f "${SSL_CERT}" && -f "${SSL_KEY}" ]]; then
        add_verify_row "Certificado SSL" "OK" "${SSL_CERT}"
    else
        add_verify_row "Certificado SSL" "ERRO" "Ausente em ${SSL_DIR}"
    fi

    if [[ -f "${DB_FILE}" ]] && command -v sqlite3 >/dev/null 2>&1; then
        local tables_cnt
        tables_cnt="$(sqlite3 "${DB_FILE}" "SELECT count(*) FROM sqlite_master WHERE type='table';" 2>/dev/null || echo 0)"
        add_verify_row "Banco SQLite" "OK" "${DB_FILE} (${tables_cnt} tabelas)"
    else
        add_verify_row "Banco SQLite" "ERRO" "Banco ausente"
    fi

    if systemctl is-active --quiet "${SERVICE_NAME}" && curl -kfsS "https://127.0.0.1:${HTTPS_PORT}/api/health" >/dev/null 2>&1; then
        add_verify_row "API FastAPI + Proxy /api/" "OK" "${LISTEN_HOST}:${LISTEN_PORT} -> :${HTTPS_PORT}/api/"
    else
        add_verify_row "API FastAPI + Proxy /api/" "ERRO" "Serviço inativo ou sem resposta no healthcheck"
    fi

    if systemctl is-active --quiet opnserver-authd.service && [[ -S /run/opnserver-auth/auth.sock ]]; then
        add_verify_row "Daemon PAM (opnserver-authd)" "OK" "Ativo (/run/opnserver-auth/auth.sock)"
    else
        add_verify_row "Daemon PAM (opnserver-authd)" "ERRO" "Serviço inativo ou socket ausente"
    fi

    if [[ -f "${ENV_FILE}" ]] && grep -q '^OPNSERVER_SESSION_SECRET=.\+' "${ENV_FILE}"; then
        add_verify_row "Segredo de Sessão (HMAC)" "OK" "OPNSERVER_SESSION_SECRET configurado"
    else
        add_verify_row "Segredo de Sessão (HMAC)" "ATENCAO" "OPNSERVER_SESSION_SECRET ausente em ${ENV_FILE}"
    fi

    if id -u "${LOCAL_ADMIN_USER}" >/dev/null 2>&1 \
        && id -nG "${LOCAL_ADMIN_USER}" | tr ' ' '\n' | grep -qx "${LOCAL_ADMIN_GROUP}" \
        && ! id -nG "${LOCAL_ADMIN_USER}" | tr ' ' '\n' | grep -qx "sudo"; then
        add_verify_row "Usuário Local Ubuntu" "OK" "${LOCAL_ADMIN_USER} (grupo restrito ${LOCAL_ADMIN_GROUP}, sem sudo)"
    elif id -u "${LOCAL_ADMIN_USER}" >/dev/null 2>&1; then
        add_verify_row "Usuário Local Ubuntu" "ATENCAO" "${LOCAL_ADMIN_USER} fora de ${LOCAL_ADMIN_GROUP} ou ainda no grupo sudo"
    else
        add_verify_row "Usuário Local Ubuntu" "ERRO" "Usuário ${LOCAL_ADMIN_USER} não encontrado"
    fi
}

# ===========================================================================
# STEP 8: Registrar tudo em /var/log/install_opnserver_<data_hora>.log
# ===========================================================================
step_8_write_log() {
    collect_verification_report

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
        echo "URL do Painel  : https://${server_ip_display}:${HTTPS_PORT}"
        echo "API Interna    : http://${LISTEN_HOST}:${LISTEN_PORT}"
        echo ""
        echo "--------------------------------------------------------------------------"
        echo " 1. STATUS DAS ETAPAS (STEP 1 a STEP 7)"
        echo "--------------------------------------------------------------------------"
        for s in 1 2 3 4 5 6 7; do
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
        echo " 2. VERIFICAÇÃO DE COMPONENTES INSTALADOS"
        echo "--------------------------------------------------------------------------"
        printf '%s' "${VERIFY_REPORT}"
        echo ""
        echo "--------------------------------------------------------------------------"
        echo " 3. VERSÕES DE SOFTWARE"
        echo "--------------------------------------------------------------------------"
        echo "git      : $(git --version 2>/dev/null || echo 'não instalado')"
        echo "nginx    : $(nginx -v 2>&1 || echo 'não instalado')"
        echo "openssl  : $(openssl version 2>/dev/null || echo 'não instalado')"
        echo "sqlite3  : $(sqlite3 --version 2>/dev/null || echo 'não instalado')"
        echo "python3  : $(python3 --version 2>/dev/null || echo 'não instalado')"
        echo "curl     : $(curl --version 2>/dev/null | head -n1 || echo 'não instalado')"
        echo ""
        echo "--------------------------------------------------------------------------"
        echo " 4. LOG DETALHADO DA EXECUÇÃO"
        echo "--------------------------------------------------------------------------"
        cat "${DETAIL_LOG}"
    } > "${LOG_FILE}"

    chmod 0644 "${LOG_FILE}"

    local desktop_dir="/home/${LOCAL_ADMIN_USER}/Área de Trabalho"
    if [[ -d "${desktop_dir}" ]]; then
        cp -f "${LOG_FILE}" "${desktop_dir}/log-install.txt"
        chown "${LOCAL_ADMIN_USER}:${DB_GROUP}" "${desktop_dir}/log-install.txt"
        chmod 0644 "${desktop_dir}/log-install.txt"
    fi

    rm -f "${DETAIL_LOG}"
}

# ---------------------------------------------------------------------------
# Execução sequencial oficial (1 a 9)
# ---------------------------------------------------------------------------
run_step 1 "Instalação de dependências (Git, Nginx, Python e SQLite)" step_1_install_dependencies
run_step 2 "Clonagem e preparação do projeto" step_2_clone_project
run_step 3 "Configuração do webserver (SSL, arquivos e permissões)" step_3_configure_webserver
run_step 4 "Configurações de rede (porta 8001 HTTPS e 8000 API interna)" step_4_configure_network
run_step 5 "Preparação do banco de dados SQLite (tabelas e ajustes)" step_5_prepare_database
run_step 6 "API e Painel Web (FastAPI conectado ao frontend)" step_6_setup_api_and_panel
LOCAL_ADMIN_PASS="$(generate_initial_password)"
run_step 7 "Criação do usuário administrador local (${LOCAL_ADMIN_USER})" step_7_create_local_admin

STEP_NAME[8]="Registro de log em ${LOG_FILE}"
if step_8_write_log; then
    STEP_STATUS[8]="OK"
else
    STEP_STATUS[8]="ERRO"
    HAS_ERROR=1
    printf '[ERRO] Falha ao gravar o log em %s.\n' "${LOG_FILE}" >&2
fi

# ===========================================================================
# STEP 9: Resumo na tela e status da instalação
# ===========================================================================
FINAL_IP="${SERVER_IP:-$(hostname -I 2>/dev/null | awk '{print $1}')}"
[[ -n "${FINAL_IP}" ]] || FINAL_IP="127.0.0.1"

echo ""
echo "=========================================================================="
echo " RESUMO DA INSTALAÇÃO — OPNServer"
echo "=========================================================================="
for s in 1 2 3 4 5 6 7 8; do
    printf '  STEP %d [%-7s] %s\n' "${s}" "${STEP_STATUS[${s}]:-NAO EXEC}" "${STEP_NAME[${s}]:-}"
done
echo "--------------------------------------------------------------------------"

if [[ "${HAS_ERROR}" -ne 0 ]]; then
    echo " STATUS FINAL : ERRO"
    echo " Ocorreram falhas durante a instalação. Verifique os passos com [ERRO]:"
    for s in 1 2 3 4 5 6 7 8; do
        if [[ "${STEP_STATUS[${s}]:-}" == "ERRO" ]]; then
            echo "   -> Problema no STEP ${s}: ${STEP_NAME[${s}]:-}"
        fi
    done
    echo " Revise o log completo em: ${LOG_FILE}"
    echo "=========================================================================="
    exit 1
elif [[ "${HAS_WARNING}" -ne 0 ]]; then
    echo " STATUS FINAL : ATENCAO (revise o log para verificar os avisos)"
    for s in 1 2 3 4 5 6 7 8; do
        if [[ "${STEP_STATUS[${s}]:-}" == "ATENCAO" ]]; then
            echo "   -> Atenção no STEP ${s}: ${STEP_NAME[${s}]:-}"
        fi
    done
    echo " Painel Web   : https://${FINAL_IP}:${HTTPS_PORT}"
    echo " API Interna  : http://${LISTEN_HOST}:${LISTEN_PORT}"
    echo " Usuário      : ${LOCAL_ADMIN_USER}"
    echo " Senha        : ${LOCAL_ADMIN_PASS}"
    echo " Log completo : ${LOG_FILE}"
    echo "=========================================================================="
    exit 0
else
    echo " STATUS FINAL : SUCESSO"
    echo " OPNServer instalado e validado com sucesso!"
    echo " Painel Web   : https://${FINAL_IP}:${HTTPS_PORT}"
    echo " API Interna  : http://${LISTEN_HOST}:${LISTEN_PORT} (via Nginx /api/)"
    echo " Usuário      : ${LOCAL_ADMIN_USER}"
    echo " Senha        : ${LOCAL_ADMIN_PASS}"
    echo " Log completo : ${LOG_FILE}"
    echo "=========================================================================="
    exit 0
fi
