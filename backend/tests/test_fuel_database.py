import os
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from threading import Barrier

import pytest
from pydantic import ValidationError
from sqlalchemy import create_engine, select, text
from sqlalchemy.engine import make_url
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import Session

from app.modules.fuel.models import (
    FuelAdjustment,
    FuelPump,
    FuelPumpAssignment,
    FuelReceipt,
    FuelReceiptLine,
    FuelReconciliation,
    FuelReversal,
    FuelStockMovement,
    FuelStorageUnit,
    FuelType,
)
from app.modules.fuel.schemas import (
    FuelIssueLineCreate,
    FuelPumpAssignmentCreate,
    FuelStorageUnitCreate,
)
from app.modules.identity.models import User


def test_fuel_schemas_validate_unknowns_and_manual_readings() -> None:
    fuel_type_id = uuid.uuid4()
    storage = FuelStorageUnitCreate(code="D1", fuel_type_id=fuel_type_id, location="Stores")
    assert storage.capacity_litres is None
    with pytest.raises(ValidationError, match="Capacity requires"):
        FuelStorageUnitCreate(
            code="D1", fuel_type_id=fuel_type_id, location="Stores", capacity_litres=10
        )
    with pytest.raises(ValidationError, match="Manual measurements require"):
        FuelIssueLineCreate(
            storage_unit_id=uuid.uuid4(),
            line_number=1,
            litres=Decimal("3.5"),
            measurement_method="manual",
        )
    with pytest.raises(ValidationError):
        FuelPumpAssignmentCreate(
            pump_id=uuid.uuid4(), storage_unit_id=uuid.uuid4(), starts_at=datetime.now()
        )


@pytest.fixture
def pg_engine():
    url = os.environ.get("FUEL_TEST_DATABASE_URL")
    if not url:
        pytest.skip("Set FUEL_TEST_DATABASE_URL to an isolated migrated test database.")
    parsed = make_url(url)
    if parsed.get_backend_name() != "postgresql" or not (parsed.database or "").startswith(
        "clz_fuel_test_"
    ):
        raise ValueError("Fuel tests require an isolated database named clz_fuel_test_*.")
    engine = create_engine(url)
    yield engine
    engine.dispose()


def _setup_storage(session: Session) -> tuple[User, FuelStorageUnit]:
    suffix = uuid.uuid4().hex
    user = User(username=suffix, display_name="Fuel test", password_hash="unused")
    fuel_type = session.scalar(select(FuelType).where(FuelType.code == "diesel"))
    assert fuel_type is not None
    session.add(user)
    session.flush()
    storage = FuelStorageUnit(code=suffix, fuel_type_id=fuel_type.id, location="Test")
    session.add(storage)
    session.flush()
    return user, storage


def _receipt(session: Session, user: User, storage: FuelStorageUnit, litres: str) -> None:
    now = datetime.now(UTC)
    receipt = FuelReceipt(reference=uuid.uuid4().hex, received_by_id=user.id, received_at=now)
    session.add(receipt)
    session.flush()
    line = FuelReceiptLine(
        receipt_id=receipt.id, storage_unit_id=storage.id, line_number=1, litres=Decimal(litres)
    )
    session.add(line)
    session.flush()
    receipt.status = "posted"
    receipt.posted_at = now
    session.flush()
    session.add(
        FuelStockMovement(
            storage_unit_id=storage.id,
            receipt_line_id=line.id,
            litres_delta=Decimal(litres),
            created_by_id=user.id,
        )
    )
    session.flush()


def _adjustment(
    session: Session, user: User, storage: FuelStorageUnit, litres: str
) -> FuelAdjustment:
    now = datetime.now(UTC)
    adjustment = FuelAdjustment(
        reference=uuid.uuid4().hex,
        storage_unit_id=storage.id,
        litres_delta=Decimal(litres),
        reason="Test adjustment",
        status="posted",
        approved_by_id=user.id,
        approved_at=now,
        posted_at=now,
    )
    session.add(adjustment)
    session.flush()
    return adjustment


