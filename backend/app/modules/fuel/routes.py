from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request, status
from pydantic import BaseModel, ConfigDict
from sqlalchemy import Select, func, or_, select
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.modules.fuel.asset_service import (
    consumption_response,
    create_asset,
    create_consumption,
    get_asset,
    issue_history,
    update_asset,
)
from app.modules.fuel.models import (
    FuelAdjustment,
    FuelAsset,
    FuelConsumptionMeasurement,
    FuelIssue,
    FuelIssueLine,
    FuelMeterReading,
    FuelPump,
    FuelPumpAssignment,
    FuelReceipt,
    FuelReconciliation,
    FuelRequest,
    FuelReversal,
    FuelStockMovement,
    FuelType,
)
from app.modules.fuel.schemas import (
    FuelAdjustmentCreate,
    FuelAdjustmentResponse,
    FuelAssetCreate,
    FuelAssetIssueHistory,
    FuelAssetResponse,
    FuelAssetUpdate,
    FuelAssignmentClose,
    FuelAssignmentCreate,
    FuelConsumptionCreate,
    FuelConsumptionResponse,
    FuelDecision,
    FuelIssueCancellation,
    FuelIssueCreate,
    FuelIssueDetail,
    FuelIssueLineCreate,
    FuelIssueLineDetail,
    FuelIssueLineResponse,
    FuelIssueResponse,
    FuelMeterReadingCreate,
    FuelMeterReadingResponse,
    FuelPumpAssignmentResponse,
    FuelPumpCreate,
    FuelPumpResponse,
    FuelPumpUpdate,
    FuelReceiptCreate,
    FuelReceiptResponse,
    FuelReconciliationCreate,
    FuelReconciliationResponse,
    FuelRequestCreate,
    FuelRequestResponse,
    FuelReversalCreate,
    FuelReversalResponse,
    FuelStockMovementResponse,
    FuelStorageRegister,
    FuelStorageUnitResponse,
    FuelStorageUpdate,
    FuelTypeCreate,
    FuelTypeResponse,
    FuelTypeThresholdUpdate,
)
from app.modules.fuel.service import (
    _audit,
    _commit,
    _error,
    _flush,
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
from app.modules.fuel.workflow_service import (
    add_issue_line,
    cancel_issue,
    create_adjustment,
    create_issue,
    create_receipt,
    create_reconciliation,
    create_request,
    create_reversal,
    decide_correction,
    decide_request,
    get_receipt,
    post_issue,
    post_receipt,
    receipt_response,
    reconciliation_response,
)
from app.modules.identity.dependencies import (
    AuthenticatedUser,
    require_any_permission,
    require_permission,
)
from app.modules.procurement.models import Supplier

router = APIRouter(prefix="/fuel", tags=["fuel management"])
DatabaseSession = Annotated[Session, Depends(get_db)]
FuelReader = Annotated[
    AuthenticatedUser, Depends(require_any_permission("fuel:read", "fuel:manage"))
]
FuelManager = Annotated[AuthenticatedUser, Depends(require_permission("fuel:manage"))]
FuelCorrectionApprover = Annotated[
    AuthenticatedUser, Depends(require_permission("fuel:approve_corrections"))
]
FuelRequester = Annotated[AuthenticatedUser, Depends(require_permission("fuel:request"))]
FuelRequestReviewer = Annotated[
    AuthenticatedUser, Depends(require_permission("fuel:review_requests"))
]
Offset = Annotated[int, Query(ge=0)]
Limit = Annotated[int, Query(ge=1, le=200)]


class FuelSupplierOption(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    code: str
    name: str


def _remote_address(request: Request) -> str | None:
    return request.client.host if request.client else None


@router.get("/supplier-options", response_model=list[FuelSupplierOption])
def fuel_supplier_options(
    session: DatabaseSession, actor: FuelManager, offset: Offset = 0, limit: Limit = 100
) -> list[Supplier]:
    return list(
        session.scalars(
            select(Supplier)
            .where(Supplier.is_active.is_(True))
            .order_by(Supplier.code, Supplier.id)
            .offset(offset)
            .limit(limit)
        )
    )


@router.get("/types", response_model=list[FuelTypeResponse])
def fuel_types(
    session: DatabaseSession,
    actor: Annotated[
        AuthenticatedUser,
        Depends(
            require_any_permission(
                "fuel:read", "fuel:manage", "fuel:request", "fuel:review_requests"
            )
        ),
    ],
) -> list[FuelType]:
    return list(session.scalars(select(FuelType).order_by(FuelType.code)))


@router.post("/types", response_model=FuelTypeResponse, status_code=status.HTTP_201_CREATED)
def create_fuel_type(
    payload: FuelTypeCreate,
    request: Request,
    session: DatabaseSession,
    actor: FuelManager,
) -> FuelType:
    code = payload.code.strip().lower()
    if session.scalar(select(FuelType.id).where(func.lower(FuelType.code) == code)) is not None:
        _error(409, "FUEL_TYPE_EXISTS", "A fuel type with this code already exists.")
    fuel_type = FuelType(
        code=code, name=payload.name.strip(), created_by_id=actor.id, updated_by_id=actor.id
    )
    session.add(fuel_type)
    _flush(session)
    _audit(
        session,
        action="type_created",
        entity_type="fuel_type",
        entity_id=fuel_type.id,
        actor_id=actor.id,
        remote_address=_remote_address(request),
        after={"code": fuel_type.code, "name": fuel_type.name},
    )
    _commit(session)
    return fuel_type


@router.patch("/types/{fuel_type_id}/threshold", response_model=FuelTypeResponse)
def update_fuel_type_threshold(
    fuel_type_id: UUID,
    payload: FuelTypeThresholdUpdate,
    request: Request,
    session: DatabaseSession,
    actor: FuelManager,
) -> FuelType:
    fuel_type = session.scalar(
        select(FuelType).where(FuelType.id == fuel_type_id).with_for_update()
    )
    if fuel_type is None:
        _error(404, "FUEL_TYPE_NOT_FOUND", "Fuel type was not found.")
    before = fuel_type.low_stock_threshold_litres
    fuel_type.low_stock_threshold_litres = payload.low_stock_threshold_litres
    fuel_type.updated_by_id = actor.id
    _audit(
        session,
        action="type_threshold_updated",
        entity_type="fuel_type",
        entity_id=fuel_type.id,
        actor_id=actor.id,
        remote_address=_remote_address(request),
        before={"low_stock_threshold_litres": before},
        after=payload.model_dump(mode="json"),
    )
    _commit(session)
    return fuel_type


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


@router.get("/receipts", response_model=list[FuelReceiptResponse])
def receipts(
    session: DatabaseSession, actor: FuelReader, offset: Offset = 0, limit: Limit = 100
) -> list[FuelReceiptResponse]:
    records = session.scalars(
        select(FuelReceipt).order_by(FuelReceipt.created_at.desc()).offset(offset).limit(limit)
    )
    return [receipt_response(session, receipt) for receipt in records]


@router.post("/receipts", response_model=FuelReceiptResponse, status_code=status.HTTP_201_CREATED)
def create_fuel_receipt(
    payload: FuelReceiptCreate, request: Request, session: DatabaseSession, actor: FuelManager
) -> FuelReceiptResponse:
    return create_receipt(
        session, payload, actor_id=actor.id, remote_address=_remote_address(request)
    )


@router.get("/receipts/{receipt_id}", response_model=FuelReceiptResponse)
def fuel_receipt(
    receipt_id: UUID, session: DatabaseSession, actor: FuelReader
) -> FuelReceiptResponse:
    return get_receipt(session, receipt_id)


@router.post("/receipts/{receipt_id}/post", response_model=FuelReceiptResponse)
def post_fuel_receipt(
    receipt_id: UUID, request: Request, session: DatabaseSession, actor: FuelManager
) -> FuelReceiptResponse:
    return post_receipt(
        session, receipt_id, actor_id=actor.id, remote_address=_remote_address(request)
    )


@router.get("/assets", response_model=list[FuelAssetResponse])
def fuel_assets(
    session: DatabaseSession,
    actor: Annotated[
        AuthenticatedUser,
        Depends(
            require_any_permission(
                "fuel:read", "fuel:manage", "fuel:request", "fuel:review_requests"
            )
        ),
    ],
    offset: Offset = 0,
    limit: Limit = 100,
) -> list[FuelAsset]:
    query = select(FuelAsset).order_by(FuelAsset.code)
    if not any(
        actor.has_permission(p) for p in ("fuel:read", "fuel:manage", "fuel:review_requests")
    ):
        query = query.where(
            or_(
                FuelAsset.department_id.is_(None), FuelAsset.department_id.in_(actor.department_ids)
            )
        )
    return list(session.scalars(query.offset(offset).limit(limit)))


@router.post("/assets", response_model=FuelAssetResponse, status_code=status.HTTP_201_CREATED)
def register_fuel_asset(
    payload: FuelAssetCreate, request: Request, session: DatabaseSession, actor: FuelManager
) -> FuelAsset:
    return create_asset(
        session, payload, actor_id=actor.id, remote_address=_remote_address(request)
    )


@router.get("/assets/{asset_id}", response_model=FuelAssetResponse)
def fuel_asset(
    asset_id: UUID,
    session: DatabaseSession,
    actor: Annotated[
        AuthenticatedUser,
        Depends(
            require_any_permission(
                "fuel:read", "fuel:manage", "fuel:request", "fuel:review_requests"
            )
        ),
    ],
) -> FuelAsset:
    asset = get_asset(session, asset_id)
    if not any(
        actor.has_permission(p) for p in ("fuel:read", "fuel:manage", "fuel:review_requests")
    ):
        if asset.department_id is not None and asset.department_id not in actor.department_ids:
            _error(404, "FUEL_ASSET_NOT_FOUND", "Fuel asset was not found.")
    return asset


@router.patch("/assets/{asset_id}", response_model=FuelAssetResponse)
def patch_fuel_asset(
    asset_id: UUID,
    payload: FuelAssetUpdate,
    request: Request,
    session: DatabaseSession,
    actor: FuelManager,
) -> FuelAsset:
    return update_asset(
        session, asset_id, payload, actor_id=actor.id, remote_address=_remote_address(request)
    )


@router.get("/assets/{asset_id}/issues", response_model=list[FuelAssetIssueHistory])
def fuel_asset_issues(
    asset_id: UUID,
    session: DatabaseSession,
    actor: FuelReader,
    offset: Offset = 0,
    limit: Limit = 100,
) -> list[FuelAssetIssueHistory]:
    return issue_history(session, asset_id, offset=offset, limit=limit)


@router.post(
    "/assets/{asset_id}/consumption",
    response_model=FuelConsumptionResponse,
    status_code=status.HTTP_201_CREATED,
)
def record_asset_consumption(
    asset_id: UUID,
    payload: FuelConsumptionCreate,
    request: Request,
    session: DatabaseSession,
    actor: FuelManager,
) -> FuelConsumptionResponse:
    return create_consumption(
        session, asset_id, payload, actor_id=actor.id, remote_address=_remote_address(request)
    )


@router.get("/assets/{asset_id}/consumption", response_model=list[FuelConsumptionResponse])
def fuel_asset_consumption(
    asset_id: UUID,
    session: DatabaseSession,
    actor: FuelReader,
    offset: Offset = 0,
    limit: Limit = 100,
) -> list[FuelConsumptionResponse]:
    get_asset(session, asset_id)
    measurements = session.scalars(
        select(FuelConsumptionMeasurement)
        .where(FuelConsumptionMeasurement.asset_id == asset_id)
        .order_by(
            FuelConsumptionMeasurement.period_end.desc(), FuelConsumptionMeasurement.id.desc()
        )
        .offset(offset)
        .limit(limit)
    )
    return [consumption_response(measurement) for measurement in measurements]


@router.get("/requests", response_model=list[FuelRequestResponse])
def fuel_requests(
    session: DatabaseSession,
    actor: Annotated[
        AuthenticatedUser,
        Depends(require_any_permission("fuel:request", "fuel:review_requests", "fuel:manage")),
    ],
    status_filter: Annotated[
        Literal["draft", "submitted", "approved", "rejected", "cancelled"] | None,
        Query(alias="status"),
    ] = None,
    offset: Offset = 0,
    limit: Limit = 100,
) -> list[FuelRequest]:
    query = _visible_fuel_requests(actor)
    if status_filter is not None:
        query = query.where(FuelRequest.status == status_filter)
    return list(
        session.scalars(
            query.order_by(FuelRequest.created_at.desc(), FuelRequest.id.desc())
            .offset(offset)
            .limit(limit)
        )
    )


def _visible_fuel_requests(actor: AuthenticatedUser) -> Select[tuple[FuelRequest]]:
    query = select(FuelRequest)
    if not actor.has_permission("fuel:review_requests") and not actor.has_permission("fuel:manage"):
        query = query.where(FuelRequest.requested_by_id == actor.id)
    return query


@router.post("/requests", response_model=FuelRequestResponse, status_code=status.HTTP_201_CREATED)
def submit_fuel_request(
    payload: FuelRequestCreate, request: Request, session: DatabaseSession, actor: FuelRequester
) -> FuelRequest:
    return create_request(session, payload, actor=actor, remote_address=_remote_address(request))


@router.get("/requests/{request_id}", response_model=FuelRequestResponse)
def fuel_request(
    request_id: UUID,
    session: DatabaseSession,
    actor: Annotated[
        AuthenticatedUser,
        Depends(require_any_permission("fuel:request", "fuel:review_requests", "fuel:manage")),
    ],
) -> FuelRequest:
    item = session.scalar(_visible_fuel_requests(actor).where(FuelRequest.id == request_id))
    if item is None:
        _error(404, "FUEL_REQUEST_NOT_FOUND", "Fuel request was not found.")
    return item


@router.post("/requests/{request_id}/decision", response_model=FuelRequestResponse)
def review_fuel_request(
    request_id: UUID,
    payload: FuelDecision,
    request: Request,
    session: DatabaseSession,
    actor: FuelRequestReviewer,
) -> FuelRequest:
    return decide_request(
        session, request_id, payload, actor_id=actor.id, remote_address=_remote_address(request)
    )


@router.post("/issues", response_model=FuelIssueResponse, status_code=status.HTTP_201_CREATED)
def create_fuel_issue(
    payload: FuelIssueCreate, request: Request, session: DatabaseSession, actor: FuelManager
) -> FuelIssue:
    return create_issue(
        session, payload, actor_id=actor.id, remote_address=_remote_address(request)
    )


@router.get("/issues", response_model=list[FuelIssueResponse])
def fuel_issues(
    session: DatabaseSession, actor: FuelReader, offset: Offset = 0, limit: Limit = 100
) -> list[FuelIssue]:
    return list(
        session.scalars(
            select(FuelIssue).order_by(FuelIssue.created_at.desc()).offset(offset).limit(limit)
        )
    )


@router.get("/issues/{issue_id}", response_model=FuelIssueDetail)
def fuel_issue(issue_id: UUID, session: DatabaseSession, actor: FuelReader) -> FuelIssueDetail:
    issue = session.get(FuelIssue, issue_id)
    if issue is None:
        _error(404, "FUEL_ISSUE_NOT_FOUND", "Fuel issue was not found.")
    fuel_request = session.get(FuelRequest, issue.request_id)
    if fuel_request is None:
        _error(409, "FUEL_REQUEST_NOT_FOUND", "The issue's fuel request was not found.")
    lines = session.execute(
        select(FuelIssueLine, FuelPumpAssignment.pump_id)
        .outerjoin(FuelPumpAssignment, FuelPumpAssignment.id == FuelIssueLine.pump_assignment_id)
        .where(FuelIssueLine.issue_id == issue.id)
        .order_by(FuelIssueLine.line_number)
    ).all()
    readings = list(
        session.scalars(
            select(FuelMeterReading)
            .where(FuelMeterReading.issue_line_id.in_([line.id for line, _ in lines]))
            .order_by(FuelMeterReading.read_at, FuelMeterReading.id)
        )
    )
    return FuelIssueDetail(
        **FuelIssueResponse.model_validate(issue).model_dump(),
        request=FuelRequestResponse.model_validate(fuel_request),
        lines=[
            FuelIssueLineDetail(
                **FuelIssueLineResponse.model_validate(line).model_dump(),
                pump_id=pump_id,
                readings=[
                    FuelMeterReadingResponse.model_validate(reading)
                    for reading in readings
                    if reading.issue_line_id == line.id
                ],
            )
            for line, pump_id in lines
        ],
    )


@router.get("/issues/{issue_id}/lines", response_model=list[FuelIssueLineResponse])
def fuel_issue_lines(
    issue_id: UUID, session: DatabaseSession, actor: FuelReader
) -> list[FuelIssueLine]:
    return list(
        session.scalars(
            select(FuelIssueLine)
            .where(FuelIssueLine.issue_id == issue_id)
            .order_by(FuelIssueLine.line_number)
        )
    )


@router.post(
    "/issues/{issue_id}/lines",
    response_model=FuelIssueLineResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_fuel_issue_line(
    issue_id: UUID,
    payload: FuelIssueLineCreate,
    request: Request,
    session: DatabaseSession,
    actor: FuelManager,
) -> FuelIssueLine:
    return add_issue_line(
        session, issue_id, payload, actor_id=actor.id, remote_address=_remote_address(request)
    )


@router.post("/issues/{issue_id}/post", response_model=FuelIssueResponse)
def post_fuel_issue(
    issue_id: UUID, request: Request, session: DatabaseSession, actor: FuelManager
) -> FuelIssue:
    return post_issue(session, issue_id, actor_id=actor.id, remote_address=_remote_address(request))


@router.post("/issues/{issue_id}/cancel", response_model=FuelIssueResponse)
def cancel_fuel_issue(
    issue_id: UUID,
    payload: FuelIssueCancellation,
    request: Request,
    session: DatabaseSession,
    actor: FuelManager,
) -> FuelIssue:
    return cancel_issue(
        session,
        issue_id,
        payload.reason,
        actor_id=actor.id,
        remote_address=_remote_address(request),
    )


@router.post(
    "/reconciliations",
    response_model=FuelReconciliationResponse,
    status_code=status.HTTP_201_CREATED,
)
def submit_reconciliation(
    payload: FuelReconciliationCreate,
    request: Request,
    session: DatabaseSession,
    actor: FuelManager,
) -> FuelReconciliationResponse:
    return create_reconciliation(
        session, payload, actor_id=actor.id, remote_address=_remote_address(request)
    )


@router.get("/reconciliations", response_model=list[FuelReconciliationResponse])
def fuel_reconciliations(
    session: DatabaseSession,
    actor: Annotated[
        AuthenticatedUser,
        Depends(require_any_permission("fuel:read", "fuel:manage", "fuel:approve_corrections")),
    ],
    offset: Offset = 0,
    limit: Limit = 100,
) -> list[FuelReconciliationResponse]:
    records = session.scalars(
        select(FuelReconciliation)
        .order_by(FuelReconciliation.counted_at.desc(), FuelReconciliation.id.desc())
        .offset(offset)
        .limit(limit)
    )
    return [reconciliation_response(record) for record in records]


@router.get("/reconciliations/{reconciliation_id}", response_model=FuelReconciliationResponse)
def fuel_reconciliation(
    reconciliation_id: UUID,
    session: DatabaseSession,
    actor: Annotated[
        AuthenticatedUser,
        Depends(require_any_permission("fuel:read", "fuel:manage", "fuel:approve_corrections")),
    ],
) -> FuelReconciliationResponse:
    record = session.get(FuelReconciliation, reconciliation_id)
    if record is None:
        _error(404, "FUEL_RECONCILIATION_NOT_FOUND", "Fuel reconciliation was not found.")
    return reconciliation_response(record)


@router.post(
    "/adjustments", response_model=FuelAdjustmentResponse, status_code=status.HTTP_201_CREATED
)
def submit_adjustment(
    payload: FuelAdjustmentCreate, request: Request, session: DatabaseSession, actor: FuelManager
) -> FuelAdjustment:
    return create_adjustment(
        session, payload, actor_id=actor.id, remote_address=_remote_address(request)
    )


@router.get("/adjustments", response_model=list[FuelAdjustmentResponse])
def fuel_adjustments(
    session: DatabaseSession,
    actor: Annotated[
        AuthenticatedUser,
        Depends(require_any_permission("fuel:read", "fuel:manage", "fuel:approve_corrections")),
    ],
    offset: Offset = 0,
    limit: Limit = 100,
) -> list[FuelAdjustment]:
    return list(
        session.scalars(
            select(FuelAdjustment)
            .order_by(FuelAdjustment.created_at.desc())
            .offset(offset)
            .limit(limit)
        )
    )


@router.post("/adjustments/{correction_id}/decision", response_model=FuelAdjustmentResponse)
def decide_adjustment(
    correction_id: UUID,
    payload: FuelDecision,
    request: Request,
    session: DatabaseSession,
    actor: FuelCorrectionApprover,
) -> FuelAdjustment:
    result = decide_correction(
        session,
        FuelAdjustment,
        correction_id,
        payload,
        actor_id=actor.id,
        remote_address=_remote_address(request),
    )
    assert isinstance(result, FuelAdjustment)
    return result


@router.post("/reversals", response_model=FuelReversalResponse, status_code=status.HTTP_201_CREATED)
def submit_reversal(
    payload: FuelReversalCreate, request: Request, session: DatabaseSession, actor: FuelManager
) -> FuelReversal:
    return create_reversal(
        session, payload, actor_id=actor.id, remote_address=_remote_address(request)
    )


@router.get("/reversals", response_model=list[FuelReversalResponse])
def fuel_reversals(
    session: DatabaseSession,
    actor: Annotated[
        AuthenticatedUser,
        Depends(require_any_permission("fuel:read", "fuel:manage", "fuel:approve_corrections")),
    ],
    offset: Offset = 0,
    limit: Limit = 100,
) -> list[FuelReversal]:
    return list(
        session.scalars(
            select(FuelReversal)
            .order_by(FuelReversal.created_at.desc())
            .offset(offset)
            .limit(limit)
        )
    )


@router.post("/reversals/{correction_id}/decision", response_model=FuelReversalResponse)
def decide_reversal(
    correction_id: UUID,
    payload: FuelDecision,
    request: Request,
    session: DatabaseSession,
    actor: FuelCorrectionApprover,
) -> FuelReversal:
    result = decide_correction(
        session,
        FuelReversal,
        correction_id,
        payload,
        actor_id=actor.id,
        remote_address=_remote_address(request),
    )
    assert isinstance(result, FuelReversal)
    return result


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
