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
from app.modules.identity.models import Permission, Role, RolePermission, User, UserRole
from app.modules.identity.service import record_audit_event
from app.modules.inventory.models import (
    BinLocation,
    Category,
    Item,
    StockBalance,
    Store,
)
from app.modules.platform.models import AuditLog
from app.modules.stock_control.models import (
    Stocktake,
    StocktakeCategory,
    StocktakeCount,
    StocktakeCounter,
)
from app.modules.stock_control.schemas import (
    PhysicalCountInput,
    StocktakeAssignments,
    StocktakeCreate,
    VerificationCountInput,
)


def _fail(status: int, code: str, message: str) -> None:
    raise HTTPException(status_code=status, detail={"code": code, "message": message})


def _commit(session: Session, message: str) -> None:
    try:
        session.commit()
    except IntegrityError:
        session.rollback()
        _fail(409, "STOCKTAKE_CONFLICT", message)


def _audit(
    session: Session,
    *,
    action: str,
    stocktake_id: UUID,
    actor_id: UUID,
    remote_address: str | None,
    before: dict[str, object] | None = None,
    after: dict[str, object] | None = None,
) -> None:
    record_audit_event(
        session,
        action=action,
        entity_type="stocktake",
        entity_id=stocktake_id,
        actor_id=actor_id,
        remote_address=remote_address,
        before_data=before,
        after_data=after,
    )


def get_stocktake(session: Session, stocktake_id: UUID, *, lock: bool = False) -> Stocktake:
    statement = select(Stocktake).where(Stocktake.id == stocktake_id)
    if lock:
        statement = statement.with_for_update()
    stocktake = session.scalar(statement)
    if stocktake is None:
        _fail(404, "STOCKTAKE_NOT_FOUND", "The stocktake session was not found.")
    return stocktake


def create_stocktake(
    session: Session,
    *,
    payload: StocktakeCreate,
    actor: AuthenticatedUser,
    remote_address: str | None,
) -> Stocktake:
    if len(set(payload.category_ids)) != len(payload.category_ids):
        _fail(422, "DUPLICATE_CATEGORY", "Each category may be selected only once.")
    if len(set(payload.counter_ids)) != len(payload.counter_ids):
        _fail(422, "DUPLICATE_COUNTER", "Each counter may be assigned only once.")
    store = session.get(Store, payload.store_id)
    if store is None or not store.is_active:
        _fail(422, "INVALID_STORE", "The store does not exist or is inactive.")
    categories = list(
        session.scalars(
            select(Category).where(
                Category.id.in_(payload.category_ids),
                Category.is_active.is_(True),
            )
        )
    )
    if len(categories) != len(payload.category_ids):
        _fail(422, "INVALID_CATEGORY", "One or more categories do not exist or are inactive.")
    counters = list(
        session.scalars(
            select(User).where(User.id.in_(payload.counter_ids), User.is_active.is_(True))
        )
    )
    if len(counters) != len(payload.counter_ids):
        _fail(422, "INVALID_COUNTER", "One or more counters do not exist or are inactive.")
    eligible_counter_ids = set(
        session.scalars(
            select(UserRole.user_id)
            .join(Role, Role.id == UserRole.role_id)
            .join(RolePermission, RolePermission.role_id == Role.id)
            .join(Permission, Permission.id == RolePermission.permission_id)
            .where(
                UserRole.user_id.in_(payload.counter_ids),
                Role.is_active.is_(True),
                Permission.code == "stocktakes:manage",
            )
        )
    )
    if eligible_counter_ids != set(payload.counter_ids):
        _fail(
            422,
            "INVALID_COUNTER",
            "Each counter must have active stocktake-management permission.",
        )

    stocktake = Stocktake(
        reference=f"ST-{uuid.uuid4().hex[:12].upper()}",
        store_id=store.id,
        status="Draft",
        notes=payload.notes,
        created_by_id=actor.id,
        updated_by_id=actor.id,
    )
    session.add(stocktake)
    session.flush()
    session.add_all(
        [
            StocktakeCategory(stocktake_id=stocktake.id, category_id=category.id)
            for category in categories
        ]
    )
    session.add_all(
        [StocktakeCounter(stocktake_id=stocktake.id, user_id=counter.id) for counter in counters]
    )
    _audit(
        session,
        action="stocktakes.created",
        stocktake_id=stocktake.id,
        actor_id=actor.id,
        remote_address=remote_address,
        after={
            "status": "Draft",
            "store_id": str(store.id),
            "category_ids": [str(category.id) for category in categories],
            "counter_ids": [str(counter.id) for counter in counters],
        },
    )
    _commit(session, "The stocktake session could not be created.")
    return stocktake


