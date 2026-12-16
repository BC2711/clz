from decimal import Decimal
from uuid import uuid4

import pytest
from fastapi import HTTPException
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

from app.db.models import Base
from app.modules.identity.dependencies import AuthenticatedUser
from app.modules.identity.models import Permission, Role, RolePermission, User, UserRole
from app.modules.inventory.models import Category, Item, StockBalance, Store
from app.modules.stock_control.adjustment_service import (
    approve_adjustment,
    create_adjustment,
    post_adjustment,
)
from app.modules.stock_control.models import StockAdjustment, StocktakeCount, StockTransaction
from app.modules.stock_control.schemas import (
    PhysicalCountInput,
    StockAdjustmentCreate,
    StockAdjustmentDecision,
    StocktakeAssignments,
    StocktakeBlindCount,
    StocktakeCountAssignment,
    StocktakeCreate,
    VerificationCountInput,
)
from app.modules.stock_control.stocktake_service import (
    assign_stocktake_counters,
    close_stocktake,
    create_stocktake,
    list_blind_counts,
    record_physical_count,
    record_verification_count,
    start_stocktake,
)


def _actor(user: User, *permissions: str) -> AuthenticatedUser:
    return AuthenticatedUser(
        user=user,
        role_codes=frozenset(),
        permissions=frozenset(permissions),
        department_ids=frozenset(),
    )


def _adjustment_fixture() -> tuple[Session, AuthenticatedUser, AuthenticatedUser, Item, Store]:
    engine = create_engine("sqlite+pysqlite:///:memory:")
    Base.metadata.create_all(engine)
    session = Session(engine, expire_on_commit=False)
    preparer_user = User(
        username="adjustment.preparer",
        display_name="Adjustment Preparer",
        password_hash="unused",
        is_active=True,
        auth_version=0,
    )
    approver_user = User(
        username="adjustment.approver",
        display_name="Adjustment Approver",
        password_hash="unused",
        is_active=True,
        auth_version=0,
    )
    item = Item(
        part_number="ADJ-001",
        name="Adjustment item",
        unit_id=uuid4(),
        minimum_stock_level=Decimal("0"),
        is_active=True,
    )
    store = Store(code="ADJ", name="Adjustment store", is_active=True)
    session.add_all([preparer_user, approver_user, item, store])
    session.flush()
    session.add(
        StockBalance(
            item_id=item.id,
            store_id=store.id,
            bin_location_id=None,
            quantity_on_hand=Decimal("10"),
        )
    )
    session.commit()
    return (
        session,
        _actor(preparer_user, "stock_adjustments:manage"),
        _actor(approver_user, "stock_adjustments:approve"),
        item,
        store,
    )


def test_adjustment_requires_distinct_approval_and_posts_one_ledger_entry() -> None:
    session, preparer, approver, item, store = _adjustment_fixture()
    adjustment = create_adjustment(
        session,
        payload=StockAdjustmentCreate(
            item_id=item.id,
            store_id=store.id,
            proposed_balance=Decimal("12.5"),
            reason="Verified count discrepancy",
        ),
        actor=preparer,
        remote_address=None,
    )

    assert adjustment.status == "Pending Approval"
    assert adjustment.previous_balance == Decimal("10")
    assert adjustment.quantity_delta == Decimal("2.5")
    with pytest.raises(HTTPException) as self_approval:
        approve_adjustment(
            session,
            adjustment_id=adjustment.id,
            payload=StockAdjustmentDecision(),
            actor=preparer,
            remote_address=None,
        )
    assert self_approval.value.status_code == 403

    approved = approve_adjustment(
        session,
        adjustment_id=adjustment.id,
        payload=StockAdjustmentDecision(comments="Reviewed"),
        actor=approver,
        remote_address=None,
    )
    assert approved.status == "Approved"
    assert approved.approved_by_id == approver.id
    assert approved.approval_comments == "Reviewed"

    posted = post_adjustment(
        session,
        adjustment_id=adjustment.id,
        actor=preparer,
        remote_address=None,
    )
    assert posted.status == "Posted"
    assert posted.posted_at is not None
    transactions = list(session.scalars(select(StockTransaction)))
    assert len(transactions) == 1
    assert transactions[0].stock_adjustment_id == adjustment.id
    assert transactions[0].quantity_delta == Decimal("2.5")
    assert transactions[0].created_by_id == preparer.id

    with pytest.raises(HTTPException) as repeated:
        post_adjustment(
            session,
            adjustment_id=adjustment.id,
            actor=preparer,
            remote_address=None,
        )
    assert repeated.value.status_code == 409
    session.close()


