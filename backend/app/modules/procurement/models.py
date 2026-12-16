from __future__ import annotations

import uuid
from datetime import date, datetime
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
from sqlalchemy.orm import Mapped, mapped_column

from app.db.model_base import AuditedEntity, CreatedEntity


class Supplier(AuditedEntity):
    __tablename__ = "suppliers"
    __table_args__ = (
        UniqueConstraint("code", name="supplier_code"),
        CheckConstraint("length(trim(code)) > 0", name="code_nonempty"),
    )

    code: Mapped[str] = mapped_column(String(100), nullable=False)
    name: Mapped[str] = mapped_column(String(250), nullable=False)
    contact_name: Mapped[str | None] = mapped_column(String(200))
    email: Mapped[str | None] = mapped_column(String(320))
    phone: Mapped[str | None] = mapped_column(String(50))
    address: Mapped[str | None] = mapped_column(Text)
    is_active: Mapped[bool] = mapped_column(default=True, nullable=False, server_default="true")


class PurchaseRequest(AuditedEntity):
    __tablename__ = "purchase_requests"
    __table_args__ = (
        UniqueConstraint("reference", name="purchase_request_reference"),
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
    notes: Mapped[str | None] = mapped_column(Text)


class PurchaseRequestItem(AuditedEntity):
    __tablename__ = "purchase_request_items"
    __table_args__ = (
        UniqueConstraint("purchase_request_id", "line_number", name="purchase_request_line_number"),
        CheckConstraint("line_number > 0", name="line_number_positive"),
        CheckConstraint("quantity_requested > 0", name="quantity_positive"),
        CheckConstraint(
            "estimated_unit_price IS NULL OR estimated_unit_price >= 0", name="price_nonnegative"
        ),
        CheckConstraint(
            "(estimated_unit_price IS NULL AND currency_code IS NULL) OR "
            "(estimated_unit_price IS NOT NULL AND currency_code IS NOT NULL)",
            name="price_currency_together",
        ),
        CheckConstraint(
            "currency_code IS NULL OR length(trim(currency_code)) > 0",
            name="currency_nonempty",
        ),
        CheckConstraint("length(trim(description)) > 0", name="description_nonempty"),
    )

    purchase_request_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("purchase_requests.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    line_number: Mapped[int] = mapped_column(Integer, nullable=False)
    item_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("items.id", ondelete="RESTRICT"),
        index=True,
    )
    description: Mapped[str] = mapped_column(String(500), nullable=False)
    quantity_requested: Mapped[Decimal] = mapped_column(Numeric(20, 6), nullable=False)
    estimated_unit_price: Mapped[Decimal | None] = mapped_column(Numeric(20, 6))
    currency_code: Mapped[str | None] = mapped_column(String(20))
    notes: Mapped[str | None] = mapped_column(Text)


class PurchaseRequestApproval(CreatedEntity):
    __tablename__ = "purchase_request_approvals"
    __table_args__ = (
        CheckConstraint("decision IN ('Approved', 'Rejected')", name="decision_valid"),
    )

    purchase_request_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("purchase_requests.id", ondelete="RESTRICT"),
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


class SupplierQuotation(AuditedEntity):
    __tablename__ = "supplier_quotations"
    __table_args__ = (
        UniqueConstraint(
            "purchase_request_id",
            "supplier_id",
            "quote_reference",
            name="supplier_quotation_reference",
        ),
        CheckConstraint("length(trim(quote_reference)) > 0", name="reference_nonempty"),
        CheckConstraint("total_amount IS NULL OR total_amount >= 0", name="total_nonnegative"),
    )

    purchase_request_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("purchase_requests.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    supplier_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("suppliers.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    quote_reference: Mapped[str] = mapped_column(String(150), nullable=False)
    received_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    valid_until: Mapped[date | None] = mapped_column()
    currency_code: Mapped[str] = mapped_column(String(20), nullable=False)
    total_amount: Mapped[Decimal | None] = mapped_column(Numeric(20, 6))
    document_reference: Mapped[str | None] = mapped_column(String(1000))
    notes: Mapped[str | None] = mapped_column(Text)


class SupplierQuotationItem(AuditedEntity):
    __tablename__ = "supplier_quotation_items"
    __table_args__ = (
        UniqueConstraint(
            "supplier_quotation_id",
            "line_number",
            name="supplier_quotation_line_number",
        ),
        CheckConstraint("line_number > 0", name="line_number_positive"),
        CheckConstraint("quantity_quoted > 0", name="quantity_positive"),
        CheckConstraint("unit_price >= 0", name="unit_price_nonnegative"),
        CheckConstraint("length(trim(description)) > 0", name="description_nonempty"),
    )

    supplier_quotation_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("supplier_quotations.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    purchase_request_item_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("purchase_request_items.id", ondelete="RESTRICT"),
        index=True,
    )
    line_number: Mapped[int] = mapped_column(Integer, nullable=False)
    description: Mapped[str] = mapped_column(String(500), nullable=False)
    quantity_quoted: Mapped[Decimal] = mapped_column(Numeric(20, 6), nullable=False)
    unit_price: Mapped[Decimal] = mapped_column(Numeric(20, 6), nullable=False)
    currency_code: Mapped[str] = mapped_column(String(20), nullable=False)
    notes: Mapped[str | None] = mapped_column(Text)


class PurchaseOrder(AuditedEntity):
    __tablename__ = "purchase_orders"
    __table_args__ = (
        UniqueConstraint("reference", name="purchase_order_reference"),
        CheckConstraint("length(trim(status)) > 0", name="status_nonempty"),
    )

    reference: Mapped[str] = mapped_column(String(100), nullable=False)
    supplier_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("suppliers.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    purchase_request_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("purchase_requests.id", ondelete="RESTRICT"),
        index=True,
    )
    supplier_quotation_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("supplier_quotations.id", ondelete="RESTRICT"),
        index=True,
    )
    status: Mapped[str] = mapped_column(String(32), nullable=False)
    ordered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    notes: Mapped[str | None] = mapped_column(Text)


class PurchaseOrderItem(AuditedEntity):
    __tablename__ = "purchase_order_items"
    __table_args__ = (
        UniqueConstraint("purchase_order_id", "line_number", name="purchase_order_line_number"),
        CheckConstraint("line_number > 0", name="line_number_positive"),
        CheckConstraint("quantity_ordered > 0", name="quantity_positive"),
        CheckConstraint(
            "unit_price IS NULL OR unit_price >= 0",
            name="unit_price_nonnegative",
        ),
        CheckConstraint(
            "(unit_price IS NULL AND currency_code IS NULL) OR "
            "(unit_price IS NOT NULL AND currency_code IS NOT NULL)",
            name="price_currency_together",
        ),
        CheckConstraint(
            "currency_code IS NULL OR length(trim(currency_code)) > 0",
            name="currency_nonempty",
        ),
        CheckConstraint("length(trim(description)) > 0", name="description_nonempty"),
    )

    purchase_order_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("purchase_orders.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    line_number: Mapped[int] = mapped_column(Integer, nullable=False)
    purchase_request_item_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("purchase_request_items.id", ondelete="RESTRICT"),
        index=True,
    )
    item_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("items.id", ondelete="RESTRICT"),
        index=True,
    )
    description: Mapped[str] = mapped_column(String(500), nullable=False)
    quantity_ordered: Mapped[Decimal] = mapped_column(Numeric(20, 6), nullable=False)
    unit_price: Mapped[Decimal | None] = mapped_column(Numeric(20, 6))
    currency_code: Mapped[str | None] = mapped_column(String(20))
    notes: Mapped[str | None] = mapped_column(Text)


