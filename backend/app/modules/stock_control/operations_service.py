from __future__ import annotations

import uuid
from datetime import UTC, datetime
from decimal import Decimal
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.modules.disposal.models import (
    DisposalApproval,
    DisposalItem,
    DisposalRequest,
    QuarantineRecord,
)
from app.modules.identity.dependencies import AuthenticatedUser
from app.modules.identity.models import Department
from app.modules.identity.service import record_audit_event
from app.modules.inventory.models import BinLocation, Item, StockBalance, Store
from app.modules.platform.models import AuditLog
from app.modules.requisitions.models import StockIssue, StockIssueItem
from app.modules.stock_control.models import (
    StockReturn,
    StockReturnItem,
    StockTransaction,
    StockTransfer,
    StockTransferItem,
)
from app.modules.stock_control.schemas import (
    DisposalDecision,
    DisposalRequestCreate,
    QuarantineCreate,
    QuarantineInspection,
    StockReturnConfirmation,
    StockReturnCreate,
    StockTransferCreate,
)
from app.modules.stock_control.service import StockMovement, record_stock_movements


def _fail(status: int, code: str, message: str) -> None:
    raise HTTPException(status_code=status, detail={"code": code, "message": message})


def _commit(session: Session, code: str, message: str) -> None:
    try:
        session.commit()
    except IntegrityError:
        session.rollback()
        _fail(409, code, message)


def _audit(
    session: Session,
    *,
    action: str,
    entity_type: str,
    entity_id: UUID,
    actor: AuthenticatedUser,
    remote_address: str | None,
    before: dict[str, object] | None = None,
    after: dict[str, object] | None = None,
) -> None:
    record_audit_event(
        session,
        action=action,
        entity_type=entity_type,
        entity_id=entity_id,
        actor_id=actor.id,
        remote_address=remote_address,
        before_data=before,
        after_data=after,
    )


def _record_movements(
    session: Session,
    movements: list[StockMovement],
    *,
    message: str,
) -> None:
    try:
        record_stock_movements(session, movements)
    except IntegrityError:
        session.rollback()
        _fail(409, "STOCK_MOVEMENT_CONFLICT", message)


def _new_reference(prefix: str) -> str:
    return f"{prefix}-{uuid.uuid4().hex[:12].upper()}"


def _active_item(session: Session, item_id: UUID) -> Item:
    item = session.get(Item, item_id)
    if item is None or not item.is_active:
        _fail(422, "INVALID_ITEM", "The item does not exist or is inactive.")
    return item


def _validate_location(
    session: Session,
    *,
    store_id: UUID,
    bin_location_id: UUID | None,
    quarantine_only: bool = False,
) -> None:
    store = session.get(Store, store_id)
    if store is None or not store.is_active:
        _fail(422, "INVALID_STORE", "The store does not exist or is inactive.")
    if bin_location_id is None:
        if quarantine_only:
            _fail(422, "INVALID_QUARANTINE_LOCATION", "A quarantine bin location is required.")
        return
    location = session.get(BinLocation, bin_location_id)
    if (
        location is None
        or not location.is_active
        or location.store_id != store_id
        or (quarantine_only and not location.is_quarantine)
    ):
        code = "INVALID_QUARANTINE_LOCATION" if quarantine_only else "INVALID_BIN_LOCATION"
        message = (
            "The selected bin is not an active quarantine location in the selected store."
            if quarantine_only
            else "The bin location is not active in the selected store."
        )
        _fail(422, code, message)


def _current_balance(
    session: Session,
    *,
    item_id: UUID,
    store_id: UUID,
    bin_location_id: UUID | None,
) -> Decimal:
    item = session.scalar(select(Item).where(Item.id == item_id).with_for_update())
    if item is None or not item.is_active:
        _fail(422, "INVALID_ITEM", "The item does not exist or is inactive.")
    statement = select(StockBalance).where(
        StockBalance.item_id == item_id,
        StockBalance.store_id == store_id,
        StockBalance.bin_location_id.is_(None)
        if bin_location_id is None
        else StockBalance.bin_location_id == bin_location_id,
    )
    balance = session.scalar(statement.with_for_update())
    return balance.quantity_on_hand if balance is not None else Decimal("0")


def _return_lines(session: Session, return_id: UUID) -> list[StockReturnItem]:
    return list(
        session.scalars(
            select(StockReturnItem)
            .where(StockReturnItem.stock_return_id == return_id)
            .order_by(StockReturnItem.line_number)
        )
    )


def _get_return(
    session: Session,
    return_id: UUID,
    *,
    lock: bool = False,
) -> StockReturn:
    statement = select(StockReturn).where(StockReturn.id == return_id)
    if lock:
        statement = statement.with_for_update()
    record = session.scalar(statement)
    if record is None:
        _fail(404, "STOCK_RETURN_NOT_FOUND", "The stock return was not found.")
    return record


