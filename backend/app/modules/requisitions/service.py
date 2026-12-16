from __future__ import annotations

import uuid
from datetime import UTC, datetime
from decimal import Decimal
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.modules.identity.dependencies import AuthenticatedUser, ensure_not_requester
from app.modules.identity.service import record_audit_event
from app.modules.inventory.models import BinLocation, Item, StockBalance, Store
from app.modules.platform.models import AuditLog
from app.modules.procurement.models import (
    GoodsReceivedItem,
    GoodsReceivedNote,
    PurchaseOrder,
    PurchaseOrderItem,
    Supplier,
)
from app.modules.requisitions.models import (
    ApprovalRecord,
    Requisition,
    RequisitionItem,
    StockIssue,
    StockIssueItem,
)
from app.modules.requisitions.schemas import (
    GoodsReceivedNoteCreate,
    RequisitionCreate,
    RequisitionItemsCreate,
    StockIssueCreate,
)
from app.modules.stock_control.service import StockMovement, record_stock_movements


def _fail(status: int, code: str, message: str) -> None:
    raise HTTPException(status_code=status, detail={"code": code, "message": message})


def _commit(session: Session, message: str) -> None:
    try:
        session.commit()
    except IntegrityError:
        session.rollback()
        _fail(409, "WORKFLOW_CONFLICT", message)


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
        action=action,
        entity_type=entity_type,
        entity_id=entity_id,
        actor_id=actor_id,
        remote_address=remote_address,
        before_data=before,
        after_data=after,
    )


def _active_items(session: Session, item_ids: set[UUID]) -> dict[UUID, Item]:
    items = {
        item.id: item
        for item in session.scalars(
            select(Item).where(Item.id.in_(item_ids), Item.is_active.is_(True))
        )
    }
    if len(items) != len(item_ids):
        _fail(422, "INVALID_ITEM", "One or more items do not exist or are inactive.")
    return items


def _requisition_items(
    session: Session,
    requisition_id: UUID,
) -> list[RequisitionItem]:
    return list(
        session.scalars(
            select(RequisitionItem)
            .where(RequisitionItem.requisition_id == requisition_id)
            .order_by(RequisitionItem.line_number)
        )
    )


def _get_requisition(session: Session, requisition_id: UUID, *, lock: bool = False) -> Requisition:
    statement = select(Requisition).where(Requisition.id == requisition_id)
    if lock:
        statement = statement.with_for_update()
    requisition = session.scalar(statement)
    if requisition is None:
        _fail(404, "REQUISITION_NOT_FOUND", "The requisition was not found.")
    return requisition


def _get_grn(session: Session, note_id: UUID, *, lock: bool = False) -> GoodsReceivedNote:
    statement = select(GoodsReceivedNote).where(GoodsReceivedNote.id == note_id)
    if lock:
        statement = statement.with_for_update()
    note = session.scalar(statement)
    if note is None:
        _fail(404, "GOODS_RECEIVED_NOTE_NOT_FOUND", "The goods received note was not found.")
    return note


def _get_issue(session: Session, issue_id: UUID, *, lock: bool = False) -> StockIssue:
    statement = select(StockIssue).where(StockIssue.id == issue_id)
    if lock:
        statement = statement.with_for_update()
    issue = session.scalar(statement)
    if issue is None:
        _fail(404, "STOCK_ISSUE_NOT_FOUND", "The stock issue was not found.")
    return issue


