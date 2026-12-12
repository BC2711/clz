from __future__ import annotations

from datetime import UTC, datetime
from decimal import Decimal
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.modules.identity.dependencies import AuthenticatedUser
from app.modules.identity.service import record_audit_event
from app.modules.inventory.models import BinLocation, Item, StockBalance, Store
from app.modules.stock_control.models import StockAdjustment
from app.modules.stock_control.schemas import (
    StockAdjustmentCreate,
    StockAdjustmentDecision,
)
from app.modules.stock_control.service import StockMovement, record_stock_movements


def _fail(status: int, code: str, message: str) -> None:
    raise HTTPException(status_code=status, detail={"code": code, "message": message})


def _commit(session: Session, message: str) -> None:
    try:
        session.commit()
    except IntegrityError:
        session.rollback()
        _fail(409, "STOCK_ADJUSTMENT_CONFLICT", message)


def _audit(
    session: Session,
    *,
    action: str,
    adjustment: StockAdjustment,
    actor: AuthenticatedUser,
    remote_address: str | None,
    before: dict[str, object] | None = None,
    after: dict[str, object] | None = None,
) -> None:
    record_audit_event(
        session,
        action=action,
        entity_type="stock_adjustment",
        entity_id=adjustment.id,
        actor_id=actor.id,
        remote_address=remote_address,
        before_data=before,
        after_data=after,
    )


def _lock_current_balance(
    session: Session,
    *,
    item_id: UUID,
    store_id: UUID,
    bin_location_id: UUID | None,
) -> Decimal:
    item = session.scalar(select(Item).where(Item.id == item_id).with_for_update())
    if item is None or not item.is_active:
        _fail(422, "INVALID_ITEM", "The item does not exist or is inactive.")
    balance_query = select(StockBalance).where(
        StockBalance.item_id == item_id,
        StockBalance.store_id == store_id,
        StockBalance.bin_location_id.is_(None)
        if bin_location_id is None
        else StockBalance.bin_location_id == bin_location_id,
    )
    balance = session.scalar(balance_query.with_for_update())
    return balance.quantity_on_hand if balance is not None else Decimal("0")


def create_adjustment(
    session: Session,
    *,
    payload: StockAdjustmentCreate,
    actor: AuthenticatedUser,
    remote_address: str | None,
) -> StockAdjustment:
    store = session.get(Store, payload.store_id)
    if store is None or not store.is_active:
        _fail(422, "INVALID_STORE", "The store does not exist or is inactive.")
    if payload.bin_location_id is not None:
        location = session.get(BinLocation, payload.bin_location_id)
        if location is None or not location.is_active or location.store_id != payload.store_id:
            _fail(
                422,
                "INVALID_BIN_LOCATION",
                "The bin location does not belong to the selected store or is inactive.",
            )
    previous_balance = _lock_current_balance(
        session,
        item_id=payload.item_id,
        store_id=payload.store_id,
        bin_location_id=payload.bin_location_id,
    )
    if payload.proposed_balance == previous_balance:
        _fail(422, "NO_ADJUSTMENT", "The proposed balance must differ from the current balance.")
    adjustment = StockAdjustment(
        item_id=payload.item_id,
        store_id=payload.store_id,
        bin_location_id=payload.bin_location_id,
        previous_balance=previous_balance,
        proposed_balance=payload.proposed_balance,
        quantity_delta=payload.proposed_balance - previous_balance,
        reason=payload.reason,
        notes=payload.notes,
        supporting_document=payload.supporting_document,
        status="Pending Approval",
        created_by_id=actor.id,
        updated_by_id=actor.id,
    )
    session.add(adjustment)
    session.flush()
    _audit(
        session,
        action="stock_adjustments.created",
        adjustment=adjustment,
        actor=actor,
        remote_address=remote_address,
        after={
            "item_id": str(adjustment.item_id),
            "store_id": str(adjustment.store_id),
            "bin_location_id": (
                str(adjustment.bin_location_id) if adjustment.bin_location_id else None
            ),
            "previous_balance": str(previous_balance),
            "proposed_balance": str(adjustment.proposed_balance),
            "quantity_delta": str(adjustment.quantity_delta),
            "reason": adjustment.reason,
            "status": adjustment.status,
        },
    )
    _commit(session, "The stock adjustment could not be created.")
    return adjustment


