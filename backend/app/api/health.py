import os

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.integrations.authd_client import check_authd_connectivity
from app.schemas.preferences import HealthResponse

router = APIRouter(tags=["health"])


@router.get("/health", response_model=HealthResponse)
def health_check(
    response: Response,
    db: Session = Depends(get_db),
) -> HealthResponse:
    """Verifica se o backend FastAPI, o SQLite e o daemon opnserver-authd estão operacionais."""
    try:
        tables = db.execute(
            text("SELECT count(*) FROM sqlite_master WHERE type = 'table';")
        ).scalar_one()
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Falha ao acessar o banco de dados SQLite.",
        ) from exc

    if os.name == "posix":
        authd_ok = check_authd_connectivity(timeout_sec=1.5)
        if not authd_ok:
            response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
            return HealthResponse(
                status="degraded",
                database="connected",
                authd="unavailable",
                tables_count=int(tables),
            )
        authd_state = "connected"
    else:
        authd_state = "dev-bypass"

    return HealthResponse(
        status="ok",
        database="connected",
        authd=authd_state,
        tables_count=int(tables),
    )
