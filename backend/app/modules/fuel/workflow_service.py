from __future__ import annotations

from datetime import UTC, datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID, uuid4

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.modules.fuel.asset_service import get_asset, validate_asset_issue
from app.modules.fuel.models import (
    FuelAdjustment,
    FuelAsset,
    FuelIssue,
    FuelIssueLine,
    FuelMeterReading,
    FuelPump,
    FuelPumpAssignment,
    FuelReceipt,
    FuelReceiptLine,
    FuelReconciliation,
    FuelRequest,
    FuelReversal,
    FuelStockMovement,
    FuelStorageUnit,
    FuelType,
)
from app.modules.fuel.schemas import (
    FuelAdjustmentCreate,
    FuelDecision,
    FuelIssueCreate,
    FuelIssueLineCreate,
    FuelReceiptCreate,
    FuelReceiptLineResponse,
    FuelReceiptResponse,
    FuelReconciliationCreate,
    FuelReconciliationResponse,
    FuelRequestCreate,
    FuelReversalCreate,
)
from app.modules.fuel.service import (
    _audit,
    _balance,
    _commit,
    _error,
    _flush,
    _idempotent_result,
    _persist_idempotent,
    _utc,
    get_pump,
)
from app.modules.identity.dependencies import AuthenticatedUser
from app.modules.procurement.models import Supplier

MovementSource = Literal["receipt_line_id", "issue_line_id", "adjustment_id", "reversal_id"]


def create_request(
    session: Session,
    payload: FuelRequestCreate,
    *,
    actor: AuthenticatedUser,
    remote_address: str | None,
) -> FuelRequest:
    if payload.department_id not in actor.department_ids:
        _error(403, "DEPARTMENT_SCOPE", "You can only request fuel for your own department.")
    replay_query = (
        select(FuelRequest).where(
            FuelRequest.client_transaction_id == payload.client_transaction_id
        )
        if payload.client_transaction_id is not None
        else None
    )
    existing = _idempotent_result(
        session, replay_query, payload, actor_id=actor.id, action="request_submitted"
    )
    if existing is not None:
        return existing
    asset = session.scalar(
        select(FuelAsset).where(FuelAsset.id == payload.asset_id).with_for_update()
    )
    fuel_type = session.get(FuelType, payload.fuel_type_id)
    if (
        asset is None
        or not asset.is_active
        or (asset.department_id is not None and asset.department_id != payload.department_id)
    ):
        _error(422, "INVALID_FUEL_ASSET", "Asset must be active and belong to the department.")
    if fuel_type is None or not fuel_type.is_active:
        _error(422, "INVALID_FUEL_TYPE", "Fuel type does not exist or is inactive.")
    item = FuelRequest(
        id=uuid4(),
        **payload.model_dump(),
        status="submitted",
        submitted_at=datetime.now(UTC),
        requested_by_id=actor.id,
        created_by_id=actor.id,
        updated_by_id=actor.id,
    )
    session.add(item)
    existing = _persist_idempotent(
        session, replay_query, payload, actor_id=actor.id, action="request_submitted", flush=True
    )
    if existing is not None:
        return existing
    _audit(
        session,
        action="request_submitted",
        entity_type="fuel_request",
        entity_id=item.id,
        actor_id=actor.id,
        remote_address=remote_address,
        after={**payload.model_dump(mode="json"), "status": item.status},
    )
    _commit(session)
    return item


