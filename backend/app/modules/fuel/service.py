from __future__ import annotations

from datetime import UTC, datetime
from decimal import Decimal
from typing import NoReturn
from uuid import UUID, uuid4

from fastapi import HTTPException
from fastapi.encoders import jsonable_encoder
from pydantic import BaseModel, ValidationError
from sqlalchemy import Select, func, or_, select
from sqlalchemy.exc import DBAPIError, IntegrityError
from sqlalchemy.orm import Session

from app.db.model_base import IdentifiedEntity
from app.modules.fuel.models import (
    FuelIssue,
    FuelIssueLine,
    FuelMeterReading,
    FuelPump,
    FuelPumpAssignment,
    FuelStockMovement,
    FuelStorageUnit,
    FuelType,
)
from app.modules.fuel.schemas import (
    FuelAssignmentCreate,
    FuelMeterReadingCreate,
    FuelPumpCreate,
    FuelPumpUpdate,
    FuelStorageRegister,
    FuelStorageUnitResponse,
    FuelStorageUpdate,
)
from app.modules.identity.service import record_audit_event
from app.modules.platform.models import AuditLog


def _error(status: int, code: str, message: str) -> NoReturn:
    raise HTTPException(status_code=status, detail={"code": code, "message": message})


def _persist(session: Session, *, commit: bool) -> None:
    try:
        if commit:
            session.commit()
        else:
            session.flush()
    except IntegrityError as exc:
        session.rollback()
        raise HTTPException(
            status_code=409,
            detail={
                "code": "FUEL_CONFLICT",
                "message": "Fuel data conflicts with existing records.",
            },
        ) from exc
    except DBAPIError as exc:
        session.rollback()
        if getattr(exc.orig, "sqlstate", None) == "P0001":
            raise HTTPException(
                status_code=409,
                detail={"code": "FUEL_CONFLICT", "message": str(exc.orig).splitlines()[0]},
            ) from exc
        raise


def _commit(session: Session) -> None:
    _persist(session, commit=True)


def _flush(session: Session) -> None:
    _persist(session, commit=False)


def _idempotent_result[T: IdentifiedEntity](
    session: Session,
    query: Select[tuple[T]] | None,
    payload: BaseModel,
    *,
    actor_id: UUID,
    action: str,
    context: dict[str, object] | None = None,
) -> T | None:
    if query is None:
        return None
    item = session.scalar(query)
    if item is None:
        return None
    audit = session.scalar(
        select(AuditLog).where(
            AuditLog.entity_id == item.id,
            AuditLog.action == f"fuel.{action}",
        )
    )
    data = audit.after_data if audit is not None else None
    if audit is not None and audit.actor_id == actor_id and data is not None:
        try:
            original = type(payload).model_validate(
                {name: data[name] for name in type(payload).model_fields if name in data}
            )
        except ValidationError:
            original = None
        if original == payload and all(
            data.get(key) == value for key, value in (context or {}).items()
        ):
            return item
    _error(409, "FUEL_IDEMPOTENCY_CONFLICT", "The client transaction ID is already in use.")


def _persist_idempotent[T: IdentifiedEntity](
    session: Session,
    query: Select[tuple[T]] | None,
    payload: BaseModel,
    *,
    actor_id: UUID,
    action: str,
    context: dict[str, object] | None = None,
    flush: bool = False,
) -> T | None:
    try:
        _persist(session, commit=not flush)
    except HTTPException as exc:
        if exc.status_code != 409:
            raise
        result = _idempotent_result(
            session, query, payload, actor_id=actor_id, action=action, context=context
        )
        if result is None:
            raise
        return result
    return None


def _audit(
    session: Session,
    *,
    action: str,
    entity_type: str,
    entity_id: UUID,
    actor_id: UUID,
    remote_address: str | None,
    before: dict[str, object] | None = None,
    after: dict[str, object] | None = None,
) -> None:
    record_audit_event(
        session,
        action=f"fuel.{action}",
        entity_type=entity_type,
        entity_id=entity_id,
        actor_id=actor_id,
        remote_address=remote_address,
        before_data=jsonable_encoder(before) if before is not None else None,
        after_data=jsonable_encoder(after) if after is not None else None,
    )


def _utc(value: datetime) -> datetime:
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)


