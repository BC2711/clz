from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    FetchedValue,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.model_base import AuditedEntity, ImmutableAuditedEntity


class FuelType(AuditedEntity):
    __tablename__ = "fuel_types"
    __table_args__ = (
        UniqueConstraint("code", name="fuel_type_code"),
        CheckConstraint("length(trim(code)) > 0", name="code_nonempty"),
        CheckConstraint("length(trim(name)) > 0", name="name_nonempty"),
        CheckConstraint(
            "low_stock_threshold_litres IS NULL OR low_stock_threshold_litres >= 0",
            name="threshold_nonnegative",
        ),
    )

    code: Mapped[str] = mapped_column(String(50), nullable=False)
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="true")
    low_stock_threshold_litres: Mapped[Decimal | None] = mapped_column(Numeric(20, 6))


class FuelStorageUnit(AuditedEntity):
    __tablename__ = "fuel_storage_units"
    __table_args__ = (
        UniqueConstraint("code", name="fuel_storage_unit_code"),
        CheckConstraint("length(trim(code)) > 0", name="code_nonempty"),
        CheckConstraint("capacity_litres IS NULL OR capacity_litres > 0", name="capacity_positive"),
        CheckConstraint(
            "(capacity_litres IS NULL AND capacity_verified_at IS NULL "
            "AND capacity_verified_by_id IS NULL) OR "
            "(capacity_litres IS NOT NULL AND capacity_verified_at IS NOT NULL "
            "AND capacity_verified_by_id IS NOT NULL)",
            name="capacity_verified",
        ),
        CheckConstraint(
            "low_stock_threshold_litres IS NULL OR low_stock_threshold_litres >= 0",
            name="threshold_nonnegative",
        ),
    )

    code: Mapped[str] = mapped_column(String(100), nullable=False)
    fuel_type_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("fuel_types.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    location: Mapped[str] = mapped_column(String(250), nullable=False)
    capacity_litres: Mapped[Decimal | None] = mapped_column(Numeric(20, 6))
    capacity_verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    capacity_verified_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), index=True
    )
    low_stock_threshold_litres: Mapped[Decimal | None] = mapped_column(Numeric(20, 6))
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="true")


class FuelPump(AuditedEntity):
    __tablename__ = "fuel_pumps"
    __table_args__ = (
        UniqueConstraint("code", name="fuel_pump_code"),
        CheckConstraint("length(trim(code)) > 0", name="code_nonempty"),
        CheckConstraint(
            "serial_number IS NULL OR length(trim(serial_number)) > 0", name="serial_nonempty"
        ),
        CheckConstraint("meter_version >= 0", name="meter_version_nonnegative"),
        CheckConstraint(
            "meter_type IN ('unknown', 'cumulative', 'resettable')", name="meter_type_valid"
        ),
    )

    code: Mapped[str] = mapped_column(String(100), nullable=False)
    serial_number: Mapped[str | None] = mapped_column(String(150))
    meter_type: Mapped[str] = mapped_column(String(20), nullable=False, server_default="unknown")
    meter_version: Mapped[int] = mapped_column(nullable=False, server_default="0")
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="true")
    notes: Mapped[str | None] = mapped_column(Text)


class FuelPumpAssignment(AuditedEntity):
    __tablename__ = "fuel_pump_assignments"
    __table_args__ = (
        UniqueConstraint("id", "storage_unit_id", name="fuel_assignment_id_storage"),
        CheckConstraint("ends_at IS NULL OR ends_at > starts_at", name="valid_interval"),
        Index("ix_fuel_assignments_pump_interval", "pump_id", "starts_at", "ends_at"),
    )

    pump_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("fuel_pumps.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    storage_unit_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("fuel_storage_units.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    starts_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    ends_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class FuelAsset(AuditedEntity):
    __tablename__ = "fuel_assets"
    __table_args__ = (
        UniqueConstraint("code", name="fuel_asset_code"),
        CheckConstraint("length(trim(code)) > 0", name="code_nonempty"),
        CheckConstraint("asset_type IN ('vehicle', 'boat')", name="asset_type_valid"),
    )

    code: Mapped[str] = mapped_column(String(100), nullable=False)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    asset_type: Mapped[str] = mapped_column(String(20), nullable=False)
    registration_number: Mapped[str | None] = mapped_column(String(150))
    boat_identifier: Mapped[str | None] = mapped_column(String(150))
    engine_identifier: Mapped[str | None] = mapped_column(String(150))
    department_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("departments.id", ondelete="RESTRICT"), index=True
    )
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="true")


