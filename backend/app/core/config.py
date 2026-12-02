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