def _storage(session: Session, storage_id: UUID, *, lock: bool = False) -> FuelStorageUnit:
    query = select(FuelStorageUnit).where(FuelStorageUnit.id == storage_id)
    if lock:
        query = query.with_for_update()
    unit = session.scalar(query)
    if unit is None:
        _error(404, "FUEL_STORAGE_NOT_FOUND", "Fuel storage unit was not found.")
    return unit


def get_pump(session: Session, pump_id: UUID, *, lock: bool = False) -> FuelPump:
    query = select(FuelPump).where(FuelPump.id == pump_id)
    if lock:
        query = query.with_for_update()
    pump = session.scalar(query)
    if pump is None:
        _error(404, "FUEL_PUMP_NOT_FOUND", "Fuel pump was not found.")
    return pump


def _balance(session: Session, storage_id: UUID) -> Decimal:
    return session.scalar(
        select(func.coalesce(func.sum(FuelStockMovement.litres_delta), 0)).where(
            FuelStockMovement.storage_unit_id == storage_id
        )
    ) or Decimal("0")


def storage_response(
    unit: FuelStorageUnit,
    balance: Decimal,
    ledger_entries_count: int,
    type_threshold: Decimal | None,
) -> FuelStorageUnitResponse:
    threshold = (
        unit.low_stock_threshold_litres
        if unit.low_stock_threshold_litres is not None
        else type_threshold
    )
    return FuelStorageUnitResponse(
        id=unit.id,
        code=unit.code,
        fuel_type_id=unit.fuel_type_id,
        location=unit.location,
        capacity_litres=unit.capacity_litres,
        capacity_verified_at=unit.capacity_verified_at,
        capacity_verified_by_id=unit.capacity_verified_by_id,
        low_stock_threshold_litres=unit.low_stock_threshold_litres,
        is_active=unit.is_active,
        balance_litres=balance,
        ledger_entries_count=ledger_entries_count,
        effective_low_stock_threshold_litres=threshold,
        is_low_stock=threshold is not None and balance <= threshold,
    )


def list_storage(
    session: Session, *, offset: int, limit: int | None
) -> list[FuelStorageUnitResponse]:
    totals = (
        select(
            FuelStockMovement.storage_unit_id,
            func.sum(FuelStockMovement.litres_delta).label("balance"),
            func.count(FuelStockMovement.id).label("entries"),
        )
        .group_by(FuelStockMovement.storage_unit_id)
        .subquery()
    )
    rows = session.execute(
        select(
            FuelStorageUnit,
            func.coalesce(totals.c.balance, 0),
            func.coalesce(totals.c.entries, 0),
            FuelType.low_stock_threshold_litres,
        )
        .join(FuelType, FuelType.id == FuelStorageUnit.fuel_type_id)
        .outerjoin(totals, totals.c.storage_unit_id == FuelStorageUnit.id)
        .order_by(FuelStorageUnit.code, FuelStorageUnit.id)
        .offset(offset)
        .limit(limit)
    )
    return [
        storage_response(unit, Decimal(balance), entries, threshold)
        for unit, balance, entries, threshold in rows
    ]


def get_storage(session: Session, storage_id: UUID) -> FuelStorageUnitResponse:
    unit = _storage(session, storage_id)
    balance, count = session.execute(
        select(
            func.coalesce(func.sum(FuelStockMovement.litres_delta), 0),
            func.count(FuelStockMovement.id),
        ).where(FuelStockMovement.storage_unit_id == unit.id)
    ).one()
    fuel_type = session.get_one(FuelType, unit.fuel_type_id)
    return storage_response(unit, Decimal(balance), count, fuel_type.low_stock_threshold_litres)


def register_storage(
    session: Session,
    payload: FuelStorageRegister,
    *,
    actor_id: UUID,
    remote_address: str | None,
) -> FuelStorageUnitResponse:
    fuel_type = session.get(FuelType, payload.fuel_type_id)
    if fuel_type is None or not fuel_type.is_active:
        _error(422, "INVALID_FUEL_TYPE", "Fuel type does not exist or is inactive.")
    unit = FuelStorageUnit(
        id=uuid4(),
        code=payload.code.strip(),
        fuel_type_id=payload.fuel_type_id,
        location=payload.location.strip(),
        capacity_litres=payload.capacity_litres,
        capacity_verified_at=datetime.now(UTC) if payload.capacity_litres is not None else None,
        capacity_verified_by_id=actor_id if payload.capacity_litres is not None else None,
        low_stock_threshold_litres=payload.low_stock_threshold_litres,
        created_by_id=actor_id,
        updated_by_id=actor_id,
    )
    session.add(unit)
    _audit(
        session,
        action="storage_created",
        entity_type="fuel_storage_unit",
        entity_id=unit.id,
        actor_id=actor_id,
        remote_address=remote_address,
        after=payload.model_dump(mode="json"),
    )
    _commit(session)
    session.refresh(unit)
    return storage_response(unit, Decimal("0"), 0, fuel_type.low_stock_threshold_litres)


