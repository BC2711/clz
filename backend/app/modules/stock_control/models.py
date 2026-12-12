from __future__ import annotations

import uuid
from datetime import datetime
from decimal import Decimal

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    FetchedValue,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.model_base import AuditedEntity, IdentifiedEntity, ImmutableAuditedEntity


class StockReturn(AuditedEntity):
    __tablename__ = "stock_returns"
    __table_args__ = (
        UniqueConstraint("reference", name="stock_return_reference"),
        CheckConstraint("length(trim(status)) > 0", name="status_nonempty"),
    )

    reference: Mapped[str] = mapped_column(String(100), nullable=False)
    stock_issue_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("stock_issues.id", ondelete="RESTRICT"),
        index=True,
    )
    department_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("departments.id", ondelete="RESTRICT"),
        index=True,
    )
    returned_by_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    status: Mapped[str] = mapped_column(String(32), nullable=False)
    returned_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    posted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    notes: Mapped[str | None] = mapped_column(Text)


class StockReturnItem(AuditedEntity):
    __tablename__ = "stock_return_items"
    __table_args__ = (
        ForeignKeyConstraint(
            ["stock_issue_item_id", "item_id"],
            ["stock_issue_items.id", "stock_issue_items.item_id"],
            ondelete="RESTRICT",
            name="return_item_issue_item",
        ),
        ForeignKeyConstraint(
            ["store_id", "bin_location_id"],
            ["bin_locations.store_id", "bin_locations.id"],
            ondelete="RESTRICT",
            name="return_item_bin_store",
        ),
        UniqueConstraint("stock_return_id", "line_number", name="stock_return_line_number"),
        UniqueConstraint("id", "item_id", name="stock_return_item_id_item"),
        CheckConstraint("line_number > 0", name="line_number_positive"),
        CheckConstraint("quantity_returned > 0", name="quantity_positive"),
        CheckConstraint("quantity_accepted >= 0", name="accepted_nonnegative"),
        CheckConstraint("quantity_accepted <= quantity_returned", name="accepted_within_returned"),
    )

    stock_return_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("stock_returns.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    stock_issue_item_id: Mapped[uuid.UUID | None] = mapped_column(index=True)
    line_number: Mapped[int] = mapped_column(Integer, nullable=False)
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
    quantity_returned: Mapped[Decimal] = mapped_column(Numeric(20, 6), nullable=False)
    quantity_accepted: Mapped[Decimal] = mapped_column(Numeric(20, 6), nullable=False)
    condition_notes: Mapped[str | None] = mapped_column(Text)


class StockTransfer(AuditedEntity):
    __tablename__ = "stock_transfers"
    __table_args__ = (
        UniqueConstraint("reference", name="stock_transfer_reference"),
        CheckConstraint("length(trim(status)) > 0", name="status_nonempty"),
    )

    reference: Mapped[str] = mapped_column(String(100), nullable=False)
    requested_by_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    status: Mapped[str] = mapped_column(String(32), nullable=False)
    requested_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    posted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    notes: Mapped[str | None] = mapped_column(Text)


class StockTransferItem(AuditedEntity):
    __tablename__ = "stock_transfer_items"
    __table_args__ = (
        ForeignKeyConstraint(
            ["from_store_id", "from_bin_location_id"],
            ["bin_locations.store_id", "bin_locations.id"],
            ondelete="RESTRICT",
            name="transfer_item_from_bin_store",
        ),
        ForeignKeyConstraint(
            ["to_store_id", "to_bin_location_id"],
            ["bin_locations.store_id", "bin_locations.id"],
            ondelete="RESTRICT",
            name="transfer_item_to_bin_store",
        ),
        UniqueConstraint("stock_transfer_id", "line_number", name="stock_transfer_line_number"),
        UniqueConstraint("id", "item_id", name="stock_transfer_item_id_item"),
        CheckConstraint("line_number > 0", name="line_number_positive"),
        CheckConstraint("quantity_transferred > 0", name="quantity_positive"),
    )

    stock_transfer_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("stock_transfers.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    line_number: Mapped[int] = mapped_column(Integer, nullable=False)
    item_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("items.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    from_store_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("stores.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    from_bin_location_id: Mapped[uuid.UUID | None] = mapped_column(index=True)
    to_store_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("stores.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    to_bin_location_id: Mapped[uuid.UUID | None] = mapped_column(index=True)
    quantity_transferred: Mapped[Decimal] = mapped_column(Numeric(20, 6), nullable=False)


class Stocktake(AuditedEntity):
    __tablename__ = "stocktakes"
    __table_args__ = (
        UniqueConstraint("id", "store_id", name="stocktake_id_store"),
        UniqueConstraint("reference", name="stocktake_reference"),
        CheckConstraint("length(trim(status)) > 0", name="status_nonempty"),
    )

    reference: Mapped[str] = mapped_column(String(100), nullable=False)
    store_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("stores.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    status: Mapped[str] = mapped_column(String(32), nullable=False)
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    notes: Mapped[str | None] = mapped_column(Text)


class StocktakeCategory(IdentifiedEntity):
    __tablename__ = "stocktake_categories"
    __table_args__ = (UniqueConstraint("stocktake_id", "category_id", name="stocktake_category"),)

    stocktake_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("stocktakes.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    category_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("categories.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )


class StocktakeCounter(IdentifiedEntity):
    __tablename__ = "stocktake_counters"
    __table_args__ = (UniqueConstraint("stocktake_id", "user_id", name="stocktake_counter"),)

    stocktake_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("stocktakes.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )


class StocktakeCount(AuditedEntity):
    __tablename__ = "stocktake_counts"
    __table_args__ = (
        ForeignKeyConstraint(
            ["stocktake_id", "store_id"],
            ["stocktakes.id", "stocktakes.store_id"],
            ondelete="RESTRICT",
            name="stocktake_count_parent_store",
        ),
        ForeignKeyConstraint(
            ["store_id", "bin_location_id"],
            ["bin_locations.store_id", "bin_locations.id"],
            ondelete="RESTRICT",
            name="stocktake_count_bin_store",
        ),
        CheckConstraint("quantity_expected >= 0", name="expected_nonnegative"),
        CheckConstraint("quantity_counted >= 0", name="counted_nonnegative"),
        CheckConstraint("quantity_verified >= 0", name="verified_nonnegative"),
        Index(
            "uq_stocktake_count_without_bin",
            "stocktake_id",
            "item_id",
            unique=True,
            postgresql_where=text("bin_location_id IS NULL"),
            sqlite_where=text("bin_location_id IS NULL"),
        ),
        Index(
            "uq_stocktake_count_with_bin",
            "stocktake_id",
            "item_id",
            "bin_location_id",
            unique=True,
            postgresql_where=text("bin_location_id IS NOT NULL"),
            sqlite_where=text("bin_location_id IS NOT NULL"),
        ),
    )

    stocktake_id: Mapped[uuid.UUID] = mapped_column(nullable=False, index=True)
    store_id: Mapped[uuid.UUID] = mapped_column(nullable=False, index=True)
    item_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("items.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    bin_location_id: Mapped[uuid.UUID | None] = mapped_column(index=True)
    quantity_expected: Mapped[Decimal] = mapped_column(Numeric(20, 6), nullable=False)
    quantity_counted: Mapped[Decimal | None] = mapped_column(Numeric(20, 6))
    counted_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"),
        index=True,
    )
    assigned_counter_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"),
        index=True,
    )
    counted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    quantity_verified: Mapped[Decimal | None] = mapped_column(Numeric(20, 6))
    verified_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"),
        index=True,
    )
    verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    verification_notes: Mapped[str | None] = mapped_column(Text)
    notes: Mapped[str | None] = mapped_column(Text)


class StockAdjustment(AuditedEntity):
    __tablename__ = "stock_adjustments"
    __table_args__ = (
        ForeignKeyConstraint(
            ["store_id", "bin_location_id"],
            ["bin_locations.store_id", "bin_locations.id"],
            ondelete="RESTRICT",
            name="adjustment_bin_store",
        ),
        CheckConstraint("quantity_delta <> 0", name="quantity_nonzero"),
        CheckConstraint("length(trim(status)) > 0", name="status_nonempty"),
        CheckConstraint(
            "previous_balance IS NULL OR previous_balance >= 0",
            name="previous_balance_nonnegative",
        ),
        CheckConstraint(
            "proposed_balance IS NULL OR proposed_balance >= 0",
            name="proposed_balance_nonnegative",
        ),
        CheckConstraint(
            "previous_balance IS NULL OR proposed_balance IS NULL OR "
            "quantity_delta = proposed_balance - previous_balance",
            name="proposed_balance_matches_delta",
        ),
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
    quantity_delta: Mapped[Decimal] = mapped_column(Numeric(20, 6), nullable=False)
    previous_balance: Mapped[Decimal | None] = mapped_column(Numeric(20, 6))
    proposed_balance: Mapped[Decimal | None] = mapped_column(Numeric(20, 6))
    reason: Mapped[str] = mapped_column(Text, nullable=False)
    notes: Mapped[str | None] = mapped_column(Text)
    supporting_document: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(32), nullable=False)
    approved_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"),
        index=True,
    )
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    approval_comments: Mapped[str | None] = mapped_column(Text)
    posted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class StockTransaction(ImmutableAuditedEntity):
    __tablename__ = "stock_transactions"
    __table_args__ = (
        ForeignKeyConstraint(
            ["store_id", "bin_location_id"],
            ["bin_locations.store_id", "bin_locations.id"],
            ondelete="RESTRICT",
            name="transaction_bin_store",
        ),
        CheckConstraint(
            "movement_type IN ('receipt', 'issue', 'return', 'transfer', 'adjustment', 'disposal')",
            name="movement_type_valid",
        ),
        CheckConstraint("quantity_delta <> 0", name="quantity_nonzero"),
        CheckConstraint("previous_balance >= 0", name="previous_balance_nonnegative"),
        CheckConstraint("new_balance >= 0", name="new_balance_nonnegative"),
        CheckConstraint("length(trim(reference_number)) > 0", name="reference_nonempty"),
        CheckConstraint(
            "(CASE WHEN goods_received_item_id IS NOT NULL THEN 1 ELSE 0 END + "
            "CASE WHEN stock_issue_item_id IS NOT NULL THEN 1 ELSE 0 END + "
            "CASE WHEN stock_return_item_id IS NOT NULL THEN 1 ELSE 0 END + "
            "CASE WHEN stock_transfer_item_id IS NOT NULL THEN 1 ELSE 0 END + "
            "CASE WHEN stock_adjustment_id IS NOT NULL THEN 1 ELSE 0 END + "
            "CASE WHEN disposal_item_id IS NOT NULL THEN 1 ELSE 0 END) = 1",
            name="exactly_one_source",
        ),
        CheckConstraint(
            "(goods_received_item_id IS NULL OR movement_type = 'receipt') AND "
            "(stock_issue_item_id IS NULL OR movement_type = 'issue') AND "
            "(stock_return_item_id IS NULL OR movement_type = 'return') AND "
            "(stock_transfer_item_id IS NULL OR movement_type = 'transfer') AND "
            "(stock_adjustment_id IS NULL OR movement_type = 'adjustment') AND "
            "(disposal_item_id IS NULL OR movement_type = 'disposal')",
            name="source_matches_movement",
        ),
        CheckConstraint(
            "(movement_type <> 'receipt' OR quantity_delta > 0) AND "
            "(movement_type <> 'issue' OR quantity_delta < 0) AND "
            "(movement_type <> 'disposal' OR quantity_delta < 0)",
            name="movement_sign",
        ),
        CheckConstraint(
            "(stock_transfer_item_id IS NULL AND transfer_direction IS NULL) OR "
            "(stock_transfer_item_id IS NOT NULL AND transfer_direction IN ('out', 'in'))",
            name="transfer_direction",
        ),
        CheckConstraint(
            "(movement_type <> 'transfer' OR "
            "(transfer_direction = 'out' AND quantity_delta < 0) OR "
            "(transfer_direction = 'in' AND quantity_delta > 0))",
            name="transfer_sign",
        ),
        Index(
            "uq_stock_txn_grn_item",
            "goods_received_item_id",
            unique=True,
            postgresql_where=text("goods_received_item_id IS NOT NULL"),
            sqlite_where=text("goods_received_item_id IS NOT NULL"),
        ),
        Index(
            "uq_stock_txn_issue_item",
            "stock_issue_item_id",
            unique=True,
            postgresql_where=text("stock_issue_item_id IS NOT NULL"),
            sqlite_where=text("stock_issue_item_id IS NOT NULL"),
        ),
        Index(
            "uq_stock_txn_return_item",
            "stock_return_item_id",
            unique=True,
            postgresql_where=text("stock_return_item_id IS NOT NULL"),
            sqlite_where=text("stock_return_item_id IS NOT NULL"),
        ),
        Index(
            "uq_stock_txn_adjustment",
            "stock_adjustment_id",
            unique=True,
            postgresql_where=text("stock_adjustment_id IS NOT NULL"),
            sqlite_where=text("stock_adjustment_id IS NOT NULL"),
        ),
        Index(
            "uq_stock_txn_disposal_item",
            "disposal_item_id",
            unique=True,
            postgresql_where=text("disposal_item_id IS NOT NULL"),
            sqlite_where=text("disposal_item_id IS NOT NULL"),
        ),
        Index(
            "uq_stock_txn_transfer_side",
            "stock_transfer_item_id",
            "transfer_direction",
            unique=True,
            postgresql_where=text("stock_transfer_item_id IS NOT NULL"),
            sqlite_where=text("stock_transfer_item_id IS NOT NULL"),
        ),
        Index("ix_stock_transactions_item_created", "item_id", "created_at"),
        Index("ix_stock_transactions_store_created", "store_id", "created_at"),
    )

    movement_type: Mapped[str] = mapped_column(String(24), nullable=False)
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
    quantity_delta: Mapped[Decimal] = mapped_column(Numeric(20, 6), nullable=False)
    previous_balance: Mapped[Decimal] = mapped_column(
        Numeric(20, 6), nullable=False, server_default=FetchedValue()
    )
    new_balance: Mapped[Decimal] = mapped_column(
        Numeric(20, 6), nullable=False, server_default=FetchedValue()
    )
    reference_number: Mapped[str] = mapped_column(
        String(100), nullable=False, server_default=FetchedValue()
    )
    goods_received_item_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("goods_received_items.id", ondelete="RESTRICT"),
        index=True,
    )
    stock_issue_item_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("stock_issue_items.id", ondelete="RESTRICT"),
        index=True,
    )
    stock_return_item_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("stock_return_items.id", ondelete="RESTRICT"),
        index=True,
    )
    stock_transfer_item_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("stock_transfer_items.id", ondelete="RESTRICT"),
        index=True,
    )
    stock_adjustment_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("stock_adjustments.id", ondelete="RESTRICT"),
        index=True,
    )
    disposal_item_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("disposal_items.id", ondelete="RESTRICT"),
        index=True,
    )
    transfer_direction: Mapped[str | None] = mapped_column(String(8))
    note: Mapped[str | None] = mapped_column(Text)