def create_stock_return(
    session: Session,
    *,
    payload: StockReturnCreate,
    actor: AuthenticatedUser,
    remote_address: str | None,
) -> StockReturn:
    department = session.get(Department, payload.department_id)
    if department is None or not department.is_active:
        _fail(422, "INVALID_DEPARTMENT", "The department does not exist or is inactive.")
    now = datetime.now(UTC)
    returned_at = payload.returned_at or now
    if returned_at > now:
        _fail(422, "INVALID_RETURN_DATE", "A return date cannot be in the future.")

    issue_ids: set[UUID] = set()
    source_lines: dict[UUID, StockIssueItem] = {}
    for line in payload.items:
        _active_item(session, line.item_id)
        _validate_location(
            session,
            store_id=line.store_id,
            bin_location_id=line.bin_location_id,
        )
        if line.stock_issue_item_id is not None:
            issue_line = session.get(StockIssueItem, line.stock_issue_item_id)
            issue = (
                session.get(StockIssue, issue_line.stock_issue_id)
                if issue_line is not None
                else None
            )
            if (
                issue_line is None
                or issue is None
                or issue.posted_at is None
                or issue.department_id != department.id
                or issue_line.item_id != line.item_id
                or issue_line.store_id != line.store_id
                or issue_line.bin_location_id != line.bin_location_id
            ):
                _fail(
                    422,
                    "INVALID_ISSUE_REFERENCE",
                    "A linked issue line must match the department, item, store, and bin.",
                )
            issue_ids.add(issue.id)
            source_lines[issue_line.id] = issue_line

    stock_return = StockReturn(
        reference=_new_reference("RET"),
        stock_issue_id=next(iter(issue_ids)) if len(issue_ids) == 1 else None,
        department_id=department.id,
        returned_by_id=actor.id,
        status="Draft",
        returned_at=returned_at,
        notes=payload.remarks,
        created_by_id=actor.id,
        updated_by_id=actor.id,
    )
    session.add(stock_return)
    session.flush()
    rows = [
        StockReturnItem(
            stock_return_id=stock_return.id,
            stock_issue_item_id=line.stock_issue_item_id,
            line_number=index,
            item_id=line.item_id,
            store_id=line.store_id,
            bin_location_id=line.bin_location_id,
            quantity_returned=line.quantity_returned,
            quantity_accepted=Decimal("0"),
            condition_notes=line.condition,
            created_by_id=actor.id,
            updated_by_id=actor.id,
        )
        for index, line in enumerate(payload.items, start=1)
    ]
    session.add_all(rows)
    _audit(
        session,
        action="stock_returns.created",
        entity_type="stock_return",
        entity_id=stock_return.id,
        actor=actor,
        remote_address=remote_address,
        after={
            "reference": stock_return.reference,
            "department_id": str(department.id),
            "returned_at": returned_at.isoformat(),
            "item_count": len(rows),
            "linked_issue_line_ids": [str(line_id) for line_id in source_lines],
        },
    )
    _commit(session, "STOCK_RETURN_CONFLICT", "The stock return could not be created.")
    return stock_return


