from fastapi import APIRouter

from app.api.routes.health import router as health_router
from app.core.errors import ErrorResponse
from app.modules.fuel.report_routes import router as fuel_reports_router
from app.modules.fuel.routes import router as fuel_router
from app.modules.identity.admin_catalog_routes import router as admin_catalog_router
from app.modules.identity.admin_routes import router as admin_users_router
from app.modules.identity.department_routes import router as departments_router
from app.modules.identity.routes import router as auth_router
from app.modules.inventory.routes import router as inventory_router
from app.modules.platform.audit_routes import router as audit_logs_router
from app.modules.platform.notification_routes import router as notifications_router
from app.modules.procurement.routes import router as procurement_router
from app.modules.reporting.routes import router as reports_router
from app.modules.requisitions.routes import router as requisitions_router
from app.modules.stock_control.adjustment_routes import router as stock_adjustments_router
from app.modules.stock_control.operations_routes import router as stock_operations_router
from app.modules.stock_control.stocktake_routes import router as stocktakes_router

API_ERROR_RESPONSES = {
    401: {"model": ErrorResponse, "description": "Authentication is required."},
    422: {"model": ErrorResponse, "description": "The request contains invalid data."},
}

api_router = APIRouter()
api_router.include_router(health_router, tags=["health"])
api_router.include_router(auth_router, tags=["authentication"], responses=API_ERROR_RESPONSES)
api_router.include_router(audit_logs_router, responses=API_ERROR_RESPONSES)
api_router.include_router(notifications_router, responses=API_ERROR_RESPONSES)
api_router.include_router(
    admin_users_router, tags=["user administration"], responses=API_ERROR_RESPONSES
)
api_router.include_router(
    admin_catalog_router,
    tags=["role and permission administration"],
    responses=API_ERROR_RESPONSES,
)
api_router.include_router(departments_router, tags=["departments"], responses=API_ERROR_RESPONSES)
api_router.include_router(inventory_router, tags=["inventory"], responses=API_ERROR_RESPONSES)
api_router.include_router(fuel_router, responses=API_ERROR_RESPONSES)
api_router.include_router(fuel_reports_router, responses=API_ERROR_RESPONSES)
api_router.include_router(procurement_router, responses=API_ERROR_RESPONSES)
api_router.include_router(requisitions_router, tags=["workflow"], responses=API_ERROR_RESPONSES)
api_router.include_router(stock_operations_router, responses=API_ERROR_RESPONSES)
api_router.include_router(stocktakes_router, tags=["stocktakes"], responses=API_ERROR_RESPONSES)
api_router.include_router(
    stock_adjustments_router, tags=["stock adjustments"], responses=API_ERROR_RESPONSES
)
api_router.include_router(reports_router, responses=API_ERROR_RESPONSES)