def decide_request(
    session: Session,
    request_id: UUID,
    payload: FuelDecision,
    *,
    actor_id: UUID,
    remote_address: str | None,
) -> FuelRequest:
    item = session.scalar(select(FuelRequest).where(FuelRequest.id == request_id).with_for_update())
    if item is None:
        _error(404, "FUEL_REQUEST_NOT_FOUND", "Fuel request was not found.")
    if item.status != "submitted":
        _error(409, "FUEL_REQUEST_FINALIZED", "Only submitted fuel requests may be reviewed.")
    if item.requested_by_id == actor_id:
        _audit(
            session,
            action="request_self_review_denied",
            entity_type="fuel_request",
            entity_id=item.id,
            actor_id=actor_id,
            remote_address=remote_address,
        )
        _commit(session)
        _error(403, "FUEL_APPROVER_REQUIRED", "A different authorized user must review requests.")
    item.status = payload.decision
    item.decided_by_id = actor_id
    item.decided_at = datetime.now(UTC)
    item.decision_notes = payload.comments
    item.updated_by_id = actor_id
    _audit(
        session,
        action="request_reviewed",
        entity_type="fuel_request",
        entity_id=item.id,
        actor_id=actor_id,
        remote_address=remote_address,
        before={"status": "submitted"},
        after={
            "status": item.status,
            "decision": payload.decision,
            "decided_at": item.decided_at.isoformat(),
            "comments": payload.comments,
        },
    )
    _commit(session)
    return item


def create_issue(
    session: Session, payload: FuelIssueCreate, *, actor_id: UUID, remote_address: str | None
) -> FuelIssue:
    replay_query = (
        select(FuelIssue).where(FuelIssue.client_transaction_id == payload.client_transaction_id)
        if payload.client_transaction_id is not None
        else None
    )
    existing = _idempotent_result(
        session, replay_query, payload, actor_id=actor_id, action="issue_created"
    )
    if existing is not None:
        return existing
    request = session.get(FuelRequest, payload.request_id)
    if request is None or request.status != "approved":
        _error(422, "FUEL_REQUEST_NOT_APPROVED", "An approved fuel request is required.")
    asset = get_asset(session, request.asset_id, lock=True)
    validate_asset_issue(asset, payload.odometer, payload.engine_hours)
    issue = FuelIssue(
        id=uuid4(),
        **payload.model_dump(),
        status="draft",
        created_by_id=actor_id,
        updated_by_id=actor_id,
    )
    session.add(issue)
    _audit(
        session,
        action="issue_created",
        entity_type="fuel_issue",
        entity_id=issue.id,
        actor_id=actor_id,
        remote_address=remote_address,
        after=payload.model_dump(mode="json"),
    )
    existing = _persist_idempotent(
        session, replay_query, payload, actor_id=actor_id, action="issue_created"
    )
    return existing if existing is not None else issue


def _issue(session: Session, issue_id: UUID, *, lock: bool = False) -> FuelIssue:
    query = select(FuelIssue).where(FuelIssue.id == issue_id)
    if lock:
        query = query.with_for_update()
    issue = session.scalar(query)
    if issue is None:
        _error(404, "FUEL_ISSUE_NOT_FOUND", "Fuel issue was not found.")
    return issue


def add_issue_line(
    session: Session,
    issue_id: UUID,
    payload: FuelIssueLineCreate,
    *,
    actor_id: UUID,
    remote_address: str | None,
) -> FuelIssueLine:
    issue = _issue(session, issue_id, lock=True)
    if issue.status != "draft":
        _error(409, "FUEL_ISSUE_FINALIZED", "Only draft issues may be edited.")
    request = session.get(FuelRequest, issue.request_id)
    assert request is not None
    if payload.pump_assignment_id is None:
        _error(422, "INVALID_FUEL_ASSIGNMENT", "A pump assignment is required for dispensing.")
    assignment = session.get(FuelPumpAssignment, payload.pump_assignment_id)
    if assignment is None or assignment.storage_unit_id != payload.storage_unit_id:
        _error(422, "INVALID_FUEL_ASSIGNMENT", "Pump assignment must match the drum.")
    pump = get_pump(session, assignment.pump_id, lock=True)
    _lock_storage_units(session, {payload.storage_unit_id}, request.fuel_type_id)
    if not pump.is_active:
        _error(422, "INACTIVE_FUEL_EQUIPMENT", "Pump must be active.")
    line = FuelIssueLine(
        id=uuid4(),
        issue_id=issue.id,
        **payload.model_dump(),
        recorded_by_id=actor_id,
        meter_type_snapshot=pump.meter_type,
        meter_version_snapshot=pump.meter_version,
        created_by_id=actor_id,
        updated_by_id=actor_id,
    )
    session.add(line)
    _audit(
        session,
        action="issue_line_added",
        entity_type="fuel_issue",
        entity_id=issue.id,
        actor_id=actor_id,
        remote_address=remote_address,
        after=payload.model_dump(mode="json"),
    )
    _commit(session)
    return line


