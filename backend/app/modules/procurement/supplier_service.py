from __future__ import annotations

from datetime import UTC, datetime
from decimal import Decimal
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.modules.identity.dependencies import AuthenticatedUser
from app.modules.identity.service import record_audit_event
from app.modules.platform.models import AuditLog
from app.modules.procurement.models import (
    GoodsReceivedNote,
    PurchaseOrder,
    PurchaseOrderItem,
    Supplier,
    SupplierQuotation,
)
from app.modules.procurement.schemas import (
    SupplierCreate,
    SupplierTransaction,
    SupplierUpdate,
)


def _fail(status: int, code: str, message: str) -> None:
    raise HTTPException(status_code=status, detail={"code": code, "message": message})


def _audit(
    session: Session,
    *,
    action: str,
    supplier_id: UUID,
    actor: AuthenticatedUser,
    remote_address: str | None,
    before: dict[str, object] | None = None,
    after: dict[str, object] | None = None,
) -> None:
    record_audit_event(
        session,
        action=action,
        entity_type="supplier",
        entity_id=supplier_id,
        actor_id=actor.id,
        remote_address=remote_address,
        before_data=before,
        after_data=after,
    )


def _commit(session: Session, message: str) -> None:
    try:
        session.commit()
    except IntegrityError:
        session.rollback()
        _fail(409, "SUPPLIER_CONFLICT", message)


def get_supplier(session: Session, supplier_id: UUID) -> Supplier:
    supplier = session.get(Supplier, supplier_id)
    if supplier is None:
        _fail(404, "SUPPLIER_NOT_FOUND", "The supplier was not found.")
    return supplier


def create_supplier(
    session: Session,
    *,
    payload: SupplierCreate,
    actor: AuthenticatedUser,
    remote_address: str | None,
) -> Supplier:
    supplier = Supplier(
        code=payload.code,
        name=payload.name,
        contact_name=payload.contact_name,
        email=payload.email,
        phone=payload.phone,
        address=payload.address,
        is_active=True,
        created_by_id=actor.id,
        updated_by_id=actor.id,
    )
    session.add(supplier)
    try:
        session.flush()
    except IntegrityError:
        session.rollback()
        _fail(409, "SUPPLIER_CONFLICT", "A supplier with this code already exists.")
    _audit(
        session,
        action="suppliers.created",
        supplier_id=supplier.id,
        actor=actor,
        remote_address=remote_address,
        after={"code": supplier.code, "name": supplier.name, "is_active": True},
    )
    _commit(session, "A supplier with this code already exists.")
    return supplier


def update_supplier(
    session: Session,
    *,
    supplier_id: UUID,
    payload: SupplierUpdate,
    actor: AuthenticatedUser,
    remote_address: str | None,
) -> Supplier:
    supplier = session.scalar(select(Supplier).where(Supplier.id == supplier_id).with_for_update())
    if supplier is None:
        _fail(404, "SUPPLIER_NOT_FOUND", "The supplier was not found.")
    changes = payload.model_dump(exclude_unset=True)
    before = {key: getattr(supplier, key) for key in changes}
    for key, value in changes.items():
        setattr(supplier, key, value)
    supplier.updated_by_id = actor.id
    _audit(
        session,
        action="suppliers.updated",
        supplier_id=supplier.id,
        actor=actor,
        remote_address=remote_address,
        before=before,
        after=changes,
    )
    _commit(session, "The supplier could not be updated.")
    return supplier


def deactivate_supplier(
    session: Session,
    *,
    supplier_id: UUID,
    actor: AuthenticatedUser,
    remote_address: str | None,
) -> Supplier:
    supplier = session.scalar(select(Supplier).where(Supplier.id == supplier_id).with_for_update())
    if supplier is None:
        _fail(404, "SUPPLIER_NOT_FOUND", "The supplier was not found.")
    if supplier.is_active:
        supplier.is_active = False
        supplier.updated_by_id = actor.id
        _audit(
            session,
            action="suppliers.deactivated",
            supplier_id=supplier.id,
            actor=actor,
            remote_address=remote_address,
            before={"is_active": True},
            after={"is_active": False},
        )
        _commit(session, "The supplier could not be deactivated.")
    return supplier


