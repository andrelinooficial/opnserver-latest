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