def post_issue(
    session: Session, issue_id: UUID, *, actor_id: UUID, remote_address: str | None
) -> FuelIssue:
    issue = _issue(session, issue_id, lock=True)
    if issue.status != "draft":
        _error(409, "FUEL_ISSUE_FINALIZED", "Only draft issues may be posted.")
    if not (issue.driver_or_operator or "").strip():
        _error(422, "FUEL_OPERATOR_REQUIRED", "The driver or operator must be recorded.")
    request = session.scalar(
        select(FuelRequest).where(FuelRequest.id == issue.request_id).with_for_update()
    )
    if request is None or request.status != "approved":
        _error(422, "FUEL_REQUEST_NOT_APPROVED", "An approved fuel request is required.")
    asset = get_asset(session, request.asset_id, lock=True)
    validate_asset_issue(asset, issue.odometer, issue.engine_hours)
    lines = list(
        session.scalars(
            select(FuelIssueLine)
            .where(FuelIssueLine.issue_id == issue.id)
            .order_by(FuelIssueLine.storage_unit_id, FuelIssueLine.line_number)
        )
    )
    if not lines:
        _error(422, "FUEL_ISSUE_EMPTY", "An issue requires at least one line.")
    reversed_line = (
        select(FuelStockMovement.id)
        .join(FuelReversal, FuelReversal.original_movement_id == FuelStockMovement.id)
        .where(FuelStockMovement.issue_line_id == FuelIssueLine.id, FuelReversal.status == "posted")
        .exists()
    )
    issued = session.scalar(
        select(func.coalesce(func.sum(FuelIssueLine.litres), 0))
        .join(FuelIssue, FuelIssue.id == FuelIssueLine.issue_id)
        .where(FuelIssue.request_id == request.id, FuelIssue.status == "posted", ~reversed_line)
    ) or Decimal("0")
    if issued + sum((line.litres for line in lines), Decimal("0")) > request.litres_requested:
        _error(409, "FUEL_REQUEST_EXCEEDED", "Issue exceeds the remaining approved quantity.")
    assignment_ids = {line.pump_assignment_id for line in lines if line.pump_assignment_id}
    assignments = {
        a.id: a
        for a in session.scalars(
            select(FuelPumpAssignment).where(FuelPumpAssignment.id.in_(assignment_ids))
        )
    }
    pump_ids = {a.pump_id for a in assignments.values()}
    pumps = {
        p.id: p
        for p in session.scalars(
            select(FuelPump)
            .where(FuelPump.id.in_(pump_ids))
            .order_by(FuelPump.id)
            .with_for_update()
        )
    }
    for assignment in assignments.values():
        session.refresh(assignment)
    units = _lock_storage_units(
        session, {line.storage_unit_id for line in lines}, request.fuel_type_id
    )
    now = datetime.now(UTC)
    for line in lines:
        assignment = assignments.get(line.pump_assignment_id)
        if (
            assignment is None
            or assignment.storage_unit_id != line.storage_unit_id
            or not pumps[assignment.pump_id].is_active
            or now < _utc(assignment.starts_at)
            or (assignment.ends_at is not None and now >= _utc(assignment.ends_at))
        ):
            _error(422, "INVALID_FUEL_ASSIGNMENT", "An active pump assignment is required.")
        pump = pumps[assignment.pump_id]
        if (
            line.meter_type_snapshot != pump.meter_type
            or line.meter_version_snapshot != pump.meter_version
        ):
            _error(
                409, "FUEL_METER_CHANGED", "Pump meter configuration changed; recreate the issue."
            )
        if line.measurement_method == "meter":
            readings = list(
                session.scalars(
                    select(FuelMeterReading).where(FuelMeterReading.issue_line_id == line.id)
                )
            )
            opening = next((r for r in readings if r.reading_type == "opening"), None)
            closing = next((r for r in readings if r.reading_type == "closing"), None)
            if closing is None or (
                closing.meter_type_snapshot != pump.meter_type
                or closing.meter_version != pump.meter_version
                or closing.delta_litres != line.litres
                or (
                    pump.meter_type == "cumulative"
                    and (
                        opening is None
                        or opening.meter_version != closing.meter_version
                        or opening.meter_type_snapshot != closing.meter_type_snapshot
                        or closing.reading - opening.reading != line.litres
                    )
                )
                or (pump.meter_type == "resettable" and closing.reading != line.litres)
                or pump.meter_type == "unknown"
            ):
                _error(422, "INVALID_METER_CALCULATION", "Issue requires matching meter readings.")
    issue.status = "posted"
    issue.issued_by_id = actor_id
    issue.issued_at = now
    issue.posted_at = now
    issue.updated_by_id = actor_id
    _flush(session)
    for line in lines:
        _record_movement(
            session,
            unit=units[line.storage_unit_id],
            source="issue_line_id",
            source_id=line.id,
            movement_type="issue",
            related_reference=issue.reference,
            delta=-line.litres,
            actor_id=actor_id,
            occurred_at=now,
        )
    _audit(
        session,
        action="issue_posted",
        entity_type="fuel_issue",
        entity_id=issue.id,
        actor_id=actor_id,
        remote_address=remote_address,
        after={"reference": issue.reference},
    )
    _commit(session)
    return issue


