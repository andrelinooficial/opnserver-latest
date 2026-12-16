from pydantic import BaseModel, Field


class HealthResponse(BaseModel):
    """Resposta de saúde da API, conectividade com o SQLite e daemon opnserver-authd."""

    status: str
    database: str
    authd: str = "connected"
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