def test_adjustment_rejects_stale_balance_after_approval() -> None:
    session, preparer, approver, item, store = _adjustment_fixture()
    adjustment = create_adjustment(
        session,
        payload=StockAdjustmentCreate(
            item_id=item.id,
            store_id=store.id,
            proposed_balance=Decimal("8"),
            reason="Damaged stock",
        ),
        actor=preparer,
        remote_address=None,
    )
    balance = session.scalar(select(StockBalance))
    assert balance is not None
    balance.quantity_on_hand = Decimal("9")
    session.commit()
    approve_adjustment(
        session,
        adjustment_id=adjustment.id,
        payload=StockAdjustmentDecision(),
        actor=approver,
        remote_address=None,
    )

    with pytest.raises(HTTPException) as stale:
        post_adjustment(
            session,
            adjustment_id=adjustment.id,
            actor=preparer,
            remote_address=None,
        )

    assert stale.value.status_code == 409
    assert stale.value.detail["code"] == "STALE_ADJUSTMENT_BALANCE"
    assert session.scalar(select(StockTransaction)) is None
    session.close()


def test_stocktake_counts_are_blind_until_verification_and_never_adjust_stock() -> None:
    engine = create_engine("sqlite+pysqlite:///:memory:")
    Base.metadata.create_all(engine)
    session = Session(engine, expire_on_commit=False)
    counter_user = User(
        username="stocktake.counter",
        display_name="Stocktake Counter",
        password_hash="unused",
        is_active=True,
        auth_version=0,
    )
    role = Role(code="stores", name="Stores", is_active=True)
    permission = Permission(code="stocktakes:manage", description="Manage stocktakes")
    category = Category(code="FUEL", name="Fuel", is_active=True)
    store = Store(code="MAIN", name="Main store", is_active=True)
    session.add_all([counter_user, role, permission, category, store])
    session.flush()
    session.add_all(
        [
            UserRole(user_id=counter_user.id, role_id=role.id),
            RolePermission(role_id=role.id, permission_id=permission.id),
        ]
    )
    item = Item(
        part_number="FUEL-001",
        name="Diesel",
        category_id=category.id,
        unit_id=uuid4(),
        minimum_stock_level=Decimal("2"),
        is_active=True,
    )
    session.add(item)
    session.flush()
    balance = StockBalance(
        item_id=item.id,
        store_id=store.id,
        bin_location_id=None,
        quantity_on_hand=Decimal("4.5"),
    )
    session.add(balance)
    session.commit()
    actor = _actor(counter_user, "stocktakes:manage", "stocktakes:verify")

    stocktake = create_stocktake(
        session,
        payload=StocktakeCreate(
            store_id=store.id,
            category_ids=[category.id],
            counter_ids=[counter_user.id],
        ),
        actor=actor,
        remote_address=None,
    )
    start_stocktake(
        session,
        stocktake_id=stocktake.id,
        actor=actor,
        remote_address=None,
    )
    rows, _ = list_blind_counts(
        session,
        stocktake_id=stocktake.id,
        category_id=None,
        counter_id=None,
        offset=0,
        limit=50,
    )
    count = rows[0][0]
    assert count.quantity_expected == Decimal("4.5")
    assert count.quantity_counted is None
    assert {"system_quantity", "quantity_expected"}.isdisjoint(StocktakeBlindCount.model_fields)
    assign_stocktake_counters(
        session,
        stocktake_id=stocktake.id,
        payload=StocktakeAssignments(
            assignments=[
                StocktakeCountAssignment(
                    count_id=count.id,
                    counter_id=counter_user.id,
                )
            ]
        ),
        actor=actor,
        remote_address=None,
    )
    record_physical_count(
        session,
        stocktake_id=stocktake.id,
        count_id=count.id,
        payload=PhysicalCountInput(
            physical_quantity=Decimal("2"),
            remarks="First count",
        ),
        actor=actor,
        remote_address=None,
    )
    with pytest.raises(HTTPException) as incomplete_verification:
        close_stocktake(
            session,
            stocktake_id=stocktake.id,
            actor=actor,
            remote_address=None,
        )
    assert incomplete_verification.value.status_code == 409
    assert incomplete_verification.value.detail["code"] == "VERIFICATIONS_INCOMPLETE"
    verified = record_verification_count(
        session,
        stocktake_id=stocktake.id,
        count_id=count.id,
        payload=VerificationCountInput(
            physical_quantity=Decimal("3"),
            remarks="Second count",
        ),
        actor=actor,
        remote_address=None,
    )
    assert verified.quantity_verified - verified.quantity_expected == Decimal("-1.5")
    assert session.scalar(select(StockAdjustment)) is None
    assert session.scalar(select(StockTransaction)) is None
    assert session.scalar(select(StockBalance)).quantity_on_hand == Decimal("4.5")

    closed = close_stocktake(
        session,
        stocktake_id=stocktake.id,
        actor=actor,
        remote_address=None,
    )
    assert closed.status == "Completed"
    assert session.scalar(
        select(StocktakeCount).where(StocktakeCount.stocktake_id == stocktake.id)
    ).quantity_counted == Decimal("2")
    session.close()