def create_requisition(
    session: Session,
    *,
    payload: RequisitionCreate,
    actor: AuthenticatedUser,
    remote_address: str | None,
) -> Requisition:
    if payload.department_id not in actor.department_ids:
        _fail(403, "DEPARTMENT_ACCESS_DENIED", "You are not assigned to this department.")
    _active_items(session, {line.item_id for line in payload.items})
    requisition = Requisition(
        reference=f"REQ-{uuid.uuid4().hex[:12].upper()}",
        requested_by_id=actor.id,
        department_id=payload.department_id,
        status="Draft",
        notes=payload.notes,
        created_by_id=actor.id,
        updated_by_id=actor.id,
    )
    session.add(requisition)
    session.flush()
    session.add_all(
        [
            RequisitionItem(
                requisition_id=requisition.id,
                line_number=index,
                item_id=line.item_id,
                quantity_requested=line.quantity_requested,
                notes=line.notes,
                created_by_id=actor.id,
                updated_by_id=actor.id,
            )
            for index, line in enumerate(payload.items, start=1)
        ]
    )
    _audit(
        session,
        action="requisitions.created",
        entity_type="requisition",
        entity_id=requisition.id,
        actor_id=actor.id,
        remote_address=remote_address,
        after={"status": "Draft", "department_id": str(payload.department_id)},
    )
    _commit(session, "The requisition could not be created.")
    return requisition


def add_requisition_items(
    session: Session,
    *,
    requisition_id: UUID,
    payload: RequisitionItemsCreate,
    actor: AuthenticatedUser,
    remote_address: str | None,
) -> Requisition:
    requisition = _get_requisition(session, requisition_id, lock=True)
    if requisition.requested_by_id != actor.id:
        _fail(403, "REQUISITION_ACCESS_DENIED", "Only the requester can edit this requisition.")
    if requisition.status != "Draft":
        _fail(409, "INVALID_REQUISITION_STATUS", "Only draft requisitions can be edited.")
    _active_items(session, {line.item_id for line in payload.items})
    existing = _requisition_items(session, requisition.id)
    line_number = max((line.line_number for line in existing), default=0)
    session.add_all(
        [
            RequisitionItem(
                requisition_id=requisition.id,
                line_number=line_number + index,
                item_id=line.item_id,
                quantity_requested=line.quantity_requested,
                notes=line.notes,
                created_by_id=actor.id,
                updated_by_id=actor.id,
            )
            for index, line in enumerate(payload.items, start=1)
        ]
    )
    _audit(
        session,
        action="requisitions.items_added",
        entity_type="requisition",
        entity_id=requisition.id,
        actor_id=actor.id,
        remote_address=remote_address,
        after={"lines_added": len(payload.items)},
    )
    _commit(session, "Requisition items could not be added.")
    return requisition


def submit_requisition(
    session: Session,
    *,
    requisition_id: UUID,
    actor: AuthenticatedUser,
    remote_address: str | None,
) -> Requisition:
    requisition = _get_requisition(session, requisition_id, lock=True)
    if requisition.requested_by_id != actor.id:
        _fail(403, "REQUISITION_ACCESS_DENIED", "Only the requester can submit this requisition.")
    if requisition.department_id not in actor.department_ids:
        _fail(403, "DEPARTMENT_ACCESS_DENIED", "You are no longer assigned to this department.")
    if requisition.status != "Draft":
        _fail(409, "INVALID_REQUISITION_STATUS", "Only draft requisitions can be submitted.")
    if not _requisition_items(session, requisition.id):
        _fail(422, "EMPTY_REQUISITION", "A requisition must contain at least one item.")
    requisition.status = "Pending Approval"
    requisition.updated_by_id = actor.id
    _audit(
        session,
        action="requisitions.submitted",
        entity_type="requisition",
        entity_id=requisition.id,
        actor_id=actor.id,
        remote_address=remote_address,
        before={"status": "Draft"},
        after={"status": requisition.status},
    )
    _commit(session, "The requisition could not be submitted.")
    return requisition