def cancel_issue(
    session: Session, issue_id: UUID, reason: str, *, actor_id: UUID, remote_address: str | None
) -> FuelIssue:
    issue = _issue(session, issue_id, lock=True)
    if issue.status != "draft":
        _error(
            409,
            "FUEL_ISSUE_FINALIZED",
            "Only draft issues can be cancelled; reverse posted movements.",
        )
    issue.status = "cancelled"
    issue.updated_by_id = actor_id
    _audit(
        session,
        action="issue_cancelled",
        entity_type="fuel_issue",
        entity_id=issue.id,
        actor_id=actor_id,
        remote_address=remote_address,
        before={"status": "draft"},
        after={"status": "cancelled", "reason": reason},
    )
    _commit(session)
    return issue


def _lock_storage_units(
    session: Session, storage_ids: set[UUID], fuel_type_id: UUID | None = None
) -> dict[UUID, FuelStorageUnit]:
    units = {
        unit.id: unit
        for unit in session.scalars(
            select(FuelStorageUnit)
            .where(FuelStorageUnit.id.in_(storage_ids))
            .order_by(FuelStorageUnit.id)
            .with_for_update()
        )
    }
    if len(units) != len(storage_ids) or any(not unit.is_active for unit in units.values()):
        _error(422, "INVALID_FUEL_STORAGE", "All selected drums must exist and be active.")
    if fuel_type_id is not None and any(
        unit.fuel_type_id != fuel_type_id for unit in units.values()
    ):
        _error(422, "FUEL_TYPE_MISMATCH", "Each selected drum must contain the delivery fuel type.")
    return units


