-- OPNServer V1 - Migração inicial do banco de dados SQLite
-- Escopo: configurações da aplicação, preferências de interface, estado de provisionamento,
-- snapshots de rede para rollback automático e trilha de auditoria imutável.
-- Nota: Usuários, senhas e grupos do domínio permanecem exclusivamente no Samba 4 AD DC.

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
    wallpaper_url TEXT NOT NULL DEFAULT '/images/wallpapers/bg01.jpg',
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

CREATE TABLE IF NOT EXISTS auth_rate_limits (
    client_key TEXT PRIMARY KEY,
    failed_count INTEGER NOT NULL DEFAULT 0,
    locked_until REAL NOT NULL DEFAULT 0,
    updated_at REAL NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS revoked_tokens (
    jti TEXT PRIMARY KEY,
    expires_at INTEGER NOT NULL
);

INSERT OR IGNORE INTO app_settings (key, value, category) VALUES
    ('system.timezone', 'America/Sao_Paulo', 'system'),
    ('ui.default_wallpaper', '/images/wallpapers/bg01.jpg', 'ui'),
    ('ui.lock_wallpaper', '/images/wallpapers/bg02.jpg', 'ui');

INSERT OR IGNORE INTO provisioning_state (id, ad_provisioned, initial_password_changed)
VALUES (1, 0, 0);

INSERT OR IGNORE INTO schema_migrations (version)
VALUES ('001_initial_schema');