def cancel_requisition(
    session: Session,
    *,
    requisition_id: UUID,
    actor: AuthenticatedUser,
    remote_address: str | None,
) -> Requisition:
    requisition = _get_requisition(session, requisition_id, lock=True)
    if requisition.requested_by_id != actor.id:
        _fail(403, "REQUISITION_ACCESS_DENIED", "Only the requester can cancel this requisition.")
    if requisition.status not in {"Draft", "Pending Approval"}:
        _fail(409, "INVALID_REQUISITION_STATUS", "This requisition can no longer be cancelled.")
    previous_status = requisition.status
    requisition.status = "Cancelled"
    requisition.updated_by_id = actor.id
    _audit(
        session,
        action="requisitions.cancelled",
        entity_type="requisition",
        entity_id=requisition.id,
        actor_id=actor.id,
        remote_address=remote_address,
        before={"status": previous_status},
        after={"status": "Cancelled"},
    )
    _commit(session, "The requisition could not be cancelled.")
    return requisition


def decide_requisition(
    session: Session,
    *,
    requisition_id: UUID,
    actor: AuthenticatedUser,
    decision: str,
    comments: str | None,
    remote_address: str | None,
) -> Requisition:
    requisition = _get_requisition(session, requisition_id, lock=True)
    ensure_not_requester(actor, requester_id=requisition.requested_by_id)
    if requisition.status != "Pending Approval":
        _fail(409, "INVALID_REQUISITION_STATUS", "Only pending requisitions can be reviewed.")
    if decision == "Rejected" and not comments:
        _fail(422, "REJECTION_REASON_REQUIRED", "A rejection reason must be provided.")
    requisition.status = decision
    requisition.updated_by_id = actor.id
    session.add(
        ApprovalRecord(
            requisition_id=requisition.id,
            approver_id=actor.id,
            decision=decision,
            decided_at=datetime.now(UTC),
            comments=comments,
            details={"previous_status": "Pending Approval"},
        )
    )
    _audit(
        session,
        action=f"requisitions.{decision.lower()}",
        entity_type="requisition",
        entity_id=requisition.id,
        actor_id=actor.id,
        remote_address=remote_address,
        before={"status": "Pending Approval"},
        after={"status": decision, "comments": comments},
    )
    _commit(session, "The requisition decision could not be recorded.")
    return requisition


def list_requisitions(
    session: Session,
    *,
    actor: AuthenticatedUser,
    offset: int,
    limit: int,
    status_filter: str | None = None,
) -> tuple[list[Requisition], int]:
    statement = select(Requisition)
    if actor.has_permission("requisitions:read"):
        pass
    elif actor.has_permission("requisitions:read_approved"):
        statement = statement.where(
            Requisition.status.in_(("Approved", "Partially Issued", "Issued"))
        )
    elif actor.has_permission("requisitions:read_own"):
        statement = statement.where(
            Requisition.requested_by_id == actor.id,
            Requisition.department_id.in_(actor.department_ids),
        )
    else:
        _fail(403, "REQUISITION_ACCESS_DENIED", "You are not allowed to view requisitions.")
    if status_filter:
        statement = statement.where(Requisition.status == status_filter)
    total = session.scalar(select(func.count()).select_from(statement.subquery())) or 0
    rows = list(
        session.scalars(
            statement.order_by(Requisition.requested_at.desc()).offset(offset).limit(limit)
        )
    )
    return rows, total


def get_requisition(
    session: Session,
    *,
    requisition_id: UUID,
    actor: AuthenticatedUser,
) -> Requisition:
    from app.modules.identity.dependencies import ensure_requisition_read_access

    requisition = _get_requisition(session, requisition_id)
    ensure_requisition_read_access(
        actor,
        requester_id=requisition.requested_by_id,
        department_id=requisition.department_id,
        approved=requisition.status in {"Approved", "Partially Issued", "Issued"},
    )
    return requisition


def requisition_history(session: Session, requisition_id: UUID) -> list[AuditLog]:
    return list(
        session.scalars(
            select(AuditLog)
            .where(
                AuditLog.entity_type == "requisition",
                AuditLog.entity_id == requisition_id,
            )
            .order_by(AuditLog.created_at, AuditLog.id)
        )
    )


