from __future__ import annotations

import uuid
from datetime import datetime
from decimal import Decimal

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy.types import JSON

from app.db.model_base import AuditedEntity, MutableEntity


class Requisition(AuditedEntity):
    __tablename__ = "requisitions"
    __table_args__ = (
        UniqueConstraint("reference", name="requisition_reference"),
        CheckConstraint("length(trim(status)) > 0", name="status_nonempty"),
    )

    reference: Mapped[str] = mapped_column(String(100), nullable=False)
    requested_by_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    department_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("departments.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    status: Mapped[str] = mapped_column(String(32), nullable=False)
    requested_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    notes: Mapped[str | None] = mapped_column(Text)


class RequisitionItem(AuditedEntity):
    __tablename__ = "requisition_items"
    __table_args__ = (
        UniqueConstraint("requisition_id", "line_number", name="requisition_line_number"),
        UniqueConstraint("id", "item_id", name="requisition_item_id_item"),
        CheckConstraint("line_number > 0", name="line_number_positive"),
        CheckConstraint("quantity_requested > 0", name="quantity_positive"),
    )

    requisition_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("requisitions.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    line_number: Mapped[int] = mapped_column(Integer, nullable=False)
    item_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("items.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    quantity_requested: Mapped[Decimal] = mapped_column(Numeric(20, 6), nullable=False)
    notes: Mapped[str | None] = mapped_column(Text)


class ApprovalRecord(MutableEntity):
    __tablename__ = "approval_records"
    __table_args__ = (
        CheckConstraint(
            "(CASE WHEN requisition_id IS NOT NULL THEN 1 ELSE 0 END + "
            "CASE WHEN purchase_request_id IS NOT NULL THEN 1 ELSE 0 END + "
            "CASE WHEN purchase_order_id IS NOT NULL THEN 1 ELSE 0 END) = 1",
            name="exactly_one_parent",
        ),
        CheckConstraint("length(trim(decision)) > 0", name="decision_nonempty"),
    )

    requisition_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("requisitions.id", ondelete="RESTRICT"),
        index=True,
    )
    purchase_request_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("purchase_requests.id", ondelete="RESTRICT"),
        index=True,
    )
    purchase_order_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("purchase_orders.id", ondelete="RESTRICT"),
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
    details: Mapped[dict[str, object] | None] = mapped_column(
        JSON().with_variant(JSONB, "postgresql")
    )


class StockIssue(AuditedEntity):
    __tablename__ = "stock_issues"
    __table_args__ = (
        UniqueConstraint("reference", name="stock_issue_reference"),
        CheckConstraint("length(trim(status)) > 0", name="status_nonempty"),
    )

    reference: Mapped[str] = mapped_column(String(100), nullable=False)
    requisition_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("requisitions.id", ondelete="RESTRICT"),
        index=True,
    )
    department_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("departments.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    issued_by_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    status: Mapped[str] = mapped_column(String(32), nullable=False)
    issued_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    posted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    notes: Mapped[str | None] = mapped_column(Text)


class StockIssueItem(AuditedEntity):
    __tablename__ = "stock_issue_items"
    __table_args__ = (
        ForeignKeyConstraint(
            ["store_id", "bin_location_id"],
            ["bin_locations.store_id", "bin_locations.id"],
            ondelete="RESTRICT",
            name="issue_item_bin_store",
        ),
        ForeignKeyConstraint(
            ["requisition_item_id", "item_id"],
            ["requisition_items.id", "requisition_items.item_id"],
            ondelete="RESTRICT",
            name="issue_item_requisition_item",
        ),
        UniqueConstraint("id", "item_id", name="stock_issue_item_id_item"),
        UniqueConstraint("stock_issue_id", "line_number", name="stock_issue_line_number"),
        CheckConstraint("line_number > 0", name="line_number_positive"),
        CheckConstraint("quantity_issued > 0", name="quantity_positive"),
    )

    stock_issue_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("stock_issues.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    line_number: Mapped[int] = mapped_column(Integer, nullable=False)
    item_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("items.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    requisition_item_id: Mapped[uuid.UUID | None] = mapped_column()
    store_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("stores.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    bin_location_id: Mapped[uuid.UUID | None] = mapped_column()
    quantity_issued: Mapped[Decimal] = mapped_column(Numeric(20, 6), nullable=False)
    notes: Mapped[str | None] = mapped_column(Text)
