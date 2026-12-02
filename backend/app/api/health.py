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
