#!/usr/bin/env bash
#
# OPNServer - Script de implantação do Backend FastAPI (Ubuntu Server 26.04)
# Configura Python/venv, usuário de privilégio mínimo, acesso ao SQLite e systemd.
#
set -Eeuo pipefail

APP_DIR="/opt/opnserver/backend"
ENV_DIR="/etc/opnserver"
ENV_FILE="${ENV_DIR}/backend.env"
DB_DIR="/var/lib/opnserver"
DB_FILE="${DB_DIR}/opnserver.db"
DB_GROUP="dbopnserver"
API_USER="apiopnserver"
SERVICE_NAME="opnserver-backend.service"
SERVICE_FILE="/etc/systemd/system/${SERVICE_NAME}"

LISTEN_HOST="127.0.0.1"
LISTEN_PORT="8000"

if [[ "${1:-}" == "--dev" ]]; then
    LISTEN_HOST="0.0.0.0"
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_BACKEND_DIR="${SCRIPT_DIR}/../../backend"

log()  { printf '[OPNServer] %s\n' "$*"; }
fail() { printf '[ERRO] %s\n' "$*" >&2; exit 1; }

# 1. Verificar privilégios e sistema operacional
[[ "${EUID}" -eq 0 ]] || fail "Execute este script como root (ex.: sudo ./setup-backend.sh)."

if [[ -r /etc/os-release ]]; then
    . /etc/os-release
    if [[ "${ID:-}" != "ubuntu" ]]; then
        log "Aviso: distribuição detectada (${PRETTY_NAME:-desconhecida}). Este script foi preparado para Ubuntu Server 26.04."
    fi
fi

# 2. Verificar se o banco SQLite já foi preparado pelo setup-sqlite.sh
[[ -f "${DB_FILE}" ]] || fail "Banco SQLite não encontrado em ${DB_FILE}. Execute primeiro o script setup-sqlite.sh."
getent group "${DB_GROUP}" >/dev/null 2>&1 || fail "Grupo '${DB_GROUP}' não encontrado. Execute primeiro o script setup-sqlite.sh."

# 3. Instalar dependências mínimas de Python
log "Verificando Python 3, venv e pip..."
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y --no-install-recommends python3 python3-venv python3-pip curl

# 4. Criar usuário dedicado da API (sem login e sem privilégios root)
if ! id -u "${API_USER}" >/dev/null 2>&1; then
    log "Criando usuário de sistema '${API_USER}'..."
    useradd --system \
        --gid "${DB_GROUP}" \
        --home-dir "${APP_DIR}" \
        --shell /usr/sbin/nologin \
        --comment "OPNServer FastAPI Service" \
        "${API_USER}"
else
    usermod -aG "${DB_GROUP}" "${API_USER}"
fi

# Permitir leitura/escrita controlada ao grupo dbopnserver (incluindo arquivos WAL/SHM)
chown -R "${DB_GROUP}:${DB_GROUP}" "${DB_DIR}"
chmod 0770 "${DB_DIR}"
chmod 0660 "${DB_DIR}"/opnserver.db*

# 5. Copiar código do backend (ou gerar estrutura inicial se executado de forma avulsa)
install -d -o root -g "${DB_GROUP}" -m 0755 "/opt/opnserver"
if [[ -d "${REPO_BACKEND_DIR}" ]]; then
    log "Copiando backend do repositório para ${APP_DIR}..."
    rm -rf "${APP_DIR}"
    cp -a "${REPO_BACKEND_DIR}" "${APP_DIR}"
elif [[ -f "${APP_DIR}/app/main.py" ]]; then
    log "Usando backend existente em ${APP_DIR}..."
else
    log "Repositório local não encontrado; criando estrutura inicial do backend em ${APP_DIR}..."
    install -d -o root -g "${DB_GROUP}" -m 0755 \
        "${APP_DIR}/app/core" \
        "${APP_DIR}/app/models" \
        "${APP_DIR}/app/schemas" \
        "${APP_DIR}/app/api"

    cat > "${APP_DIR}/requirements.txt" <<'EOF'