def update_storage(
    session: Session,
    storage_id: UUID,
    payload: FuelStorageUpdate,
    *,
    actor_id: UUID,
    remote_address: str | None,
) -> FuelStorageUnitResponse:
    unit = _storage(session, storage_id, lock=True)
    balance = _balance(session, unit.id)
    before = {
        "location": unit.location,
        "capacity_litres": unit.capacity_litres,
        "capacity_verified_at": unit.capacity_verified_at,
        "capacity_verified_by_id": unit.capacity_verified_by_id,
        "low_stock_threshold_litres": unit.low_stock_threshold_litres,
        "is_active": unit.is_active,
    }
    if "capacity_litres" in payload.model_fields_set:
        if payload.capacity_litres is not None and payload.capacity_litres < balance:
            _error(422, "INVALID_CAPACITY", "Capacity cannot be below the current balance.")
        unit.capacity_litres = payload.capacity_litres
        unit.capacity_verified_at = (
            datetime.now(UTC) if payload.capacity_litres is not None else None
        )
        unit.capacity_verified_by_id = actor_id if payload.capacity_litres is not None else None
    if "location" in payload.model_fields_set and payload.location is not None:
        unit.location = payload.location.strip()
    if "low_stock_threshold_litres" in payload.model_fields_set:
        unit.low_stock_threshold_litres = payload.low_stock_threshold_litres
    if payload.is_active is not None:
        unit.is_active = payload.is_active
    unit.updated_by_id = actor_id
    _audit(
        session,
        action="storage_updated",
        entity_type="fuel_storage_unit",
        entity_id=unit.id,
        actor_id=actor_id,
        remote_address=remote_address,
        before=before,
        after={
            "location": unit.location,
            "capacity_litres": unit.capacity_litres,
            "capacity_verified_at": unit.capacity_verified_at,
            "capacity_verified_by_id": unit.capacity_verified_by_id,
            "low_stock_threshold_litres": unit.low_stock_threshold_litres,
            "is_active": unit.is_active,
        },
    )
    _commit(session)
    return get_storage(session, unit.id)


def register_pump(
    session: Session,
    payload: FuelPumpCreate,
    *,
    actor_id: UUID,
    remote_address: str | None,
) -> FuelPump:
    pump = FuelPump(
        id=uuid4(),
        code=payload.code.strip(),
        serial_number=payload.serial_number.strip() if payload.serial_number else None,
        meter_type=payload.meter_type,
        notes=payload.notes,
        created_by_id=actor_id,
        updated_by_id=actor_id,
    )
    session.add(pump)
    _audit(
        session,
        action="pump_created",
        entity_type="fuel_pump",
        entity_id=pump.id,
        actor_id=actor_id,
        remote_address=remote_address,
        after=payload.model_dump(mode="json"),
    )
    _commit(session)
    session.refresh(pump)
    return pump


def update_pump(
    session: Session,
    pump_id: UUID,
    payload: FuelPumpUpdate,
    *,
    actor_id: UUID,
    remote_address: str | None,
) -> FuelPump:
    pump = get_pump(session, pump_id, lock=True)
    before = {
        "serial_number": pump.serial_number,
        "meter_type": pump.meter_type,
        "meter_version": pump.meter_version,
        "is_active": pump.is_active,
        "notes": pump.notes,
    }
    if payload.meter_type is not None and payload.meter_type != pump.meter_type:
        if not (payload.meter_change_reason or "").strip():
            _error(422, "METER_CHANGE_REASON_REQUIRED", "Meter type changes require a reason.")
        pump.meter_type = payload.meter_type
        pump.meter_version += 1
    if "serial_number" in payload.model_fields_set:
        pump.serial_number = payload.serial_number.strip() if payload.serial_number else None
    if "notes" in payload.model_fields_set:
        pump.notes = payload.notes
    if payload.is_active is not None:
        pump.is_active = payload.is_active
    pump.updated_by_id = actor_id
    _audit(
        session,
        action="pump_updated",
        entity_type="fuel_pump",
        entity_id=pump.id,
        actor_id=actor_id,
        remote_address=remote_address,
        before=before,
        after={
            "serial_number": pump.serial_number,
            "meter_type": pump.meter_type,
            "meter_version": pump.meter_version,
            "meter_change_reason": payload.meter_change_reason,
            "is_active": pump.is_active,
            "notes": pump.notes,
        },
    )
    _commit(session)
    return pump