def test_postgres_ledger_guards_and_reversal(pg_engine) -> None:
    with Session(pg_engine) as session, session.begin():
        user, storage = _setup_storage(session)
        _receipt(session, user, storage, "10.000001")
        movement = session.scalar(
            select(FuelStockMovement).where(FuelStockMovement.storage_unit_id == storage.id)
        )
        assert movement is not None
        with pytest.raises(DBAPIError, match="immutable"), session.begin_nested():
            session.execute(
                text("UPDATE fuel_stock_movements SET litres_delta = 2 WHERE id = :id"),
                {"id": movement.id},
            )
        with pytest.raises(DBAPIError, match="immutable"), session.begin_nested():
            session.execute(
                text("UPDATE fuel_receipt_lines SET litres = 2 WHERE id = :id"),
                {"id": movement.receipt_line_id},
            )
        with pytest.raises(DBAPIError, match="overdraw"), session.begin_nested():
            adjustment = _adjustment(session, user, storage, "-11")
            session.add(
                FuelStockMovement(
                    storage_unit_id=storage.id,
                    adjustment_id=adjustment.id,
                    litres_delta=-11,
                    created_by_id=user.id,
                )
            )
            session.flush()
        with pytest.raises(DBAPIError, match="does not match"), session.begin_nested():
            adjustment = _adjustment(session, user, storage, "-1")
            session.add(
                FuelStockMovement(
                    storage_unit_id=storage.id,
                    adjustment_id=adjustment.id,
                    litres_delta=-2,
                    created_by_id=user.id,
                )
            )
            session.flush()
        with pytest.raises(DBAPIError, match="approval_required"), session.begin_nested():
            session.add(
                FuelAdjustment(
                    reference=uuid.uuid4().hex,
                    storage_unit_id=storage.id,
                    litres_delta=1,
                    reason="Unapproved",
                    status="posted",
                    posted_at=datetime.now(UTC),
                )
            )
            session.flush()
        now = datetime.now(UTC)
        reversal = FuelReversal(
            original_movement_id=movement.id,
            reason="Correct duplicate receipt",
            status="posted",
            approved_by_id=user.id,
            approved_at=now,
            posted_at=now,
        )
        session.add(reversal)
        session.flush()
        session.add(
            FuelStockMovement(
                storage_unit_id=storage.id,
                reversal_id=reversal.id,
                litres_delta=Decimal("-10.000001"),
                created_by_id=user.id,
            )
        )
        session.flush()
        assert session.scalar(
            select(FuelStockMovement.litres_delta).where(
                FuelStockMovement.reversal_id == reversal.id
            )
        ) == Decimal("-10.000001")


def test_postgres_assignment_intervals_cannot_overlap(pg_engine) -> None:
    with Session(pg_engine) as session, session.begin():
        _, storage = _setup_storage(session)
        pump = FuelPump(code=uuid.uuid4().hex)
        session.add(pump)
        session.flush()
        start = datetime.now(UTC)
        assignment = FuelPumpAssignment(
            pump_id=pump.id,
            storage_unit_id=storage.id,
            starts_at=start,
            ends_at=start + timedelta(hours=1),
        )
        session.add(assignment)
        session.flush()
        with pytest.raises(DBAPIError, match="history cannot be rewritten"), session.begin_nested():
            session.execute(
                text("UPDATE fuel_pump_assignments SET starts_at = :start WHERE id = :id"),
                {"start": start - timedelta(hours=1), "id": assignment.id},
            )
        with pytest.raises(DBAPIError, match="overlap"), session.begin_nested():
            session.add(
                FuelPumpAssignment(
                    pump_id=pump.id,
                    storage_unit_id=storage.id,
                    starts_at=start + timedelta(minutes=30),
                )
            )
            session.flush()
        session.add(
            FuelPumpAssignment(
                pump_id=pump.id,
                storage_unit_id=storage.id,
                starts_at=start + timedelta(hours=1),
            )
        )
        session.flush()


def test_postgres_seed_and_verified_capacity(pg_engine) -> None:
    with Session(pg_engine) as session, session.begin():
        assert {"diesel", "petrol"} <= set(session.scalars(select(FuelType.code)))
        user, storage = _setup_storage(session)
        storage.capacity_litres = Decimal("5")
        storage.capacity_verified_by_id = user.id
        storage.capacity_verified_at = datetime.now(UTC)
        session.flush()
        with pytest.raises(DBAPIError, match="exceed verified capacity"), session.begin_nested():
            _receipt(session, user, storage, "6")
        _receipt(session, user, storage, "5")
        with pytest.raises(DBAPIError, match="below current fuel balance"), session.begin_nested():
            session.execute(
                text("UPDATE fuel_storage_units SET capacity_litres = 4 WHERE id = :id"),
                {"id": storage.id},
            )
        reconciliation = FuelReconciliation(
            reference=uuid.uuid4().hex,
            storage_unit_id=storage.id,
            measured_litres=5,
            book_litres=5,
            counted_at=datetime.now(UTC),
            counted_by_id=user.id,
        )
        session.add(reconciliation)
        session.flush()
        with pytest.raises(DBAPIError, match="immutable"), session.begin_nested():
            session.execute(
                text("UPDATE fuel_reconciliations SET measured_litres = 4 WHERE id = :id"),
                {"id": reconciliation.id},
            )


def test_postgres_concurrent_withdrawals_cannot_overdraw(pg_engine) -> None:
    with Session(pg_engine) as session, session.begin():
        user, storage = _setup_storage(session)
        _receipt(session, user, storage, "10")
        first = _adjustment(session, user, storage, "-7")
        second = _adjustment(session, user, storage, "-7")
        storage_id, user_id, adjustment_ids = storage.id, user.id, (first.id, second.id)

    barrier = Barrier(2)

    def withdraw(adjustment_id: uuid.UUID) -> str:
        try:
            with Session(pg_engine) as session, session.begin():
                barrier.wait(timeout=10)
                session.add(
                    FuelStockMovement(
                        storage_unit_id=storage_id,
                        adjustment_id=adjustment_id,
                        litres_delta=Decimal("-7"),
                        created_by_id=user_id,
                    )
                )
                session.flush()
            return "posted"
        except DBAPIError as exc:
            assert "overdraw" in str(exc)
            return "rejected"

    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(withdraw, adjustment_ids)) == ["posted", "rejected"]
