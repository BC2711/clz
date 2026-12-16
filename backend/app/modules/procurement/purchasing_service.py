from __future__ import annotations

import uuid
from datetime import UTC, datetime
from decimal import Decimal
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.modules.identity.dependencies import AuthenticatedUser
from app.modules.identity.models import Department, User
from app.modules.identity.service import record_audit_event
from app.modules.inventory.models import Item
from app.modules.platform.models import AuditLog
from app.modules.procurement.models import (
    GoodsReceivedItem,
    GoodsReceivedNote,
    PurchaseOrder,
    PurchaseOrderItem,
    PurchaseRequest,
    PurchaseRequestApproval,
    PurchaseRequestItem,
    Supplier,
    SupplierQuotation,
    SupplierQuotationItem,
)
from app.modules.procurement.schemas import (
    PurchaseOrderCreate,
    PurchaseOrderItemInput,
    PurchaseRequestCreate,
    PurchaseRequestDecision,
    PurchaseRequestItemInput,
    SupplierQuotationCreate,
)


def _fail(status: int, code: str, message: str) -> None:
    raise HTTPException(status_code=status, detail={"code": code, "message": message})


def _commit(session: Session, message: str) -> None:
    try:
        session.commit()
    except IntegrityError:
        session.rollback()
        _fail(409, "PROCUREMENT_CONFLICT", message)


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


def _get_request(
    session: Session,
    request_id: UUID,
    *,
    lock: bool = False,
) -> PurchaseRequest:
    statement = select(PurchaseRequest).where(PurchaseRequest.id == request_id)
    if lock:
        statement = statement.with_for_update()
    purchase_request = session.scalar(statement)
    if purchase_request is None:
        _fail(404, "PURCHASE_REQUEST_NOT_FOUND", "The purchase request was not found.")
    return purchase_request


def _get_order(
    session: Session,
    order_id: UUID,
    *,
    lock: bool = False,
) -> PurchaseOrder:
    statement = select(PurchaseOrder).where(PurchaseOrder.id == order_id)
    if lock:
        statement = statement.with_for_update()
    purchase_order = session.scalar(statement)
    if purchase_order is None:
        _fail(404, "PURCHASE_ORDER_NOT_FOUND", "The purchase order was not found.")
    return purchase_order


def _request_lines(session: Session, request_id: UUID) -> list[PurchaseRequestItem]:
    return list(
        session.scalars(
            select(PurchaseRequestItem)
            .where(PurchaseRequestItem.purchase_request_id == request_id)
            .order_by(PurchaseRequestItem.line_number)
        )
    )


def _create_request_lines(
    session: Session,
    *,
    purchase_request: PurchaseRequest,
    payloads: list[PurchaseRequestItemInput],
    actor: AuthenticatedUser,
) -> list[PurchaseRequestItem]:
    item_ids = {line.item_id for line in payloads if line.item_id is not None}
    items = {
        row.id: row
        for row in session.scalars(
            select(Item).where(Item.id.in_(item_ids), Item.is_active.is_(True))
        )
    }
    if len(items) != len(item_ids):
        _fail(422, "INVALID_ITEM", "A purchase request references an inactive or missing item.")
    start = int(
        session.scalar(
            select(func.coalesce(func.max(PurchaseRequestItem.line_number), 0)).where(
                PurchaseRequestItem.purchase_request_id == purchase_request.id
            )
        )
        or 0
    )
    rows = []
    for index, line in enumerate(payloads, start=1):
        item = items.get(line.item_id) if line.item_id is not None else None
        description = (line.description or "").strip()
        if not description and item is not None:
            description = item.description or item.name
        if not description:
            _fail(422, "ITEM_DESCRIPTION_REQUIRED", "A description is required for this line.")
        rows.append(
            PurchaseRequestItem(
                purchase_request_id=purchase_request.id,
                line_number=start + index,
                item_id=item.id if item is not None else None,
                description=description,
                quantity_requested=line.quantity_requested,
                estimated_unit_price=line.estimated_unit_price,
                currency_code=line.currency_code,
                notes=line.notes,
                created_by_id=actor.id,
                updated_by_id=actor.id,
            )
        )
    session.add_all(rows)
    return rows