fastapi>=0.115.0,<1.0.0
uvicorn>=0.34.0,<1.0.0
sqlalchemy>=2.0.36,<3.0.0
pydantic>=2.10.0,<3.0.0
pydantic-settings>=2.6.0,<3.0.0
EOF

    cat > "${APP_DIR}/app/core/config.py" <<'EOF'
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Configurações centrais do backend FastAPI do OPNServer."""

    opnserver_db_path: Path = Path("/var/lib/opnserver/opnserver.db")
    opnserver_host: str = "127.0.0.1"
    opnserver_port: int = 8000

    model_config = SettingsConfigDict(
        env_file="/etc/opnserver/backend.env",
        env_file_encoding="utf-8",
        extra="ignore",
    )


settings = Settings()
EOF

    cat > "${APP_DIR}/app/core/database.py" <<'EOF'
from collections.abc import Generator

from sqlalchemy import create_engine, event
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.core.config import settings


class Base(DeclarativeBase):
    """Classe base para os modelos ORM do SQLite."""


engine = create_engine(
    f"sqlite:///{settings.opnserver_db_path}",
    connect_args={"check_same_thread": False, "timeout": 5},
    future=True,
)


@event.listens_for(engine, "connect")
def _configure_sqlite_pragmas(dbapi_connection, _connection_record) -> None:
    """Garante integridade referencial e modo WAL em toda conexão SQLite."""
    cursor = dbapi_connection.cursor()
    cursor.execute("PRAGMA foreign_keys = ON;")
    cursor.execute("PRAGMA journal_mode = WAL;")
    cursor.execute("PRAGMA busy_timeout = 5000;")
    cursor.close()


SessionLocal = sessionmaker(
    bind=engine,
    autoflush=False,
    autocommit=False,
    expire_on_commit=False,
)


def get_db() -> Generator[Session, None, None]:
    """Fornece uma sessão SQLAlchemy com escopo por requisição HTTP."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
EOF

    cat > "${APP_DIR}/app/models/settings.py" <<'EOF'
from sqlalchemy import Integer, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


class AppSetting(Base):
    """Configurações globais da plataforma OPNServer."""

    __tablename__ = "app_settings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    key: Mapped[str] = mapped_column(String(128), unique=True, nullable=False)
    value: Mapped[str] = mapped_column(Text, nullable=False)
    category: Mapped[str] = mapped_column(String(64), nullable=False, default="general")
    updated_by: Mapped[str | None] = mapped_column(String(128), nullable=True)
    updated_at: Mapped[str] = mapped_column(
        String(64), nullable=False, server_default=func.datetime("now")
    )


class UserPreference(Base):
    """Preferências visuais da interface por usuário do Active Directory."""

    __tablename__ = "user_preferences"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    ad_username: Mapped[str] = mapped_column(String(128), unique=True, nullable=False)
    wallpaper_url: Mapped[str] = mapped_column(
        String(255), nullable=False, default="/images/background.jpg"
    )
    theme_mode: Mapped[str] = mapped_column(String(32), nullable=False, default="light")
    desktop_layout_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    updated_at: Mapped[str] = mapped_column(
        String(64), nullable=False, server_default=func.datetime("now")
    )


class AuditLog(Base):
    """Registro imutável de auditoria administrativa."""

    __tablename__ = "audit_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    username: Mapped[str] = mapped_column(String(128), nullable=False)
    module: Mapped[str] = mapped_column(String(64), nullable=False)
    operation: Mapped[str] = mapped_column(String(128), nullable=False)
    target: Mapped[str | None] = mapped_column(String(255), nullable=True)
    result: Mapped[str] = mapped_column(String(32), nullable=False)
    details_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    source_ip: Mapped[str | None] = mapped_column(String(64), nullable=True)
    created_at: Mapped[str] = mapped_column(
        String(64), nullable=False, server_default=func.datetime("now")
    )
EOF

    cat > "${APP_DIR}/app/schemas/preferences.py" <<'EOF'
from pydantic import BaseModel, Field


class HealthResponse(BaseModel):
    """Resposta de saúde da API e conectividade com o SQLite."""

    status: str
    database: str
    tables_count: int


class UserPreferenceOut(BaseModel):
    """Preferências visuais persistidas no SQLite."""

    ad_username: str
    wallpaper_url: str
    theme_mode: str
    desktop_layout_json: str | None = None


class UserPreferenceUpdate(BaseModel):
    """Payload para atualização de preferências da interface."""

    wallpaper_url: str = Field(min_length=1, max_length=255)
    theme_mode: str = Field(default="light", pattern="^(light|dark)$")
    desktop_layout_json: str | None = None
EOF

    cat > "${APP_DIR}/app/api/health.py" <<'EOF'
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.schemas.preferences import HealthResponse

router = APIRouter(tags=["health"])


@router.get("/health", response_model=HealthResponse)
def health_check(db: Session = Depends(get_db)) -> HealthResponse:
    """Verifica se o backend FastAPI e o banco SQLite estão operacionais."""
    try:
        tables = db.execute(
            text("SELECT count(*) FROM sqlite_master WHERE type = 'table';")
        ).scalar_one()
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Falha ao acessar o banco de dados SQLite.",
        ) from exc

    return HealthResponse(
        status="ok",
        database="connected",
        tables_count=int(tables),
    )
EOF

    cat > "${APP_DIR}/app/api/preferences.py" <<'EOF'
from fastapi import APIRouter, Depends, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.settings import AuditLog, UserPreference
from app.schemas.preferences import UserPreferenceOut, UserPreferenceUpdate

