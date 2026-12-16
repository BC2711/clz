from collections.abc import Generator
from functools import lru_cache

from fastapi import Request
from sqlalchemy import Engine, create_engine
from sqlalchemy.orm import Session

from app.core.config import get_settings


class DatabaseConfigurationError(RuntimeError):
    pass


@lru_cache
def get_engine() -> Engine:
    database_url = get_settings().database_url
    if not database_url:
        raise DatabaseConfigurationError(
            "DATABASE_URL is not configured. Set it in the environment or .env file.",
        )
    return create_engine(database_url, pool_pre_ping=True)


def get_db(request: Request) -> Generator[Session, None, None]:
    with Session(get_engine(), autoflush=False, expire_on_commit=False) as session:
        request_id = request.headers.get("x-request-id")
        user_agent = request.headers.get("user-agent")
        session.info["audit_request_metadata"] = {
            "method": request.method,
            "path": request.url.path,
            "request_id": request_id[:200] if request_id else None,
            "user_agent": user_agent[:500] if user_agent else None,
        }
        yield session