def create_purchase_request(
    session: Session,
    *,
    payload: PurchaseRequestCreate,
    actor: AuthenticatedUser,
    remote_address: str | None,
) -> PurchaseRequest:
    if payload.department_id is not None:
        department = session.get(Department, payload.department_id)
        if department is None or not department.is_active:
            _fail(422, "INVALID_DEPARTMENT", "The department does not exist or is inactive.")
    purchase_request = PurchaseRequest(
        reference=f"PR-{uuid.uuid4().hex[:12].upper()}",
        requested_by_id=actor.id,
        department_id=payload.department_id,
        status="Draft",
        notes=payload.notes,
        created_by_id=actor.id,
        updated_by_id=actor.id,
    )
    session.add(purchase_request)
    session.flush()
    if payload.items:
        _create_request_lines(
            session,
            purchase_request=purchase_request,
            payloads=payload.items,
            actor=actor,
        )
    _audit(
        session,
        action="purchase_requests.created",
        entity_type="purchase_request",
        entity_id=purchase_request.id,
        actor=actor,
        remote_address=remote_address,
        after={
            "reference": purchase_request.reference,
            "status": purchase_request.status,
            "department_id": (
                str(purchase_request.department_id) if purchase_request.department_id else None
            ),
            "item_count": len(payload.items),
        },
    )
    _commit(session, "The purchase request could not be created.")
    return purchase_request


def add_purchase_request_items(
    session: Session,
    *,
    request_id: UUID,
    payload: list[PurchaseRequestItemInput],
    actor: AuthenticatedUser,
    remote_address: str | None,
) -> PurchaseRequest:
    purchase_request = _get_request(session, request_id, lock=True)
    if purchase_request.status != "Draft":
        _fail(409, "PURCHASE_REQUEST_NOT_EDITABLE", "Only draft purchase requests can be edited.")
    rows = _create_request_lines(
        session,
        purchase_request=purchase_request,
        payloads=payload,
        actor=actor,
    )
    purchase_request.updated_by_id = actor.id
    _audit(
        session,
        action="purchase_requests.items_added",
        entity_type="purchase_request",
        entity_id=purchase_request.id,
        actor=actor,
        remote_address=remote_address,
        after={"item_ids": [str(row.id) for row in rows]},
    )
    _commit(session, "Purchase request items could not be added.")
    return purchase_request


def submit_purchase_request(
    session: Session,
    *,
    request_id: UUID,
    actor: AuthenticatedUser,
    remote_address: str | None,
) -> PurchaseRequest:
    purchase_request = _get_request(session, request_id, lock=True)
    if purchase_request.status != "Draft":
        _fail(409, "INVALID_PURCHASE_REQUEST_STATUS", "Only draft requests can be submitted.")
    if not _request_lines(session, purchase_request.id):
        _fail(422, "EMPTY_PURCHASE_REQUEST", "A purchase request must contain at least one item.")
    purchase_request.status = "Pending Finance Approval"
    purchase_request.updated_by_id = actor.id
    _audit(
        session,
        action="purchase_requests.submitted",
        entity_type="purchase_request",
        entity_id=purchase_request.id,
        actor=actor,
        remote_address=remote_address,
        before={"status": "Draft"},
        after={"status": purchase_request.status},
    )
    _commit(session, "The purchase request could not be submitted.")
    return purchase_request