def start_stocktake(
    session: Session,
    *,
    stocktake_id: UUID,
    actor: AuthenticatedUser,
    remote_address: str | None,
) -> Stocktake:
    stocktake = get_stocktake(session, stocktake_id, lock=True)
    if stocktake.status != "Draft":
        _fail(409, "INVALID_STOCKTAKE_STATUS", "Only a draft stocktake can be started.")
    category_ids = list(
        session.scalars(
            select(StocktakeCategory.category_id)
            .where(StocktakeCategory.stocktake_id == stocktake.id)
            .order_by(StocktakeCategory.category_id)
        )
    )
    items = list(
        session.scalars(
            select(Item)
            .where(Item.category_id.in_(category_ids), Item.is_active.is_(True))
            .order_by(Item.id)
            .with_for_update()
        )
    )
    if not items:
        _fail(422, "EMPTY_STOCKTAKE_SCOPE", "The selected categories contain no active items.")
    item_ids = [item.id for item in items]
    balances = list(
        session.scalars(
            select(StockBalance)
            .where(
                StockBalance.store_id == stocktake.store_id,
                StockBalance.item_id.in_(item_ids),
            )
            .order_by(
                StockBalance.item_id,
                StockBalance.bin_location_id,
            )
            .with_for_update()
        )
    )
    balances_by_item: dict[UUID, list[StockBalance]] = {}
    for balance in balances:
        balances_by_item.setdefault(balance.item_id, []).append(balance)

    count_rows: list[StocktakeCount] = []
    for item in items:
        item_balances = balances_by_item.get(item.id)
        if item_balances:
            count_rows.extend(
                StocktakeCount(
                    stocktake_id=stocktake.id,
                    store_id=stocktake.store_id,
                    item_id=item.id,
                    bin_location_id=balance.bin_location_id,
                    quantity_expected=balance.quantity_on_hand,
                    quantity_counted=None,
                    created_by_id=actor.id,
                    updated_by_id=actor.id,
                )
                for balance in item_balances
            )
        else:
            count_rows.append(
                StocktakeCount(
                    stocktake_id=stocktake.id,
                    store_id=stocktake.store_id,
                    item_id=item.id,
                    bin_location_id=None,
                    quantity_expected=Decimal("0"),
                    quantity_counted=None,
                    created_by_id=actor.id,
                    updated_by_id=actor.id,
                )
            )
    session.add_all(count_rows)
    now = datetime.now(UTC)
    stocktake.status = "In Progress"
    stocktake.started_at = now
    stocktake.updated_by_id = actor.id
    _audit(
        session,
        action="stocktakes.started",
        stocktake_id=stocktake.id,
        actor_id=actor.id,
        remote_address=remote_address,
        before={"status": "Draft"},
        after={
            "status": "In Progress",
            "started_at": now.isoformat(),
            "count_lines": len(count_rows),
        },
    )
    _commit(session, "The stocktake could not be started.")
    return stocktake


