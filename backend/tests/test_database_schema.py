import uuid

import pytest
from sqlalchemy import create_engine, event
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from sqlalchemy.schema import CheckConstraint
from sqlalchemy.sql.sqltypes import Numeric

from app.db.models import Base, Item, StockBalance, StockTransaction
from app.modules.platform.models import AuditLog, Notification

EXPECTED_TABLES = {
    "users",
    "roles",
    "permissions",
    "user_roles",
    "role_permissions",
    "departments",
    "user_departments",
    "categories",
    "units",
    "items",
    "stores",
    "bin_locations",
    "stock_balances",
    "stock_transactions",
    "requisitions",
    "requisition_items",
    "approval_records",
    "stock_issues",
    "stock_issue_items",
    "suppliers",
    "purchase_requests",
    "purchase_request_items",
    "purchase_orders",
    "purchase_order_items",
    "purchase_request_approvals",
    "supplier_quotations",
    "supplier_quotation_items",
    "goods_received_notes",
    "goods_received_items",
    "stock_returns",
    "stock_return_items",
    "stock_transfers",
    "stock_transfer_items",
    "stocktakes",
    "stocktake_categories",
    "stocktake_counters",
    "stocktake_counts",
    "stock_adjustments",
    "quarantine_records",
    "disposal_requests",
    "disposal_items",
    "disposal_approvals",
    "audit_logs",
    "notifications",
    "system_settings",
    "backup_logs",
    "fuel_types",
    "fuel_storage_units",
    "fuel_pumps",
    "fuel_pump_assignments",
    "fuel_assets",
    "fuel_consumption_measurements",
    "fuel_receipts",
    "fuel_receipt_lines",
    "fuel_requests",
    "fuel_issues",
    "fuel_issue_lines",
    "fuel_meter_readings",
    "fuel_stock_movements",
    "fuel_reconciliations",
    "fuel_adjustments",
    "fuel_reversals",
}


def test_all_requested_domain_tables_are_registered() -> None:
    assert set(Base.metadata.tables) == EXPECTED_TABLES


def test_part_numbers_are_case_insensitively_unique() -> None:
    index = next(
        index for index in Item.__table__.indexes if index.name == "uq_items_part_number_ci"
    )

    assert index.unique
    assert str(index.expressions[0]) == "lower(part_number)"


def test_balances_are_decimal_and_constrained_nonnegative() -> None:
    quantity = StockBalance.__table__.c.quantity_on_hand.type
    assert isinstance(quantity, Numeric)
    assert quantity.scale == 6
    assert any(
        isinstance(constraint, CheckConstraint)
        and "quantity_on_hand >= 0" in str(constraint.sqltext)
        for constraint in StockBalance.__table__.constraints
    )


def test_stock_ledger_has_exactly_one_source_constraint() -> None:
    assert any(
        isinstance(constraint, CheckConstraint) and constraint.name.endswith("exactly_one_source")
        for constraint in StockTransaction.__table__.constraints
    )


def test_inventory_and_ledger_models_include_master_limits_and_snapshots() -> None:
    assert {
        "minimum_stock_level",
        "maximum_stock_level",
        "expiry_date",
        "supplier_id",
    } <= set(Item.__table__.columns.keys())
    assert {
        "previous_balance",
        "new_balance",
        "reference_number",
        "created_by_id",
        "created_at",
    } <= set(StockTransaction.__table__.columns.keys())


def test_audit_and_notification_models_include_request_and_deduplication_fields() -> None:
    assert {
        "module",
        "before_data",
        "after_data",
        "request_metadata",
        "remote_address",
    } <= set(AuditLog.__table__.columns.keys())
    assert {"notification_type", "dedupe_key", "read_at"} <= set(
        Notification.__table__.columns.keys()
    )
    assert any(
        constraint.name == "notification_user_dedupe_key"
        for constraint in Notification.__table__.constraints
    )


def test_schema_can_be_created_with_sqlalchemy_ddl() -> None:
    engine = create_engine("sqlite+pysqlite:///:memory:")
    Base.metadata.create_all(engine)

    assert set(Base.metadata.tables) == EXPECTED_TABLES


def test_foreign_keys_reject_invalid_stock_balance_and_rollback() -> None:
    engine = create_engine("sqlite+pysqlite:///:memory:")

    @event.listens_for(engine, "connect")
    def enable_foreign_keys(connection, _record) -> None:
        connection.execute("PRAGMA foreign_keys=ON")

    Base.metadata.create_all(engine)
    balance_id = uuid.uuid4()
    with Session(engine) as session:
        session.add(
            StockBalance(
                id=balance_id,
                item_id=uuid.uuid4(),
                store_id=uuid.uuid4(),
                quantity_on_hand=1,
            )
        )
        with pytest.raises(IntegrityError):
            session.commit()
        session.rollback()

        assert session.get(StockBalance, balance_id) is None

    engine.dispose()