def confirm_stock_return(
    session: Session,
    *,
    return_id: UUID,
    payload: StockReturnConfirmation,
    actor: AuthenticatedUser,
    remote_address: str | None,
) -> StockReturn:
    stock_return = _get_return(session, return_id, lock=True)
    if stock_return.status != "Draft" or stock_return.posted_at is not None:
        _fail(409, "INVALID_STOCK_RETURN_STATUS", "Only draft returns can be confirmed.")
    lines = _return_lines(session, stock_return.id)
    quantities = {line.stock_return_item_id: line.quantity_accepted for line in payload.items}
    if len(quantities) != len(payload.items) or set(quantities) != {line.id for line in lines}:
        _fail(
            422,
            "RETURN_CONFIRMATION_MISMATCH",
            "Provide one accepted quantity for every return line.",
        )
    if not any(quantity > 0 for quantity in quantities.values()):
        _fail(422, "EMPTY_ACCEPTED_RETURN", "At least one returned quantity must be accepted.")

    for line in lines:
        _active_item(session, line.item_id)
        _validate_location(
            session,
            store_id=line.store_id,
            bin_location_id=line.bin_location_id,
        )
        accepted = quantities[line.id]
        if accepted > line.quantity_returned:
            _fail(
                422,
                "EXCESS_ACCEPTED_RETURN",
                "Accepted quantity cannot exceed the quantity returned.",
            )
        line.quantity_accepted = accepted
        line.updated_by_id = actor.id
        if line.stock_issue_item_id is not None:
            source_line = session.scalar(
                select(StockIssueItem)
                .where(StockIssueItem.id == line.stock_issue_item_id)
                .with_for_update()
            )
            if source_line is None:
                _fail(409, "ISSUE_LINE_NOT_FOUND", "The original issue line no longer exists.")
            previous_returns = session.scalar(
                select(func.coalesce(func.sum(StockReturnItem.quantity_returned), 0))
                .join(StockReturn, StockReturn.id == StockReturnItem.stock_return_id)
                .where(
                    StockReturnItem.stock_issue_item_id == source_line.id,
                    StockReturn.posted_at.is_not(None),
                    StockReturn.id != stock_return.id,
                )
            ) or Decimal("0")
            if previous_returns + line.quantity_returned > source_line.quantity_issued:
                _fail(
                    409,
                    "RETURN_EXCEEDS_ISSUED_QUANTITY",
                    "The total returned quantity exceeds the original issued quantity.",
                )

    now = datetime.now(UTC)
    stock_return.status = "Confirmed"
    stock_return.posted_at = now
    stock_return.updated_by_id = actor.id
    _record_movements(
        session,
        [
            StockMovement(
                movement_type="return",
                source_type="stock_return_item",
                source_id=line.id,
                item_id=line.item_id,
                store_id=line.store_id,
                bin_location_id=line.bin_location_id,
                quantity_delta=line.quantity_accepted,
                created_by_id=actor.id,
                note=line.condition_notes or stock_return.notes,
                reference_number=stock_return.reference,
            )
            for line in lines
            if line.quantity_accepted > 0
        ],
        message="The return could not be posted to the stock ledger.",
    )
    _audit(
        session,
        action="stock_returns.confirmed",
        entity_type="stock_return",
        entity_id=stock_return.id,
        actor=actor,
        remote_address=remote_address,
        before={"status": "Draft"},
        after={
            "status": stock_return.status,
            "posted_at": now.isoformat(),
            "accepted_quantities": {str(key): str(value) for key, value in quantities.items()},
        },
    )
    _commit(session, "STOCK_RETURN_CONFLICT", "The return could not be confirmed.")
    return stock_return


def get_stock_return(session: Session, return_id: UUID) -> StockReturn:
    return _get_return(session, return_id)


def list_stock_returns(
    session: Session,
    *,
    status_filter: str | None,
    department_id: UUID | None,
    offset: int,
    limit: int,
) -> tuple[list[StockReturn], int]:
    statement = select(StockReturn)
    if status_filter is not None:
        statement = statement.where(StockReturn.status == status_filter)
    if department_id is not None:
        statement = statement.where(StockReturn.department_id == department_id)
    total = int(session.scalar(select(func.count()).select_from(statement.subquery())) or 0)
    rows = list(
        session.scalars(
            statement.order_by(StockReturn.returned_at.desc()).offset(offset).limit(limit)
        )
    )
    return rows, total


def _transfer_lines(session: Session, transfer_id: UUID) -> list[StockTransferItem]:
    return list(
        session.scalars(
            select(StockTransferItem)
            .where(StockTransferItem.stock_transfer_id == transfer_id)
            .order_by(StockTransferItem.line_number)
        )
    )


def _get_transfer(
    session: Session,
    transfer_id: UUID,
    *,
    lock: bool = False,
) -> StockTransfer:
    statement = select(StockTransfer).where(StockTransfer.id == transfer_id)
    if lock:
        statement = statement.with_for_update()
    transfer = session.scalar(statement)
    if transfer is None:
        _fail(404, "STOCK_TRANSFER_NOT_FOUND", "The stock transfer was not found.")
    return transfer


def create_stock_transfer(
    session: Session,
    *,
    payload: StockTransferCreate,
    actor: AuthenticatedUser,
    remote_address: str | None,
) -> StockTransfer:
    for line in payload.items:
        _active_item(session, line.item_id)
        _validate_location(
            session,
            store_id=line.from_store_id,
            bin_location_id=line.from_bin_location_id,
        )
        _validate_location(
            session,
            store_id=line.to_store_id,
            bin_location_id=line.to_bin_location_id,
        )
        if (
            line.from_store_id == line.to_store_id
            and line.from_bin_location_id == line.to_bin_location_id
        ):
            _fail(422, "TRANSFER_LOCATION_UNCHANGED", "Source and destination must differ.")

    transfer = StockTransfer(
        reference=_new_reference("TRF"),
        requested_by_id=actor.id,
        status="Draft",
        notes=payload.remarks,
        created_by_id=actor.id,
        updated_by_id=actor.id,
    )
    session.add(transfer)
    session.flush()
    rows = [
        StockTransferItem(
            stock_transfer_id=transfer.id,
            line_number=index,
            item_id=line.item_id,
            from_store_id=line.from_store_id,
            from_bin_location_id=line.from_bin_location_id,
            to_store_id=line.to_store_id,
            to_bin_location_id=line.to_bin_location_id,
            quantity_transferred=line.quantity_transferred,
            created_by_id=actor.id,
            updated_by_id=actor.id,
        )
        for index, line in enumerate(payload.items, start=1)
    ]
    session.add_all(rows)
    _audit(
        session,
        action="stock_transfers.created",
        entity_type="stock_transfer",
        entity_id=transfer.id,
        actor=actor,
        remote_address=remote_address,
        after={"reference": transfer.reference, "status": "Draft", "item_count": len(rows)},
    )
    _commit(session, "STOCK_TRANSFER_CONFLICT", "The stock transfer could not be created.")
    return transfer


