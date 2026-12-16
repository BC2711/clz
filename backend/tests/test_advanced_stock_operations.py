from collections.abc import Iterator
from decimal import Decimal

import pytest
from fastapi import HTTPException
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

from app.db.models import Base
from app.modules.disposal.models import DisposalRequest, QuarantineRecord
from app.modules.identity.dependencies import AuthenticatedUser
from app.modules.identity.models import Department, User
from app.modules.inventory.models import BinLocation, Item, StockBalance, Store, Unit
from app.modules.requisitions.service import available_stock
from app.modules.stock_control.models import (
    StockReturnItem,
    StockTransaction,
    StockTransfer,
)
from app.modules.stock_control.operations_service import (
    confirm_stock_return,
    confirm_stock_transfer,
    create_disposal_request,
    create_quarantine_record,
    create_stock_return,
    create_stock_transfer,
    decide_disposal_request,
    inspect_quarantine_record,
    post_disposal_request,
)
from app.modules.stock_control.schemas import (
    DisposalDecision,
    DisposalItemInput,
    DisposalRequestCreate,
    QuarantineCreate,
    QuarantineInspection,
    StockReturnAcceptedItem,
    StockReturnConfirmation,
    StockReturnCreate,
    StockReturnItemInput,
    StockTransferCreate,
    StockTransferItemInput,
)


@pytest.fixture
def stock_context() -> Iterator[
    tuple[Session, AuthenticatedUser, AuthenticatedUser, dict[str, object]]
]:
    engine = create_engine("sqlite+pysqlite:///:memory:")
    Base.metadata.create_all(engine)
    session = Session(engine, expire_on_commit=False)

    preparer_user = User(
        username="stores.preparer",
        display_name="Stores Preparer",
        password_hash="unused",
        is_active=True,
        auth_version=0,
    )
    approver_user = User(
        username="stores.approver",
        display_name="Disposal Approver",
        password_hash="unused",
        is_active=True,
        auth_version=0,
    )
    unit = Unit(code="EA", name="Each", is_active=True)
    department = Department(code="OPS", name="Operations", is_active=True)
    source_store = Store(code="SRC", name="Source", is_active=True)
    destination_store = Store(code="DST", name="Destination", is_active=True)
    session.add_all(
        [preparer_user, approver_user, unit, department, source_store, destination_store]
    )
    session.flush()
    quarantine_bin = BinLocation(
        store_id=destination_store.id,
        code="QUAR",
        name="Quarantine",
        is_active=True,
        is_quarantine=True,
    )
    regular_bin = BinLocation(
        store_id=destination_store.id,
        code="REG",
        name="Regular",
        is_active=True,
        is_quarantine=False,
    )
    session.add_all([quarantine_bin, regular_bin])
    session.flush()
    item = Item(
        part_number="OPS-001",
        name="Operations stock",
        unit_id=unit.id,
        minimum_stock_level=Decimal("0"),
        is_active=True,
    )
    session.add(item)
    session.flush()
    session.add(
        StockBalance(
            item_id=item.id,
            store_id=source_store.id,
            bin_location_id=None,
            quantity_on_hand=Decimal("10"),
        )
    )
    session.commit()

    preparer = AuthenticatedUser(
        user=preparer_user,
        role_codes=frozenset({"stores"}),
        permissions=frozenset(
            {
                "stock_returns:manage",
                "stock_transfers:manage",
                "quarantine:manage",
                "disposals:manage",
            }
        ),
        department_ids=frozenset({department.id}),
    )
    approver = AuthenticatedUser(
        user=approver_user,
        role_codes=frozenset({"system_administrator"}),
        permissions=frozenset({"disposals:approve"}),
        department_ids=frozenset(),
    )
    objects: dict[str, object] = {
        "department": department,
        "item": item,
        "source_store": source_store,
        "destination_store": destination_store,
        "quarantine_bin": quarantine_bin,
        "regular_bin": regular_bin,
    }
    try:
        yield session, preparer, approver, objects
    finally:
        session.close()
        engine.dispose()


