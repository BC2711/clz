from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from app.modules.inventory.service import (
    InvalidInventoryDataError,
    InventoryConflictError,
    InventoryNotFoundError,
)


async def handle_inventory_error(
    request: Request,
    exception: InventoryNotFoundError | InventoryConflictError | InvalidInventoryDataError,
) -> JSONResponse:
    del request
    if isinstance(exception, InventoryNotFoundError):
        status_code = 404
        code = "INVENTORY_RECORD_NOT_FOUND"
    elif isinstance(exception, InventoryConflictError):
        status_code = 409
        code = "INVENTORY_CONFLICT"
    else:
        status_code = 422
        code = "INVALID_INVENTORY_DATA"
    return JSONResponse(
        status_code=status_code,
        content={
            "error": {
                "code": code,
                "message": str(exception),
                "details": None,
            }
        },
    )


def register_inventory_exception_handlers(application: FastAPI) -> None:
    application.add_exception_handler(InventoryNotFoundError, handle_inventory_error)
    application.add_exception_handler(InventoryConflictError, handle_inventory_error)
    application.add_exception_handler(InvalidInventoryDataError, handle_inventory_error)
