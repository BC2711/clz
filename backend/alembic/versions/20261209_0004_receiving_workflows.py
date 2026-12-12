"""Add receiving quantity snapshots and purchase-order item links.

Revision ID: 20261209_0004
Revises: 20261209_0003
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "20261209_0004"
down_revision: str | None = "20261209_0003"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.drop_constraint(
        op.f("ck_goods_received_items_delivered_positive"),
        "goods_received_items",
        type_="check",
    )
    op.create_check_constraint(
        op.f("ck_goods_received_items_delivered_nonnegative"),
        "goods_received_items",
        "quantity_delivered >= 0",
    )
    op.add_column(
        "goods_received_items",
        sa.Column("purchase_order_item_id", sa.Uuid(), nullable=True),
    )
    op.add_column(
        "goods_received_items",
        sa.Column("description", sa.String(length=500), nullable=True),
    )
    op.add_column(
        "goods_received_items",
        sa.Column("quantity_ordered", sa.Numeric(20, 6), nullable=True),
    )
    op.add_column(
        "goods_received_items",
        sa.Column(
            "quantity_missing",
            sa.Numeric(20, 6),
            server_default="0",
            nullable=False,
        ),
    )
    op.create_foreign_key(
        "fk_gr_items_po_item_po_items",
        "goods_received_items",
        "purchase_order_items",
        ["purchase_order_item_id"],
        ["id"],
        ondelete="RESTRICT",
    )
    op.create_index(
        "ix_goods_received_items_purchase_order_item_id",
        "goods_received_items",
        ["purchase_order_item_id"],
    )
    op.create_check_constraint(
        op.f("ck_goods_received_items_ordered_positive"),
        "goods_received_items",
        "quantity_ordered IS NULL OR quantity_ordered > 0",
    )
    op.create_check_constraint(
        op.f("ck_goods_received_items_missing_nonnegative"),
        "goods_received_items",
        "quantity_missing >= 0",
    )
    op.create_check_constraint(
        op.f("ck_goods_received_items_received_and_missing_within_ordered"),
        "goods_received_items",
        "quantity_ordered IS NULL OR quantity_delivered + quantity_missing <= quantity_ordered",
    )


def downgrade() -> None:
    op.drop_constraint(
        op.f("ck_goods_received_items_received_and_missing_within_ordered"),
        "goods_received_items",
        type_="check",
    )
    op.drop_constraint(
        op.f("ck_goods_received_items_missing_nonnegative"),
        "goods_received_items",
        type_="check",
    )
    op.drop_constraint(
        op.f("ck_goods_received_items_ordered_positive"),
        "goods_received_items",
        type_="check",
    )
    op.drop_index(
        "ix_goods_received_items_purchase_order_item_id",
        table_name="goods_received_items",
    )
    op.drop_constraint(
        "fk_gr_items_po_item_po_items",
        "goods_received_items",
        type_="foreignkey",
    )
    op.drop_column("goods_received_items", "quantity_missing")
    op.drop_column("goods_received_items", "quantity_ordered")
    op.drop_column("goods_received_items", "description")
    op.drop_column("goods_received_items", "purchase_order_item_id")
    op.drop_constraint(
        op.f("ck_goods_received_items_delivered_nonnegative"),
        "goods_received_items",
        type_="check",
    )
    op.create_check_constraint(
        op.f("ck_goods_received_items_delivered_positive"),
        "goods_received_items",
        "quantity_delivered > 0",
    )
