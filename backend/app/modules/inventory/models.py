from __future__ import annotations

import uuid
from datetime import date
from decimal import Decimal

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    Uuid,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.model_base import AuditedEntity, MutableEntity


class Category(MutableEntity):
    __tablename__ = "categories"
    __table_args__ = (
        UniqueConstraint("code", name="category_code"),
        CheckConstraint("length(trim(code)) > 0", name="code_nonempty"),
    )

    code: Mapped[str] = mapped_column(String(100), nullable=False)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    is_active: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default="true"
    )
    parent_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("categories.id", ondelete="RESTRICT"),
        index=True,
    )


class Unit(MutableEntity):
    __tablename__ = "units"
    __table_args__ = (
        UniqueConstraint("code", name="unit_code"),
        CheckConstraint("length(trim(code)) > 0", name="code_nonempty"),
    )

    code: Mapped[str] = mapped_column(String(50), nullable=False)
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    symbol: Mapped[str | None] = mapped_column(String(30))
    is_active: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default="true"
    )


class Item(AuditedEntity):
    __tablename__ = "items"
    __table_args__ = (
        CheckConstraint("length(trim(part_number)) > 0", name="part_number_nonempty"),
        CheckConstraint("part_number = trim(part_number)", name="part_number_trimmed"),
        CheckConstraint("minimum_stock_level >= 0", name="minimum_stock_nonnegative"),
        CheckConstraint(
            "maximum_stock_level IS NULL OR maximum_stock_level >= minimum_stock_level",
            name="maximum_stock_not_below_minimum",
        ),
        Index("uq_items_part_number_ci", text("lower(part_number)"), unique=True),
    )

    part_number: Mapped[str] = mapped_column(String(100), nullable=False)
    name: Mapped[str] = mapped_column(String(300), nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    category_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("categories.id", ondelete="RESTRICT"),
        index=True,
    )
    unit_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("units.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    minimum_stock_level: Mapped[Decimal] = mapped_column(
        Numeric(20, 6), nullable=False, default=Decimal("0"), server_default="0"
    )
    maximum_stock_level: Mapped[Decimal | None] = mapped_column(Numeric(20, 6))
    expiry_date: Mapped[date | None] = mapped_column(Date)
    supplier_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("suppliers.id", ondelete="RESTRICT"),
        index=True,
    )
    is_active: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default="true"
    )


class Store(AuditedEntity):
    __tablename__ = "stores"
    __table_args__ = (
        UniqueConstraint("code", name="store_code"),
        CheckConstraint("length(trim(code)) > 0", name="code_nonempty"),
    )

    code: Mapped[str] = mapped_column(String(100), nullable=False)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    is_active: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default="true"
    )


class BinLocation(AuditedEntity):
    __tablename__ = "bin_locations"
    __table_args__ = (
        UniqueConstraint("store_id", "code", name="store_bin_code"),
        UniqueConstraint("store_id", "id", name="store_bin_id"),
        CheckConstraint("length(trim(code)) > 0", name="code_nonempty"),
    )

    store_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("stores.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    code: Mapped[str] = mapped_column(String(100), nullable=False)
    name: Mapped[str | None] = mapped_column(String(200))
    is_active: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default="true"
    )
    is_quarantine: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false"
    )


class StockBalance(AuditedEntity):
    __tablename__ = "stock_balances"
    __table_args__ = (
        ForeignKeyConstraint(
            ["store_id", "bin_location_id"],
            ["bin_locations.store_id", "bin_locations.id"],
            ondelete="RESTRICT",
            name="balance_bin_store",
        ),
        CheckConstraint("quantity_on_hand >= 0", name="quantity_nonnegative"),
        Index(
            "uq_stock_balances_item_store_without_bin",
            "item_id",
            "store_id",
            unique=True,
            postgresql_where=text("bin_location_id IS NULL"),
            sqlite_where=text("bin_location_id IS NULL"),
        ),
        Index(
            "uq_stock_balances_item_store_bin",
            "item_id",
            "store_id",
            "bin_location_id",
            unique=True,
            postgresql_where=text("bin_location_id IS NOT NULL"),
            sqlite_where=text("bin_location_id IS NOT NULL"),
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
    bin_location_id: Mapped[uuid.UUID | None] = mapped_column(Uuid(as_uuid=True), index=True)
    quantity_on_hand: Mapped[Decimal] = mapped_column(Numeric(20, 6), nullable=False)