def get_adjustment(
    session: Session,
    adjustment_id: UUID,
    *,
    lock: bool = False,
) -> StockAdjustment:
    statement = select(StockAdjustment).where(StockAdjustment.id == adjustment_id)
    if lock:
        statement = statement.with_for_update()
    adjustment = session.scalar(statement)
    if adjustment is None:
        _fail(404, "STOCK_ADJUSTMENT_NOT_FOUND", "The stock adjustment was not found.")
    return adjustment


def approve_adjustment(
    session: Session,
    *,
    adjustment_id: UUID,
    payload: StockAdjustmentDecision,
    actor: AuthenticatedUser,
    remote_address: str | None,
) -> StockAdjustment:
    adjustment = get_adjustment(session, adjustment_id, lock=True)
    if adjustment.status != "Pending Approval":
        _fail(409, "INVALID_ADJUSTMENT_STATUS", "Only pending adjustments can be approved.")
    if adjustment.created_by_id == actor.id:
        _fail(
            403,
            "SEPARATION_OF_DUTIES_REQUIRED",
            "The person preparing an adjustment cannot approve it.",
        )
    now = datetime.now(UTC)
    adjustment.status = "Approved"
    adjustment.approved_by_id = actor.id
    adjustment.approved_at = now
    adjustment.approval_comments = payload.comments
    adjustment.updated_by_id = actor.id
    _audit(
        session,
        action="stock_adjustments.approved",
        adjustment=adjustment,
        actor=actor,
        remote_address=remote_address,
        before={"status": "Pending Approval"},
        after={
            "status": "Approved",
            "approved_at": now.isoformat(),
            "comments": payload.comments,
        },
    )
    _commit(session, "The stock adjustment could not be approved.")
    return adjustment


def post_adjustment(
    session: Session,
    *,
    adjustment_id: UUID,
    actor: AuthenticatedUser,
    remote_address: str | None,
) -> StockAdjustment:
    adjustment = get_adjustment(session, adjustment_id, lock=True)
    if adjustment.status != "Approved":
        _fail(409, "INVALID_ADJUSTMENT_STATUS", "Only approved adjustments can be posted.")
    current_balance = _lock_current_balance(
        session,
        item_id=adjustment.item_id,
        store_id=adjustment.store_id,
        bin_location_id=adjustment.bin_location_id,
    )
    if current_balance != adjustment.previous_balance:
        _fail(
            409,
            "STALE_ADJUSTMENT_BALANCE",
            "The stock balance changed after this adjustment was prepared; create a new request.",
        )
    if adjustment.proposed_balance is None or adjustment.previous_balance is None:
        _fail(
            409,
            "INVALID_ADJUSTMENT_SNAPSHOT",
            "The adjustment is missing its required balance snapshots.",
        )
    now = datetime.now(UTC)
    adjustment.status = "Posted"
    adjustment.posted_at = now
    adjustment.updated_by_id = actor.id
    record_stock_movements(
        session,
        [
            StockMovement(
                movement_type="adjustment",
                source_type="stock_adjustment",
                source_id=adjustment.id,
                item_id=adjustment.item_id,
                store_id=adjustment.store_id,
                bin_location_id=adjustment.bin_location_id,
                quantity_delta=adjustment.quantity_delta,
                created_by_id=actor.id,
                note=adjustment.reason,
                reference_number=f"ADJ-{adjustment.id.hex[:12].upper()}",
            )
        ],
    )
    _audit(
        session,
        action="stock_adjustments.posted",
        adjustment=adjustment,
        actor=actor,
        remote_address=remote_address,
        before={"status": "Approved"},
        after={
            "status": "Posted",
            "posted_at": now.isoformat(),
            "previous_balance": str(adjustment.previous_balance),
            "proposed_balance": str(adjustment.proposed_balance),
            "quantity_delta": str(adjustment.quantity_delta),
        },
    )
    _commit(session, "The stock adjustment could not be posted.")
    return adjustment


def list_adjustments(
    session: Session,
    *,
    status_filter: str | None,
    item_id: UUID | None,
    store_id: UUID | None,
    offset: int,
    limit: int,
) -> tuple[list[StockAdjustment], int]:
    statement = select(StockAdjustment)
    if status_filter is not None:
        statement = statement.where(StockAdjustment.status == status_filter)
    if item_id is not None:
        statement = statement.where(StockAdjustment.item_id == item_id)
    if store_id is not None:
        statement = statement.where(StockAdjustment.store_id == store_id)
    total = int(session.scalar(select(func.count()).select_from(statement.subquery())) or 0)
    rows = list(
        session.scalars(
            statement.order_by(StockAdjustment.created_at.desc()).offset(offset).limit(limit)
        )
    )
    return rows, total