def confirm_stock_transfer(
    session: Session,
    *,
    transfer_id: UUID,
    actor: AuthenticatedUser,
    remote_address: str | None,
) -> StockTransfer:
    transfer = _get_transfer(session, transfer_id, lock=True)
    if transfer.status != "Draft" or transfer.posted_at is not None:
        _fail(409, "INVALID_STOCK_TRANSFER_STATUS", "Only draft transfers can be confirmed.")
    lines = _transfer_lines(session, transfer.id)
    if not lines:
        _fail(422, "EMPTY_STOCK_TRANSFER", "A stock transfer must contain an item.")
    source_totals: dict[tuple[UUID, UUID, UUID | None], Decimal] = {}
    for line in lines:
        _validate_location(
            session,
            store_id=line.from_store_id,
            bin_location_id=line.from_bin_location_id,
        )
        _validate_location(
            session,
            store_id=line.to_store_id,
            bin_location_id=line.to_bin_location_id,
        )
        key = (line.item_id, line.from_store_id, line.from_bin_location_id)
        source_totals[key] = source_totals.get(key, Decimal("0")) + line.quantity_transferred

    balances: dict[tuple[UUID, UUID, UUID | None], Decimal] = {}
    for key in sorted(source_totals, key=lambda value: tuple(str(part or "") for part in value)):
        item_id, store_id, bin_location_id = key
        balances[key] = _current_balance(
            session,
            item_id=item_id,
            store_id=store_id,
            bin_location_id=bin_location_id,
        )
    for key, quantity in source_totals.items():
        if balances[key] < quantity:
            _fail(409, "INSUFFICIENT_STOCK", "The source location has insufficient stock.")

    now = datetime.now(UTC)
    transfer.status = "Completed"
    transfer.posted_at = now
    transfer.updated_by_id = actor.id
    movements: list[StockMovement] = []
    for line in lines:
        movements.extend(
            [
                StockMovement(
                    movement_type="transfer",
                    source_type="stock_transfer_item",
                    source_id=line.id,
                    item_id=line.item_id,
                    store_id=line.from_store_id,
                    bin_location_id=line.from_bin_location_id,
                    quantity_delta=-line.quantity_transferred,
                    created_by_id=actor.id,
                    transfer_direction="out",
                    note=transfer.notes,
                    reference_number=transfer.reference,
                ),
                StockMovement(
                    movement_type="transfer",
                    source_type="stock_transfer_item",
                    source_id=line.id,
                    item_id=line.item_id,
                    store_id=line.to_store_id,
                    bin_location_id=line.to_bin_location_id,
                    quantity_delta=line.quantity_transferred,
                    created_by_id=actor.id,
                    transfer_direction="in",
                    note=transfer.notes,
                    reference_number=transfer.reference,
                ),
            ]
        )
    _record_movements(
        session,
        movements,
        message="The transfer could not be applied to both stock locations.",
    )
    _audit(
        session,
        action="stock_transfers.confirmed",
        entity_type="stock_transfer",
        entity_id=transfer.id,
        actor=actor,
        remote_address=remote_address,
        before={"status": "Draft"},
        after={"status": "Completed", "posted_at": now.isoformat()},
    )
    _commit(session, "STOCK_TRANSFER_CONFLICT", "The transfer could not be confirmed.")
    return transfer


def get_stock_transfer(session: Session, transfer_id: UUID) -> StockTransfer:
    return _get_transfer(session, transfer_id)


def list_stock_transfers(
    session: Session,
    *,
    status_filter: str | None,
    offset: int,
    limit: int,
) -> tuple[list[StockTransfer], int]:
    statement = select(StockTransfer)
    if status_filter is not None:
        statement = statement.where(StockTransfer.status == status_filter)
    total = int(session.scalar(select(func.count()).select_from(statement.subquery())) or 0)
    rows = list(
        session.scalars(
            statement.order_by(StockTransfer.requested_at.desc()).offset(offset).limit(limit)
        )
    )
    return rows, total


def _get_quarantine(
    session: Session,
    quarantine_id: UUID,
    *,
    lock: bool = False,
) -> QuarantineRecord:
    statement = select(QuarantineRecord).where(QuarantineRecord.id == quarantine_id)
    if lock:
        statement = statement.with_for_update()
    record = session.scalar(statement)
    if record is None:
        _fail(404, "QUARANTINE_RECORD_NOT_FOUND", "The quarantine record was not found.")
    return record