def decide_purchase_request(
    session: Session,
    *,
    request_id: UUID,
    payload: PurchaseRequestDecision,
    actor: AuthenticatedUser,
    remote_address: str | None,
) -> PurchaseRequest:
    purchase_request = _get_request(session, request_id, lock=True)
    if purchase_request.status != "Pending Finance Approval":
        _fail(
            409,
            "INVALID_PURCHASE_REQUEST_STATUS",
            "Only requests pending Finance review can receive a decision.",
        )
    if purchase_request.requested_by_id == actor.id:
        _fail(
            403,
            "SELF_APPROVAL_FORBIDDEN",
            "The request preparer cannot approve their own expenditure request.",
        )
    decision = PurchaseRequestApproval(
        purchase_request_id=purchase_request.id,
        approver_id=actor.id,
        decision=payload.decision,
        decided_at=datetime.now(UTC),
        comments=payload.comments,
    )
    session.add(decision)
    previous_status = purchase_request.status
    purchase_request.status = (
        "Finance Approved" if payload.decision == "Approved" else "Finance Rejected"
    )
    purchase_request.updated_by_id = actor.id
    session.flush()
    _audit(
        session,
        action=f"purchase_requests.finance_{payload.decision.casefold()}",
        entity_type="purchase_request",
        entity_id=purchase_request.id,
        actor=actor,
        remote_address=remote_address,
        before={"status": previous_status},
        after={
            "status": purchase_request.status,
            "decision_id": str(decision.id),
            "decided_at": decision.decided_at.isoformat(),
            "comments": decision.comments,
        },
    )
    _commit(session, "The purchase request decision could not be recorded.")
    return purchase_request


def list_purchase_requests(
    session: Session,
    *,
    status_filter: str | None,
    department_id: UUID | None,
    offset: int,
    limit: int,
) -> tuple[list[PurchaseRequest], int]:
    statement = select(PurchaseRequest)
    if status_filter is not None:
        statement = statement.where(PurchaseRequest.status == status_filter)
    if department_id is not None:
        statement = statement.where(PurchaseRequest.department_id == department_id)
    total = int(session.scalar(select(func.count()).select_from(statement.subquery())) or 0)
    rows = list(
        session.scalars(
            statement.order_by(PurchaseRequest.requested_at.desc()).offset(offset).limit(limit)
        )
    )
    return rows, total


def purchase_request_history(session: Session, request_id: UUID) -> list[AuditLog]:
    _get_request(session, request_id)
    return list(
        session.scalars(
            select(AuditLog)
            .where(
                AuditLog.entity_type == "purchase_request",
                AuditLog.entity_id == request_id,
            )
            .order_by(AuditLog.created_at, AuditLog.id)
        )
    )


def purchase_request_approvals(
    session: Session,
    request_id: UUID,
) -> list[tuple[PurchaseRequestApproval, User]]:
    _get_request(session, request_id)
    return list(
        session.execute(
            select(PurchaseRequestApproval, User)
            .join(User, User.id == PurchaseRequestApproval.approver_id)
            .where(PurchaseRequestApproval.purchase_request_id == request_id)
            .order_by(PurchaseRequestApproval.decided_at, PurchaseRequestApproval.id)
        )
    )


def create_supplier_quotation(
    session: Session,
    *,
    request_id: UUID,
    payload: SupplierQuotationCreate,
    actor: AuthenticatedUser,
    remote_address: str | None,
) -> SupplierQuotation:
    purchase_request = _get_request(session, request_id, lock=True)
    if purchase_request.status not in {
        "Draft",
        "Pending Finance Approval",
        "Finance Approved",
    }:
        _fail(
            409,
            "QUOTATION_NOT_ALLOWED",
            "Quotations can only be recorded before a purchase request is ordered.",
        )
    supplier = session.get(Supplier, payload.supplier_id)
    if supplier is None or not supplier.is_active:
        _fail(422, "INVALID_SUPPLIER", "The supplier does not exist or is inactive.")
    request_lines = {line.id: line for line in _request_lines(session, purchase_request.id)}
    for line in payload.items:
        if (
            line.purchase_request_item_id is not None
            and line.purchase_request_item_id not in request_lines
        ):
            _fail(
                422,
                "INVALID_PURCHASE_REQUEST_ITEM",
                "A quotation line references an item outside this purchase request.",
            )
    quotation = SupplierQuotation(
        purchase_request_id=purchase_request.id,
        supplier_id=supplier.id,
        quote_reference=payload.quote_reference,
        received_at=payload.received_at or datetime.now(UTC),
        valid_until=payload.valid_until,
        currency_code=payload.currency_code.strip().upper(),
        total_amount=payload.total_amount,
        document_reference=payload.document_reference,
        notes=payload.notes,
        created_by_id=actor.id,
        updated_by_id=actor.id,
    )
    session.add(quotation)
    session.flush()
    session.add_all(
        [
            SupplierQuotationItem(
                supplier_quotation_id=quotation.id,
                purchase_request_item_id=line.purchase_request_item_id,
                line_number=index,
                description=line.description,
                quantity_quoted=line.quantity_quoted,
                unit_price=line.unit_price,
                currency_code=quotation.currency_code,
                notes=line.notes,
                created_by_id=actor.id,
                updated_by_id=actor.id,
            )
            for index, line in enumerate(payload.items, start=1)
        ]
    )
    _audit(
        session,
        action="supplier_quotations.recorded",
        entity_type="supplier_quotation",
        entity_id=quotation.id,
        actor=actor,
        remote_address=remote_address,
        after={
            "purchase_request_id": str(purchase_request.id),
            "supplier_id": str(supplier.id),
            "quote_reference": quotation.quote_reference,
            "item_count": len(payload.items),
        },
    )
    _commit(session, "The supplier quotation could not be recorded.")
    return quotation