def _record_movement(
    session: Session,
    *,
    unit: FuelStorageUnit,
    source: MovementSource,
    source_id: UUID,
    movement_type: str,
    related_reference: str,
    delta: Decimal,
    actor_id: UUID,
    occurred_at: datetime,
) -> FuelStockMovement:
    previous = _balance(session, unit.id)
    new = previous + delta
    if new < 0:
        _error(409, "INSUFFICIENT_FUEL", "Fuel movement would overdraw the storage unit.")
    if unit.capacity_litres is not None and new > unit.capacity_litres:
        _error(409, "FUEL_CAPACITY_EXCEEDED", "Fuel movement would exceed the verified capacity.")
    movement_id = uuid4()
    movement = FuelStockMovement(
        id=movement_id,
        storage_unit_id=unit.id,
        fuel_type_id=unit.fuel_type_id,
        transaction_reference=f"FUEL-{movement_id.hex}",
        related_transaction_reference=related_reference,
        movement_type=movement_type,
        previous_balance=previous,
        new_balance=new,
        litres_delta=delta,
        occurred_at=occurred_at,
        created_by_id=actor_id,
        **{source: source_id},
    )
    session.add(movement)
    _flush(session)
    return movement


def _receipt(session: Session, receipt_id: UUID, *, lock: bool = False) -> FuelReceipt:
    query = select(FuelReceipt).where(FuelReceipt.id == receipt_id)
    if lock:
        query = query.with_for_update()
    receipt = session.scalar(query)
    if receipt is None:
        _error(404, "FUEL_RECEIPT_NOT_FOUND", "Fuel receipt was not found.")
    return receipt


def receipt_response(session: Session, receipt: FuelReceipt) -> FuelReceiptResponse:
    lines = list(
        session.scalars(
            select(FuelReceiptLine)
            .where(FuelReceiptLine.receipt_id == receipt.id)
            .order_by(FuelReceiptLine.line_number)
        )
    )
    return FuelReceiptResponse(
        id=receipt.id,
        reference=receipt.reference,
        client_transaction_id=receipt.client_transaction_id,
        supplier_id=receipt.supplier_id,
        delivery_reference=receipt.delivery_reference,
        fuel_type_id=receipt.fuel_type_id,
        litres_received=receipt.litres_received,
        received_at=receipt.received_at,
        notes=receipt.notes,
        received_by_id=receipt.received_by_id,
        status=receipt.status,
        posted_at=receipt.posted_at,
        lines=[FuelReceiptLineResponse.model_validate(line) for line in lines],
    )


def get_receipt(session: Session, receipt_id: UUID) -> FuelReceiptResponse:
    return receipt_response(session, _receipt(session, receipt_id))


def create_receipt(
    session: Session,
    payload: FuelReceiptCreate,
    *,
    actor_id: UUID,
    remote_address: str | None,
) -> FuelReceiptResponse:
    replay_query = (
        select(FuelReceipt).where(
            FuelReceipt.client_transaction_id == payload.client_transaction_id
        )
        if payload.client_transaction_id is not None
        else None
    )
    existing = _idempotent_result(
        session, replay_query, payload, actor_id=actor_id, action="receipt_created"
    )
    if existing is not None:
        return receipt_response(session, existing)
    supplier = session.get(Supplier, payload.supplier_id)
    fuel_type = session.get(FuelType, payload.fuel_type_id)
    if supplier is None or not supplier.is_active:
        _error(422, "INVALID_SUPPLIER", "Supplier does not exist or is inactive.")
    if fuel_type is None or not fuel_type.is_active:
        _error(422, "INVALID_FUEL_TYPE", "Fuel type does not exist or is inactive.")
    _lock_storage_units(session, {line.storage_unit_id for line in payload.lines}, fuel_type.id)
    receipt = FuelReceipt(
        id=uuid4(),
        reference=payload.reference.strip(),
        client_transaction_id=payload.client_transaction_id,
        supplier_id=supplier.id,
        delivery_reference=payload.delivery_reference.strip(),
        fuel_type_id=fuel_type.id,
        litres_received=payload.litres_received,
        received_by_id=actor_id,
        received_at=payload.received_at,
        notes=payload.notes,
        status="draft",
        created_by_id=actor_id,
        updated_by_id=actor_id,
    )
    session.add(receipt)
    session.add_all(
        FuelReceiptLine(
            id=uuid4(),
            receipt_id=receipt.id,
            storage_unit_id=line.storage_unit_id,
            line_number=index,
            litres=line.litres,
            created_by_id=actor_id,
            updated_by_id=actor_id,
        )
        for index, line in enumerate(payload.lines, start=1)
    )
    _audit(
        session,
        action="receipt_created",
        entity_type="fuel_receipt",
        entity_id=receipt.id,
        actor_id=actor_id,
        remote_address=remote_address,
        after=payload.model_dump(mode="json"),
    )
    existing = _persist_idempotent(
        session, replay_query, payload, actor_id=actor_id, action="receipt_created"
    )
    return receipt_response(session, existing if existing is not None else receipt)