def create_quarantine_record(
    session: Session,
    *,
    payload: QuarantineCreate,
    actor: AuthenticatedUser,
    remote_address: str | None,
) -> QuarantineRecord:
    _active_item(session, payload.item_id)
    _validate_location(
        session,
        store_id=payload.source_store_id,
        bin_location_id=payload.source_bin_location_id,
    )
    _validate_location(
        session,
        store_id=payload.quarantine_store_id,
        bin_location_id=payload.quarantine_bin_location_id,
        quarantine_only=True,
    )
    if (
        payload.source_store_id == payload.quarantine_store_id
        and payload.source_bin_location_id == payload.quarantine_bin_location_id
    ):
        _fail(422, "TRANSFER_LOCATION_UNCHANGED", "Quarantine must move stock to another location.")
    source_balance = _current_balance(
        session,
        item_id=payload.item_id,
        store_id=payload.source_store_id,
        bin_location_id=payload.source_bin_location_id,
    )
    if source_balance < payload.quantity_quarantined:
        _fail(409, "INSUFFICIENT_STOCK", "The source location has insufficient stock.")

    now = datetime.now(UTC)
    transfer = StockTransfer(
        reference=_new_reference("QTR"),
        requested_by_id=actor.id,
        status="Completed",
        requested_at=now,
        posted_at=now,
        notes=payload.reason,
        created_by_id=actor.id,
        updated_by_id=actor.id,
    )
    session.add(transfer)
    session.flush()
    transfer_line = StockTransferItem(
        stock_transfer_id=transfer.id,
        line_number=1,
        item_id=payload.item_id,
        from_store_id=payload.source_store_id,
        from_bin_location_id=payload.source_bin_location_id,
        to_store_id=payload.quarantine_store_id,
        to_bin_location_id=payload.quarantine_bin_location_id,
        quantity_transferred=payload.quantity_quarantined,
        created_by_id=actor.id,
        updated_by_id=actor.id,
    )
    session.add(transfer_line)
    session.flush()
    record = QuarantineRecord(
        item_id=payload.item_id,
        store_id=payload.quarantine_store_id,
        bin_location_id=payload.quarantine_bin_location_id,
        source_store_id=payload.source_store_id,
        source_bin_location_id=payload.source_bin_location_id,
        stock_transfer_id=transfer.id,
        quantity_quarantined=payload.quantity_quarantined,
        quantity_disposed=Decimal("0"),
        reason=payload.reason,
        reason_type=payload.reason_type,
        condition=payload.condition,
        status="Quarantined",
        created_by_id=actor.id,
        updated_by_id=actor.id,
    )
    session.add(record)
    session.flush()
    _record_movements(
        session,
        [
            StockMovement(
                movement_type="transfer",
                source_type="stock_transfer_item",
                source_id=transfer_line.id,
                item_id=payload.item_id,
                store_id=payload.source_store_id,
                bin_location_id=payload.source_bin_location_id,
                quantity_delta=-payload.quantity_quarantined,
                created_by_id=actor.id,
                transfer_direction="out",
                note=payload.reason,
                reference_number=transfer.reference,
            ),
            StockMovement(
                movement_type="transfer",
                source_type="stock_transfer_item",
                source_id=transfer_line.id,
                item_id=payload.item_id,
                store_id=payload.quarantine_store_id,
                bin_location_id=payload.quarantine_bin_location_id,
                quantity_delta=payload.quantity_quarantined,
                created_by_id=actor.id,
                transfer_direction="in",
                note=payload.reason,
                reference_number=transfer.reference,
            ),
        ],
        message="The stock could not be moved into quarantine.",
    )
    _audit(
        session,
        action="quarantine.stock_transferred",
        entity_type="quarantine_record",
        entity_id=record.id,
        actor=actor,
        remote_address=remote_address,
        after={
            "reason_type": record.reason_type,
            "quantity": str(record.quantity_quarantined),
            "source_store_id": str(record.source_store_id),
            "quarantine_store_id": str(record.store_id),
            "stock_transfer_id": str(transfer.id),
        },
    )
    _commit(session, "QUARANTINE_CONFLICT", "The stock could not be quarantined.")
    return record


