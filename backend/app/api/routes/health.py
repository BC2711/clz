from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from app.core.config import get_settings
from app.core.errors import ErrorResponse
from app.db.session import DatabaseConfigurationError, get_engine

router = APIRouter(prefix="/health")


class LivenessResponse(BaseModel):
    status: Literal["ok"] = "ok"
    service: str


class ReadinessResponse(LivenessResponse):
    database: Literal["available"] = "available"


@router.get("", response_model=LivenessResponse, name="liveness")
def liveness() -> LivenessResponse:
    return LivenessResponse(service=get_settings().app_name)


@router.get(
    "/ready",
    response_model=ReadinessResponse,
    responses={
        503: {"model": ErrorResponse, "description": "Database is unavailable."}
    },
    name="readiness",
)
def readiness() -> ReadinessResponse:
    try:
        with get_engine().connect() as connection:
            connection.execute(text("SELECT 1"))
    except DatabaseConfigurationError as error:
        raise HTTPException(
            status_code=503,
            detail={
                "code": "DATABASE_NOT_CONFIGURED",
                "message": "Database connectivity is not configured.",
            },
        ) from error
    except SQLAlchemyError as error:
        raise HTTPException(
            status_code=503,
            detail={
                "code": "DATABASE_UNAVAILABLE",
                "message": "The database is currently unavailable.",
            },
        ) from error

    return ReadinessResponse(service=get_settings().app_name)
