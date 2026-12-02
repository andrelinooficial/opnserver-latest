from fastapi import FastAPI

from app.api.auth import router as auth_router
from app.api.explorer import router as explorer_router
from app.api.health import router as health_router
from app.api.monitoring import router as monitoring_router
from app.api.network import router as network_router
from app.api.preferences import router as preferences_router
from app.api.system import router as system_router

app = FastAPI(
    title="OPNServer API",
    version="0.1.0",
    docs_url="/api/docs",
    openapi_url="/api/openapi.json",
)

app.include_router(auth_router, prefix="/api")
app.include_router(health_router, prefix="/api")
app.include_router(preferences_router, prefix="/api")
app.include_router(system_router, prefix="/api")
app.include_router(explorer_router, prefix="/api")
app.include_router(monitoring_router, prefix="/api")
app.include_router(network_router, prefix="/api")