def create_adjustment(
    session: Session, payload: FuelAdjustmentCreate, *, actor_id: UUID, remote_address: str | None
) -> FuelAdjustment:
    _lock_storage_units(session, {payload.storage_unit_id})
    if payload.reconciliation_id is not None:
        reconciliation = session.get(FuelReconciliation, payload.reconciliation_id)
        if reconciliation is None or reconciliation.storage_unit_id != payload.storage_unit_id:
            _error(
                422, "INVALID_RECONCILIATION", "Reconciliation must belong to the selected drum."
            )
        _validate_reconciliation_adjustment(
            session, reconciliation, payload.litres_delta, payload.adjustment_type
        )
    adjustment = FuelAdjustment(
        id=uuid4(),
        **payload.model_dump(),
        status="submitted",
        created_by_id=actor_id,
        updated_by_id=actor_id,
    )
    session.add(adjustment)
    _audit(
        session,
        action="adjustment_submitted",
        entity_type="fuel_adjustment",
        entity_id=adjustment.id,
        actor_id=actor_id,
        remote_address=remote_address,
        after=payload.model_dump(mode="json"),
    )
    _commit(session)
    return adjustment


def _validate_reconciliation_adjustment(
    session: Session, reconciliation: FuelReconciliation, delta: Decimal, adjustment_type: str
) -> None:
    if (
        reconciliation.ledger_entries_count is None
        or delta != reconciliation.measured_litres - reconciliation.book_litres
        or adjustment_type == "opening"
    ):
        _error(422, "INVALID_RECONCILIATION", "Adjustment must match a recorded count variance.")
    count = session.scalar(
        select(func.count(FuelStockMovement.id)).where(
            FuelStockMovement.storage_unit_id == reconciliation.storage_unit_id
        )
    )
    if count != reconciliation.ledger_entries_count:
        _error(
            409, "FUEL_COUNT_STALE", "Fuel movements changed since the count; record a new count."
        )


def reconciliation_response(reconciliation: FuelReconciliation) -> FuelReconciliationResponse:
    variance = reconciliation.measured_litres - reconciliation.book_litres
    return FuelReconciliationResponse(
        id=reconciliation.id,
        reference=reconciliation.reference,
        storage_unit_id=reconciliation.storage_unit_id,
        measured_litres=reconciliation.measured_litres,
        book_litres=reconciliation.book_litres,
        variance_litres=variance,
        ledger_entries_count=reconciliation.ledger_entries_count,
        counted_at=reconciliation.counted_at,
        counted_by_id=reconciliation.counted_by_id,
        notes=reconciliation.notes,
        submitted_for_investigation=variance != 0,
    )


