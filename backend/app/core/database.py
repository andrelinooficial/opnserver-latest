from collections.abc import Generator
import logging
import os

from sqlalchemy import create_engine, event, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.core.config import settings

logger = logging.getLogger(__name__)
DEFAULT_AUDIT_RETENTION_DAYS = 180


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


def run_sqlite_maintenance(retention_days: int | None = None) -> dict[str, int]:
    """Aplica política de retenção em `audit_logs` e executa checkpoint WAL (TRUNCATE)."""
    if retention_days is None:
        raw_env = os.environ.get("OPNSERVER_AUDIT_RETENTION_DAYS", "").strip()
        retention_days = int(raw_env) if raw_env.isdigit() else DEFAULT_AUDIT_RETENTION_DAYS
    safe_days = max(7, int(retention_days))

    deleted_audit = 0
    db = SessionLocal()
    try:
        res = db.execute(
            text(
                "DELETE FROM audit_logs "
                "WHERE created_at < datetime('now', :modifier)"
            ),
            {"modifier": f"-{safe_days} days"},
        )
        deleted_audit = int(res.rowcount or 0)
        db.commit()
        db.execute(text("PRAGMA wal_checkpoint(TRUNCATE);"))
    except Exception:
        db.rollback()
        logger.exception("Falha durante manutenção periódica do SQLite.")
    finally:
        db.close()

    return {"deletedAuditLogs": deleted_audit}