def test_return_posts_only_the_accepted_quantity_to_the_ledger(stock_context) -> None:
    session, preparer, _, objects = stock_context
    department = objects["department"]
    item = objects["item"]
    source_store = objects["source_store"]
    assert isinstance(department, Department)
    assert isinstance(item, Item)
    assert isinstance(source_store, Store)

    stock_return = create_stock_return(
        session,
        payload=StockReturnCreate(
            department_id=department.id,
            remarks="Returned after field work",
            items=[
                StockReturnItemInput(
                    item_id=item.id,
                    store_id=source_store.id,
                    quantity_returned=Decimal("3"),
                    condition="Good condition",
                )
            ],
        ),
        actor=preparer,
        remote_address=None,
    )
    line = session.scalar(
        select(StockReturnItem).where(StockReturnItem.stock_return_id == stock_return.id)
    )
    assert line is not None
    assert session.scalar(select(StockTransaction)) is None

    confirmed = confirm_stock_return(
        session,
        return_id=stock_return.id,
        payload=StockReturnConfirmation(
            items=[
                StockReturnAcceptedItem(
                    stock_return_item_id=line.id,
                    quantity_accepted=Decimal("2"),
                )
            ]
        ),
        actor=preparer,
        remote_address=None,
    )

    transaction = session.scalar(select(StockTransaction))
    assert confirmed.status == "Confirmed"
    assert transaction is not None
    assert transaction.stock_return_item_id == line.id
    assert transaction.quantity_delta == Decimal("2")


def test_transfer_posts_paired_out_and_in_ledger_rows(stock_context) -> None:
    session, preparer, _, objects = stock_context
    item = objects["item"]
    source_store = objects["source_store"]
    destination_store = objects["destination_store"]
    assert isinstance(item, Item)
    assert isinstance(source_store, Store)
    assert isinstance(destination_store, Store)

    transfer = create_stock_transfer(
        session,
        payload=StockTransferCreate(
            remarks="Move to destination store",
            items=[
                StockTransferItemInput(
                    item_id=item.id,
                    from_store_id=source_store.id,
                    to_store_id=destination_store.id,
                    quantity_transferred=Decimal("4"),
                )
            ],
        ),
        actor=preparer,
        remote_address=None,
    )
    assert session.scalar(select(StockTransaction)) is None

    completed = confirm_stock_transfer(
        session,
        transfer_id=transfer.id,
        actor=preparer,
        remote_address=None,
    )
    movements = list(
        session.scalars(
            select(StockTransaction)
            .where(StockTransaction.movement_type == "transfer")
            .order_by(StockTransaction.transfer_direction)
        )
    )

    assert completed.status == "Completed"
    assert completed.posted_at is not None
    assert len(movements) == 2
    assert {movement.transfer_direction for movement in movements} == {"in", "out"}
    assert sum((movement.quantity_delta for movement in movements), Decimal("0")) == 0


def test_transfer_rejects_insufficient_source_without_posting(stock_context) -> None:
    session, preparer, _, objects = stock_context
    item = objects["item"]
    source_store = objects["source_store"]
    destination_store = objects["destination_store"]
    assert isinstance(item, Item)
    assert isinstance(source_store, Store)
    assert isinstance(destination_store, Store)
    transfer = create_stock_transfer(
        session,
        payload=StockTransferCreate(
            items=[
                StockTransferItemInput(
                    item_id=item.id,
                    from_store_id=source_store.id,
                    to_store_id=destination_store.id,
                    quantity_transferred=Decimal("11"),
                )
            ]
        ),
        actor=preparer,
        remote_address=None,
    )

    with pytest.raises(HTTPException) as insufficient:
        confirm_stock_transfer(
            session,
            transfer_id=transfer.id,
            actor=preparer,
            remote_address=None,
        )

    assert insufficient.value.status_code == 409
    assert session.get(StockTransfer, transfer.id).posted_at is None
    assert session.scalar(select(StockTransaction)) is None