class FuelConsumptionMeasurement(ImmutableAuditedEntity):
    __tablename__ = "fuel_consumption_measurements"
    __table_args__ = (
        UniqueConstraint("client_transaction_id", name="fuel_consumption_client_transaction"),
        CheckConstraint("reading_type IN ('odometer', 'engine_hours')", name="reading_type_valid"),
        CheckConstraint(
            "start_reading >= 0 AND end_reading > start_reading", name="reading_interval_valid"
        ),
        CheckConstraint("litres_consumed >= 0", name="litres_nonnegative"),
        CheckConstraint("period_end > period_start", name="period_valid"),
        CheckConstraint("length(trim(evidence_reference)) > 0", name="evidence_nonempty"),
    )

    client_transaction_id: Mapped[uuid.UUID | None] = mapped_column()
    asset_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("fuel_assets.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    fuel_type_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("fuel_types.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    reading_type: Mapped[str] = mapped_column(String(20), nullable=False)
    start_reading: Mapped[Decimal] = mapped_column(Numeric(20, 6), nullable=False)
    end_reading: Mapped[Decimal] = mapped_column(Numeric(20, 6), nullable=False)
    litres_consumed: Mapped[Decimal] = mapped_column(Numeric(20, 6), nullable=False)
    period_start: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    period_end: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    evidence_reference: Mapped[str] = mapped_column(String(1000), nullable=False)
    recorded_by_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), nullable=False, index=True
    )


class FuelReceipt(AuditedEntity):
    __tablename__ = "fuel_receipts"
    __table_args__ = (
        UniqueConstraint("reference", name="fuel_receipt_reference"),
        UniqueConstraint("client_transaction_id", name="fuel_receipt_client_transaction"),
        CheckConstraint("status IN ('draft', 'posted', 'cancelled')", name="status_valid"),
        CheckConstraint("status != 'posted' OR posted_at IS NOT NULL", name="posted_has_timestamp"),
        CheckConstraint(
            "status != 'posted' OR (supplier_id IS NOT NULL AND fuel_type_id IS NOT NULL "
            "AND delivery_reference IS NOT NULL AND litres_received IS NOT NULL)",
            name="posted_has_delivery_details",
        ),
        CheckConstraint(
            "litres_received IS NULL OR litres_received > 0", name="litres_received_positive"
        ),
    )

    reference: Mapped[str] = mapped_column(String(100), nullable=False)
    client_transaction_id: Mapped[uuid.UUID | None] = mapped_column()
    supplier_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("suppliers.id", ondelete="RESTRICT"), index=True
    )
    fuel_type_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("fuel_types.id", ondelete="RESTRICT"), index=True
    )
    delivery_reference: Mapped[str | None] = mapped_column(String(150))
    litres_received: Mapped[Decimal | None] = mapped_column(Numeric(20, 6))
    purchase_order_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("purchase_orders.id", ondelete="RESTRICT"), index=True
    )
    goods_received_note_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("goods_received_notes.id", ondelete="RESTRICT"), index=True
    )
    received_by_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    received_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False, server_default="draft")
    posted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    notes: Mapped[str | None] = mapped_column(Text)