def list_supplier_quotations(
    session: Session,
    *,
    request_id: UUID,
    offset: int,
    limit: int,
) -> tuple[list[SupplierQuotation], int]:
    _get_request(session, request_id)
    statement = select(SupplierQuotation).where(SupplierQuotation.purchase_request_id == request_id)
    total = int(session.scalar(select(func.count()).select_from(statement.subquery())) or 0)
    rows = list(
        session.scalars(
            statement.order_by(SupplierQuotation.received_at.desc()).offset(offset).limit(limit)
        )
    )
    return rows, total


def _create_order_lines(
    session: Session,
    *,
    purchase_order: PurchaseOrder,
    payloads: list[PurchaseOrderItemInput],
    actor: AuthenticatedUser,
) -> list[PurchaseOrderItem]:
    request_items = (
        {row.id: row for row in _request_lines(session, purchase_order.purchase_request_id)}
        if purchase_order.purchase_request_id is not None
        else {}
    )
    item_ids = {row.item_id for row in payloads if row.item_id is not None}
    items = {
        item.id: item
        for item in session.scalars(
            select(Item).where(Item.id.in_(item_ids), Item.is_active.is_(True))
        )
    }
    if len(items) != len(item_ids):
        _fail(422, "INVALID_ITEM", "A purchase order references an inactive or missing item.")
    start = int(
        session.scalar(
            select(func.coalesce(func.max(PurchaseOrderItem.line_number), 0)).where(
                PurchaseOrderItem.purchase_order_id == purchase_order.id
            )
        )
        or 0
    )
    rows = []
    for index, line in enumerate(payloads, start=1):
        source_line = request_items.get(line.purchase_request_item_id)
        if line.purchase_request_item_id is not None and source_line is None:
            _fail(
                422,
                "INVALID_PURCHASE_REQUEST_ITEM",
                "A purchase order line references a different purchase request.",
            )
        if (
            source_line is not None
            and line.item_id is not None
            and line.item_id != source_line.item_id
        ):
            _fail(
                422,
                "PURCHASE_REQUEST_ITEM_MISMATCH",
                "The purchase order item does not match its purchase request line.",
            )
        item = items.get(line.item_id) if line.item_id is not None else None
        if item is None and source_line is not None and source_line.item_id is not None:
            item = session.get(Item, source_line.item_id)
        description = line.description or (
            source_line.description if source_line is not None else None
        )
        if not description and item is not None:
            description = item.description or item.name
        if not description:
            _fail(
                422,
                "ITEM_DESCRIPTION_REQUIRED",
                "A description is required for this order line.",
            )
        rows.append(
            PurchaseOrderItem(
                purchase_order_id=purchase_order.id,
                line_number=start + index,
                purchase_request_item_id=source_line.id if source_line is not None else None,
                item_id=item.id if item is not None else None,
                description=description.strip(),
                quantity_ordered=line.quantity_ordered,
                unit_price=line.unit_price,
                currency_code=line.currency_code,
                notes=line.notes,
                created_by_id=actor.id,
                updated_by_id=actor.id,
            )
        )
    session.add_all(rows)
    return rows