def approval_history(session: Session, requisition_id: UUID) -> list[ApprovalRecord]:
    return list(
        session.scalars(
            select(ApprovalRecord)
            .where(ApprovalRecord.requisition_id == requisition_id)
            .order_by(ApprovalRecord.decided_at, ApprovalRecord.id)
        )
    )


def create_goods_received_note(
    session: Session,
    *,
    payload: GoodsReceivedNoteCreate,
    actor: AuthenticatedUser,
    remote_address: str | None,
) -> GoodsReceivedNote:
    supplier = session.get(Supplier, payload.supplier_id)
    order = session.get(PurchaseOrder, payload.purchase_order_id)
    store = session.get(Store, payload.receiving_store_id)
    if supplier is None or not supplier.is_active:
        _fail(422, "INVALID_SUPPLIER", "The supplier does not exist or is inactive.")
    if order is None or order.supplier_id != supplier.id:
        _fail(422, "INVALID_PURCHASE_ORDER", "The purchase order does not belong to this supplier.")
    if store is None or not store.is_active:
        _fail(422, "INVALID_STORE", "The receiving store does not exist or is inactive.")
    po_items = {
        row.id: row
        for row in session.scalars(
            select(PurchaseOrderItem).where(
                PurchaseOrderItem.id.in_({line.purchase_order_item_id for line in payload.items})
            )
        )
    }
    if len(po_items) != len(payload.items):
        _fail(422, "INVALID_PURCHASE_ORDER_ITEM", "One or more purchase order lines do not exist.")
    seen_po_items: set[UUID] = set()
    item_map = _active_items(session, {row.item_id for row in po_items.values() if row.item_id})
    if len(item_map) != len({row.item_id for row in po_items.values()}):
        _fail(422, "INVALID_PURCHASE_ORDER_ITEM", "A purchase order line has no active item.")
    note = GoodsReceivedNote(
        reference=f"GRN-{uuid.uuid4().hex[:12].upper()}",
        supplier_id=supplier.id,
        purchase_order_id=order.id,
        receiving_store_id=store.id,
        received_by_id=actor.id,
        status="Draft",
        received_at=payload.received_at or datetime.now(UTC),
        supplier_document_reference=payload.delivery_reference,
        notes=payload.remarks,
        created_by_id=actor.id,
        updated_by_id=actor.id,
    )
    session.add(note)
    session.flush()
    rows: list[GoodsReceivedItem] = []
    for index, line in enumerate(payload.items, start=1):
        if line.purchase_order_item_id in seen_po_items:
            _fail(
                422, "DUPLICATE_PURCHASE_ORDER_ITEM", "A purchase order line may appear only once."
            )
        seen_po_items.add(line.purchase_order_item_id)
        po_line = po_items[line.purchase_order_item_id]
        if po_line.purchase_order_id != order.id or po_line.item_id is None:
            _fail(422, "INVALID_PURCHASE_ORDER_ITEM", "The purchase order line does not match.")
        if line.quantity_received + line.quantity_missing > po_line.quantity_ordered:
            _fail(
                422,
                "INVALID_RECEIVED_QUANTITIES",
                "Received and missing quantities must not exceed the ordered quantity.",
            )
        if line.quantity_damaged > line.quantity_received:
            _fail(
                422, "INVALID_DAMAGED_QUANTITY", "Damaged quantity cannot exceed received quantity."
            )
        item = item_map[po_line.item_id]
        if line.bin_location_id is not None:
            bin_location = session.get(BinLocation, line.bin_location_id)
            if (
                bin_location is None
                or not bin_location.is_active
                or bin_location.store_id != store.id
            ):
                _fail(
                    422, "INVALID_BIN_LOCATION", "The bin location is not in the receiving store."
                )
        rows.append(
            GoodsReceivedItem(
                goods_received_note_id=note.id,
                line_number=index,
                item_id=item.id,
                purchase_order_item_id=po_line.id,
                description=line.description or item.description or item.name,
                receiving_store_id=store.id,
                bin_location_id=line.bin_location_id,
                quantity_ordered=po_line.quantity_ordered,
                quantity_delivered=line.quantity_received,
                quantity_accepted=line.quantity_received - line.quantity_damaged,
                quantity_rejected=line.quantity_damaged,
                quantity_missing=line.quantity_missing,
                condition_notes=line.remarks,
                created_by_id=actor.id,
                updated_by_id=actor.id,
            )
        )
    session.add_all(rows)
    _audit(
        session,
        action="goods_receiving.created",
        entity_type="goods_received_note",
        entity_id=note.id,
        actor_id=actor.id,
        remote_address=remote_address,
        after={"status": "Draft", "reference": note.reference},
    )
    _commit(session, "The goods received note could not be created.")
    return note