router = APIRouter(prefix="/system/preferences", tags=["system"])


@router.get("", response_model=UserPreferenceOut)
def get_preferences(
    username: str = "Administrator",
    db: Session = Depends(get_db),
) -> UserPreferenceOut:
    """Retorna as preferências visuais do usuário armazenadas no SQLite."""
    pref = db.execute(
        select(UserPreference).where(UserPreference.ad_username == username)
    ).scalar_one_or_none()

    if pref is None:
        return UserPreferenceOut(
            ad_username=username,
            wallpaper_url="/images/background.jpg",
            theme_mode="light",
            desktop_layout_json=None,
        )

    return UserPreferenceOut(
        ad_username=pref.ad_username,
        wallpaper_url=pref.wallpaper_url,
        theme_mode=pref.theme_mode,
        desktop_layout_json=pref.desktop_layout_json,
    )


@router.put("", response_model=UserPreferenceOut)
def update_preferences(
    payload: UserPreferenceUpdate,
    request: Request,
    username: str = "Administrator",
    db: Session = Depends(get_db),
) -> UserPreferenceOut:
    """Salva as preferências visuais no SQLite e registra auditoria."""
    pref = db.execute(
        select(UserPreference).where(UserPreference.ad_username == username)
    ).scalar_one_or_none()

    if pref is None:
        pref = UserPreference(
            ad_username=username,
            wallpaper_url=payload.wallpaper_url,
            theme_mode=payload.theme_mode,
            desktop_layout_json=payload.desktop_layout_json,
        )
        db.add(pref)
    else:
        pref.wallpaper_url = payload.wallpaper_url
        pref.theme_mode = payload.theme_mode
        pref.desktop_layout_json = payload.desktop_layout_json

    db.add(
        AuditLog(
            username=username,
            module="system",
            operation="update_preferences",
            target=username,
            result="success",
            source_ip=request.client.host if request.client else None,
        )
    )
    db.commit()
    db.refresh(pref)

    return UserPreferenceOut(
        ad_username=pref.ad_username,
        wallpaper_url=pref.wallpaper_url,
        theme_mode=pref.theme_mode,
        desktop_layout_json=pref.desktop_layout_json,
    )
EOF

    cat > "${APP_DIR}/app/main.py" <<'EOF'
from fastapi import FastAPI

from app.api.health import router as health_router
from app.api.preferences import router as preferences_router

app = FastAPI(
    title="OPNServer API",
    version="0.1.0",
    docs_url="/api/docs",
    openapi_url="/api/openapi.json",
)

app.include_router(health_router, prefix="/api")
app.include_router(preferences_router, prefix="/api")
EOF
fi

log "Criando virtualenv e instalando dependências FastAPI..."
python3 -m venv "${APP_DIR}/.venv"
"${APP_DIR}/.venv/bin/pip" install --upgrade pip --quiet
"${APP_DIR}/.venv/bin/pip" install --no-cache-dir -r "${APP_DIR}/requirements.txt" --quiet

chown -R root:"${DB_GROUP}" "${APP_DIR}"
chmod -R o-rwx "${APP_DIR}"

# 6. Arquivo de configuração de ambiente
install -d -o root -g "${DB_GROUP}" -m 0750 "${ENV_DIR}"
cat > "${ENV_FILE}" <<EOF
OPNSERVER_DB_PATH=${DB_FILE}
OPNSERVER_HOST=${LISTEN_HOST}
OPNSERVER_PORT=${LISTEN_PORT}
EOF
chown root:"${DB_GROUP}" "${ENV_FILE}"
chmod 0640 "${ENV_FILE}"

# 7. Criar unit systemd com hardening básico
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

# 8. Validar saúde da API e conexão com o SQLite
sleep 2
if ! systemctl is-active --quiet "${SERVICE_NAME}"; then
    journalctl -u "${SERVICE_NAME}" -n 30 --no-pager >&2 || true
    fail "O serviço ${SERVICE_NAME} não iniciou corretamente."
fi

HEALTH_OUTPUT="$(curl -fsS "http://127.0.0.1:${LISTEN_PORT}/api/health")" || fail "API não respondeu em /api/health."
log "FastAPI ativo e conectado ao SQLite!"
log "Escuta: ${LISTEN_HOST}:${LISTEN_PORT}"
log "Health check: ${HEALTH_OUTPUT}"

if command -v systemctl >/dev/null 2>&1 && systemctl is-active --quiet nginx; then
    if PROXY_HEALTH="$(curl -kfsS "https://127.0.0.1:8001/api/health" 2>/dev/null)"; then
        log "Proxy Nginx HTTPS (:8001/api/health): ${PROXY_HEALTH}"
    else
        log "Aviso: Nginx está ativo, mas /api/health via HTTPS :8001 ainda não respondeu. Verifique o bloco 'location /api/' no Nginx."
    fi
fi
