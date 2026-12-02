#!/usr/bin/env bash

# ==========================================================
# OPNServer Alpha 0.1
# Instalador / Atualizador do Frontend
# Sistema: Ubuntu Server 26.04
# Web Server: Nginx
# Acesso: HTTPS - Porta 8001
# ==========================================================

set -Eeuo pipefail

export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:${PATH:-}"

REPO_URL="https://github.com/andrelinooficial/opnserver-alpha-0.1.git"
WEB_ROOT="/var/www/html"

SSL_DIR="/etc/nginx/ssl"
SSL_CERT="${SSL_DIR}/opnserver.crt"
SSL_KEY="${SSL_DIR}/opnserver.key"

NGINX_SITE="/etc/nginx/sites-available/opnserver"
NGINX_LINK="/etc/nginx/sites-enabled/opnserver"

# ----------------------------------------------------------
# Funções
# ----------------------------------------------------------

log() {
    echo -e "\n[OPNServer] $1"
}

fail() {
    echo -e "\n[ERRO] $1" >&2
    exit 1
}

# ----------------------------------------------------------
# Verificar privilégios
# ----------------------------------------------------------

if [[ "$EUID" -ne 0 ]]; then
    fail "Execute o script como root: sudo ./setup-frontend-nginx.sh"
fi

# ----------------------------------------------------------
# Verificar sistema operacional
# ----------------------------------------------------------

if [[ ! -f /etc/os-release ]]; then
    fail "Não foi possível identificar o sistema operacional."
fi

source /etc/os-release

if [[ "$ID" != "ubuntu" ]]; then
    fail "Este instalador foi preparado para Ubuntu Server."
fi

# ----------------------------------------------------------
# Instalar dependências
# ----------------------------------------------------------

log "Atualizando pacotes do sistema..."

apt-get update

log "Verificando Nginx e dependências..."

apt-get install -y nginx git openssl ca-certificates

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LOCAL_DIST_DIR="${SCRIPT_DIR}/../../frontend/dist"

# ----------------------------------------------------------
# Obter arquivos do frontend (dist local ou GitHub Alpha 0.1)
# ----------------------------------------------------------

TMP_DIR=$(mktemp -d)

cleanup() {
    rm -rf "$TMP_DIR"
}

trap cleanup EXIT

if [[ -f "${LOCAL_DIST_DIR}/index.html" ]]; then
    log "Usando build local em ${LOCAL_DIST_DIR}..."
    FRONTEND_SRC="$LOCAL_DIST_DIR"
else
    log "Baixando frontend OPNServer do GitHub..."
    git clone --depth 1 "$REPO_URL" "$TMP_DIR/repository"

    if [[ ! -f "$TMP_DIR/repository/index.html" ]]; then
        fail "index.html não encontrado no projeto GitHub."
    fi
    FRONTEND_SRC="$TMP_DIR/repository"
fi

# ----------------------------------------------------------
# Preparar diretório web
# ----------------------------------------------------------

log "Preparando diretório /var/www/html..."

mkdir -p "$WEB_ROOT"

# Remove o conteúdo padrão e arquivos da versão anterior.
find "$WEB_ROOT" -mindepth 1 -maxdepth 1 -exec rm -rf -- {} +

# Copiar frontend
cp -a "${FRONTEND_SRC}/." "$WEB_ROOT/"

# Permissões
chown -R root:www-data "$WEB_ROOT"

find "$WEB_ROOT" -type d -exec chmod 755 {} +
find "$WEB_ROOT" -type f -exec chmod 644 {} +

# ----------------------------------------------------------
# Identificar IP do servidor
# ----------------------------------------------------------

SERVER_IP=$(hostname -I | awk '{print $1}')

if [[ -z "$SERVER_IP" ]]; then
    SERVER_IP="127.0.0.1"
fi

# ----------------------------------------------------------
# Gerar certificado SSL
# ----------------------------------------------------------

log "Gerando certificado HTTPS..."

mkdir -p "$SSL_DIR"
chmod 700 "$SSL_DIR"

openssl req -x509 -nodes -days 825 \
    -newkey rsa:3072 \
    -keyout "$SSL_KEY" \
    -out "$SSL_CERT" \
    -subj "/CN=OPNServer" \
    -addext "subjectAltName=IP:${SERVER_IP},DNS:localhost"

chmod 600 "$SSL_KEY"
chmod 644 "$SSL_CERT"

# ----------------------------------------------------------
# Configurar Nginx
# ----------------------------------------------------------

log "Configurando Nginx na porta HTTPS 8001..."

cat > "$NGINX_SITE" <<EOF
server {
    listen 8001 ssl;
    listen [::]:8001 ssl;

    server_name _;

    root /var/www/html;
    index index.html;

    ssl_certificate $SSL_CERT;
    ssl_certificate_key $SSL_KEY;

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

# Desabilitar site padrão
rm -f /etc/nginx/sites-enabled/default

# Habilitar OPNServer
ln -sfn "$NGINX_SITE" "$NGINX_LINK"

# ----------------------------------------------------------
# Validar e iniciar Nginx
# ----------------------------------------------------------

log "Validando configuração do Nginx..."

nginx -t

log "Habilitando inicialização automática..."

systemctl enable nginx

log "Reiniciando Nginx..."

systemctl restart nginx

if ! systemctl is-active --quiet nginx; then
    fail "O Nginx não iniciou corretamente."
fi

# ----------------------------------------------------------
# Liberar firewall UFW, se estiver ativo
# ----------------------------------------------------------

if command -v ufw >/dev/null 2>&1 && ufw status | grep -q "Status: active"; then
    ufw allow 8001/tcp
    log "Porta TCP 8001 liberada no UFW."
fi

# ----------------------------------------------------------
# Finalização
# ----------------------------------------------------------

echo ""
echo "=========================================================="
echo "       OPNServer Alpha 0.1 - INSTALAÇÃO CONCLUÍDA"
echo "=========================================================="
echo ""
echo " Acesse o OPNServer pelo navegador:"
echo ""
echo " HTTPS: https://${SERVER_IP}:8001"
echo ""
echo " Certificado SSL: AUTOASSINADO"
echo " Serviço Nginx: ATIVO"
echo " Inicialização automática: HABILITADA"
echo ""
echo " ATENÇÃO: O navegador poderá apresentar um aviso"
echo " de segurança devido ao certificado autoassinado."
echo ""
echo "=========================================================="