def post_goods_received_note(
    session: Session,
    *,
    note_id: UUID,
    actor: AuthenticatedUser,
    remote_address: str | None,
) -> GoodsReceivedNote:
    note = _get_grn(session, note_id, lock=True)
    if note.posted_at is not None or note.status != "Draft":
        _fail(
            409,
            "GRN_ALREADY_POSTED",
            "Only an unposted draft goods received note can be confirmed.",
        )
    rows = list(
        session.scalars(
            select(GoodsReceivedItem)
            .where(GoodsReceivedItem.goods_received_note_id == note.id)
            .order_by(GoodsReceivedItem.line_number)
        )
    )
    if not rows:
        _fail(422, "EMPTY_GOODS_RECEIVED_NOTE", "A goods received note must contain items.")
    po_item_ids = sorted(
        {row.purchase_order_item_id for row in rows if row.purchase_order_item_id is not None},
        key=str,
    )
    po_items = {
        row.id: row
        for row in session.scalars(
            select(PurchaseOrderItem)
            .where(PurchaseOrderItem.id.in_(po_item_ids))
            .order_by(PurchaseOrderItem.id)
            .with_for_update()
        )
    }
    if len(po_items) != len(po_item_ids):
        _fail(409, "INVALID_PURCHASE_ORDER_ITEM", "A purchase order line is no longer available.")
    for row in rows:
        po_line = po_items.get(row.purchase_order_item_id)
        if (
            po_line is None
            or po_line.purchase_order_id != note.purchase_order_id
            or po_line.item_id != row.item_id
            or row.quantity_ordered != po_line.quantity_ordered
        ):
            _fail(409, "INVALID_PURCHASE_ORDER_ITEM", "A receipt line no longer matches its order.")
        previously_received = session.scalar(
            select(func.coalesce(func.sum(GoodsReceivedItem.quantity_delivered), 0))
            .join(
                GoodsReceivedNote,
                GoodsReceivedNote.id == GoodsReceivedItem.goods_received_note_id,
            )
            .where(
                GoodsReceivedItem.purchase_order_item_id == po_line.id,
                GoodsReceivedNote.posted_at.is_not(None),
                GoodsReceivedNote.id != note.id,
            )
        )
        if previously_received + row.quantity_delivered > po_line.quantity_ordered:
            _fail(
                409,
                "PURCHASE_ORDER_QUANTITY_EXCEEDED",
                "Posted receipts would exceed the purchase order quantity.",
            )
    item_ids = sorted({row.item_id for row in rows}, key=str)
    locked_items = list(
        session.scalars(
            select(Item).where(Item.id.in_(item_ids)).order_by(Item.id).with_for_update()
        )
    )
    if any(not item.is_active for item in locked_items):
        _fail(422, "INVALID_ITEM", "An item on this receipt is inactive.")
    store = session.get(Store, note.receiving_store_id)
    if store is None or not store.is_active:
        _fail(422, "INVALID_STORE", "The receiving store does not exist or is inactive.")
    for row in rows:
        if row.bin_location_id is not None:
            location = session.get(BinLocation, row.bin_location_id)
            if location is None or not location.is_active or location.store_id != store.id:
                _fail(
                    422, "INVALID_BIN_LOCATION", "The bin location is not in the receiving store."
                )
    now = datetime.now(UTC)
    note.status = "Posted"
    note.posted_at = now
    note.updated_by_id = actor.id
    movements = [
        StockMovement(
            movement_type="receipt",
            source_type="goods_received_item",
            source_id=row.id,
            item_id=row.item_id,
            store_id=row.receiving_store_id,
            bin_location_id=row.bin_location_id,
            quantity_delta=row.quantity_accepted,
            created_by_id=actor.id,
            note=row.condition_notes or note.notes,
            reference_number=note.reference,
        )
        for row in rows
        if row.quantity_accepted > 0
    ]
    if movements:
        record_stock_movements(session, movements)
    _audit(
        session,
        action="goods_receiving.posted",
        entity_type="goods_received_note",
        entity_id=note.id,
        actor_id=actor.id,
        remote_address=remote_address,
        before={"status": "Draft"},
        after={"status": "Posted", "posted_at": now.isoformat()},
    )
    _commit(session, "The goods received note could not be posted.")
    return note