class FuelReceiptLine(AuditedEntity):
    __tablename__ = "fuel_receipt_lines"
    __table_args__ = (
        UniqueConstraint("receipt_id", "line_number", name="fuel_receipt_line_number"),
        CheckConstraint("line_number > 0", name="line_number_positive"),
        CheckConstraint("litres > 0", name="litres_positive"),
    )

    receipt_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("fuel_receipts.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    storage_unit_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("fuel_storage_units.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    line_number: Mapped[int] = mapped_column(nullable=False)
    litres: Mapped[Decimal] = mapped_column(Numeric(20, 6), nullable=False)


class FuelRequest(AuditedEntity):
    __tablename__ = "fuel_requests"
    __table_args__ = (
        UniqueConstraint("reference", name="fuel_request_reference"),
        UniqueConstraint("client_transaction_id", name="fuel_request_client_transaction"),
        CheckConstraint("litres_requested > 0", name="litres_positive"),
        CheckConstraint(
            "status IN ('draft', 'submitted', 'approved', 'rejected', 'cancelled')",
            name="status_valid",
        ),
        CheckConstraint(
            "status NOT IN ('approved', 'rejected') OR "
            "(decided_by_id IS NOT NULL AND decided_at IS NOT NULL)",
            name="decision_recorded",
        ),
    )

    reference: Mapped[str] = mapped_column(String(100), nullable=False)
    client_transaction_id: Mapped[uuid.UUID | None] = mapped_column()
    department_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("departments.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    asset_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("fuel_assets.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    fuel_type_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("fuel_types.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    requested_by_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    litres_requested: Mapped[Decimal] = mapped_column(Numeric(20, 6), nullable=False)
    destination: Mapped[str] = mapped_column(String(250), nullable=False)
    purpose: Mapped[str] = mapped_column(Text, nullable=False)
    required_date: Mapped[date] = mapped_column(Date, nullable=False)
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    status: Mapped[str] = mapped_column(String(20), nullable=False, server_default="draft")
    decided_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), index=True
    )
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    decision_notes: Mapped[str | None] = mapped_column(Text)


class FuelIssue(AuditedEntity):
    __tablename__ = "fuel_issues"
    __table_args__ = (
        UniqueConstraint("reference", name="fuel_issue_reference"),
        UniqueConstraint("client_transaction_id", name="fuel_issue_client_transaction"),
        CheckConstraint("status IN ('draft', 'posted', 'cancelled')", name="status_valid"),
        CheckConstraint(
            "status != 'posted' OR "
            "(posted_at IS NOT NULL AND issued_at IS NOT NULL AND issued_by_id IS NOT NULL)",
            name="posted_has_actor_and_timestamp",
        ),
        CheckConstraint("odometer IS NULL OR odometer >= 0", name="odometer_nonnegative"),
        CheckConstraint("engine_hours IS NULL OR engine_hours >= 0", name="hours_nonnegative"),
    )

    reference: Mapped[str] = mapped_column(String(100), nullable=False)
    client_transaction_id: Mapped[uuid.UUID | None] = mapped_column()
    request_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("fuel_requests.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    driver_or_operator: Mapped[str | None] = mapped_column(String(200))
    issued_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), index=True
    )
    issued_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    odometer: Mapped[Decimal | None] = mapped_column(Numeric(20, 6))
    engine_hours: Mapped[Decimal | None] = mapped_column(Numeric(20, 6))
    status: Mapped[str] = mapped_column(String(20), nullable=False, server_default="draft")
    posted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class FuelIssueLine(AuditedEntity):
    __tablename__ = "fuel_issue_lines"
    __table_args__ = (
        ForeignKeyConstraint(
            ["pump_assignment_id", "storage_unit_id"],
            ["fuel_pump_assignments.id", "fuel_pump_assignments.storage_unit_id"],
            name="fuel_issue_assignment_storage",
            ondelete="RESTRICT",
        ),
        UniqueConstraint("issue_id", "line_number", name="fuel_issue_line_number"),
        UniqueConstraint("id", "pump_assignment_id", name="fuel_issue_line_assignment"),
        CheckConstraint("line_number > 0", name="line_number_positive"),
        CheckConstraint("litres > 0", name="litres_positive"),
        CheckConstraint("measurement_method IN ('meter', 'manual')", name="measurement_valid"),
        CheckConstraint(
            "measurement_method != 'manual' OR "
            "(manual_reason IS NOT NULL AND length(trim(manual_reason)) > 0)",
            name="manual_reason_required",
        ),
        CheckConstraint(
            "measurement_method != 'meter' OR pump_assignment_id IS NOT NULL",
            name="meter_assignment_required",
        ),
        CheckConstraint(
            "meter_type_snapshot IS NULL OR "
            "meter_type_snapshot IN ('unknown', 'cumulative', 'resettable')",
            name="meter_type_snapshot_valid",
        ),
        CheckConstraint(
            "meter_version_snapshot IS NULL OR meter_version_snapshot >= 0",
            name="meter_version_snapshot_nonnegative",
        ),
    )

    issue_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("fuel_issues.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    storage_unit_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("fuel_storage_units.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    pump_assignment_id: Mapped[uuid.UUID | None] = mapped_column(index=True)
    line_number: Mapped[int] = mapped_column(nullable=False)
    litres: Mapped[Decimal] = mapped_column(Numeric(20, 6), nullable=False)
    measurement_method: Mapped[str] = mapped_column(String(20), nullable=False)
    manual_reason: Mapped[str | None] = mapped_column(Text)
    meter_type_snapshot: Mapped[str | None] = mapped_column(String(20))
    meter_version_snapshot: Mapped[int | None] = mapped_column()
    recorded_by_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), nullable=False, index=True
    )


