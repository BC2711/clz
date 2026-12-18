from __future__ import annotations

from datetime import UTC, datetime
from decimal import ROUND_HALF_UP, Decimal, localcontext
from uuid import UUID, uuid4

from sqlalchemy import and_, case, func, select
from sqlalchemy.orm import Session, aliased

from app.modules.fuel.models import (
    FuelAsset,
    FuelConsumptionMeasurement,
    FuelIssue,
    FuelIssueLine,
    FuelRequest,
    FuelReversal,
    FuelStockMovement,
    FuelType,
)
from app.modules.fuel.schemas import (
    FuelAssetCreate,
    FuelAssetIssueHistory,
    FuelAssetUpdate,
    FuelConsumptionCreate,
    FuelConsumptionResponse,
)
from app.modules.fuel.service import (
    _audit,
    _commit,
    _error,
    _idempotent_result,
    _persist_idempotent,
)
from app.modules.identity.models import Department


def get_asset(session: Session, asset_id: UUID, *, lock: bool = False) -> FuelAsset:
    query = select(FuelAsset).where(FuelAsset.id == asset_id)
    if lock:
        query = query.with_for_update()
    asset = session.scalar(query)
    if asset is None:
        _error(404, "FUEL_ASSET_NOT_FOUND", "Fuel asset was not found.")
    return asset


def _validate_department(session: Session, department_id: UUID) -> None:
    department = session.get(Department, department_id)
    if department is None or not department.is_active:
        _error(422, "INVALID_DEPARTMENT", "Department does not exist or is inactive.")


def create_asset(
    session: Session, payload: FuelAssetCreate, *, actor_id: UUID, remote_address: str | None
) -> FuelAsset:
    _validate_department(session, payload.department_id)
    asset = FuelAsset(
        id=uuid4(), **payload.model_dump(), created_by_id=actor_id, updated_by_id=actor_id
    )
    session.add(asset)
    _audit(
        session,
        action="asset_created",
        entity_type="fuel_asset",
        entity_id=asset.id,
        actor_id=actor_id,
        remote_address=remote_address,
        after=payload.model_dump(mode="json"),
    )
    _commit(session)
    return asset


def update_asset(
    session: Session,
    asset_id: UUID,
    payload: FuelAssetUpdate,
    *,
    actor_id: UUID,
    remote_address: str | None,
) -> FuelAsset:
    asset = get_asset(session, asset_id, lock=True)
    changes = payload.model_dump(exclude_unset=True)
    if "department_id" in changes:
        assert payload.department_id is not None
        _validate_department(session, payload.department_id)
    if asset.asset_type == "vehicle":
        if (
            "boat_identifier" in changes
            or "engine_identifier" in changes
            or ("registration_number" in changes and not payload.registration_number)
        ):
            _error(
                422, "INVALID_FUEL_ASSET", "Vehicles require a registration, not boat identifiers."
            )
    elif "registration_number" in changes or (
        "boat_identifier" in changes and not payload.boat_identifier
    ):
        _error(
            422,
            "INVALID_FUEL_ASSET",
            "Boats require a boat identifier, not a vehicle registration.",
        )
    before = {field: getattr(asset, field) for field in changes}
    for field, value in changes.items():
        setattr(asset, field, value)
    asset.updated_by_id = actor_id
    _audit(
        session,
        action="asset_updated",
        entity_type="fuel_asset",
        entity_id=asset.id,
        actor_id=actor_id,
        remote_address=remote_address,
        before=before,
        after=changes,
    )
    _commit(session)
    return asset


def validate_asset_issue(
    asset: FuelAsset, odometer: Decimal | None, engine_hours: Decimal | None
) -> None:
    if not asset.is_active:
        _error(422, "INACTIVE_FUEL_ASSET", "Fuel cannot be issued to an inactive asset.")
    if (asset.asset_type == "vehicle" and engine_hours is not None) or (
        asset.asset_type == "boat" and odometer is not None
    ):
        _error(422, "INVALID_ASSET_READING", "The reading must match the asset category.")