def create_purchase_order(
    session: Session,
    *,
    payload: PurchaseOrderCreate,
    actor: AuthenticatedUser,
    remote_address: str | None,
) -> PurchaseOrder:
    supplier = session.get(Supplier, payload.supplier_id)
    if supplier is None or not supplier.is_active:
        _fail(422, "INVALID_SUPPLIER", "The supplier does not exist or is inactive.")
    if payload.purchase_request_id is not None:
        _get_request(session, payload.purchase_request_id)
    quotation = (
        session.get(SupplierQuotation, payload.supplier_quotation_id)
        if payload.supplier_quotation_id is not None
        else None
    )
    if quotation is not None and (
        quotation.supplier_id != supplier.id
        or quotation.purchase_request_id != payload.purchase_request_id
    ):
        _fail(
            422,
            "QUOTATION_ORDER_MISMATCH",
            "The quotation must belong to the selected supplier and purchase request.",
        )
    purchase_order = PurchaseOrder(
        reference=f"PO-{uuid.uuid4().hex[:12].upper()}",
        supplier_id=supplier.id,
        purchase_request_id=payload.purchase_request_id,
        supplier_quotation_id=quotation.id if quotation is not None else None,
        status="Draft",
        notes=payload.notes,
        created_by_id=actor.id,
        updated_by_id=actor.id,
    )
    session.add(purchase_order)
    session.flush()
    _audit(
        session,
        action="purchase_orders.created",
        entity_type="purchase_order",
        entity_id=purchase_order.id,
        actor=actor,
        remote_address=remote_address,
        after={
            "reference": purchase_order.reference,
            "supplier_id": str(supplier.id),
            "purchase_request_id": (
                str(purchase_order.purchase_request_id)
                if purchase_order.purchase_request_id
                else None
            ),
            "status": "Draft",
        },
    )
    _commit(session, "The purchase order could not be created.")
    return purchase_order


def add_purchase_order_items(
    session: Session,
    *,
    order_id: UUID,
    payload: list[PurchaseOrderItemInput],
    actor: AuthenticatedUser,
    remote_address: str | None,
) -> PurchaseOrder:
    purchase_order = _get_order(session, order_id, lock=True)
    if purchase_order.status != "Draft" or purchase_order.ordered_at is not None:
        _fail(409, "PURCHASE_ORDER_NOT_EDITABLE", "Only draft purchase orders can be edited.")
    rows = _create_order_lines(
        session,
        purchase_order=purchase_order,
        payloads=payload,
        actor=actor,
    )
    purchase_order.updated_by_id = actor.id
    _audit(
        session,
        action="purchase_orders.items_added",
        entity_type="purchase_order",
        entity_id=purchase_order.id,
        actor=actor,
        remote_address=remote_address,
        after={"item_ids": [str(row.id) for row in rows]},
    )
    _commit(session, "Purchase order items could not be added.")
    return purchase_order