def create_reconciliation(
    session: Session,
    payload: FuelReconciliationCreate,
    *,
    actor_id: UUID,
    remote_address: str | None,
) -> FuelReconciliationResponse:
    _lock_storage_units(session, {payload.storage_unit_id})
    balance, count = session.execute(
        select(
            func.coalesce(func.sum(FuelStockMovement.litres_delta), 0),
            func.count(FuelStockMovement.id),
        ).where(FuelStockMovement.storage_unit_id == payload.storage_unit_id)
    ).one()
    if count != payload.expected_ledger_entries:
        _error(409, "FUEL_COUNT_STALE", "Fuel movements changed; obtain a new balance and recount.")
    if payload.counted_at > datetime.now(UTC):
        _error(422, "INVALID_FUEL_COUNT", "Count time cannot be in the future.")
    if payload.measured_litres != balance and not (payload.notes or "").strip():
        _error(422, "FUEL_VARIANCE_REASON_REQUIRED", "Explain the discrepancy for investigation.")
    reconciliation = FuelReconciliation(
        id=uuid4(),
        reference=payload.reference,
        storage_unit_id=payload.storage_unit_id,
        measured_litres=payload.measured_litres,
        book_litres=balance,
        ledger_entries_count=count,
        counted_at=payload.counted_at,
        counted_by_id=actor_id,
        notes=payload.notes,
        created_by_id=actor_id,
        updated_by_id=actor_id,
    )
    session.add(reconciliation)
    _audit(
        session,
        action="reconciliation_submitted",
        entity_type="fuel_reconciliation",
        entity_id=reconciliation.id,
        actor_id=actor_id,
        remote_address=remote_address,
        after={**payload.model_dump(mode="json"), "book_litres": str(balance)},
    )
    _commit(session)
    return reconciliation_response(reconciliation)


def create_reversal(
    session: Session, payload: FuelReversalCreate, *, actor_id: UUID, remote_address: str | None
) -> FuelReversal:
    original = session.get(FuelStockMovement, payload.original_movement_id)
    if original is None:
        _error(404, "FUEL_MOVEMENT_NOT_FOUND", "Original fuel movement was not found.")
    if original.reversal_id is not None:
        _error(422, "INVALID_FUEL_REVERSAL", "A reversal cannot itself be reversed.")
    reversal = FuelReversal(
        id=uuid4(),
        **payload.model_dump(),
        status="submitted",
        created_by_id=actor_id,
        updated_by_id=actor_id,
    )
    session.add(reversal)
    _audit(
        session,
        action="reversal_submitted",
        entity_type="fuel_reversal",
        entity_id=reversal.id,
        actor_id=actor_id,
        remote_address=remote_address,
        after=payload.model_dump(mode="json"),
    )
    _commit(session)
    return reversal


def decide_correction(
    session: Session,
    model: type[FuelAdjustment] | type[FuelReversal],
    correction_id: UUID,
    payload: FuelDecision,
    *,
    actor_id: UUID,
    remote_address: str | None,
) -> FuelAdjustment | FuelReversal:
    correction = session.scalar(select(model).where(model.id == correction_id).with_for_update())
    if correction is None:
        _error(404, "FUEL_CORRECTION_NOT_FOUND", "Fuel correction was not found.")
    if correction.status != "submitted":
        _error(409, "FUEL_CORRECTION_FINALIZED", "Only submitted corrections can be reviewed.")
    if correction.created_by_id is None or correction.created_by_id == actor_id:
        _audit(
            session,
            action="correction_review_denied",
            entity_type="fuel_adjustment"
            if isinstance(correction, FuelAdjustment)
            else "fuel_reversal",
            entity_id=correction.id,
            actor_id=actor_id,
            remote_address=remote_address,
            after={"reason": "independent_approver_required"},
        )
        _commit(session)
        _error(
            403, "FUEL_APPROVER_REQUIRED", "A different authorized user must review corrections."
        )
    correction.updated_by_id = actor_id
    if payload.decision == "rejected":
        correction.status = "rejected"
    else:
        if isinstance(correction, FuelAdjustment):
            units = _lock_storage_units(session, {correction.storage_unit_id})
            unit = units[correction.storage_unit_id]
            if correction.reconciliation_id is not None:
                reconciliation = session.get(FuelReconciliation, correction.reconciliation_id)
                if reconciliation is None:
                    _error(422, "INVALID_RECONCILIATION", "Reconciliation was not found.")
                _validate_reconciliation_adjustment(
                    session, reconciliation, correction.litres_delta, correction.adjustment_type
                )
            if (
                correction.adjustment_type == "opening"
                and session.scalar(
                    select(FuelStockMovement.id)
                    .where(FuelStockMovement.storage_unit_id == unit.id)
                    .limit(1)
                )
                is not None
            ):
                _error(409, "INVALID_FUEL_OPENING", "Opening balance must be the first movement.")
            delta = correction.litres_delta
            movement_type = correction.adjustment_type
            reference = correction.reference
            source: MovementSource = "adjustment_id"
        else:
            original = session.get(FuelStockMovement, correction.original_movement_id)
            if original is None or original.reversal_id is not None:
                _error(422, "INVALID_FUEL_REVERSAL", "Original movement cannot be reversed.")
            unit = _lock_storage_units(session, {original.storage_unit_id})[
                original.storage_unit_id
            ]
            delta = -original.litres_delta
            movement_type = "reversal"
            reference = original.transaction_reference
            source = "reversal_id"
        now = datetime.now(UTC)
        correction.approved_by_id = actor_id
        correction.approved_at = now
        correction.posted_at = now
        correction.status = "posted"
        _flush(session)
        _record_movement(
            session,
            unit=unit,
            source=source,
            source_id=correction.id,
            movement_type=movement_type,
            related_reference=reference,
            delta=delta,
            actor_id=actor_id,
            occurred_at=now,
        )
    entity_type = "fuel_adjustment" if isinstance(correction, FuelAdjustment) else "fuel_reversal"
    _audit(
        session,
        action=f"{entity_type}_{payload.decision}",
        entity_type=entity_type,
        entity_id=correction.id,
        actor_id=actor_id,
        remote_address=remote_address,
        after={"decision": payload.decision, "comments": payload.comments},
    )
    _commit(session)
    return correction