def create_stock_issue(
    session: Session,
    *,
    payload: StockIssueCreate,
    actor: AuthenticatedUser,
    remote_address: str | None,
) -> StockIssue:
    requisition = _get_requisition(session, payload.requisition_id, lock=True)
    if requisition.status not in {"Approved", "Partially Issued"}:
        _fail(409, "REQUISITION_NOT_ISSUABLE", "Only approved requisitions may be issued.")
    req_items = {row.id: row for row in _requisition_items(session, requisition.id)}
    cumulative = _issued_quantities(session, requisition.id)
    requested_by_line: dict[UUID, Decimal] = {}
    for line in payload.items:
        req_item = req_items.get(line.requisition_item_id)
        if req_item is None:
            _fail(422, "INVALID_REQUISITION_ITEM", "An issue line is not part of this requisition.")
        requested_by_line[req_item.id] = (
            requested_by_line.get(req_item.id, Decimal("0")) + line.quantity_issued
        )
        item = session.get(Item, req_item.item_id)
        store = session.get(Store, line.store_id)
        if item is None or not item.is_active or store is None or not store.is_active:
            _fail(422, "INVALID_ISSUE_LOCATION", "The issue item or store is not active.")
        if line.bin_location_id is not None:
            location = session.get(BinLocation, line.bin_location_id)
            if location is None or not location.is_active or location.store_id != store.id:
                _fail(422, "INVALID_BIN_LOCATION", "The bin location is not in the selected store.")
            if location.is_quarantine:
                _fail(422, "QUARANTINE_STOCK_UNAVAILABLE", "Quarantined stock cannot be issued.")
    for req_item_id, quantity in requested_by_line.items():
        if (
            cumulative.get(req_item_id, Decimal("0")) + quantity
            > req_items[req_item_id].quantity_requested
        ):
            _fail(
                422,
                "EXCESS_ISSUE_QUANTITY",
                "Issue quantity exceeds the approved quantity remaining.",
            )
    issue = StockIssue(
        reference=f"ISS-{uuid.uuid4().hex[:12].upper()}",
        requisition_id=requisition.id,
        department_id=requisition.department_id,
        issued_by_id=actor.id,
        status="Draft",
        notes=payload.remarks,
        created_by_id=actor.id,
        updated_by_id=actor.id,
    )
    session.add(issue)
    session.flush()
    session.add_all(
        [
            StockIssueItem(
                stock_issue_id=issue.id,
                line_number=index,
                requisition_item_id=line.requisition_item_id,
                item_id=req_items[line.requisition_item_id].item_id,
                store_id=line.store_id,
                bin_location_id=line.bin_location_id,
                quantity_issued=line.quantity_issued,
                notes=line.remarks,
                created_by_id=actor.id,
                updated_by_id=actor.id,
            )
            for index, line in enumerate(payload.items, start=1)
        ]
    )
    _audit(
        session,
        action="stock_issues.created",
        entity_type="stock_issue",
        entity_id=issue.id,
        actor_id=actor.id,
        remote_address=remote_address,
        after={"status": "Draft", "reference": issue.reference},
    )
    _commit(session, "The stock issue could not be created.")
    return issue