def assign_pump(
    session: Session,
    pump_id: UUID,
    payload: FuelAssignmentCreate,
    *,
    actor_id: UUID,
    remote_address: str | None,
) -> FuelPumpAssignment:
    pump = get_pump(session, pump_id, lock=True)
    unit = _storage(session, payload.storage_unit_id, lock=True)
    if not pump.is_active or not unit.is_active:
        _error(422, "INACTIVE_FUEL_EQUIPMENT", "Pump and storage unit must both be active.")
    incompatible = session.scalar(
        select(FuelPumpAssignment.id)
        .join(FuelStorageUnit, FuelStorageUnit.id == FuelPumpAssignment.storage_unit_id)
        .where(
            FuelPumpAssignment.pump_id == pump_id,
            FuelStorageUnit.fuel_type_id != unit.fuel_type_id,
        )
        .limit(1)
    )
    if incompatible is not None:
        _error(409, "FUEL_TYPE_MISMATCH", "This pump has been assigned to a different fuel type.")
    query = select(FuelPumpAssignment.id).where(
        FuelPumpAssignment.pump_id == pump_id,
        or_(FuelPumpAssignment.ends_at.is_(None), FuelPumpAssignment.ends_at > payload.starts_at),
    )
    if payload.ends_at is not None:
        query = query.where(FuelPumpAssignment.starts_at < payload.ends_at)
    if session.scalar(query.limit(1)) is not None:
        _error(409, "PUMP_ASSIGNMENT_OVERLAP", "Pump assignment intervals overlap.")
    assignment = FuelPumpAssignment(
        id=uuid4(),
        pump_id=pump_id,
        storage_unit_id=unit.id,
        starts_at=payload.starts_at,
        ends_at=payload.ends_at,
        created_by_id=actor_id,
        updated_by_id=actor_id,
    )
    session.add(assignment)
    _audit(
        session,
        action="pump_assigned",
        entity_type="fuel_pump_assignment",
        entity_id=assignment.id,
        actor_id=actor_id,
        remote_address=remote_address,
        after={"pump_id": pump_id, **payload.model_dump(mode="json")},
    )
    _commit(session)
    session.refresh(assignment)
    return assignment


def close_assignment(
    session: Session,
    pump_id: UUID,
    assignment_id: UUID,
    ends_at: datetime,
    *,
    actor_id: UUID,
    remote_address: str | None,
) -> FuelPumpAssignment:
    get_pump(session, pump_id, lock=True)
    assignment = session.scalar(
        select(FuelPumpAssignment)
        .where(FuelPumpAssignment.id == assignment_id, FuelPumpAssignment.pump_id == pump_id)
        .with_for_update()
    )
    if assignment is None:
        _error(404, "FUEL_ASSIGNMENT_NOT_FOUND", "Pump assignment was not found.")
    if assignment.ends_at is not None or ends_at <= _utc(assignment.starts_at):
        _error(
            422, "INVALID_ASSIGNMENT_END", "Only an open assignment may be closed after its start."
        )
    latest_reading = session.scalar(
        select(func.max(FuelMeterReading.read_at)).where(
            FuelMeterReading.pump_assignment_id == assignment.id
        )
    )
    latest_issue = session.scalar(
        select(func.max(FuelIssue.issued_at))
        .join(FuelIssueLine, FuelIssueLine.issue_id == FuelIssue.id)
        .where(FuelIssueLine.pump_assignment_id == assignment.id, FuelIssue.status == "posted")
    )
    if any(
        value is not None and _utc(value) >= ends_at for value in (latest_reading, latest_issue)
    ):
        _error(422, "INVALID_ASSIGNMENT_END", "Assignment end must be after recorded usage.")
    assignment.ends_at = ends_at
    assignment.updated_by_id = actor_id
    _audit(
        session,
        action="pump_assignment_closed",
        entity_type="fuel_pump_assignment",
        entity_id=assignment.id,
        actor_id=actor_id,
        remote_address=remote_address,
        after={"ends_at": ends_at},
    )
    _commit(session)
    return assignment


