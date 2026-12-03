#!/usr/bin/env bash
#
# OPNServer - Script de implantação/atualização do Frontend em produção (Ubuntu Server 26.04)
# Pré-requisito: Nginx instalado e configurado via setup-start.sh
# 1. Verifica pré-requisitos (Nginx e Git)
# 2. Clona o repositório https://github.com/andrelinooficial/opnserver-latest.git
# 3. Move o conteúdo atual de /var/www/html para /var/www/backups/bkp-YYYY-MM-DD_HH-MM-SS
# 4. Copia o diretório app/ (dist pronta para produção) para /var/www/html/
# 5. Ajusta permissões e recarrega o Nginx
#
set -Eeuo pipefail

export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:${PATH:-}"

REPO_URL="https://github.com/andrelinooficial/opnserver-latest.git"
REPO_DIR="/opt/opnserver-latest"
WEB_ROOT="/var/www/html"
BACKUP_ROOT="/var/www/backups"
TIMESTAMP="$(date '+%Y-%m-%d_%H-%M-%S')"
BACKUP_DIR="${BACKUP_ROOT}/bkp-${TIMESTAMP}"

log()  { printf '[OPNServer] %s\n' "$*"; }
fail() { printf '[ERRO] %s\n' "$*" >&2; exit 1; }

# ----------------------------------------------------------
# 0. Verificação de privilégios e sistema operacional
# ----------------------------------------------------------
[[ "${EUID}" -eq 0 ]] || fail "Execute este script como root (ex.: sudo bash setup-frontend.sh)."

if [[ -r /etc/os-release ]]; then
    # shellcheck disable=SC1091
    . /etc/os-release
    if [[ "${ID:-}" != "ubuntu" ]]; then
        log "Aviso: distribuição detectada (${PRETTY_NAME:-desconhecida}). Este script foi preparado para Ubuntu Server 26.04."
    fi
fi

# ----------------------------------------------------------
# 1. Verificar pré-requisitos (Nginx configurado + Git)
# ----------------------------------------------------------
command -v nginx >/dev/null 2>&1 || fail "Nginx não encontrado. Execute primeiro o script setup-start.sh."

if ! command -v git >/dev/null 2>&1; then
    log "Git não encontrado. Instalando git e ca-certificates..."
    export DEBIAN_FRONTEND=noninteractive
    apt-get update -qq
    apt-get install -y --no-install-recommends git ca-certificates
fi

# ----------------------------------------------------------
# 2. Clonar o repositório oficial
# ----------------------------------------------------------
if [[ -d "${REPO_DIR}" ]]; then
    log "Diretório ${REPO_DIR} já existe. Movendo para backup antes de clonar..."
    mkdir -p "${BACKUP_ROOT}"
    mv "${REPO_DIR}" "${BACKUP_ROOT}/repo-bkp-${TIMESTAMP}"
fi

log "Clonando repositório ${REPO_URL} em ${REPO_DIR}..."
git clone --depth 1 "${REPO_URL}" "${REPO_DIR}"

APP_SRC_DIR="${REPO_DIR}/app"
[[ -d "${APP_SRC_DIR}" ]] || fail "Diretório 'app' não encontrado em ${REPO_DIR}."
[[ -f "${APP_SRC_DIR}/index.html" ]] || fail "Arquivo 'index.html' não encontrado em ${APP_SRC_DIR}."

# ----------------------------------------------------------
# 3. Mover conteúdo atual de /var/www/html para /var/www/backups/bkp-data-hora
# ----------------------------------------------------------
mkdir -p "${BACKUP_ROOT}" "${WEB_ROOT}"

if [[ -n "$(find "${WEB_ROOT}" -mindepth 1 -maxdepth 1 -print -quit)" ]]; then
    log "Movendo conteúdo atual de ${WEB_ROOT} para ${BACKUP_DIR}..."
    mkdir -p "${BACKUP_DIR}"
    find "${WEB_ROOT}" -mindepth 1 -maxdepth 1 -exec mv -t "${BACKUP_DIR}" -- {} +
    log "Backup concluído em ${BACKUP_DIR}."
else
    log "Nenhum conteúdo anterior encontrado em ${WEB_ROOT}. Nenhum backup necessário."
fi

# ----------------------------------------------------------
# 4. Copiar conteúdo de app/ para /var/www/html/
# ----------------------------------------------------------
log "Copiando aplicação de produção (${APP_SRC_DIR}) para ${WEB_ROOT}/..."
cp -a "${APP_SRC_DIR}/." "${WEB_ROOT}/"

if getent group www-data >/dev/null 2>&1; then
    chown -R root:www-data "${WEB_ROOT}"
else
    chown -R root:root "${WEB_ROOT}"
fi
find "${WEB_ROOT}" -type d -exec chmod 755 {} +
find "${WEB_ROOT}" -type f -exec chmod 644 {} +

# ----------------------------------------------------------
# 5. Validar e recarregar Nginx
# ----------------------------------------------------------
log "Validando configuração do Nginx..."
nginx -t

if systemctl is-active --quiet nginx; then
    systemctl reload nginx
else
    systemctl start nginx
fi

SERVER_IP="$(hostname -I | awk '{print $1}')"
if [[ -z "${SERVER_IP}" ]]; then
    SERVER_IP="127.0.0.1"
fi

echo ""
echo "=========================================================="
echo "       OPNServer - FRONTEND IMPLANTADO COM SUCESSO"
echo "=========================================================="
echo ""
echo " Acesse o OPNServer pelo navegador:"
echo " HTTPS: https://${SERVER_IP}:8001"
echo ""
echo " Repositório clonado em: ${REPO_DIR}"
echo " Próximos passos (SQLite e Backend):"
echo "   cd ${REPO_DIR}/installer/scripts"
echo "   sudo bash setup-sqlite.sh"
echo "   sudo bash setup-backend.sh"
echo ""
echo "=========================================================="