def _issued_quantities(session: Session, requisition_id: UUID) -> dict[UUID, Decimal]:
    rows = session.execute(
        select(
            StockIssueItem.requisition_item_id,
            func.sum(StockIssueItem.quantity_issued),
        )
        .join(StockIssue, StockIssue.id == StockIssueItem.stock_issue_id)
        .where(
            StockIssue.requisition_id == requisition_id,
            StockIssue.posted_at.is_not(None),
            StockIssueItem.requisition_item_id.is_not(None),
        )
        .group_by(StockIssueItem.requisition_item_id)
    )
    return {item_id: quantity for item_id, quantity in rows if item_id is not None}


def post_stock_issue(
    session: Session,
    *,
    issue_id: UUID,
    actor: AuthenticatedUser,
    remote_address: str | None,
) -> StockIssue:
    issue = _get_issue(session, issue_id, lock=True)
    if issue.posted_at is not None or issue.status != "Draft":
        _fail(409, "ISSUE_ALREADY_POSTED", "Only an unposted draft issue can be confirmed.")
    if issue.requisition_id is None:
        _fail(409, "ISSUE_WITHOUT_REQUISITION", "This issue is not linked to a requisition.")
    requisition = _get_requisition(session, issue.requisition_id, lock=True)
    if requisition.status not in {"Approved", "Partially Issued"}:
        _fail(409, "REQUISITION_NOT_ISSUABLE", "The requisition is no longer approved for issue.")
    issue_items = list(
        session.scalars(
            select(StockIssueItem)
            .where(StockIssueItem.stock_issue_id == issue.id)
            .order_by(StockIssueItem.line_number)
        )
    )
    req_items = {row.id: row for row in _requisition_items(session, requisition.id)}
    if not issue_items:
        _fail(422, "EMPTY_STOCK_ISSUE", "A stock issue must contain at least one item.")
    issued = _issued_quantities(session, requisition.id)
    sums_by_req: dict[UUID, Decimal] = {}
    for line in issue_items:
        if line.requisition_item_id not in req_items:
            _fail(422, "INVALID_REQUISITION_ITEM", "An issue line is not part of this requisition.")
        req_item_id = line.requisition_item_id
        sums_by_req[req_item_id] = sums_by_req.get(req_item_id, Decimal("0")) + line.quantity_issued
    for req_item_id, quantity in sums_by_req.items():
        if (
            issued.get(req_item_id, Decimal("0")) + quantity
            > req_items[req_item_id].quantity_requested
        ):
            _fail(
                422,
                "EXCESS_ISSUE_QUANTITY",
                "Issue quantity exceeds the approved quantity remaining.",
            )

    item_ids = sorted({line.item_id for line in issue_items}, key=str)
    items = list(
        session.scalars(
            select(Item).where(Item.id.in_(item_ids)).order_by(Item.id).with_for_update()
        )
    )
    if len(items) != len(item_ids) or any(not item.is_active for item in items):
        _fail(422, "INVALID_ITEM", "An item on this issue does not exist or is inactive.")

    balances: dict[tuple[UUID, UUID, UUID | None], Decimal] = {}
    for line in sorted(
        issue_items,
        key=lambda row: (str(row.item_id), str(row.store_id), str(row.bin_location_id or "")),
    ):
        key = (line.item_id, line.store_id, line.bin_location_id)
        if key not in balances:
            balance_statement = select(StockBalance).where(
                StockBalance.item_id == line.item_id,
                StockBalance.store_id == line.store_id,
            )
            if line.bin_location_id is None:
                balance_statement = balance_statement.where(StockBalance.bin_location_id.is_(None))
            else:
                balance_statement = balance_statement.where(
                    StockBalance.bin_location_id == line.bin_location_id
                )
            balance = session.scalar(balance_statement.with_for_update())
            balances[key] = balance.quantity_on_hand if balance is not None else Decimal("0")
        if balances[key] < line.quantity_issued:
            _fail(409, "INSUFFICIENT_STOCK", "Available stock is insufficient for this issue.")
        balances[key] -= line.quantity_issued
        store = session.get(Store, line.store_id)
        if store is None or not store.is_active:
            _fail(422, "INVALID_STORE", "A store on this issue does not exist or is inactive.")
        if line.bin_location_id is not None:
            location = session.get(BinLocation, line.bin_location_id)
            if location is None or not location.is_active or location.store_id != store.id:
                _fail(422, "INVALID_BIN_LOCATION", "The bin location is not in the selected store.")
            if location.is_quarantine:
                _fail(422, "QUARANTINE_STOCK_UNAVAILABLE", "Quarantined stock cannot be issued.")

    now = datetime.now(UTC)
    issue.status = "Completed"
    issue.issued_at = now
    issue.posted_at = now
    issue.issued_by_id = actor.id
    issue.updated_by_id = actor.id
    record_stock_movements(
        session,
        [
            StockMovement(
                movement_type="issue",
                source_type="stock_issue_item",
                source_id=line.id,
                item_id=line.item_id,
                store_id=line.store_id,
                bin_location_id=line.bin_location_id,
                quantity_delta=-line.quantity_issued,
                created_by_id=actor.id,
                note=line.notes or issue.notes,
                reference_number=issue.reference,
            )
            for line in issue_items
        ],
    )

    updated_totals = {**issued}
    for req_item_id, quantity in sums_by_req.items():
        updated_totals[req_item_id] = updated_totals.get(req_item_id, Decimal("0")) + quantity
    fully_issued = all(
        updated_totals.get(req_item.id, Decimal("0")) >= req_item.quantity_requested
        for req_item in req_items.values()
    )
    old_status = requisition.status
    requisition.status = "Issued" if fully_issued else "Partially Issued"
    requisition.updated_by_id = actor.id
    _audit(
        session,
        action="stock_issues.posted",
        entity_type="stock_issue",
        entity_id=issue.id,
        actor_id=actor.id,
        remote_address=remote_address,
        before={"status": "Draft"},
        after={"status": "Completed", "reference": issue.reference, "posted_at": now.isoformat()},
    )
    _audit(
        session,
        action="requisitions.issued",
        entity_type="requisition",
        entity_id=requisition.id,
        actor_id=actor.id,
        remote_address=remote_address,
        before={"status": old_status},
        after={"status": requisition.status},
    )
    _commit(session, "The stock issue could not be posted.")
    return issue


def available_stock(
    session: Session,
    *,
    item_id: UUID,
    store_id: UUID,
    bin_location_id: UUID | None,
) -> Decimal:
    item = session.get(Item, item_id)
    store = session.get(Store, store_id)
    if item is None or not item.is_active:
        _fail(422, "INVALID_ITEM", "The item does not exist or is inactive.")
    if store is None or not store.is_active:
        _fail(422, "INVALID_STORE", "The store does not exist or is inactive.")
    if bin_location_id is not None:
        location = session.get(BinLocation, bin_location_id)
        if location is None or not location.is_active or location.store_id != store.id:
            _fail(422, "INVALID_BIN_LOCATION", "The bin location is not in the selected store.")
        if location.is_quarantine:
            return Decimal("0")
    statement = select(StockBalance.quantity_on_hand).where(
        StockBalance.item_id == item_id,
        StockBalance.store_id == store_id,
    )
    if bin_location_id is None:
        statement = statement.where(StockBalance.bin_location_id.is_(None))
    else:
        statement = statement.where(StockBalance.bin_location_id == bin_location_id)
    return session.scalar(statement) or Decimal("0")
