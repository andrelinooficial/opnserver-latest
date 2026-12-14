"""Ponto de entrada da API REST do OPNServer (FastAPI)."""

from contextlib import asynccontextmanager
import threading

from fastapi import FastAPI

from app.api.ad import reconcile_ad_logon_hours_once, router as ad_router
from app.api.auth import router as auth_router
from app.api.dns import router as dns_router
from app.api.explorer import router as explorer_router
from app.api.fileserver import router as fileserver_router
from app.api.health import router as health_router
from app.api.monitoring import router as monitoring_router
from app.api.network import router as network_router
from app.api.preferences import router as preferences_router
from app.api.roles import router as roles_router
from app.api.system import router as system_router
from app.api.terminal import router as terminal_router


@asynccontextmanager
async def _lifespan(_app: FastAPI):
    stop_event = threading.Event()

    def _logon_hours_worker() -> None:
        if stop_event.wait(10.0):
            return
        while not stop_event.is_set():
            reconcile_ad_logon_hours_once()
            if stop_event.wait(60.0):
                break

    worker = threading.Thread(
        target=_logon_hours_worker,
        name="opnserver-logon-hours-reconciler",
        daemon=True,
    )
    worker.start()
    try:
        yield
    finally:
        stop_event.set()
        worker.join(timeout=2.0)


app = FastAPI(
    title="OPNServer API",
    version="0.1.0",
    docs_url="/api/docs",
    openapi_url="/api/openapi.json",
    lifespan=_lifespan,
)

# Base: autenticação, saúde e preferências da interface
app.include_router(auth_router, prefix="/api")
app.include_router(health_router, prefix="/api")
app.include_router(preferences_router, prefix="/api")

# Apoio operacional: sistema e telemetria Linux
app.include_router(system_router, prefix="/api")
app.include_router(monitoring_router, prefix="/api")

# Módulos principais V1 (AD, DNS, DHCP, Fileserver e Rede)
app.include_router(ad_router, prefix="/api")
app.include_router(dns_router, prefix="/api")
app.include_router(fileserver_router, prefix="/api")
app.include_router(network_router, prefix="/api")
app.include_router(roles_router, prefix="/api")

# Recursos do sistema (Explorador de Arquivos / Notepad / Terminal)
app.include_router(explorer_router, prefix="/api")
app.include_router(terminal_router, prefix="/api")

