from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.modules.fuel.models import (
    FuelMeterReading,
    FuelPump,
    FuelPumpAssignment,
    FuelStockMovement,
    FuelType,
)
from app.modules.fuel.schemas import (
    FuelAssignmentClose,
    FuelAssignmentCreate,
    FuelMeterReadingCreate,
    FuelMeterReadingResponse,
    FuelPumpAssignmentResponse,
    FuelPumpCreate,
    FuelPumpResponse,
    FuelPumpUpdate,
    FuelStockMovementResponse,
    FuelStorageRegister,
    FuelStorageUnitResponse,
    FuelStorageUpdate,
    FuelTypeResponse,
)
from app.modules.fuel.service import (
    assign_pump,
    close_assignment,
    get_pump,
    get_storage,
    list_storage,
    record_reading,
    register_pump,
    register_storage,
    update_pump,
    update_storage,
)
from app.modules.identity.dependencies import (
    AuthenticatedUser,
    require_any_permission,
    require_permission,
)

router = APIRouter(prefix="/fuel", tags=["fuel management"])
DatabaseSession = Annotated[Session, Depends(get_db)]
FuelReader = Annotated[
    AuthenticatedUser, Depends(require_any_permission("fuel:read", "fuel:manage"))
]
FuelManager = Annotated[AuthenticatedUser, Depends(require_permission("fuel:manage"))]
Offset = Annotated[int, Query(ge=0)]
Limit = Annotated[int, Query(ge=1, le=200)]


def _remote_address(request: Request) -> str | None:
    return request.client.host if request.client else None


@router.get("/types", response_model=list[FuelTypeResponse])
def fuel_types(session: DatabaseSession, actor: FuelReader) -> list[FuelType]:
    return list(session.scalars(select(FuelType).order_by(FuelType.code)))


@router.get("/storage-units", response_model=list[FuelStorageUnitResponse])
def storage_units(
    session: DatabaseSession, actor: FuelReader, offset: Offset = 0, limit: Limit = 100
) -> list[FuelStorageUnitResponse]:
    return list_storage(session, offset=offset, limit=limit)


@router.post(
    "/storage-units", response_model=FuelStorageUnitResponse, status_code=status.HTTP_201_CREATED
)
def create_storage_unit(
    payload: FuelStorageRegister, request: Request, session: DatabaseSession, actor: FuelManager
) -> FuelStorageUnitResponse:
    return register_storage(
        session, payload, actor_id=actor.id, remote_address=_remote_address(request)
    )


@router.get("/storage-units/{storage_id}", response_model=FuelStorageUnitResponse)
def storage_unit(
    storage_id: UUID, session: DatabaseSession, actor: FuelReader
) -> FuelStorageUnitResponse:
    return get_storage(session, storage_id)


@router.patch("/storage-units/{storage_id}", response_model=FuelStorageUnitResponse)
def patch_storage_unit(
    storage_id: UUID,
    payload: FuelStorageUpdate,
    request: Request,
    session: DatabaseSession,
    actor: FuelManager,
) -> FuelStorageUnitResponse:
    return update_storage(
        session, storage_id, payload, actor_id=actor.id, remote_address=_remote_address(request)
    )


@router.get("/storage-units/{storage_id}/movements", response_model=list[FuelStockMovementResponse])
def storage_movements(
    storage_id: UUID,
    session: DatabaseSession,
    actor: FuelReader,
    offset: Offset = 0,
    limit: Limit = 100,
) -> list[FuelStockMovement]:
    get_storage(session, storage_id)
    return list(
        session.scalars(
            select(FuelStockMovement)
            .where(FuelStockMovement.storage_unit_id == storage_id)
            .order_by(FuelStockMovement.created_at.desc(), FuelStockMovement.id.desc())
            .offset(offset)
            .limit(limit)
        )
    )