def assign_stocktake_counters(
    session: Session,
    *,
    stocktake_id: UUID,
    payload: StocktakeAssignments,
    actor: AuthenticatedUser,
    remote_address: str | None,
) -> Stocktake:
    stocktake = get_stocktake(session, stocktake_id, lock=True)
    if stocktake.status != "In Progress":
        _fail(
            409, "INVALID_STOCKTAKE_STATUS", "Counters can only be assigned to an active stocktake."
        )
    if len({item.count_id for item in payload.assignments}) != len(payload.assignments):
        _fail(422, "DUPLICATE_COUNT_ASSIGNMENT", "Each count line may appear only once.")
    eligible_ids = set(
        session.scalars(
            select(StocktakeCounter.user_id).where(StocktakeCounter.stocktake_id == stocktake.id)
        )
    )
    rows_by_id = {
        row.id: row
        for row in session.scalars(
            select(StocktakeCount)
            .where(
                StocktakeCount.stocktake_id == stocktake.id,
                StocktakeCount.id.in_({item.count_id for item in payload.assignments}),
            )
            .with_for_update()
        )
    }
    if len(rows_by_id) != len(payload.assignments):
        _fail(404, "STOCKTAKE_COUNT_NOT_FOUND", "A count line does not belong to this session.")
    for assignment in payload.assignments:
        if assignment.counter_id not in eligible_ids:
            _fail(422, "COUNTER_NOT_ASSIGNED", "The counter is not assigned to this stocktake.")
        row = rows_by_id[assignment.count_id]
        if row.quantity_counted is not None:
            _fail(409, "COUNT_ALREADY_RECORDED", "A counted line cannot be reassigned.")
        row.assigned_counter_id = assignment.counter_id
        row.updated_by_id = actor.id
    stocktake.updated_by_id = actor.id
    _audit(
        session,
        action="stocktakes.counters_assigned",
        stocktake_id=stocktake.id,
        actor_id=actor.id,
        remote_address=remote_address,
        after={
            "assignments": [
                {
                    "count_id": str(item.count_id),
                    "counter_id": str(item.counter_id),
                }
                for item in payload.assignments
            ]
        },
    )
    _commit(session, "Stocktake counters could not be assigned.")
    return stocktake


def record_physical_count(
    session: Session,
    *,
    stocktake_id: UUID,
    count_id: UUID,
    payload: PhysicalCountInput,
    actor: AuthenticatedUser,
    remote_address: str | None,
) -> StocktakeCount:
    stocktake = get_stocktake(session, stocktake_id, lock=True)
    if stocktake.status != "In Progress":
        _fail(
            409, "INVALID_STOCKTAKE_STATUS", "Counts can only be recorded during an active session."
        )
    row = session.scalar(
        select(StocktakeCount)
        .where(
            StocktakeCount.id == count_id,
            StocktakeCount.stocktake_id == stocktake.id,
        )
        .with_for_update()
    )
    if row is None:
        _fail(404, "STOCKTAKE_COUNT_NOT_FOUND", "The count line was not found.")
    if row.assigned_counter_id != actor.id:
        _fail(403, "COUNTER_NOT_ASSIGNED", "Only the assigned counter may record this count.")
    if row.quantity_verified is not None:
        _fail(409, "COUNT_ALREADY_VERIFIED", "A verified first count cannot be changed.")
    before = {
        "physical_quantity": str(row.quantity_counted) if row.quantity_counted is not None else None
    }
    now = datetime.now(UTC)
    row.quantity_counted = payload.physical_quantity
    row.counted_by_id = actor.id
    row.counted_at = now
    row.notes = payload.remarks
    row.updated_by_id = actor.id
    stocktake.updated_by_id = actor.id
    _audit(
        session,
        action="stocktakes.first_count_recorded",
        stocktake_id=stocktake.id,
        actor_id=actor.id,
        remote_address=remote_address,
        before=before,
        after={
            "count_id": str(row.id),
            "physical_quantity": str(row.quantity_counted),
            "counted_at": now.isoformat(),
            "remarks": row.notes,
        },
    )
    _commit(session, "The physical count could not be recorded.")
    return row


