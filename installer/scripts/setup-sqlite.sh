#!/usr/bin/env bash
#
# OPNServer - Script de preparação e segurança do banco SQLite (Ubuntu Server 26.04)
#
set -Eeuo pipefail

SERVICE_USER="dbopnserver"
SERVICE_GROUP="dbopnserver"
DB_DIR="/var/lib/opnserver"
DB_FILE="${DB_DIR}/opnserver.db"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MIGRATION_FILE="${SCRIPT_DIR}/../../database/migrations/001_initial_schema.sql"

log()  { printf '[OPNServer] %s\n' "$*"; }
fail() { printf '[ERRO] %s\n' "$*" >&2; exit 1; }

# 1. Verificação de privilégios e sistema operacional
[[ "${EUID}" -eq 0 ]] || fail "Execute este script como root (ex.: sudo bash setup-sqlite.sh)."

if [[ -r /etc/os-release ]]; then
    . /etc/os-release
    if [[ "${ID:-}" != "ubuntu" ]]; then
        log "Aviso: distribuição detectada (${PRETTY_NAME:-desconhecida}). Este script foi preparado para Ubuntu Server 26.04."
    fi
fi

# 2. Verificar se o SQLite está instalado; caso contrário, instalar apenas o mínimo necessário
if command -v sqlite3 >/dev/null 2>&1 && dpkg -s libsqlite3-0 >/dev/null 2>&1; then
    log "SQLite já está instalado: $(sqlite3 --version)"
else
    log "SQLite não encontrado. Instalando pacotes mínimos (sqlite3 e libsqlite3-0)..."
    export DEBIAN_FRONTEND=noninteractive
    apt-get update -qq
    apt-get install -y --no-install-recommends sqlite3 libsqlite3-0
    log "SQLite instalado: $(sqlite3 --version)"
fi

# 3. Criar usuário dedicado sem acesso interativo (privilégio mínimo)
if ! getent group "${SERVICE_GROUP}" >/dev/null 2>&1; then
    log "Criando grupo de sistema '${SERVICE_GROUP}'..."
    groupadd --system "${SERVICE_GROUP}"
fi

if ! id -u "${SERVICE_USER}" >/dev/null 2>&1; then
    log "Criando usuário de sistema '${SERVICE_USER}' (sem login shell)..."
    useradd --system \
        --gid "${SERVICE_GROUP}" \
        --home-dir "${DB_DIR}" \
        --shell /usr/sbin/nologin \
        --comment "OPNServer Backend Service" \
        "${SERVICE_USER}"
fi

# 4. Criar diretório de dados com permissões restritas
log "Configurando diretório seguro em ${DB_DIR}..."
install -d -o "${SERVICE_USER}" -g "${SERVICE_GROUP}" -m 0750 "${DB_DIR}"

# 5. Criar/atualizar schema inicial de forma idempotente
if [[ -f "${MIGRATION_FILE}" ]]; then
    log "Aplicando migração ${MIGRATION_FILE}..."
    sqlite3 "${DB_FILE}" < "${MIGRATION_FILE}"
else
    log "Arquivo de migração externo não encontrado; aplicando schema inicial embutido..."
    sqlite3 "${DB_FILE}" <<'SQL'
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS schema_migrations (
    version TEXT PRIMARY KEY,
    applied_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS app_settings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    key TEXT NOT NULL UNIQUE,
    value TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'general',
    updated_by TEXT,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS user_preferences (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ad_username TEXT NOT NULL UNIQUE,
    wallpaper_url TEXT NOT NULL DEFAULT '/images/background.jpg',
    theme_mode TEXT NOT NULL DEFAULT 'light',
    desktop_layout_json TEXT,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS provisioning_state (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    ad_provisioned INTEGER NOT NULL DEFAULT 0,
    initial_password_changed INTEGER NOT NULL DEFAULT 0,
    domain_name TEXT,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS network_snapshots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    interface_name TEXT NOT NULL,
    previous_config_json TEXT NOT NULL,
    pending_config_json TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('pending', 'confirmed', 'rolled_back', 'failed')),
    expires_at TEXT NOT NULL,
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL,
    module TEXT NOT NULL,
    operation TEXT NOT NULL,
    target TEXT,
    result TEXT NOT NULL CHECK (result IN ('success', 'denied', 'error')),
    details_json TEXT,
    source_ip TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs (created_at);
CREATE INDEX IF NOT EXISTS idx_audit_logs_module ON audit_logs (module);
CREATE INDEX IF NOT EXISTS idx_audit_logs_username ON audit_logs (username);

INSERT OR IGNORE INTO app_settings (key, value, category) VALUES
    ('system.timezone', 'America/Sao_Paulo', 'system'),
    ('ui.default_wallpaper', '/images/background.jpg', 'ui');

INSERT OR IGNORE INTO provisioning_state (id, ad_provisioned, initial_password_changed)
VALUES (1, 0, 0);

INSERT OR IGNORE INTO schema_migrations (version)
VALUES ('001_initial_schema');
SQL
fi

# 6. Garantir modo WAL e permissões seguras nos arquivos do banco
sqlite3 "${DB_FILE}" "PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;" >/dev/null

chown "${SERVICE_USER}:${SERVICE_GROUP}" "${DB_DIR}"/opnserver.db*
chmod 0640 "${DB_DIR}"/opnserver.db*

log "Banco de dados SQLite pronto!"
log "Arquivo: ${DB_FILE}"
log "Permissões: $(stat -c '%a %U:%G' "${DB_FILE}")"
log "Tabelas criadas: $(sqlite3 "${DB_FILE}" '.tables')"
