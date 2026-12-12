from fastapi import APIRouter

from app.api.routes.health import router as health_router
from app.modules.identity.admin_routes import router as admin_users_router
from app.modules.identity.department_routes import router as departments_router
from app.modules.identity.routes import router as auth_router
from app.modules.inventory.routes import router as inventory_router
from app.modules.requisitions.routes import router as requisitions_router
from app.modules.stock_control.adjustment_routes import router as stock_adjustments_router
from app.modules.stock_control.stocktake_routes import router as stocktakes_router

api_router = APIRouter()
api_router.include_router(health_router, tags=["health"])
api_router.include_router(auth_router, tags=["authentication"])
api_router.include_router(admin_users_router, tags=["user administration"])
api_router.include_router(departments_router, tags=["departments"])
api_router.include_router(inventory_router, tags=["inventory"])
api_router.include_router(requisitions_router, tags=["workflow"])
api_router.include_router(stocktakes_router, tags=["stocktakes"])
api_router.include_router(stock_adjustments_router, tags=["stock adjustments"])