class FuelMeterReading(ImmutableAuditedEntity):
    __tablename__ = "fuel_meter_readings"
    __table_args__ = (
        ForeignKeyConstraint(
            ["issue_line_id", "pump_assignment_id"],
            ["fuel_issue_lines.id", "fuel_issue_lines.pump_assignment_id"],
            name="fuel_meter_reading_issue_assignment",
            ondelete="RESTRICT",
        ),
        CheckConstraint("reading >= 0", name="reading_nonnegative"),
        CheckConstraint(
            "meter_type_snapshot IN ('unknown', 'cumulative', 'resettable')",
            name="meter_type_snapshot_valid",
        ),
        CheckConstraint("meter_version >= 0", name="meter_version_nonnegative"),
        CheckConstraint("delta_litres IS NULL OR delta_litres >= 0", name="delta_nonnegative"),
        CheckConstraint("reading_type IN ('opening', 'closing', 'reset')", name="type_valid"),
        CheckConstraint(
            "reading_type != 'reset' OR (reason IS NOT NULL AND length(trim(reason)) > 0)",
            name="reset_reason_required",
        ),
        UniqueConstraint("issue_line_id", "reading_type", name="fuel_issue_reading_type"),
    )

    pump_assignment_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("fuel_pump_assignments.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    issue_line_id: Mapped[uuid.UUID | None] = mapped_column(index=True)
    reading_type: Mapped[str] = mapped_column(String(20), nullable=False)
    reading: Mapped[Decimal] = mapped_column(Numeric(20, 6), nullable=False)
    meter_type_snapshot: Mapped[str] = mapped_column(
        String(20), nullable=False, server_default="unknown"
    )
    meter_version: Mapped[int] = mapped_column(nullable=False, server_default="0")
    delta_litres: Mapped[Decimal | None] = mapped_column(Numeric(20, 6))
    read_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    recorded_by_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    reason: Mapped[str | None] = mapped_column(Text)


class FuelReconciliation(AuditedEntity):
    __tablename__ = "fuel_reconciliations"
    __table_args__ = (
        UniqueConstraint("reference", name="fuel_reconciliation_reference"),
        UniqueConstraint("id", "storage_unit_id", name="fuel_reconciliation_id_storage"),
        CheckConstraint("measured_litres >= 0", name="measured_nonnegative"),
        CheckConstraint("book_litres >= 0", name="book_nonnegative"),
        CheckConstraint(
            "ledger_entries_count IS NULL OR ledger_entries_count >= 0",
            name="ledger_entries_nonnegative",
        ),
    )

    reference: Mapped[str] = mapped_column(String(100), nullable=False)
    storage_unit_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("fuel_storage_units.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    measured_litres: Mapped[Decimal] = mapped_column(Numeric(20, 6), nullable=False)
    book_litres: Mapped[Decimal] = mapped_column(Numeric(20, 6), nullable=False)
    ledger_entries_count: Mapped[int | None] = mapped_column()
    counted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    counted_by_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    notes: Mapped[str | None] = mapped_column(Text)


class FuelAdjustment(AuditedEntity):
    __tablename__ = "fuel_adjustments"
    __table_args__ = (
        ForeignKeyConstraint(
            ["reconciliation_id", "storage_unit_id"],
            ["fuel_reconciliations.id", "fuel_reconciliations.storage_unit_id"],
            name="fuel_adjustment_reconciliation_storage",
            ondelete="RESTRICT",
        ),
        UniqueConstraint("reference", name="fuel_adjustment_reference"),
        Index(
            "uq_fuel_adjustment_active_reconciliation",
            "reconciliation_id",
            unique=True,
            postgresql_where=text("reconciliation_id IS NOT NULL AND status != 'rejected'"),
            sqlite_where=text("reconciliation_id IS NOT NULL AND status != 'rejected'"),
        ),
        CheckConstraint("litres_delta != 0", name="delta_nonzero"),
        CheckConstraint(
            "adjustment_type IN ('opening', 'adjustment', 'loss', 'spillage')",
            name="adjustment_type_valid",
        ),
        CheckConstraint(
            "(adjustment_type != 'opening' OR litres_delta > 0) AND "
            "(adjustment_type NOT IN ('loss', 'spillage') OR litres_delta < 0)",
            name="adjustment_type_sign",
        ),
        CheckConstraint("length(trim(reason)) > 0", name="reason_nonempty"),
        CheckConstraint(
            "status IN ('draft', 'submitted', 'approved', 'rejected', 'posted')",
            name="status_valid",
        ),
        CheckConstraint(
            "status NOT IN ('approved', 'posted') OR "
            "(approved_by_id IS NOT NULL AND approved_at IS NOT NULL)",
            name="approval_required",
        ),
        CheckConstraint(
            "status NOT IN ('approved', 'posted') OR "
            "(created_by_id IS NOT NULL AND approved_by_id != created_by_id)",
            name="independent_approver",
        ),
        CheckConstraint("status != 'posted' OR posted_at IS NOT NULL", name="posted_has_timestamp"),
    )

    reference: Mapped[str] = mapped_column(String(100), nullable=False)
    adjustment_type: Mapped[str] = mapped_column(
        String(20), nullable=False, server_default="adjustment"
    )
    storage_unit_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("fuel_storage_units.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    reconciliation_id: Mapped[uuid.UUID | None] = mapped_column(index=True)
    litres_delta: Mapped[Decimal] = mapped_column(Numeric(20, 6), nullable=False)
    reason: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False, server_default="draft")
    approved_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), index=True
    )
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    posted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class FuelReversal(AuditedEntity):
    __tablename__ = "fuel_reversals"
    __table_args__ = (
        Index(
            "uq_fuel_reversal_active_original",
            "original_movement_id",
            unique=True,
            postgresql_where=text("status != 'rejected'"),
            sqlite_where=text("status != 'rejected'"),
        ),
        CheckConstraint("length(trim(reason)) > 0", name="reason_nonempty"),
        CheckConstraint(
            "status IN ('draft', 'submitted', 'approved', 'rejected', 'posted')",
            name="status_valid",
        ),
        CheckConstraint(
            "status NOT IN ('approved', 'posted') OR "
            "(approved_by_id IS NOT NULL AND approved_at IS NOT NULL)",
            name="approval_required",
        ),
        CheckConstraint(
            "status NOT IN ('approved', 'posted') OR "
            "(created_by_id IS NOT NULL AND approved_by_id != created_by_id)",
            name="independent_approver",
        ),
        CheckConstraint("status != 'posted' OR posted_at IS NOT NULL", name="posted_has_timestamp"),
    )

    original_movement_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("fuel_stock_movements.id", ondelete="RESTRICT", use_alter=True), nullable=False
    )
    reason: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(String(20), nullable=False, server_default="draft")
    approved_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), index=True
    )
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    posted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class FuelStockMovement(ImmutableAuditedEntity):
    __tablename__ = "fuel_stock_movements"
    __table_args__ = (
        CheckConstraint("litres_delta != 0", name="delta_nonzero"),
        UniqueConstraint("transaction_reference", name="fuel_movement_transaction_reference"),
        CheckConstraint(
            "movement_type IN ('opening', 'receipt', 'issue', 'adjustment', "
            "'loss', 'spillage', 'reversal')",
            name="movement_type_valid",
        ),
        CheckConstraint(
            "previous_balance >= 0 AND new_balance >= 0 "
            "AND new_balance = previous_balance + litres_delta",
            name="balances_valid",
        ),
        CheckConstraint(
            "(CASE WHEN receipt_line_id IS NOT NULL THEN 1 ELSE 0 END + "
            "CASE WHEN issue_line_id IS NOT NULL THEN 1 ELSE 0 END + "
            "CASE WHEN adjustment_id IS NOT NULL THEN 1 ELSE 0 END + "
            "CASE WHEN reversal_id IS NOT NULL THEN 1 ELSE 0 END) = 1",
            name="exactly_one_source",
        ),
        CheckConstraint(
            "(receipt_line_id IS NOT NULL AND litres_delta > 0) OR "
            "(issue_line_id IS NOT NULL AND litres_delta < 0) OR "
            "adjustment_id IS NOT NULL OR reversal_id IS NOT NULL",
            name="source_sign",
        ),
        UniqueConstraint("receipt_line_id", name="fuel_movement_receipt_line"),
        UniqueConstraint("issue_line_id", name="fuel_movement_issue_line"),
        UniqueConstraint("adjustment_id", name="fuel_movement_adjustment"),
        UniqueConstraint("reversal_id", name="fuel_movement_reversal"),
        Index("ix_fuel_movements_storage_created", "storage_unit_id", "created_at"),
    )

    storage_unit_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("fuel_storage_units.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    fuel_type_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("fuel_types.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
        server_default=FetchedValue(),
    )
    transaction_reference: Mapped[str] = mapped_column(
        String(64), nullable=False, server_default=FetchedValue()
    )
    related_transaction_reference: Mapped[str] = mapped_column(
        String(100), nullable=False, server_default=FetchedValue()
    )
    movement_type: Mapped[str] = mapped_column(
        String(20), nullable=False, server_default=FetchedValue()
    )
    previous_balance: Mapped[Decimal] = mapped_column(
        Numeric(20, 6), nullable=False, server_default=FetchedValue()
    )
    new_balance: Mapped[Decimal] = mapped_column(
        Numeric(20, 6), nullable=False, server_default=FetchedValue()
    )
    created_by_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    receipt_line_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("fuel_receipt_lines.id", ondelete="RESTRICT")
    )
    issue_line_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("fuel_issue_lines.id", ondelete="RESTRICT")
    )
    adjustment_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("fuel_adjustments.id", ondelete="RESTRICT")
    )
    reversal_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("fuel_reversals.id", ondelete="RESTRICT")
    )
    litres_delta: Mapped[Decimal] = mapped_column(Numeric(20, 6), nullable=False)
    occurred_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