def inspect_quarantine_record(
    session: Session,
    *,
    quarantine_id: UUID,
    payload: QuarantineInspection,
    actor: AuthenticatedUser,
    remote_address: str | None,
) -> QuarantineRecord:
    record = _get_quarantine(session, quarantine_id, lock=True)
    if record.quantity_disposed >= record.quantity_quarantined:
        _fail(409, "QUARANTINE_ALREADY_DISPOSED", "Disposed stock cannot be reinspected.")
    previous = {
        "status": record.status,
        "inspection_findings": record.inspection_findings,
        "recommendation": record.recommendation,
    }
    now = datetime.now(UTC)
    record.inspected_by_id = actor.id
    record.inspected_at = now
    record.inspection_findings = payload.findings
    record.recommendation = payload.recommendation
    record.status = "Recommended for Disposal"
    record.updated_by_id = actor.id
    _audit(
        session,
        action="quarantine.inspected",
        entity_type="quarantine_record",
        entity_id=record.id,
        actor=actor,
        remote_address=remote_address,
        before=previous,
        after={
            "status": record.status,
            "inspected_at": now.isoformat(),
            "inspection_findings": record.inspection_findings,
            "recommendation": record.recommendation,
        },
    )
    _commit(session, "QUARANTINE_CONFLICT", "The inspection could not be saved.")
    return record


def get_quarantine_record(session: Session, quarantine_id: UUID) -> QuarantineRecord:
    return _get_quarantine(session, quarantine_id)


def list_quarantine_records(
    session: Session,
    *,
    status_filter: str | None,
    item_id: UUID | None,
    store_id: UUID | None,
    offset: int,
    limit: int,
) -> tuple[list[QuarantineRecord], int]:
    statement = select(QuarantineRecord)
    if status_filter is not None:
        statement = statement.where(QuarantineRecord.status == status_filter)
    if item_id is not None:
        statement = statement.where(QuarantineRecord.item_id == item_id)
    if store_id is not None:
        statement = statement.where(QuarantineRecord.store_id == store_id)
    total = int(session.scalar(select(func.count()).select_from(statement.subquery())) or 0)
    rows = list(
        session.scalars(
            statement.order_by(QuarantineRecord.recorded_at.desc()).offset(offset).limit(limit)
        )
    )
    return rows, total


def _get_disposal(
    session: Session,
    request_id: UUID,
    *,
    lock: bool = False,
) -> DisposalRequest:
    statement = select(DisposalRequest).where(DisposalRequest.id == request_id)
    if lock:
        statement = statement.with_for_update()
    request = session.scalar(statement)
    if request is None:
        _fail(404, "DISPOSAL_REQUEST_NOT_FOUND", "The disposal request was not found.")
    return request


def _disposal_lines(session: Session, request_id: UUID) -> list[DisposalItem]:
    return list(
        session.scalars(
            select(DisposalItem)
            .where(DisposalItem.disposal_request_id == request_id)
            .order_by(DisposalItem.line_number)
        )
    )


def _reserved_disposal_quantity(session: Session, quarantine_id: UUID) -> Decimal:
    return session.scalar(
        select(func.coalesce(func.sum(DisposalItem.quantity_to_dispose), 0))
        .join(DisposalRequest, DisposalRequest.id == DisposalItem.disposal_request_id)
        .where(
            DisposalItem.quarantine_record_id == quarantine_id,
            DisposalRequest.status.in_(("Pending Approval", "Approved")),
        )
    ) or Decimal("0")


def create_disposal_request(
    session: Session,
    *,
    payload: DisposalRequestCreate,
    actor: AuthenticatedUser,
    remote_address: str | None,
) -> DisposalRequest:
    records: dict[UUID, QuarantineRecord] = {}
    for record_id in sorted(
        (line.quarantine_record_id for line in payload.items),
        key=str,
    ):
        record = _get_quarantine(session, record_id, lock=True)
        if record.inspected_at is None or not (record.recommendation or "").strip():
            _fail(
                409,
                "QUARANTINE_INSPECTION_REQUIRED",
                "Each item must be inspected and have a disposal recommendation before request.",
            )
        if record.quantity_disposed >= record.quantity_quarantined:
            _fail(409, "QUARANTINE_ALREADY_DISPOSED", "No undisposed quantity remains.")
        records[record.id] = record

    for line in payload.items:
        record = records[line.quarantine_record_id]
        if (
            record.quantity_disposed
            + _reserved_disposal_quantity(session, record.id)
            + (line.quantity_to_dispose)
            > record.quantity_quarantined
        ):
            _fail(
                409,
                "DISPOSAL_QUANTITY_EXCEEDED",
                "The requested disposal exceeds the undisposed, unreserved quarantine quantity.",
            )

    disposal = DisposalRequest(
        reference=_new_reference("DSP"),
        requested_by_id=actor.id,
        status="Pending Approval",
        reason=payload.reason,
        created_by_id=actor.id,
        updated_by_id=actor.id,
    )
    session.add(disposal)
    session.flush()
    lines = [
        DisposalItem(
            disposal_request_id=disposal.id,
            quarantine_record_id=record.id,
            line_number=index,
            item_id=record.item_id,
            store_id=record.store_id,
            bin_location_id=record.bin_location_id,
            quantity_to_dispose=line.quantity_to_dispose,
            notes=line.notes,
            created_by_id=actor.id,
            updated_by_id=actor.id,
        )
        for index, line in enumerate(payload.items, start=1)
        for record in [records[line.quarantine_record_id]]
    ]
    session.add_all(lines)
    _audit(
        session,
        action="disposals.created",
        entity_type="disposal_request",
        entity_id=disposal.id,
        actor=actor,
        remote_address=remote_address,
        after={
            "reference": disposal.reference,
            "status": disposal.status,
            "reason": disposal.reason,
            "item_count": len(lines),
        },
    )
    _commit(session, "DISPOSAL_CONFLICT", "The disposal request could not be created.")
    return disposal


