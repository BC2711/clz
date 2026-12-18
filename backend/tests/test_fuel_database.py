import os
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
from threading import Barrier

import pytest
from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import create_engine, select, text
from sqlalchemy.engine import make_url
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import Session

from app.db.models import Base
from app.modules.fuel.asset_service import create_consumption, issue_history
from app.modules.fuel.models import (
    FuelAdjustment,
    FuelAsset,
    FuelConsumptionMeasurement,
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
from app.modules.fuel.reporting import FuelReportFilters, generate_fuel_report
from app.modules.fuel.schemas import (
    FuelAdjustmentCreate,
    FuelConsumptionCreate,
    FuelDecision,
    FuelIssueCreate,
    FuelIssueLineCreate,
    FuelMeterReadingCreate,
    FuelPumpAssignmentCreate,
    FuelReceiptCreate,
    FuelReconciliationCreate,
    FuelReversalCreate,
    FuelStorageUnitCreate,
)
from app.modules.fuel.service import record_reading
from app.modules.fuel.workflow_service import (
    add_issue_line,
    cancel_issue,
    create_adjustment,
    create_issue,
    create_receipt,
    create_reconciliation,
    create_reversal,
    decide_correction,
    decide_request,
    post_issue,
    post_receipt,
)
from app.modules.identity.models import Department, Permission, Role, RolePermission, User
from app.modules.platform.models import AuditLog
from app.modules.procurement.models import Supplier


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


def test_fuel_report_permission_migration_preserves_custom_grants(monkeypatch) -> None:
    path = (
        Path(__file__).resolve().parents[1]
        / "alembic"
        / "versions"
        / "20261218_0016_fuel_report_permissions.py"
    )
    spec = spec_from_file_location("fuel_report_permission_migration", path)
    assert spec is not None and spec.loader is not None
    migration = module_from_spec(spec)
    spec.loader.exec_module(migration)
    engine = create_engine("sqlite+pysqlite:///:memory:")
    with engine.begin() as connection:
        connection.exec_driver_sql(
            "CREATE TABLE permissions (id CHAR(32) PRIMARY KEY, code TEXT UNIQUE, description TEXT)"
        )
        connection.exec_driver_sql("CREATE TABLE roles (id CHAR(32) PRIMARY KEY, code TEXT UNIQUE)")
        connection.exec_driver_sql(
            "CREATE TABLE role_permissions (id CHAR(32) PRIMARY KEY, role_id CHAR(32), "
            "permission_id CHAR(32), UNIQUE (role_id, permission_id))"
        )
        connection.exec_driver_sql(
            "INSERT INTO roles (id, code) VALUES (?, ?), (?, ?), (?, ?)",
            (
                uuid.uuid4().hex,
                "procurement",
                uuid.uuid4().hex,
                "finance",
                uuid.uuid4().hex,
                "custom",
            ),
        )
        monkeypatch.setattr(migration.op, "get_bind", lambda: connection)
        migration.upgrade()
        assert connection.scalar(text("SELECT count(*) FROM role_permissions")) == 2
        connection.exec_driver_sql(
            "INSERT INTO role_permissions (id, role_id, permission_id) "
            "SELECT ?, roles.id, permissions.id FROM roles, permissions "
            "WHERE roles.code = 'custom' AND permissions.code = 'fuel:stock_read'",
            (uuid.uuid4().hex,),
        )
        with pytest.raises(RuntimeError, match="custom roles"):
            migration.downgrade()
        connection.exec_driver_sql(
            "DELETE FROM role_permissions WHERE role_id = "
            "(SELECT id FROM roles WHERE code = 'custom')"
        )
        migration.downgrade()
        assert connection.scalar(text("SELECT count(*) FROM permissions")) == 0
        assert connection.scalar(text("SELECT count(*) FROM role_permissions")) == 0
    engine.dispose()


@pytest.fixture
def pg_engine():
    assert "purchase_orders" in Base.metadata.tables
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
    supplier = Supplier(code=uuid.uuid4().hex, name="Fuel supplier")
    session.add(supplier)
    session.flush()
    receipt = FuelReceipt(
        reference=uuid.uuid4().hex,
        received_by_id=user.id,
        received_at=now,
        supplier_id=supplier.id,
        fuel_type_id=storage.fuel_type_id,
        delivery_reference=uuid.uuid4().hex,
        litres_received=Decimal(litres),
    )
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
    creator = User(username=uuid.uuid4().hex, display_name="Creator", password_hash="unused")
    session.add(creator)
    session.flush()
    adjustment = FuelAdjustment(
        reference=uuid.uuid4().hex,
        storage_unit_id=storage.id,
        litres_delta=Decimal(litres),
        reason="Test adjustment",
        status="posted",
        approved_by_id=user.id,
        created_by_id=creator.id,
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
        creator = User(username=uuid.uuid4().hex, display_name="Creator", password_hash="unused")
        session.add(creator)
        session.flush()
        reversal = FuelReversal(
            original_movement_id=movement.id,
            reason="Correct duplicate receipt",
            status="posted",
            approved_by_id=user.id,
            created_by_id=creator.id,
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
        with pytest.raises(DBAPIError, match="cannot be deleted"), session.begin_nested():
            session.delete(assignment)
            session.flush()
        petrol = session.scalar(select(FuelType).where(FuelType.code == "petrol"))
        assert petrol is not None
        petrol_unit = FuelStorageUnit(
            code=uuid.uuid4().hex, fuel_type_id=petrol.id, location="Test"
        )
        session.add(petrol_unit)
        session.flush()
        with pytest.raises(DBAPIError, match="different fuel types"), session.begin_nested():
            session.add(
                FuelPumpAssignment(
                    pump_id=pump.id,
                    storage_unit_id=petrol_unit.id,
                    starts_at=start + timedelta(hours=1),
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


def test_postgres_issue_requires_active_equipment_and_matching_meter_readings(pg_engine) -> None:
    with Session(pg_engine) as session, session.begin():
        user, storage = _setup_storage(session)
        _receipt(session, user, storage, "20")
        now = datetime.now(UTC)
        pump = FuelPump(code=uuid.uuid4().hex, meter_type="cumulative", is_active=False)
        department = Department(code=uuid.uuid4().hex, name="Test")
        session.add_all([pump, department])
        session.flush()
        asset = FuelAsset(code=uuid.uuid4().hex, name="Vehicle", asset_type="vehicle")
        assignment = FuelPumpAssignment(
            pump_id=pump.id,
            storage_unit_id=storage.id,
            starts_at=now - timedelta(hours=1),
        )
        session.add_all([asset, assignment])
        session.flush()
        request = FuelRequest(
            reference=uuid.uuid4().hex,
            department_id=department.id,
            asset_id=asset.id,
            fuel_type_id=storage.fuel_type_id,
            requested_by_id=user.id,
            litres_requested=Decimal("3"),
            destination="Depot",
            purpose="Test",
            required_date=now.date(),
            status="approved",
            decided_by_id=user.id,
            decided_at=now,
        )
        session.add(request)
        session.flush()
        issue = FuelIssue(reference=uuid.uuid4().hex, request_id=request.id)
        session.add(issue)
        session.flush()
        line = FuelIssueLine(
            issue_id=issue.id,
            storage_unit_id=storage.id,
            pump_assignment_id=assignment.id,
            line_number=1,
            litres=Decimal("3"),
            measurement_method="meter",
            recorded_by_id=user.id,
        )
        session.add(line)
        session.flush()
        issue.status = "posted"
        issue.issued_at = now
        issue.issued_by_id = user.id
        issue.posted_at = now
        session.flush()

        def movement() -> FuelStockMovement:
            return FuelStockMovement(
                storage_unit_id=storage.id,
                issue_line_id=line.id,
                litres_delta=Decimal("-3"),
                created_by_id=user.id,
            )

        with pytest.raises(DBAPIError, match="Pump is inactive"), session.begin_nested():
            session.add(movement())
            session.flush()
        pump.is_active = True
        session.flush()
        with pytest.raises(DBAPIError, match="meter readings do not match"), session.begin_nested():
            session.add(movement())
            session.flush()
        session.add_all(
            [
                FuelMeterReading(
                    pump_assignment_id=assignment.id,
                    issue_line_id=line.id,
                    reading_type="opening",
                    reading=Decimal("100"),
                    read_at=now - timedelta(minutes=2),
                    recorded_by_id=user.id,
                    meter_type_snapshot="cumulative",
                    meter_version=0,
                ),
                FuelMeterReading(
                    pump_assignment_id=assignment.id,
                    issue_line_id=line.id,
                    reading_type="closing",
                    reading=Decimal("103"),
                    read_at=now - timedelta(minutes=1),
                    recorded_by_id=user.id,
                    meter_type_snapshot="cumulative",
                    meter_version=0,
                    delta_litres=Decimal("3"),
                ),
            ]
        )
        session.flush()
        with pytest.raises(DBAPIError, match="meter readings do not match"), session.begin_nested():
            session.add(
                FuelMeterReading(
                    pump_assignment_id=assignment.id,
                    reading_type="reset",
                    reading=Decimal("101"),
                    read_at=now - timedelta(seconds=90),
                    recorded_by_id=user.id,
                    reason="Meter replaced",
                    meter_type_snapshot="cumulative",
                    meter_version=0,
                )
            )
            session.flush()
            session.add(movement())
            session.flush()
        session.add(movement())
        session.flush()
        petrol = session.scalar(select(FuelType).where(FuelType.code == "petrol"))
        assert petrol is not None
        petrol_request = FuelRequest(
            reference=uuid.uuid4().hex,
            department_id=department.id,
            asset_id=asset.id,
            fuel_type_id=petrol.id,
            requested_by_id=user.id,
            litres_requested=1,
            destination="Depot",
            purpose="Test",
            required_date=now.date(),
            status="approved",
            decided_by_id=user.id,
            decided_at=now,
        )
        session.add(petrol_request)
        session.flush()
        petrol_issue = FuelIssue(reference=uuid.uuid4().hex, request_id=petrol_request.id)
        session.add(petrol_issue)
        session.flush()
        incompatible_line = FuelIssueLine(
            issue_id=petrol_issue.id,
            storage_unit_id=storage.id,
            line_number=1,
            litres=1,
            measurement_method="manual",
            manual_reason="Manual issue",
            recorded_by_id=user.id,
        )
        session.add(incompatible_line)
        session.flush()
        petrol_issue.status = "posted"
        petrol_issue.issued_at = now
        petrol_issue.issued_by_id = user.id
        petrol_issue.posted_at = now
        session.flush()
        with pytest.raises(DBAPIError, match="does not match"), session.begin_nested():
            session.add(
                FuelStockMovement(
                    storage_unit_id=storage.id,
                    issue_line_id=incompatible_line.id,
                    litres_delta=Decimal("-1"),
                    created_by_id=user.id,
                )
            )
            session.flush()


def test_postgres_fuel_permissions_are_seeded(pg_engine) -> None:
    with Session(pg_engine) as session:
        rows = session.execute(
            select(Role.code, Permission.code)
            .join(RolePermission, RolePermission.role_id == Role.id)
            .join(Permission, Permission.id == RolePermission.permission_id)
            .where(Permission.code.in_(["fuel:read", "fuel:manage"]))
        )
        assert set(rows) >= {
            ("stores", "fuel:read"),
            ("stores", "fuel:manage"),
            ("system_administrator", "fuel:read"),
            ("system_administrator", "fuel:manage"),
        }


def test_postgres_receipts_cannot_mix_fuel_types(pg_engine) -> None:
    with Session(pg_engine) as session, session.begin():
        user, diesel = _setup_storage(session)
        petrol = session.scalar(select(FuelType).where(FuelType.code == "petrol"))
        assert petrol is not None
        petrol_unit = FuelStorageUnit(
            code=uuid.uuid4().hex, fuel_type_id=petrol.id, location="Test"
        )
        receipt = FuelReceipt(
            reference=uuid.uuid4().hex, received_by_id=user.id, received_at=datetime.now(UTC)
        )
        session.add_all([petrol_unit, receipt])
        session.flush()
        session.add(
            FuelReceiptLine(
                receipt_id=receipt.id, storage_unit_id=diesel.id, line_number=1, litres=3
            )
        )
        session.flush()
        with pytest.raises(DBAPIError, match="cannot mix fuel types"), session.begin_nested():
            session.add(
                FuelReceiptLine(
                    receipt_id=receipt.id,
                    storage_unit_id=petrol_unit.id,
                    line_number=2,
                    litres=3,
                )
            )
            session.flush()
        with pytest.raises(DBAPIError, match="cannot change after an allocation"):
            with session.begin_nested():
                diesel.fuel_type_id = petrol.id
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


def test_postgres_reconciliation_prevents_stale_posting(pg_engine) -> None:
    with Session(pg_engine, expire_on_commit=False) as session:
        user, storage = _setup_storage(session)
        reviewer = User(username=uuid.uuid4().hex, display_name="Reviewer", password_hash="unused")
        session.add(reviewer)
        session.flush()
        _receipt(session, user, storage, "10")
        session.commit()
        count = create_reconciliation(
            session,
            FuelReconciliationCreate(
                reference=uuid.uuid4().hex,
                storage_unit_id=storage.id,
                measured_litres=Decimal("9"),
                counted_at=datetime.now(UTC),
                expected_ledger_entries=1,
                notes="Physical count difference",
            ),
            actor_id=user.id,
            remote_address=None,
        )
        correction = create_adjustment(
            session,
            FuelAdjustmentCreate(
                reference=uuid.uuid4().hex,
                storage_unit_id=storage.id,
                reconciliation_id=count.id,
                litres_delta=Decimal("-1"),
                reason="Count variance",
            ),
            actor_id=user.id,
            remote_address=None,
        )
        with pytest.raises(DBAPIError, match="immutable"), session.begin_nested():
            session.execute(
                text("UPDATE fuel_reconciliations SET book_litres = 9 WHERE id = :id"),
                {"id": count.id},
            )
        other = create_adjustment(
            session,
            FuelAdjustmentCreate(
                reference=uuid.uuid4().hex,
                storage_unit_id=storage.id,
                litres_delta=Decimal("-2"),
                reason="Separate confirmed loss",
            ),
            actor_id=user.id,
            remote_address=None,
        )
        decide_correction(
            session,
            FuelAdjustment,
            other.id,
            FuelDecision(decision="approved"),
            actor_id=reviewer.id,
            remote_address=None,
        )
        with pytest.raises(HTTPException) as exc:
            decide_correction(
                session,
                FuelAdjustment,
                correction.id,
                FuelDecision(decision="approved"),
                actor_id=reviewer.id,
                remote_address=None,
            )
        assert exc.value.detail["code"] == "FUEL_COUNT_STALE"
        session.rollback()
        assert session.get(FuelAdjustment, correction.id).status == "submitted"
        movements = list(
            session.scalars(
                select(FuelStockMovement).where(FuelStockMovement.storage_unit_id == storage.id)
            )
        )
        assert sum((movement.litres_delta for movement in movements), Decimal(0)) == 8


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


def test_postgres_concurrent_receipt_creation_replays_once(pg_engine) -> None:
    with Session(pg_engine, expire_on_commit=False) as session:
        user, storage = _setup_storage(session)
        supplier = Supplier(code=uuid.uuid4().hex, name="Test supplier")
        session.add(supplier)
        session.commit()
        payload = FuelReceiptCreate(
            reference=uuid.uuid4().hex,
            client_transaction_id=uuid.uuid4(),
            supplier_id=supplier.id,
            delivery_reference="NOTE",
            fuel_type_id=storage.fuel_type_id,
            litres_received=Decimal("10"),
            received_at=datetime.now(UTC),
            lines=[{"storage_unit_id": storage.id, "litres": "10"}],
        )
        user_id = user.id

    barrier = Barrier(2)

    def submit() -> uuid.UUID:
        with Session(pg_engine, expire_on_commit=False) as session:
            barrier.wait(timeout=10)
            return create_receipt(session, payload, actor_id=user_id, remote_address=None).id

    with ThreadPoolExecutor(max_workers=2) as pool:
        ids = list(pool.map(lambda _: submit(), range(2)))
    assert ids[0] == ids[1]
    with Session(pg_engine) as session:
        assert (
            len(
                list(
                    session.scalars(
                        select(FuelReceipt).where(
                            FuelReceipt.client_transaction_id == payload.client_transaction_id
                        )
                    )
                )
            )
            == 1
        )
        assert (
            len(
                list(
                    session.scalars(
                        select(AuditLog).where(
                            AuditLog.entity_id == ids[0], AuditLog.action == "fuel.receipt_created"
                        )
                    )
                )
            )
            == 1
        )


def test_postgres_receipt_posting_is_atomic_and_serialized(pg_engine) -> None:
    with Session(pg_engine, expire_on_commit=False) as session:
        user, first = _setup_storage(session)
        second = FuelStorageUnit(
            code=uuid.uuid4().hex, fuel_type_id=first.fuel_type_id, location="Test"
        )
        supplier = Supplier(code=uuid.uuid4().hex, name="Supplier")
        session.add_all([second, supplier])
        session.flush()
        units = sorted([first, second], key=lambda unit: unit.id)
        units[1].capacity_litres = Decimal("2")
        units[1].capacity_verified_at = datetime.now(UTC)
        units[1].capacity_verified_by_id = user.id
        session.commit()
        user_id = user.id
        storage_ids = [unit.id for unit in units]
        payload = FuelReceiptCreate(
            reference=uuid.uuid4().hex,
            supplier_id=supplier.id,
            delivery_reference="NOTE",
            fuel_type_id=first.fuel_type_id,
            litres_received=Decimal("10"),
            received_at=datetime.now(UTC),
            lines=[{"storage_unit_id": unit.id, "litres": "5"} for unit in units],
        )
        receipt = create_receipt(session, payload, actor_id=user_id, remote_address=None)
        receipt_id = receipt.id
        with pytest.raises(HTTPException, match="409"):
            post_receipt(session, receipt_id, actor_id=user_id, remote_address=None)
        session.rollback()
        assert session.get(FuelReceipt, receipt_id).status == "draft"
        assert not list(
            session.scalars(
                select(FuelStockMovement).where(FuelStockMovement.storage_unit_id.in_(storage_ids))
            )
        )
        units[1].capacity_litres = Decimal("20")
        session.commit()

    barrier = Barrier(2)

    def post() -> str:
        with Session(pg_engine, expire_on_commit=False) as session:
            barrier.wait(timeout=10)
            try:
                post_receipt(session, receipt_id, actor_id=user_id, remote_address=None)
                return "posted"
            except HTTPException as exc:
                assert exc.status_code == 409
                return "rejected"

    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(lambda _: post(), range(2))) == ["posted", "rejected"]
    with Session(pg_engine) as session:
        movements = list(
            session.scalars(
                select(FuelStockMovement).where(FuelStockMovement.storage_unit_id.in_(storage_ids))
            )
        )
        assert len(movements) == 2
        assert all(m.previous_balance == 0 and m.new_balance == 5 for m in movements)


def test_postgres_services_post_opening_issue_and_reversal(pg_engine) -> None:
    with Session(pg_engine, expire_on_commit=False) as session:
        user, storage = _setup_storage(session)
        approver = User(username=uuid.uuid4().hex, display_name="Approver", password_hash="unused")
        department = Department(code=uuid.uuid4().hex, name="Test")
        asset = FuelAsset(code=uuid.uuid4().hex, name="Vehicle", asset_type="vehicle")
        session.add_all([approver, department, asset])
        session.flush()
        request = FuelRequest(
            reference=uuid.uuid4().hex,
            department_id=department.id,
            asset_id=asset.id,
            fuel_type_id=storage.fuel_type_id,
            requested_by_id=user.id,
            litres_requested=5,
            destination="Depot",
            purpose="Test",
            required_date=datetime.now(UTC).date(),
            status="approved",
            decided_by_id=approver.id,
            decided_at=datetime.now(UTC),
        )
        session.add(request)
        session.commit()
        correction = create_adjustment(
            session,
            FuelAdjustmentCreate(
                reference=uuid.uuid4().hex,
                storage_unit_id=storage.id,
                adjustment_type="opening",
                litres_delta=10,
                reason="Count",
            ),
            actor_id=user.id,
            remote_address=None,
        )
        decide_correction(
            session,
            FuelAdjustment,
            correction.id,
            FuelDecision(decision="approved"),
            actor_id=approver.id,
            remote_address=None,
        )
        pump = FuelPump(code=uuid.uuid4().hex, meter_type="unknown")
        session.add(pump)
        session.flush()
        assignment = FuelPumpAssignment(
            pump_id=pump.id,
            storage_unit_id=storage.id,
            starts_at=datetime.now(UTC) - timedelta(hours=1),
        )
        session.add(assignment)
        session.commit()
        issue = create_issue(
            session,
            FuelIssueCreate(
                reference=uuid.uuid4().hex, request_id=request.id, driver_or_operator="Operator"
            ),
            actor_id=user.id,
            remote_address=None,
        )
        line = add_issue_line(
            session,
            issue.id,
            FuelIssueLineCreate(
                storage_unit_id=storage.id,
                pump_assignment_id=assignment.id,
                line_number=1,
                litres=5,
                measurement_method="manual",
                manual_reason="Manual measure",
            ),
            actor_id=user.id,
            remote_address=None,
        )
        post_issue(session, issue.id, actor_id=user.id, remote_address=None)
        movement = session.scalar(
            select(FuelStockMovement).where(FuelStockMovement.issue_line_id == line.id)
        )
        assert (
            movement is not None and movement.previous_balance == 10 and movement.new_balance == 5
        )
        reversal = create_reversal(
            session,
            FuelReversalCreate(original_movement_id=movement.id, reason="Incorrect issue"),
            actor_id=user.id,
            remote_address=None,
        )
        decide_correction(
            session,
            FuelReversal,
            reversal.id,
            FuelDecision(decision="approved"),
            actor_id=approver.id,
            remote_address=None,
        )
        result = session.scalar(
            select(FuelStockMovement).where(FuelStockMovement.reversal_id == reversal.id)
        )
        assert result is not None and result.previous_balance == 5 and result.new_balance == 10
        cumulative = FuelPump(code=uuid.uuid4().hex, meter_type="cumulative")
        session.add(cumulative)
        session.flush()
        start = datetime.now(UTC) - timedelta(hours=1)
        metered_assignment = FuelPumpAssignment(
            pump_id=cumulative.id, storage_unit_id=storage.id, starts_at=start
        )
        session.add(metered_assignment)
        session.commit()
        metered_issue = create_issue(
            session,
            FuelIssueCreate(
                reference=uuid.uuid4().hex, request_id=request.id, driver_or_operator="Operator"
            ),
            actor_id=user.id,
            remote_address=None,
        )
        metered_line = add_issue_line(
            session,
            metered_issue.id,
            FuelIssueLineCreate(
                storage_unit_id=storage.id,
                pump_assignment_id=metered_assignment.id,
                line_number=1,
                litres=5,
                measurement_method="meter",
            ),
            actor_id=user.id,
            remote_address=None,
        )
        for reading_type, value, minute in (("opening", 100, 1), ("closing", 105, 2)):
            record_reading(
                session,
                cumulative.id,
                FuelMeterReadingCreate(
                    pump_assignment_id=metered_assignment.id,
                    issue_line_id=metered_line.id,
                    reading_type=reading_type,
                    reading=value,
                    read_at=start + timedelta(minutes=minute),
                ),
                actor_id=user.id,
                remote_address=None,
            )
        assert post_issue(
            session, metered_issue.id, actor_id=user.id, remote_address=None
        ).status == ("posted")
        history = {
            entry.issue_id: entry for entry in issue_history(session, asset.id, offset=0, limit=100)
        }
        assert history[issue.id].litres_reversed == 5
        assert history[issue.id].net_litres_issued == 0
        assert history[metered_issue.id].net_litres_issued == 5
        with pytest.raises(DBAPIError, match="Finalized fuel documents"), session.begin_nested():
            session.execute(
                text("UPDATE fuel_issues SET driver_or_operator = 'Changed' WHERE id = :id"),
                {"id": metered_issue.id},
            )
        with pytest.raises(DBAPIError, match="Finalized fuel documents"), session.begin_nested():
            session.execute(
                text("DELETE FROM fuel_issues WHERE id = :id"), {"id": metered_issue.id}
            )
        with pytest.raises(DBAPIError, match="Posted fuel issue lines"), session.begin_nested():
            session.execute(
                text("UPDATE fuel_issue_lines SET litres = 1 WHERE id = :id"),
                {"id": metered_line.id},
            )


def test_postgres_concurrent_fuel_request_decisions_are_serialized(pg_engine) -> None:
    with Session(pg_engine, expire_on_commit=False) as session:
        user, storage = _setup_storage(session)
        department = Department(code=uuid.uuid4().hex, name="Test")
        asset = FuelAsset(code=uuid.uuid4().hex, name="Boat", asset_type="boat")
        reviewers = [
            User(username=uuid.uuid4().hex, display_name="Reviewer", password_hash="unused")
            for _ in range(2)
        ]
        session.add_all([department, asset, *reviewers])
        session.flush()
        item = FuelRequest(
            reference=uuid.uuid4().hex,
            department_id=department.id,
            asset_id=asset.id,
            fuel_type_id=storage.fuel_type_id,
            requested_by_id=user.id,
            litres_requested=10,
            destination="Depot",
            purpose="Test",
            required_date=datetime.now(UTC).date(),
            submitted_at=datetime.now(UTC),
            status="submitted",
        )
        session.add(item)
        session.commit()
        request_id = item.id
        reviewer_ids = [reviewer.id for reviewer in reviewers]
    barrier = Barrier(2)

    def review(actor_id: uuid.UUID) -> str:
        with Session(pg_engine, expire_on_commit=False) as session:
            barrier.wait(timeout=10)
            try:
                decide_request(
                    session,
                    request_id,
                    FuelDecision(decision="approved"),
                    actor_id=actor_id,
                    remote_address=None,
                )
                return "approved"
            except HTTPException as exc:
                assert exc.status_code == 409
                return "conflict"

    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(review, reviewer_ids)) == ["approved", "conflict"]
    with Session(pg_engine) as session:
        decisions = list(
            session.scalars(
                select(AuditLog).where(
                    AuditLog.entity_id == request_id, AuditLog.action == "fuel.request_reviewed"
                )
            )
        )
        assert len(decisions) == 1


def test_postgres_measured_consumption_is_separate_and_immutable(pg_engine) -> None:
    with Session(pg_engine, expire_on_commit=False) as session:
        user, storage = _setup_storage(session)
        asset = FuelAsset(code=uuid.uuid4().hex, name="Boat", asset_type="boat")
        session.add(asset)
        session.commit()
        now = datetime.now(UTC)
        measurement = create_consumption(
            session,
            asset.id,
            FuelConsumptionCreate(
                fuel_type_id=storage.fuel_type_id,
                period_start=now - timedelta(days=2),
                period_end=now - timedelta(days=1),
                start_reading=10,
                end_reading=15,
                litres_consumed=Decimal("12.5"),
                evidence_reference="Measured engine record",
            ),
            actor_id=user.id,
            remote_address=None,
        )
        assert measurement.consumption_rate == Decimal("2.5")
        assert measurement.rate_unit == "litres_per_engine_hour"
        assert (
            session.scalar(
                select(FuelStockMovement.id).where(FuelStockMovement.storage_unit_id == storage.id)
            )
            is None
        )
        with (
            pytest.raises(DBAPIError, match="measurement records are immutable"),
            session.begin_nested(),
        ):
            session.execute(
                text("UPDATE fuel_consumption_measurements SET litres_consumed = 1 WHERE id = :id"),
                {"id": measurement.id},
            )
        assert session.get(FuelConsumptionMeasurement, measurement.id).litres_consumed == Decimal(
            "12.5"
        )


def test_postgres_concurrent_issues_cannot_overdraw_drum(pg_engine) -> None:
    with Session(pg_engine, expire_on_commit=False) as session:
        user, storage = _setup_storage(session)
        _receipt(session, user, storage, "10")
        department = Department(code=uuid.uuid4().hex, name="Test")
        asset = FuelAsset(code=uuid.uuid4().hex, name="Vehicle", asset_type="vehicle")
        session.add_all([department, asset])
        session.flush()
        now = datetime.now(UTC)
        requests = [
            FuelRequest(
                reference=uuid.uuid4().hex,
                department_id=department.id,
                asset_id=asset.id,
                fuel_type_id=storage.fuel_type_id,
                requested_by_id=user.id,
                litres_requested=6,
                destination="Depot",
                purpose="Test",
                required_date=now.date(),
                status="approved",
                decided_by_id=user.id,
                decided_at=now,
            )
            for _ in range(2)
        ]
        pumps = [FuelPump(code=uuid.uuid4().hex, meter_type="unknown") for _ in requests]
        session.add_all([*requests, *pumps])
        session.flush()
        assignments = [
            FuelPumpAssignment(
                pump_id=pump.id, storage_unit_id=storage.id, starts_at=now - timedelta(hours=1)
            )
            for pump in pumps
        ]
        session.add_all(assignments)
        session.commit()
        issue_ids = []
        for request, assignment in zip(requests, assignments, strict=True):
            issue = create_issue(
                session,
                FuelIssueCreate(
                    reference=uuid.uuid4().hex, request_id=request.id, driver_or_operator="Operator"
                ),
                actor_id=user.id,
                remote_address=None,
            )
            add_issue_line(
                session,
                issue.id,
                FuelIssueLineCreate(
                    storage_unit_id=storage.id,
                    pump_assignment_id=assignment.id,
                    line_number=1,
                    litres=6,
                    measurement_method="manual",
                    manual_reason="Meter unavailable",
                ),
                actor_id=user.id,
                remote_address=None,
            )
            issue_ids.append(issue.id)
        user_id, storage_id = user.id, storage.id
    barrier = Barrier(2)

    def post(issue_id: uuid.UUID) -> str:
        with Session(pg_engine, expire_on_commit=False) as session:
            barrier.wait(timeout=10)
            try:
                post_issue(session, issue_id, actor_id=user_id, remote_address=None)
                return "posted"
            except HTTPException as exc:
                assert exc.status_code == 409
                assert exc.detail["code"] == "INSUFFICIENT_FUEL"
                return "rejected"

    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(post, issue_ids)) == ["posted", "rejected"]
    with Session(pg_engine) as session:
        movements = list(
            session.scalars(
                select(FuelStockMovement).where(
                    FuelStockMovement.storage_unit_id == storage_id,
                    FuelStockMovement.issue_line_id.is_not(None),
                )
            )
        )
        assert len(movements) == 1
        assert movements[0].previous_balance == 10
        assert movements[0].new_balance == 4
        assert sorted(
            session.scalars(select(FuelIssue.status).where(FuelIssue.id.in_(issue_ids)))
        ) == ["draft", "posted"]


def test_postgres_resettable_issues_are_atomic_and_enforce_approved_quantity(pg_engine) -> None:
    with Session(pg_engine, expire_on_commit=False) as session:
        user, storage = _setup_storage(session)
        _receipt(session, user, storage, "20")
        department = Department(code=uuid.uuid4().hex, name="Test")
        asset = FuelAsset(code=uuid.uuid4().hex, name="Vehicle", asset_type="vehicle")
        session.add_all([department, asset])
        session.flush()
        now = datetime.now(UTC)
        request = FuelRequest(
            reference=uuid.uuid4().hex,
            department_id=department.id,
            asset_id=asset.id,
            fuel_type_id=storage.fuel_type_id,
            requested_by_id=user.id,
            litres_requested=5,
            destination="Depot",
            purpose="Test",
            required_date=now.date(),
            status="approved",
            decided_by_id=user.id,
            decided_at=now,
        )
        pumps = [FuelPump(code=uuid.uuid4().hex, meter_type="resettable") for _ in range(2)]
        session.add_all([request, *pumps])
        session.flush()
        assignments = [
            FuelPumpAssignment(
                pump_id=pump.id, storage_unit_id=storage.id, starts_at=now - timedelta(hours=1)
            )
            for pump in pumps
        ]
        session.add_all(assignments)
        session.commit()
        issue_ids = []
        for index, (pump, assignment) in enumerate(zip(pumps, assignments, strict=True)):
            issue = create_issue(
                session,
                FuelIssueCreate(
                    reference=uuid.uuid4().hex, request_id=request.id, driver_or_operator="Operator"
                ),
                actor_id=user.id,
                remote_address=None,
            )
            line = add_issue_line(
                session,
                issue.id,
                FuelIssueLineCreate(
                    storage_unit_id=storage.id,
                    pump_assignment_id=assignment.id,
                    line_number=1,
                    litres=3,
                    measurement_method="meter",
                ),
                actor_id=user.id,
                remote_address=None,
            )
            reading = record_reading(
                session,
                pump.id,
                FuelMeterReadingCreate(
                    pump_assignment_id=assignment.id,
                    issue_line_id=line.id,
                    reading_type="closing",
                    reading=3,
                    read_at=now - timedelta(minutes=index + 1),
                ),
                actor_id=user.id,
                remote_address=None,
            )
            assert reading.delta_litres == 3
            issue_ids.append(issue.id)
        user_id, storage_id, request_id = user.id, storage.id, request.id
        pump_id, assignment_id = pumps[0].id, assignments[0].id
    barrier = Barrier(2)

    def post(issue_id: uuid.UUID) -> str:
        with Session(pg_engine, expire_on_commit=False) as session:
            barrier.wait(timeout=10)
            try:
                post_issue(session, issue_id, actor_id=user_id, remote_address=None)
                return "posted"
            except HTTPException as exc:
                assert exc.status_code == 409
                return "conflict"

    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(post, issue_ids)) == ["conflict", "posted"]
    with Session(pg_engine) as session:
        movements = list(
            session.scalars(
                select(FuelStockMovement).where(
                    FuelStockMovement.storage_unit_id == storage_id,
                    FuelStockMovement.issue_line_id.is_not(None),
                )
            )
        )
        assert len(movements) == 1
        assert movements[0].previous_balance == 20
        assert movements[0].new_balance == 17
        assert sorted(
            session.scalars(select(FuelIssue.status).where(FuelIssue.id.in_(issue_ids)))
        ) == ["draft", "posted"]
        filters = FuelReportFilters(storage_unit_id=storage_id, start_date=now.date())
        for report_name in ("daily-issues", "weekly-issues", "monthly-issues"):
            rows, _, total = generate_fuel_report(session, report_name, filters, offset=0, limit=10)
            assert total == 1
            assert rows[0]["litres_issued"] == 3
            assert rows[0]["period_start"] == (
                now.date()
                if report_name == "daily-issues"
                else (
                    now.date() - timedelta(days=now.weekday())
                    if report_name == "weekly-issues"
                    else now.date().replace(day=1)
                )
            )
    with Session(pg_engine, expire_on_commit=False) as session:
        issue = create_issue(
            session,
            FuelIssueCreate(
                reference=uuid.uuid4().hex, request_id=request_id, driver_or_operator="Operator"
            ),
            actor_id=user_id,
            remote_address=None,
        )
        line = add_issue_line(
            session,
            issue.id,
            FuelIssueLineCreate(
                storage_unit_id=storage_id,
                pump_assignment_id=assignment_id,
                line_number=1,
                litres=1,
                measurement_method="meter",
            ),
            actor_id=user_id,
            remote_address=None,
        )
        issue_id, line_id = issue.id, line.id
    cancellation_barrier = Barrier(2)

    def cancel_or_read(action: str) -> str:
        with Session(pg_engine, expire_on_commit=False) as session:
            cancellation_barrier.wait(timeout=10)
            if action == "cancel":
                cancel_issue(session, issue_id, "Cancelled", actor_id=user_id, remote_address=None)
                return "cancelled"
            try:
                record_reading(
                    session,
                    pump_id,
                    FuelMeterReadingCreate(
                        pump_assignment_id=assignment_id,
                        issue_line_id=line_id,
                        reading_type="closing",
                        reading=1,
                        read_at=datetime.now(UTC) - timedelta(seconds=1),
                    ),
                    actor_id=user_id,
                    remote_address=None,
                )
                return "recorded"
            except HTTPException as exc:
                assert exc.status_code == 422
                return "rejected"

    with ThreadPoolExecutor(max_workers=2) as pool:
        outcomes = list(pool.map(cancel_or_read, ("cancel", "read")))
    assert outcomes[0] == "cancelled"
    assert outcomes[1] in {"recorded", "rejected"}
    with Session(pg_engine) as session:
        assert session.get(FuelIssue, issue_id).status == "cancelled"
        count = len(
            list(
                session.scalars(
                    select(FuelMeterReading).where(FuelMeterReading.issue_line_id == line_id)
                )
            )
        )
        assert count == (1 if outcomes[1] == "recorded" else 0)