def record_verification_count(
    session: Session,
    *,
    stocktake_id: UUID,
    count_id: UUID,
    payload: VerificationCountInput,
    actor: AuthenticatedUser,
    remote_address: str | None,
) -> StocktakeCount:
    stocktake = get_stocktake(session, stocktake_id, lock=True)
    if stocktake.status != "In Progress":
        _fail(
            409,
            "INVALID_STOCKTAKE_STATUS",
            "Verification is only available during an active session.",
        )
    row = session.scalar(
        select(StocktakeCount)
        .where(
            StocktakeCount.id == count_id,
            StocktakeCount.stocktake_id == stocktake.id,
        )
        .with_for_update()
    )
    if row is None:
        _fail(404, "STOCKTAKE_COUNT_NOT_FOUND", "The count line was not found.")
    if row.quantity_counted is None:
        _fail(409, "FIRST_COUNT_REQUIRED", "A first count is required before verification.")
    before = {
        "physical_quantity": (
            str(row.quantity_verified) if row.quantity_verified is not None else None
        )
    }
    now = datetime.now(UTC)
    row.quantity_verified = payload.physical_quantity
    row.verified_by_id = actor.id
    row.verified_at = now
    row.verification_notes = payload.remarks
    row.updated_by_id = actor.id
    stocktake.updated_by_id = actor.id
    _audit(
        session,
        action="stocktakes.verification_recorded",
        stocktake_id=stocktake.id,
        actor_id=actor.id,
        remote_address=remote_address,
        before=before,
        after={
            "count_id": str(row.id),
            "system_quantity": str(row.quantity_expected),
            "physical_quantity": str(row.quantity_verified),
            "variance": str(row.quantity_verified - row.quantity_expected),
            "verified_at": now.isoformat(),
            "remarks": row.verification_notes,
        },
    )
    _commit(session, "The verification count could not be recorded.")
    return row


def close_stocktake(
    session: Session,
    *,
    stocktake_id: UUID,
    actor: AuthenticatedUser,
    remote_address: str | None,
) -> Stocktake:
    stocktake = get_stocktake(session, stocktake_id, lock=True)
    if stocktake.status != "In Progress":
        _fail(409, "INVALID_STOCKTAKE_STATUS", "Only an active stocktake can be closed.")
    remaining = session.scalar(
        select(func.count())
        .select_from(StocktakeCount)
        .where(
            StocktakeCount.stocktake_id == stocktake.id,
            StocktakeCount.quantity_counted.is_(None),
        )
    )
    if remaining:
        _fail(409, "COUNTS_INCOMPLETE", "All first-count lines must be recorded before closing.")
    remaining_verifications = session.scalar(
        select(func.count())
        .select_from(StocktakeCount)
        .where(
            StocktakeCount.stocktake_id == stocktake.id,
            StocktakeCount.quantity_verified.is_(None),
        )
    )
    if remaining_verifications:
        _fail(
            409,
            "VERIFICATIONS_INCOMPLETE",
            "All verification-count lines must be recorded before closing.",
        )
    now = datetime.now(UTC)
    stocktake.status = "Completed"
    stocktake.completed_at = now
    stocktake.updated_by_id = actor.id
    _audit(
        session,
        action="stocktakes.closed",
        stocktake_id=stocktake.id,
        actor_id=actor.id,
        remote_address=remote_address,
        before={"status": "In Progress"},
        after={"status": "Completed", "completed_at": now.isoformat()},
    )
    _commit(session, "The stocktake could not be closed.")
    return stocktake


def list_stocktakes(
    session: Session,
    *,
    store_id: UUID | None,
    status_filter: str | None,
    offset: int,
    limit: int,
) -> tuple[list[Stocktake], int]:
    statement = select(Stocktake)
    if store_id is not None:
        statement = statement.where(Stocktake.store_id == store_id)
    if status_filter is not None:
        statement = statement.where(Stocktake.status == status_filter)
    total = int(session.scalar(select(func.count()).select_from(statement.subquery())) or 0)
    rows = list(
        session.scalars(statement.order_by(Stocktake.created_at.desc()).offset(offset).limit(limit))
    )
    return rows, total


def stocktake_categories(session: Session, stocktake_id: UUID) -> list[UUID]:
    return list(
        session.scalars(
            select(StocktakeCategory.category_id)
            .where(StocktakeCategory.stocktake_id == stocktake_id)
            .order_by(StocktakeCategory.category_id)
        )
    )