def post_receipt(
    session: Session,
    receipt_id: UUID,
    *,
    actor_id: UUID,
    remote_address: str | None,
) -> FuelReceiptResponse:
    receipt = _receipt(session, receipt_id, lock=True)
    if receipt.status != "draft" or receipt.posted_at is not None:
        _error(409, "FUEL_RECEIPT_ALREADY_POSTED", "Only a draft receipt may be posted.")
    if (
        receipt.fuel_type_id is None
        or receipt.supplier_id is None
        or receipt.litres_received is None
    ):
        _error(422, "INVALID_FUEL_RECEIPT", "Receipt delivery details are incomplete.")
    supplier = session.get(Supplier, receipt.supplier_id)
    if supplier is None or not supplier.is_active:
        _error(422, "INVALID_SUPPLIER", "Supplier does not exist or is inactive.")
    lines = list(
        session.scalars(
            select(FuelReceiptLine)
            .where(FuelReceiptLine.receipt_id == receipt.id)
            .order_by(FuelReceiptLine.storage_unit_id, FuelReceiptLine.line_number)
        )
    )
    if not lines or sum((line.litres for line in lines), Decimal("0")) != receipt.litres_received:
        _error(422, "INVALID_FUEL_ALLOCATIONS", "Allocations must equal the delivery quantity.")
    units = _lock_storage_units(
        session, {line.storage_unit_id for line in lines}, receipt.fuel_type_id
    )
    now = datetime.now(UTC)
    receipt.status = "posted"
    receipt.posted_at = now
    receipt.updated_by_id = actor_id
    _flush(session)
    for line in lines:
        _record_movement(
            session,
            unit=units[line.storage_unit_id],
            source="receipt_line_id",
            source_id=line.id,
            movement_type="receipt",
            related_reference=receipt.reference,
            delta=line.litres,
            actor_id=actor_id,
            occurred_at=now,
        )
    _audit(
        session,
        action="receipt_posted",
        entity_type="fuel_receipt",
        entity_id=receipt.id,
        actor_id=actor_id,
        remote_address=remote_address,
        after={"reference": receipt.reference, "litres_received": receipt.litres_received},
    )
    _commit(session)
    return receipt_response(session, receipt)