@router.get("/pumps", response_model=list[FuelPumpResponse])
def pumps(
    session: DatabaseSession, actor: FuelReader, offset: Offset = 0, limit: Limit = 100
) -> list[FuelPump]:
    return list(
        session.scalars(select(FuelPump).order_by(FuelPump.code).offset(offset).limit(limit))
    )


@router.post("/pumps", response_model=FuelPumpResponse, status_code=status.HTTP_201_CREATED)
def create_pump(
    payload: FuelPumpCreate, request: Request, session: DatabaseSession, actor: FuelManager
) -> FuelPump:
    return register_pump(
        session, payload, actor_id=actor.id, remote_address=_remote_address(request)
    )


@router.get("/pumps/{pump_id}", response_model=FuelPumpResponse)
def pump(pump_id: UUID, session: DatabaseSession, actor: FuelReader) -> FuelPump:
    return get_pump(session, pump_id)


@router.patch("/pumps/{pump_id}", response_model=FuelPumpResponse)
def patch_pump(
    pump_id: UUID,
    payload: FuelPumpUpdate,
    request: Request,
    session: DatabaseSession,
    actor: FuelManager,
) -> FuelPump:
    return update_pump(
        session, pump_id, payload, actor_id=actor.id, remote_address=_remote_address(request)
    )


@router.get("/pumps/{pump_id}/assignments", response_model=list[FuelPumpAssignmentResponse])
def pump_assignments(
    pump_id: UUID,
    session: DatabaseSession,
    actor: FuelReader,
    offset: Offset = 0,
    limit: Limit = 100,
) -> list[FuelPumpAssignment]:
    get_pump(session, pump_id)
    return list(
        session.scalars(
            select(FuelPumpAssignment)
            .where(FuelPumpAssignment.pump_id == pump_id)
            .order_by(FuelPumpAssignment.starts_at.desc(), FuelPumpAssignment.id.desc())
            .offset(offset)
            .limit(limit)
        )
    )


@router.post(
    "/pumps/{pump_id}/assignments",
    response_model=FuelPumpAssignmentResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_pump_assignment(
    pump_id: UUID,
    payload: FuelAssignmentCreate,
    request: Request,
    session: DatabaseSession,
    actor: FuelManager,
) -> FuelPumpAssignment:
    return assign_pump(
        session, pump_id, payload, actor_id=actor.id, remote_address=_remote_address(request)
    )


@router.post(
    "/pumps/{pump_id}/assignments/{assignment_id}/close", response_model=FuelPumpAssignmentResponse
)
def close_pump_assignment(
    pump_id: UUID,
    assignment_id: UUID,
    payload: FuelAssignmentClose,
    request: Request,
    session: DatabaseSession,
    actor: FuelManager,
) -> FuelPumpAssignment:
    return close_assignment(
        session,
        pump_id,
        assignment_id,
        payload.ends_at,
        actor_id=actor.id,
        remote_address=_remote_address(request),
    )


@router.get("/pumps/{pump_id}/readings", response_model=list[FuelMeterReadingResponse])
def pump_readings(
    pump_id: UUID,
    session: DatabaseSession,
    actor: FuelReader,
    offset: Offset = 0,
    limit: Limit = 100,
) -> list[FuelMeterReading]:
    get_pump(session, pump_id)
    return list(
        session.scalars(
            select(FuelMeterReading)
            .join(FuelPumpAssignment, FuelPumpAssignment.id == FuelMeterReading.pump_assignment_id)
            .where(FuelPumpAssignment.pump_id == pump_id)
            .order_by(FuelMeterReading.read_at.desc(), FuelMeterReading.id.desc())
            .offset(offset)
            .limit(limit)
        )
    )


@router.post(
    "/pumps/{pump_id}/readings",
    response_model=FuelMeterReadingResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_pump_reading(
    pump_id: UUID,
    payload: FuelMeterReadingCreate,
    request: Request,
    session: DatabaseSession,
    actor: FuelManager,
) -> FuelMeterReading:
    return record_reading(
        session, pump_id, payload, actor_id=actor.id, remote_address=_remote_address(request)
    )