def place_purchase_order(
    session: Session,
    *,
    order_id: UUID,
    actor: AuthenticatedUser,
    remote_address: str | None,
) -> PurchaseOrder:
    purchase_order = _get_order(session, order_id, lock=True)
    if purchase_order.status != "Draft" or purchase_order.ordered_at is not None:
        _fail(409, "INVALID_PURCHASE_ORDER_STATUS", "Only draft orders can be placed.")
    order_lines = list(
        session.scalars(
            select(PurchaseOrderItem)
            .where(PurchaseOrderItem.purchase_order_id == purchase_order.id)
            .order_by(PurchaseOrderItem.line_number)
        )
    )
    if not order_lines:
        _fail(422, "EMPTY_PURCHASE_ORDER", "A purchase order must contain at least one item.")
    if purchase_order.purchase_request_id is None:
        _fail(
            409,
            "FINANCE_APPROVAL_REQUIRED",
            "A purchase order must be linked to a Finance-approved purchase request "
            "before placement.",
        )
    purchase_request = _get_request(session, purchase_order.purchase_request_id, lock=True)
    if purchase_request.status != "Finance Approved":
        _fail(
            409,
            "FINANCE_APPROVAL_REQUIRED",
            "The linked purchase request must be Finance approved before order placement.",
        )
    request_lines = {row.id: row for row in _request_lines(session, purchase_request.id)}
    quantities: dict[UUID, Decimal] = {}
    for line in order_lines:
        if line.purchase_request_item_id is None:
            _fail(
                422,
                "PURCHASE_REQUEST_LINE_REQUIRED",
                "Every order item must reference an approved purchase request line.",
            )
        if line.purchase_request_item_id not in request_lines:
            _fail(
                422,
                "INVALID_PURCHASE_REQUEST_ITEM",
                "An order item references a line outside the approved request.",
            )
        quantities[line.purchase_request_item_id] = (
            quantities.get(line.purchase_request_item_id, Decimal("0")) + line.quantity_ordered
        )
    for request_item_id, new_quantity in quantities.items():
        request_item = request_lines[request_item_id]
        already_ordered = session.scalar(
            select(func.coalesce(func.sum(PurchaseOrderItem.quantity_ordered), 0))
            .join(PurchaseOrder, PurchaseOrder.id == PurchaseOrderItem.purchase_order_id)
            .where(
                PurchaseOrderItem.purchase_request_item_id == request_item_id,
                PurchaseOrder.ordered_at.is_not(None),
                PurchaseOrder.id != purchase_order.id,
            )
        ) or Decimal("0")
        if already_ordered + new_quantity > request_item.quantity_requested:
            _fail(
                409,
                "PURCHASE_REQUEST_QUANTITY_EXCEEDED",
                "Placed orders would exceed the approved purchase request quantity.",
            )
    if purchase_order.supplier_quotation_id is not None:
        quotation = session.get(SupplierQuotation, purchase_order.supplier_quotation_id)
        if quotation is None or (
            quotation.supplier_id != purchase_order.supplier_id
            or quotation.purchase_request_id != purchase_request.id
        ):
            _fail(409, "QUOTATION_ORDER_MISMATCH", "The order quotation no longer matches.")
    now = datetime.now(UTC)
    purchase_order.status = "Ordered"
    purchase_order.ordered_at = now
    purchase_order.updated_by_id = actor.id
    _audit(
        session,
        action="purchase_orders.placed",
        entity_type="purchase_order",
        entity_id=purchase_order.id,
        actor=actor,
        remote_address=remote_address,
        before={"status": "Draft"},
        after={"status": "Ordered", "ordered_at": now.isoformat()},
    )
    _commit(session, "The purchase order could not be placed.")
    return purchase_order


def purchase_order_lines(
    session: Session,
    purchase_order_id: UUID,
) -> list[tuple[PurchaseOrderItem, Decimal, Decimal]]:
    lines = list(
        session.scalars(
            select(PurchaseOrderItem)
            .where(PurchaseOrderItem.purchase_order_id == purchase_order_id)
            .order_by(PurchaseOrderItem.line_number)
        )
    )
    result = []
    for line in lines:
        received = session.scalar(
            select(func.coalesce(func.sum(GoodsReceivedItem.quantity_delivered), 0))
            .join(
                GoodsReceivedNote,
                GoodsReceivedNote.id == GoodsReceivedItem.goods_received_note_id,
            )
            .where(
                GoodsReceivedItem.purchase_order_item_id == line.id,
                GoodsReceivedNote.posted_at.is_not(None),
            )
        ) or Decimal("0")
        result.append((line, received, max(line.quantity_ordered - received, Decimal("0"))))
    return result