class GoodsReceivedNote(AuditedEntity):
    __tablename__ = "goods_received_notes"
    __table_args__ = (
        UniqueConstraint("reference", name="goods_received_note_reference"),
        UniqueConstraint("id", "receiving_store_id", name="grn_id_store"),
        CheckConstraint("length(trim(status)) > 0", name="status_nonempty"),
    )

    reference: Mapped[str] = mapped_column(String(100), nullable=False)
    supplier_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("suppliers.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    purchase_order_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("purchase_orders.id", ondelete="RESTRICT"),
        index=True,
    )
    receiving_store_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("stores.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    received_by_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    status: Mapped[str] = mapped_column(String(32), nullable=False)
    received_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    posted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    supplier_document_reference: Mapped[str | None] = mapped_column(String(150))
    notes: Mapped[str | None] = mapped_column(Text)


class GoodsReceivedItem(AuditedEntity):
    __tablename__ = "goods_received_items"
    __table_args__ = (
        ForeignKeyConstraint(
            ["goods_received_note_id", "receiving_store_id"],
            ["goods_received_notes.id", "goods_received_notes.receiving_store_id"],
            ondelete="RESTRICT",
            name="grn_item_note_store",
        ),
        ForeignKeyConstraint(
            ["receiving_store_id", "bin_location_id"],
            ["bin_locations.store_id", "bin_locations.id"],
            ondelete="RESTRICT",
            name="grn_item_bin_store",
        ),
        UniqueConstraint("goods_received_note_id", "line_number", name="grn_line_number"),
        UniqueConstraint("id", "item_id", name="grn_item_id_item"),
        CheckConstraint("line_number > 0", name="line_number_positive"),
        CheckConstraint("quantity_delivered >= 0", name="delivered_nonnegative"),
        CheckConstraint(
            "quantity_ordered IS NULL OR quantity_ordered > 0",
            name="ordered_positive",
        ),
        CheckConstraint(
            "quantity_ordered IS NULL OR quantity_delivered + quantity_missing <= quantity_ordered",
            name="received_and_missing_within_ordered",
        ),
        CheckConstraint("quantity_missing >= 0", name="missing_nonnegative"),
        CheckConstraint("quantity_accepted >= 0", name="accepted_nonnegative"),
        CheckConstraint("quantity_rejected >= 0", name="rejected_nonnegative"),
        CheckConstraint(
            "quantity_accepted + quantity_rejected <= quantity_delivered",
            name="accepted_rejected_within_delivered",
        ),
    )

    goods_received_note_id: Mapped[uuid.UUID] = mapped_column(nullable=False, index=True)
    line_number: Mapped[int] = mapped_column(Integer, nullable=False)
    item_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("items.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    purchase_order_item_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey(
            "purchase_order_items.id",
            ondelete="RESTRICT",
            name="fk_gr_items_po_item_po_items",
        ),
        index=True,
    )
    description: Mapped[str | None] = mapped_column(String(500))
    receiving_store_id: Mapped[uuid.UUID] = mapped_column(nullable=False, index=True)
    bin_location_id: Mapped[uuid.UUID | None] = mapped_column(index=True)
    quantity_ordered: Mapped[Decimal | None] = mapped_column(Numeric(20, 6))
    quantity_delivered: Mapped[Decimal] = mapped_column(Numeric(20, 6), nullable=False)
    quantity_accepted: Mapped[Decimal] = mapped_column(Numeric(20, 6), nullable=False)
    quantity_rejected: Mapped[Decimal] = mapped_column(Numeric(20, 6), nullable=False)
    quantity_missing: Mapped[Decimal] = mapped_column(
        Numeric(20, 6), nullable=False, default=Decimal("0"), server_default="0"
    )
    condition_notes: Mapped[str | None] = mapped_column(Text)