def issue_history(
    session: Session, asset_id: UUID, *, offset: int, limit: int
) -> list[FuelAssetIssueHistory]:
    get_asset(session, asset_id)
    rows = session.execute(
        select(FuelIssue, FuelRequest)
        .join(FuelRequest, FuelRequest.id == FuelIssue.request_id)
        .where(FuelRequest.asset_id == asset_id, FuelIssue.status == "posted")
        .order_by(FuelIssue.issued_at.desc(), FuelIssue.id.desc())
        .offset(offset)
        .limit(limit)
    ).all()
    issue_ids = [issue.id for issue, _ in rows]
    reversal_movement = aliased(FuelStockMovement)
    totals = {
        issue_id: (issued, reversed_litres, line_count, movement_count)
        for issue_id, issued, reversed_litres, line_count, movement_count in session.execute(
            select(
                FuelIssueLine.issue_id,
                func.sum(FuelIssueLine.litres),
                func.sum(case((reversal_movement.id.is_not(None), FuelIssueLine.litres), else_=0)),
                func.count(FuelIssueLine.id),
                func.count(FuelStockMovement.id),
            )
            .outerjoin(FuelStockMovement, FuelStockMovement.issue_line_id == FuelIssueLine.id)
            .outerjoin(
                FuelReversal,
                and_(
                    FuelReversal.original_movement_id == FuelStockMovement.id,
                    FuelReversal.status == "posted",
                ),
            )
            .outerjoin(reversal_movement, reversal_movement.reversal_id == FuelReversal.id)
            .where(FuelIssueLine.issue_id.in_(issue_ids))
            .group_by(FuelIssueLine.issue_id)
        )
    }
    result = []
    for issue, request in rows:
        if (
            issue.id not in totals
            or issue.issued_at is None
            or issue.issued_by_id is None
            or request.decided_by_id is None
        ):
            _error(409, "INVALID_FUEL_ISSUE", "A posted issue has incomplete history.")
        issued, reversed_litres, line_count, movement_count = totals[issue.id]
        if line_count != movement_count:
            _error(409, "INVALID_FUEL_ISSUE", "A posted issue has incomplete ledger movements.")
        result.append(
            FuelAssetIssueHistory(
                issue_id=issue.id,
                issue_reference=issue.reference,
                request_reference=request.reference,
                fuel_type_id=request.fuel_type_id,
                department_id=request.department_id,
                driver_or_operator=issue.driver_or_operator,
                destination=request.destination,
                purpose=request.purpose,
                issued_at=issue.issued_at,
                issued_by_id=issue.issued_by_id,
                authorised_by_id=request.decided_by_id,
                odometer=issue.odometer,
                engine_hours=issue.engine_hours,
                litres_issued=issued,
                litres_reversed=reversed_litres,
                net_litres_issued=issued - reversed_litres,
            )
        )
    return result


def consumption_response(measurement: FuelConsumptionMeasurement) -> FuelConsumptionResponse:
    with localcontext() as context:
        context.prec = 50
        divisor = measurement.end_reading - measurement.start_reading
        multiplier = Decimal("100") if measurement.reading_type == "odometer" else Decimal("1")
        rate = (measurement.litres_consumed * multiplier / divisor).quantize(
            Decimal("0.0001"), rounding=ROUND_HALF_UP
        )
    return FuelConsumptionResponse(
        id=measurement.id,
        asset_id=measurement.asset_id,
        client_transaction_id=measurement.client_transaction_id,
        fuel_type_id=measurement.fuel_type_id,
        period_start=measurement.period_start,
        period_end=measurement.period_end,
        start_reading=measurement.start_reading,
        end_reading=measurement.end_reading,
        litres_consumed=measurement.litres_consumed,
        evidence_reference=measurement.evidence_reference,
        reading_type=measurement.reading_type,
        recorded_by_id=measurement.recorded_by_id,
        created_at=measurement.created_at,
        consumption_rate=rate,
        rate_unit=(
            "litres_per_100_km"
            if measurement.reading_type == "odometer"
            else "litres_per_engine_hour"
        ),
    )


def create_consumption(
    session: Session,
    asset_id: UUID,
    payload: FuelConsumptionCreate,
    *,
    actor_id: UUID,
    remote_address: str | None,
) -> FuelConsumptionResponse:
    replay_query = (
        select(FuelConsumptionMeasurement).where(
            FuelConsumptionMeasurement.client_transaction_id == payload.client_transaction_id
        )
        if payload.client_transaction_id is not None
        else None
    )
    context = {"asset_id": str(asset_id)}
    existing = _idempotent_result(
        session,
        replay_query,
        payload,
        actor_id=actor_id,
        action="consumption_recorded",
        context=context,
    )
    if existing is not None:
        return consumption_response(existing)
    asset = get_asset(session, asset_id, lock=True)
    if session.get(FuelType, payload.fuel_type_id) is None:
        _error(422, "INVALID_FUEL_TYPE", "Fuel type does not exist.")
    if payload.period_end > datetime.now(UTC):
        _error(422, "INVALID_CONSUMPTION_PERIOD", "Consumption cannot be recorded for the future.")
    measurement = FuelConsumptionMeasurement(
        id=uuid4(),
        asset_id=asset.id,
        **payload.model_dump(),
        reading_type="odometer" if asset.asset_type == "vehicle" else "engine_hours",
        recorded_by_id=actor_id,
        created_by_id=actor_id,
    )
    session.add(measurement)
    _audit(
        session,
        action="consumption_recorded",
        entity_type="fuel_consumption",
        entity_id=measurement.id,
        actor_id=actor_id,
        remote_address=remote_address,
        after={"asset_id": str(asset.id), **payload.model_dump(mode="json")},
    )
    existing = _persist_idempotent(
        session,
        replay_query,
        payload,
        actor_id=actor_id,
        action="consumption_recorded",
        context=context,
    )
    return consumption_response(existing if existing is not None else measurement)