def stocktake_counters(session: Session, stocktake_id: UUID) -> list[UUID]:
    return list(
        session.scalars(
            select(StocktakeCounter.user_id)
            .where(StocktakeCounter.stocktake_id == stocktake_id)
            .order_by(StocktakeCounter.user_id)
        )
    )


def _count_query(session: Session, stocktake_id: UUID):
    return (
        select(StocktakeCount, Item, Category, BinLocation, User)
        .join(Item, Item.id == StocktakeCount.item_id)
        .outerjoin(Category, Category.id == Item.category_id)
        .outerjoin(BinLocation, BinLocation.id == StocktakeCount.bin_location_id)
        .outerjoin(User, User.id == StocktakeCount.assigned_counter_id)
        .where(StocktakeCount.stocktake_id == stocktake_id)
    )


def get_stocktake_count_details(
    session: Session,
    *,
    stocktake_id: UUID,
    count_id: UUID,
) -> tuple[StocktakeCount, Item, Category | None, BinLocation | None, User | None]:
    get_stocktake(session, stocktake_id)
    row = session.execute(
        _count_query(session, stocktake_id).where(StocktakeCount.id == count_id)
    ).one_or_none()
    if row is None:
        _fail(404, "STOCKTAKE_COUNT_NOT_FOUND", "The count line was not found.")
    return tuple(row)


def list_blind_counts(
    session: Session,
    *,
    stocktake_id: UUID,
    category_id: UUID | None,
    counter_id: UUID | None,
    offset: int,
    limit: int,
) -> tuple[
    list[tuple[StocktakeCount, Item, Category | None, BinLocation | None, User | None]], int
]:
    get_stocktake(session, stocktake_id)
    statement = _count_query(session, stocktake_id)
    count_statement = (
        select(func.count())
        .select_from(StocktakeCount)
        .where(StocktakeCount.stocktake_id == stocktake_id)
    )
    if category_id is not None:
        statement = statement.where(Item.category_id == category_id)
        count_statement = count_statement.join(Item, Item.id == StocktakeCount.item_id).where(
            Item.category_id == category_id
        )
    if counter_id is not None:
        statement = statement.where(StocktakeCount.assigned_counter_id == counter_id)
        count_statement = count_statement.where(StocktakeCount.assigned_counter_id == counter_id)
    total = int(session.scalar(count_statement) or 0)
    rows = list(
        session.execute(
            statement.order_by(Item.part_number, BinLocation.code).offset(offset).limit(limit)
        )
    )
    return [tuple(row) for row in rows], total


def list_verification_counts(
    session: Session,
    *,
    stocktake_id: UUID,
    category_id: UUID | None,
    offset: int,
    limit: int,
) -> tuple[
    list[tuple[StocktakeCount, Item, Category | None, BinLocation | None, User | None]], int
]:
    get_stocktake(session, stocktake_id)
    statement = _count_query(session, stocktake_id).where(
        StocktakeCount.quantity_counted.is_not(None)
    )
    count_statement = (
        select(func.count())
        .select_from(StocktakeCount)
        .where(
            StocktakeCount.stocktake_id == stocktake_id,
            StocktakeCount.quantity_counted.is_not(None),
        )
    )
    if category_id is not None:
        statement = statement.where(Item.category_id == category_id)
        count_statement = count_statement.join(Item, Item.id == StocktakeCount.item_id).where(
            Item.category_id == category_id
        )
    total = int(session.scalar(count_statement) or 0)
    rows = list(
        session.execute(
            statement.order_by(Item.part_number, BinLocation.code).offset(offset).limit(limit)
        )
    )
    return [tuple(row) for row in rows], total


def stocktake_history(session: Session, stocktake_id: UUID) -> list[AuditLog]:
    return list(
        session.scalars(
            select(AuditLog)
            .where(
                AuditLog.entity_type == "stocktake",
                AuditLog.entity_id == stocktake_id,
            )
            .order_by(AuditLog.created_at, AuditLog.id)
        )
    )