def test_quarantine_transfer_and_disposal_require_inspection_and_approval(stock_context) -> None:
    session, preparer, approver, objects = stock_context
    item = objects["item"]
    source_store = objects["source_store"]
    destination_store = objects["destination_store"]
    quarantine_bin = objects["quarantine_bin"]
    assert isinstance(item, Item)
    assert isinstance(source_store, Store)
    assert isinstance(destination_store, Store)
    assert isinstance(quarantine_bin, BinLocation)

    quarantine = create_quarantine_record(
        session,
        payload=QuarantineCreate(
            item_id=item.id,
            source_store_id=source_store.id,
            quarantine_store_id=destination_store.id,
            quarantine_bin_location_id=quarantine_bin.id,
            quantity_quarantined=Decimal("2"),
            reason_type="damaged",
            reason="Packaging damaged",
            condition="Container punctured",
        ),
        actor=preparer,
        remote_address=None,
    )
    assert quarantine.stock_transfer_id is not None
    assert len(list(session.scalars(select(StockTransaction)))) == 2
    assert available_stock(
        session,
        item_id=item.id,
        store_id=destination_store.id,
        bin_location_id=quarantine_bin.id,
    ) == Decimal("0")
    session.add(
        StockBalance(
            item_id=item.id,
            store_id=destination_store.id,
            bin_location_id=quarantine_bin.id,
            quantity_on_hand=Decimal("2"),
        )
    )
    session.commit()

    inspected = inspect_quarantine_record(
        session,
        quarantine_id=quarantine.id,
        payload=QuarantineInspection(
            findings="Container is not serviceable.",
            recommendation="Dispose of the damaged contents.",
        ),
        actor=preparer,
        remote_address=None,
    )
    disposal = create_disposal_request(
        session,
        payload=DisposalRequestCreate(
            reason="Unusable damaged stock",
            items=[
                DisposalItemInput(
                    quarantine_record_id=quarantine.id,
                    quantity_to_dispose=Decimal("1"),
                )
            ],
        ),
        actor=preparer,
        remote_address=None,
    )
    with pytest.raises(HTTPException) as self_approval:
        decide_disposal_request(
            session,
            request_id=disposal.id,
            payload=DisposalDecision(decision="Approved"),
            actor=preparer,
            remote_address=None,
        )
    assert self_approval.value.status_code == 403

    approved = decide_disposal_request(
        session,
        request_id=disposal.id,
        payload=DisposalDecision(decision="Approved", comments="Approved for disposal"),
        actor=approver,
        remote_address=None,
    )
    completed = post_disposal_request(
        session,
        request_id=approved.id,
        actor=preparer,
        remote_address=None,
    )

    assert inspected.inspected_by_id == preparer.id
    assert inspected.inspection_findings == "Container is not serviceable."
    assert completed.status == "Disposed"
    assert completed.disposed_by_id == preparer.id
    refreshed_quarantine = session.get(QuarantineRecord, quarantine.id)
    assert refreshed_quarantine.quantity_disposed == Decimal("1")
    disposal_transactions = list(
        session.scalars(
            select(StockTransaction).where(StockTransaction.movement_type == "disposal")
        )
    )
    assert len(disposal_transactions) == 1
    assert disposal_transactions[0].quantity_delta == Decimal("-1")


def test_quarantine_rejects_a_regular_bin(stock_context) -> None:
    session, preparer, _, objects = stock_context
    item = objects["item"]
    source_store = objects["source_store"]
    destination_store = objects["destination_store"]
    regular_bin = objects["regular_bin"]
    assert isinstance(item, Item)
    assert isinstance(source_store, Store)
    assert isinstance(destination_store, Store)
    assert isinstance(regular_bin, BinLocation)

    with pytest.raises(HTTPException) as invalid_location:
        create_quarantine_record(
            session,
            payload=QuarantineCreate(
                item_id=item.id,
                source_store_id=source_store.id,
                quarantine_store_id=destination_store.id,
                quarantine_bin_location_id=regular_bin.id,
                quantity_quarantined=Decimal("1"),
                reason_type="other",
                reason="Needs review",
            ),
            actor=preparer,
            remote_address=None,
        )

    assert invalid_location.value.status_code == 422
    assert session.scalar(select(DisposalRequest)) is None