def update_purchase_order_receiving_status(
    session: Session,
    *,
    purchase_order_id: UUID,
    actor_id: UUID,
) -> PurchaseOrder:
    purchase_order = _get_order(session, purchase_order_id, lock=True)
    if purchase_order.ordered_at is None:
        return purchase_order
    lines = purchase_order_lines(session, purchase_order.id)
    if lines and all(outstanding == 0 for _, _, outstanding in lines):
        purchase_order.status = "Completed"
    elif any(received > 0 for _, received, _ in lines):
        purchase_order.status = "Partially Received"
    purchase_order.updated_by_id = actor_id
    return purchase_order


def list_purchase_orders(
    session: Session,
    *,
    supplier_id: UUID | None,
    status_filter: str | None,
    outstanding_only: bool,
    offset: int,
    limit: int,
) -> tuple[list[PurchaseOrder], int]:
    statement = select(PurchaseOrder)
    if supplier_id is not None:
        statement = statement.where(PurchaseOrder.supplier_id == supplier_id)
    if status_filter is not None:
        statement = statement.where(PurchaseOrder.status == status_filter)
    if outstanding_only:
        received = (
            select(
                GoodsReceivedItem.purchase_order_item_id.label("po_item_id"),
                func.sum(GoodsReceivedItem.quantity_delivered).label("received"),
            )
            .join(
                GoodsReceivedNote,
                GoodsReceivedNote.id == GoodsReceivedItem.goods_received_note_id,
            )
            .where(
                GoodsReceivedItem.purchase_order_item_id.is_not(None),
                GoodsReceivedNote.posted_at.is_not(None),
            )
            .group_by(GoodsReceivedItem.purchase_order_item_id)
            .subquery()
        )
        outstanding_order_ids = (
            select(PurchaseOrderItem.purchase_order_id)
            .join(PurchaseOrder, PurchaseOrder.id == PurchaseOrderItem.purchase_order_id)
            .outerjoin(received, received.c.po_item_id == PurchaseOrderItem.id)
            .where(
                PurchaseOrder.ordered_at.is_not(None),
                PurchaseOrderItem.quantity_ordered
                > func.coalesce(received.c.received, Decimal("0")),
            )
            .group_by(PurchaseOrderItem.purchase_order_id)
            .subquery()
        )
        statement = statement.where(
            PurchaseOrder.id.in_(select(outstanding_order_ids.c.purchase_order_id))
        )
    total = int(session.scalar(select(func.count()).select_from(statement.subquery())) or 0)
    rows = list(
        session.scalars(
            statement.order_by(PurchaseOrder.created_at.desc()).offset(offset).limit(limit)
        )
    )
    return rows, total


def purchase_order_history(session: Session, order_id: UUID) -> list[AuditLog]:
    _get_order(session, order_id)
    return list(
        session.scalars(
            select(AuditLog)
            .where(
                AuditLog.entity_type == "purchase_order",
                AuditLog.entity_id == order_id,
            )
            .order_by(AuditLog.created_at, AuditLog.id)
        )
    )


def purchasing_commitments(
    session: Session,
    *,
    offset: int,
    limit: int,
) -> tuple[list[tuple[PurchaseOrder, Supplier, Decimal | None, Decimal | None, str | None]], int]:
    orders, total = list_purchase_orders(
        session,
        supplier_id=None,
        status_filter=None,
        outstanding_only=True,
        offset=offset,
        limit=limit,
    )
    results = []
    for order in orders:
        supplier = session.get(Supplier, order.supplier_id)
        if supplier is None:
            continue
        lines = purchase_order_lines(session, order.id)
        if not lines or any(line.unit_price is None for line, _, _ in lines):
            results.append((order, supplier, None, None, None))
            continue
        currencies = {line.currency_code for line, _, _ in lines}
        if len(currencies) != 1:
            results.append((order, supplier, None, None, None))
            continue
        ordered_amount = sum(
            (
                line.quantity_ordered * line.unit_price
                for line, _, _ in lines
                if line.unit_price is not None
            ),
            Decimal("0"),
        )
        outstanding_amount = sum(
            (
                outstanding * line.unit_price
                for line, _, outstanding in lines
                if line.unit_price is not None
            ),
            Decimal("0"),
        )
        results.append(
            (order, supplier, ordered_amount, outstanding_amount, next(iter(currencies)))
        )
    return results, total
