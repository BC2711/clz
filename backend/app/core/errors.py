from typing import Any

from fastapi import FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from starlette.exceptions import HTTPException as StarletteHTTPException


class ErrorDetail(BaseModel):
    code: str
    message: str
    details: Any | None = None


class ErrorResponse(BaseModel):
    error: ErrorDetail


def _error_response(
    status_code: int,
    code: str,
    message: str,
    details: Any | None = None,
    headers: dict[str, str] | None = None,
) -> JSONResponse:
    payload = ErrorResponse(
        error=ErrorDetail(code=code, message=message, details=details),
    )
    return JSONResponse(
        status_code=status_code,
        content=jsonable_encoder(payload),
        headers=headers,
    )


async def handle_http_exception(
    request: Request,
    exception: StarletteHTTPException,
) -> JSONResponse:
    del request
    detail = exception.detail
    if isinstance(detail, dict):
        code = str(detail.get("code", "HTTP_ERROR"))
        message = str(detail.get("message", "The request could not be completed."))
        extra = detail.get("details")
    else:
        code = "HTTP_ERROR"
        message = str(detail)
        extra = None
    return _error_response(
        exception.status_code,
        code,
        message,
        details=extra,
        headers=exception.headers,
    )


async def handle_validation_exception(
    request: Request,
    exception: RequestValidationError,
) -> JSONResponse:
    del request
    details = [
        {
            "location": error["loc"],
            "type": error["type"],
            "message": error["msg"],
        }
        for error in exception.errors()
    ]
    return _error_response(
        422,
        "VALIDATION_ERROR",
        "The request contains invalid data.",
        details=details,
    )


def register_exception_handlers(application: FastAPI) -> None:
    application.add_exception_handler(StarletteHTTPException, handle_http_exception)
    application.add_exception_handler(
        RequestValidationError,
        handle_validation_exception,
    )