def list_suppliers(
    session: Session,
    *,
    search: str | None,
    active_only: bool | None,
    offset: int,
    limit: int,
) -> tuple[list[Supplier], int]:
    statement = select(Supplier)
    if active_only is not None:
        statement = statement.where(Supplier.is_active.is_(active_only))
    if search:
        escaped = search.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        pattern = f"%{escaped}%"
        statement = statement.where(
            or_(
                Supplier.code.ilike(pattern, escape="\\"),
                Supplier.name.ilike(pattern, escape="\\"),
                Supplier.email.ilike(pattern, escape="\\"),
                Supplier.phone.ilike(pattern, escape="\\"),
            )
        )
    total = int(session.scalar(select(func.count()).select_from(statement.subquery())) or 0)
    rows = list(
        session.scalars(
            statement.order_by(Supplier.name, Supplier.code).offset(offset).limit(limit)
        )
    )
    return rows, total


def _purchase_order_amount(
    session: Session,
    purchase_order_id: UUID,
) -> tuple[Decimal | None, str | None]:
    lines = list(
        session.scalars(
            select(PurchaseOrderItem).where(
                PurchaseOrderItem.purchase_order_id == purchase_order_id
            )
        )
    )
    if not lines or any(line.unit_price is None for line in lines):
        return None, None
    currencies = {line.currency_code for line in lines}
    if len(currencies) != 1:
        return None, None
    amount = sum(
        (line.quantity_ordered * line.unit_price for line in lines if line.unit_price is not None),
        Decimal("0"),
    )
    return amount, next(iter(currencies))


def supplier_transactions(
    session: Session,
    *,
    supplier_id: UUID,
    offset: int,
    limit: int,
) -> tuple[list[SupplierTransaction], int]:
    get_supplier(session, supplier_id)
    events: list[SupplierTransaction] = []
    for order in session.scalars(
        select(PurchaseOrder).where(PurchaseOrder.supplier_id == supplier_id)
    ):
        amount, currency = _purchase_order_amount(session, order.id)
        events.append(
            SupplierTransaction(
                transaction_type="purchase_order",
                reference=order.reference,
                status=order.status,
                occurred_at=order.ordered_at or order.created_at,
                related_id=order.id,
                amount=amount,
                currency_code=currency,
            )
        )
    for note in session.scalars(
        select(GoodsReceivedNote).where(GoodsReceivedNote.supplier_id == supplier_id)
    ):
        events.append(
            SupplierTransaction(
                transaction_type="goods_received_note",
                reference=note.reference,
                status=note.status,
                occurred_at=note.received_at,
                related_id=note.id,
                amount=None,
                currency_code=None,
            )
        )
    for quote in session.scalars(
        select(SupplierQuotation).where(SupplierQuotation.supplier_id == supplier_id)
    ):
        events.append(
            SupplierTransaction(
                transaction_type="quotation",
                reference=quote.quote_reference,
                status="Received",
                occurred_at=quote.received_at,
                related_id=quote.id,
                amount=quote.total_amount,
                currency_code=quote.currency_code,
            )
        )
    events.sort(key=lambda event: (event.occurred_at, str(event.related_id)), reverse=True)
    total = len(events)
    return events[offset : offset + limit], total


def supplier_history(
    session: Session,
    *,
    supplier_id: UUID,
) -> list[AuditLog]:
    get_supplier(session, supplier_id)
    return list(
        session.scalars(
            select(AuditLog)
            .where(
                AuditLog.entity_type == "supplier",
                AuditLog.entity_id == supplier_id,
            )
            .order_by(AuditLog.created_at, AuditLog.id)
        )
    )


def audit_supplier_report(
    session: Session,
    *,
    actor: AuthenticatedUser,
    remote_address: str | None,
    supplier_id: UUID,
    event_count: int,
) -> None:
    record_audit_event(
        session,
        action="suppliers.transaction_history_viewed",
        entity_type="supplier",
        entity_id=supplier_id,
        actor_id=actor.id,
        remote_address=remote_address,
        after_data={"event_count": event_count, "viewed_at": datetime.now(UTC).isoformat()},
    )
    session.commit()
