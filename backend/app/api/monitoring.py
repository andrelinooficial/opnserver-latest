from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends

from app.core.linux_telemetry import (
    get_cpu_metrics,
    get_hostname_and_fqdn,
    get_linux_disks,
    get_memory_metrics,
    get_network_interfaces,
    get_os_version,
    get_services_status,
    get_top_processes,
)
from app.core.security import require_active_session

router = APIRouter(
    prefix="/monitoring",
    tags=["monitoring"],
    dependencies=[Depends(require_active_session)],
)


@router.get("/overview")
def get_monitoring_overview() -> dict[str, Any]:
    """Retorna métricas reais do servidor para o Gerenciador de Tarefas."""
    hostname, _ = get_hostname_and_fqdn()
    return {
        "hostname": hostname,
        "osVersion": get_os_version(),
        "cpu": get_cpu_metrics(),
        "memory": get_memory_metrics(),
        "disks": get_linux_disks(),
        "interfaces": get_network_interfaces(),
        "services": get_services_status(),
        "processes": get_top_processes(limit=30),
    }
