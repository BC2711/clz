from __future__ import annotations

import uuid
from datetime import datetime
from decimal import Decimal

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.model_base import AuditedEntity, MutableEntity


class QuarantineRecord(AuditedEntity):
    __tablename__ = "quarantine_records"
    __table_args__ = (
        ForeignKeyConstraint(
            ["store_id", "bin_location_id"],
            ["bin_locations.store_id", "bin_locations.id"],
            ondelete="RESTRICT",
            name="quarantine_bin_store",
        ),
        ForeignKeyConstraint(
            ["source_store_id", "source_bin_location_id"],
            ["bin_locations.store_id", "bin_locations.id"],
            ondelete="RESTRICT",
            name="quarantine_source_bin_store",
        ),
        UniqueConstraint("stock_transfer_id", name="quarantine_transfer"),
        CheckConstraint("quantity_quarantined > 0", name="quantity_positive"),
        CheckConstraint("quantity_disposed >= 0", name="quantity_disposed_nonnegative"),
        CheckConstraint(
            "quantity_disposed <= quantity_quarantined",
            name="quantity_disposed_within_quarantined",
        ),
        CheckConstraint("length(trim(status)) > 0", name="status_nonempty"),
    )

    item_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("items.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    store_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("stores.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    bin_location_id: Mapped[uuid.UUID | None] = mapped_column(index=True)
    source_store_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("stores.id", ondelete="RESTRICT"),
        index=True,
    )
    source_bin_location_id: Mapped[uuid.UUID | None] = mapped_column(index=True)
    stock_transfer_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("stock_transfers.id", ondelete="RESTRICT"),
        index=True,
    )
    quantity_quarantined: Mapped[Decimal] = mapped_column(Numeric(20, 6), nullable=False)
    quantity_disposed: Mapped[Decimal] = mapped_column(
        Numeric(20, 6), nullable=False, default=Decimal("0"), server_default="0"
    )
    reason: Mapped[str] = mapped_column(Text, nullable=False)
    reason_type: Mapped[str] = mapped_column(
        String(32), nullable=False, default="other", server_default="other"
    )
    condition: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(32), nullable=False)
    recorded_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    inspected_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"),
        index=True,
    )
    inspected_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    inspection_findings: Mapped[str | None] = mapped_column(Text)
    recommendation: Mapped[str | None] = mapped_column(Text)


class DisposalRequest(AuditedEntity):
    __tablename__ = "disposal_requests"
    __table_args__ = (
        UniqueConstraint("reference", name="disposal_request_reference"),
        CheckConstraint("length(trim(status)) > 0", name="status_nonempty"),
    )

    reference: Mapped[str] = mapped_column(String(100), nullable=False)
    requested_by_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    department_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("departments.id", ondelete="RESTRICT"),
        index=True,
    )
    status: Mapped[str] = mapped_column(String(32), nullable=False)
    requested_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    posted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    disposed_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"),
        index=True,
    )
    approved_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"),
        index=True,
    )
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    reason: Mapped[str] = mapped_column(Text, nullable=False)


class DisposalItem(AuditedEntity):
    __tablename__ = "disposal_items"
    __table_args__ = (
        ForeignKeyConstraint(
            ["store_id", "bin_location_id"],
            ["bin_locations.store_id", "bin_locations.id"],
            ondelete="RESTRICT",
            name="disposal_item_bin_store",
        ),
        UniqueConstraint("disposal_request_id", "line_number", name="disposal_line_number"),
        UniqueConstraint("id", "item_id", name="disposal_item_id_item"),
        CheckConstraint("line_number > 0", name="line_number_positive"),
        CheckConstraint("quantity_to_dispose > 0", name="quantity_positive"),
    )

    disposal_request_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("disposal_requests.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    quarantine_record_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("quarantine_records.id", ondelete="RESTRICT"),
        index=True,
    )
    line_number: Mapped[int] = mapped_column(nullable=False)
    item_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("items.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    store_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("stores.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    bin_location_id: Mapped[uuid.UUID | None] = mapped_column(index=True)
    quantity_to_dispose: Mapped[Decimal] = mapped_column(Numeric(20, 6), nullable=False)
    notes: Mapped[str | None] = mapped_column(Text)


class DisposalApproval(MutableEntity):
    __tablename__ = "disposal_approvals"
    __table_args__ = (
        CheckConstraint("length(trim(decision)) > 0", name="decision_nonempty"),
        CheckConstraint("decision IN ('Approved', 'Rejected')", name="decision_valid"),
    )

    disposal_request_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("disposal_requests.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    approver_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    decision: Mapped[str] = mapped_column(String(32), nullable=False)
    decided_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    comments: Mapped[str | None] = mapped_column(Text)