def record_reading(
    session: Session,
    pump_id: UUID,
    payload: FuelMeterReadingCreate,
    *,
    actor_id: UUID,
    remote_address: str | None,
) -> FuelMeterReading:
    line = None
    if payload.issue_line_id is not None:
        line = session.get(FuelIssueLine, payload.issue_line_id)
        issue = (
            session.scalar(select(FuelIssue).where(FuelIssue.id == line.issue_id).with_for_update())
            if line is not None
            else None
        )
        if (
            line is None
            or issue is None
            or issue.status != "draft"
            or line.pump_assignment_id != payload.pump_assignment_id
            or line.measurement_method != "meter"
            or payload.reading_type == "reset"
        ):
            _error(422, "INVALID_METER_ISSUE", "Reading must match a draft metered issue line.")
    pump = get_pump(session, pump_id, lock=True)
    assignment = session.scalar(
        select(FuelPumpAssignment).where(
            FuelPumpAssignment.id == payload.pump_assignment_id,
            FuelPumpAssignment.pump_id == pump_id,
        )
    )
    if assignment is None:
        _error(404, "FUEL_ASSIGNMENT_NOT_FOUND", "Pump assignment was not found.")
    unit = _storage(session, assignment.storage_unit_id, lock=True)
    if not pump.is_active or not unit.is_active:
        _error(422, "INACTIVE_FUEL_EQUIPMENT", "Pump and storage unit must both be active.")
    if (
        payload.read_at > datetime.now(UTC)
        or payload.read_at < _utc(assignment.starts_at)
        or (assignment.ends_at is not None and payload.read_at >= _utc(assignment.ends_at))
    ):
        _error(422, "INVALID_READING_TIME", "Reading time must be within the effective assignment.")
    latest = session.scalar(
        select(FuelMeterReading)
        .join(FuelPumpAssignment, FuelPumpAssignment.id == FuelMeterReading.pump_assignment_id)
        .where(FuelPumpAssignment.pump_id == pump_id)
        .order_by(FuelMeterReading.read_at.desc(), FuelMeterReading.id.desc())
        .limit(1)
    )
    if latest is not None and payload.read_at <= _utc(latest.read_at):
        _error(422, "READING_OUT_OF_ORDER", "Readings must be recorded in chronological order.")
    if line is not None and pump.meter_type == "resettable" and payload.reading_type != "closing":
        _error(422, "INVALID_METER_ISSUE", "Resettable issues require a volume reading.")
    delta: Decimal | None = None
    comparable = (
        latest is not None
        and latest.meter_version == pump.meter_version
        and latest.meter_type_snapshot == pump.meter_type
        and pump.meter_type != "unknown"
    )
    if line is not None and pump.meter_type == "resettable":
        delta = payload.reading
    elif comparable and latest is not None and payload.reading_type != "reset":
        if payload.reading < latest.reading:
            _error(422, "METER_RESET_REQUIRED", "A lower reading requires a recorded reset.")
        delta = payload.reading - latest.reading
    if line is not None:
        if payload.reading_type == "closing" and (
            delta != line.litres
            or (
                pump.meter_type == "cumulative"
                and (
                    latest is None
                    or latest.issue_line_id != payload.issue_line_id
                    or latest.reading_type != "opening"
                )
            )
        ):
            _error(422, "INVALID_METER_CALCULATION", "Closing reading must match issued litres.")
    reading = FuelMeterReading(
        id=uuid4(),
        pump_assignment_id=assignment.id,
        issue_line_id=payload.issue_line_id,
        reading_type=payload.reading_type,
        reading=payload.reading,
        read_at=payload.read_at,
        reason=payload.reason,
        recorded_by_id=actor_id,
        created_by_id=actor_id,
        meter_type_snapshot=pump.meter_type,
        meter_version=pump.meter_version,
        delta_litres=delta,
    )
    session.add(reading)
    _audit(
        session,
        action="meter_reading_recorded",
        entity_type="fuel_meter_reading",
        entity_id=reading.id,
        actor_id=actor_id,
        remote_address=remote_address,
        after={
            **payload.model_dump(mode="json"),
            "pump_id": pump_id,
            "meter_type": pump.meter_type,
            "meter_version": pump.meter_version,
            "delta_litres": delta,
        },
    )
    _commit(session)
    session.refresh(reading)
    return reading