def decide_disposal_request(
    session: Session,
    *,
    request_id: UUID,
    payload: DisposalDecision,
    actor: AuthenticatedUser,
    remote_address: str | None,
) -> DisposalRequest:
    disposal = _get_disposal(session, request_id, lock=True)
    if disposal.status != "Pending Approval":
        _fail(
            409,
            "INVALID_DISPOSAL_STATUS",
            "Only disposal requests pending approval can receive a decision.",
        )
    if disposal.requested_by_id == actor.id:
        _fail(
            403,
            "SELF_APPROVAL_FORBIDDEN",
            "The person requesting disposal cannot approve their own request.",
        )
    lines = _disposal_lines(session, disposal.id)
    if not lines:
        _fail(409, "EMPTY_DISPOSAL_REQUEST", "The disposal request has no items.")
    for line in lines:
        record = _get_quarantine(session, line.quarantine_record_id)
        if record.inspected_at is None or not (record.recommendation or "").strip():
            _fail(
                409,
                "QUARANTINE_INSPECTION_REQUIRED",
                "Each item must have an inspection and recommendation before approval.",
            )

    now = datetime.now(UTC)
    approval = DisposalApproval(
        disposal_request_id=disposal.id,
        approver_id=actor.id,
        decision=payload.decision,
        decided_at=now,
        comments=payload.comments,
    )
    session.add(approval)
    disposal.status = "Approved" if payload.decision == "Approved" else "Rejected"
    if payload.decision == "Approved":
        disposal.approved_by_id = actor.id
        disposal.approved_at = now
    disposal.updated_by_id = actor.id
    _audit(
        session,
        action=f"disposals.{payload.decision.casefold()}",
        entity_type="disposal_request",
        entity_id=disposal.id,
        actor=actor,
        remote_address=remote_address,
        before={"status": "Pending Approval"},
        after={
            "status": disposal.status,
            "decision": payload.decision,
            "decided_at": now.isoformat(),
            "comments": payload.comments,
        },
    )
    _commit(session, "DISPOSAL_CONFLICT", "The disposal decision could not be recorded.")
    return disposal


