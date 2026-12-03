#!/usr/bin/env bash
#
# OPNServer - Script inicial de preparação do servidor e configuração do Nginx (Ubuntu Server 26.04)
# 1. Verifica/instala Nginx, Git, OpenSSL e ca-certificates
# 2. Prepara os diretórios base (/var/www/html, /var/www/backups, /etc/nginx/ssl)
# 3. Gera certificado SSL autoassinado (caso não exista)
# 4. Configura o Nginx como proxy reverso HTTPS na porta 8001 (/api/ -> 127.0.0.1:8000)
# 5. Valida, habilita e inicia o serviço Nginx (e libera porta 8001 no UFW, se ativo)
#
set -Eeuo pipefail

export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:${PATH:-}"

WEB_ROOT="/var/www/html"
BACKUP_ROOT="/var/www/backups"

SSL_DIR="/etc/nginx/ssl"
SSL_CERT="${SSL_DIR}/opnserver.crt"
SSL_KEY="${SSL_DIR}/opnserver.key"

NGINX_SITE="/etc/nginx/sites-available/opnserver"
NGINX_LINK="/etc/nginx/sites-enabled/opnserver"

log()  { printf '[OPNServer] %s\n' "$*"; }
fail() { printf '[ERRO] %s\n' "$*" >&2; exit 1; }

# ----------------------------------------------------------
# 0. Verificação de privilégios e sistema operacional
# ----------------------------------------------------------
[[ "${EUID}" -eq 0 ]] || fail "Execute este script como root (ex.: sudo bash setup-start.sh)."

if [[ -r /etc/os-release ]]; then
    # shellcheck disable=SC1091
    . /etc/os-release
    if [[ "${ID:-}" != "ubuntu" ]]; then
        log "Aviso: distribuição detectada (${PRETTY_NAME:-desconhecida}). Este script foi preparado para Ubuntu Server 26.04."
    fi
fi

# ----------------------------------------------------------
# 1. Verificar se Nginx e dependências base estão instalados
# ----------------------------------------------------------
PACKAGES_TO_INSTALL=()

command -v nginx >/dev/null 2>&1 || PACKAGES_TO_INSTALL+=(nginx)
command -v git >/dev/null 2>&1 || PACKAGES_TO_INSTALL+=(git)
command -v openssl >/dev/null 2>&1 || PACKAGES_TO_INSTALL+=(openssl)
dpkg -s ca-certificates >/dev/null 2>&1 || PACKAGES_TO_INSTALL+=(ca-certificates)

if [[ "${#PACKAGES_TO_INSTALL[@]}" -gt 0 ]]; then
    log "Instalando pacotes necessários: ${PACKAGES_TO_INSTALL[*]}..."
    export DEBIAN_FRONTEND=noninteractive
    apt-get update -qq
    apt-get install -y --no-install-recommends "${PACKAGES_TO_INSTALL[@]}"
else
    log "Nginx, Git, OpenSSL e ca-certificates já estão instalados."
fi

# ----------------------------------------------------------
# 2. Preparar estrutura base de diretórios
# ----------------------------------------------------------
log "Preparando diretórios base (${WEB_ROOT}, ${BACKUP_ROOT}, ${SSL_DIR})..."
mkdir -p "${WEB_ROOT}" "${BACKUP_ROOT}" "${SSL_DIR}"
chmod 700 "${SSL_DIR}"

if getent group www-data >/dev/null 2>&1; then
    chown root:www-data "${WEB_ROOT}"
fi
chmod 755 "${WEB_ROOT}"

# ----------------------------------------------------------
# 3. Identificar IP do servidor e gerar certificado SSL
# ----------------------------------------------------------
SERVER_IP="$(hostname -I | awk '{print $1}')"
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
    log "Certificado HTTPS já existente em ${SSL_DIR}; mantendo arquivos atuais."
fi

# ----------------------------------------------------------
# 4. Configurar Nginx (HTTPS porta 8001 + proxy reverso /api/)
# ----------------------------------------------------------
log "Configurando virtual host Nginx em ${NGINX_SITE} (porta HTTPS 8001)..."

cat > "${NGINX_SITE}" <<EOF
server {
    listen 8001 ssl;
    listen [::]:8001 ssl;

    server_name _;

    root ${WEB_ROOT};
    index index.html;

    ssl_certificate ${SSL_CERT};
    ssl_certificate_key ${SSL_KEY};

    ssl_protocols TLSv1.2 TLSv1.3;

    access_log /var/log/nginx/opnserver-access.log;
    error_log /var/log/nginx/opnserver-error.log;

    location /api/ {
        proxy_pass http://127.0.0.1:8000;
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

# Desabilitar site padrão e habilitar site OPNServer
rm -f /etc/nginx/sites-enabled/default
ln -sfn "${NGINX_SITE}" "${NGINX_LINK}"

# ----------------------------------------------------------
# 5. Validar e iniciar Nginx
# ----------------------------------------------------------
log "Validando configuração do Nginx..."
nginx -t

log "Habilitando inicialização automática do Nginx..."
systemctl enable nginx

log "Reiniciando Nginx..."
systemctl restart nginx

if ! systemctl is-active --quiet nginx; then
    fail "O Nginx não iniciou corretamente."
fi

# ----------------------------------------------------------
# 6. Liberar firewall UFW, se estiver ativo
# ----------------------------------------------------------
if command -v ufw >/dev/null 2>&1 && ufw status | grep -q "Status: active"; then
    ufw allow 8001/tcp
    log "Porta TCP 8001 liberada no UFW."
fi

log "Ambiente Nginx preparado com sucesso!"
log "Próximos passos:"
log "  1. sudo bash setup-frontend.sh"
log "  2. sudo bash setup-sqlite.sh"
log "  3. sudo bash setup-backend.sh"