def post_disposal_request(
    session: Session,
    *,
    request_id: UUID,
    actor: AuthenticatedUser,
    remote_address: str | None,
) -> DisposalRequest:
    disposal = _get_disposal(session, request_id, lock=True)
    if disposal.status != "Approved" or disposal.approved_by_id is None:
        _fail(
            409,
            "DISPOSAL_APPROVAL_REQUIRED",
            "Only approved disposal requests can be completed.",
        )
    lines = _disposal_lines(session, disposal.id)
    if not lines:
        _fail(422, "EMPTY_DISPOSAL_REQUEST", "The disposal request has no items.")

    quarantine_records: dict[UUID, QuarantineRecord] = {}
    for record_id in sorted(
        {line.quarantine_record_id for line in lines if line.quarantine_record_id is not None},
        key=str,
    ):
        record = _get_quarantine(session, record_id, lock=True)
        quarantine_records[record.id] = record
    for line in lines:
        if line.quarantine_record_id is None:
            _fail(
                409,
                "QUARANTINE_RECORD_REQUIRED",
                "Disposed stock must be linked to quarantine.",
            )
        record = quarantine_records[line.quarantine_record_id]
        if record.item_id != line.item_id or record.store_id != line.store_id:
            _fail(
                409,
                "DISPOSAL_SOURCE_MISMATCH",
                "The disposal line no longer matches quarantine.",
            )
        _validate_location(
            session,
            store_id=record.store_id,
            bin_location_id=record.bin_location_id,
            quarantine_only=True,
        )
        requested = record.quantity_disposed + _reserved_disposal_quantity(session, record.id)
        if requested > record.quantity_quarantined:
            _fail(
                409,
                "DISPOSAL_QUANTITY_EXCEEDED",
                "Approved disposal requests exceed the remaining quarantine quantity.",
            )

    balance_totals: dict[tuple[UUID, UUID, UUID | None], Decimal] = {}
    for line in lines:
        key = (line.item_id, line.store_id, line.bin_location_id)
        balance_totals[key] = balance_totals.get(key, Decimal("0")) + line.quantity_to_dispose
    balances: dict[tuple[UUID, UUID, UUID | None], Decimal] = {}
    for key in sorted(balance_totals, key=lambda value: tuple(str(part or "") for part in value)):
        balances[key] = _current_balance(
            session,
            item_id=key[0],
            store_id=key[1],
            bin_location_id=key[2],
        )
    if any(balances[key] < quantity for key, quantity in balance_totals.items()):
        _fail(
            409,
            "INSUFFICIENT_QUARANTINED_STOCK",
            "Quarantine stock is insufficient for disposal.",
        )

    now = datetime.now(UTC)
    disposal.status = "Disposed"
    disposal.posted_at = now
    disposal.disposed_by_id = actor.id
    disposal.updated_by_id = actor.id
    for line in lines:
        record = quarantine_records[line.quarantine_record_id]
        record.quantity_disposed += line.quantity_to_dispose
        record.status = (
            "Disposed"
            if record.quantity_disposed >= record.quantity_quarantined
            else "Partially Disposed"
        )
        record.updated_by_id = actor.id
    _record_movements(
        session,
        [
            StockMovement(
                movement_type="disposal",
                source_type="disposal_item",
                source_id=line.id,
                item_id=line.item_id,
                store_id=line.store_id,
                bin_location_id=line.bin_location_id,
                quantity_delta=-line.quantity_to_dispose,
                created_by_id=actor.id,
                note=line.notes or disposal.reason,
                reference_number=disposal.reference,
            )
            for line in lines
        ],
        message="The disposal could not be applied to the stock ledger.",
    )
    _audit(
        session,
        action="disposals.completed",
        entity_type="disposal_request",
        entity_id=disposal.id,
        actor=actor,
        remote_address=remote_address,
        before={"status": "Approved"},
        after={
            "status": "Disposed",
            "posted_at": now.isoformat(),
            "disposed_by_id": str(actor.id),
        },
    )
    for record in quarantine_records.values():
        _audit(
            session,
            action="quarantine.disposal_posted",
            entity_type="quarantine_record",
            entity_id=record.id,
            actor=actor,
            remote_address=remote_address,
            after={
                "quantity_disposed": str(record.quantity_disposed),
                "status": record.status,
                "disposal_request_id": str(disposal.id),
            },
        )
    _commit(session, "DISPOSAL_CONFLICT", "The disposal could not be completed.")
    return disposal


def get_disposal_request(session: Session, request_id: UUID) -> DisposalRequest:
    return _get_disposal(session, request_id)


def list_disposal_requests(
    session: Session,
    *,
    status_filter: str | None,
    offset: int,
    limit: int,
) -> tuple[list[DisposalRequest], int]:
    statement = select(DisposalRequest)
    if status_filter is not None:
        statement = statement.where(DisposalRequest.status == status_filter)
    total = int(session.scalar(select(func.count()).select_from(statement.subquery())) or 0)
    rows = list(
        session.scalars(
            statement.order_by(DisposalRequest.requested_at.desc()).offset(offset).limit(limit)
        )
    )
    return rows, total


def entity_history(
    session: Session,
    *,
    entity_type: str,
    entity_id: UUID,
) -> list[AuditLog]:
    return list(
        session.scalars(
            select(AuditLog)
            .where(AuditLog.entity_type == entity_type, AuditLog.entity_id == entity_id)
            .order_by(AuditLog.created_at, AuditLog.id)
        )
    )


def stock_transactions_for_return(
    session: Session,
    return_id: UUID,
) -> list[StockTransaction]:
    _get_return(session, return_id)
    return list(
        session.scalars(
            select(StockTransaction)
            .join(StockReturnItem, StockReturnItem.id == StockTransaction.stock_return_item_id)
            .where(StockReturnItem.stock_return_id == return_id)
            .order_by(StockTransaction.created_at, StockTransaction.id)
        )
    )


def stock_transactions_for_transfer(
    session: Session,
    transfer_id: UUID,
) -> list[StockTransaction]:
    _get_transfer(session, transfer_id)
    return list(
        session.scalars(
            select(StockTransaction)
            .join(
                StockTransferItem,
                StockTransferItem.id == StockTransaction.stock_transfer_item_id,
            )
            .where(StockTransferItem.stock_transfer_id == transfer_id)
            .order_by(StockTransaction.created_at, StockTransaction.id)
        )
    )


def stock_transactions_for_disposal(
    session: Session,
    request_id: UUID,
) -> list[StockTransaction]:
    _get_disposal(session, request_id)
    return list(
        session.scalars(
            select(StockTransaction)
            .join(DisposalItem, DisposalItem.id == StockTransaction.disposal_item_id)
            .where(DisposalItem.disposal_request_id == request_id)
            .order_by(StockTransaction.created_at, StockTransaction.id)
        )
    )
