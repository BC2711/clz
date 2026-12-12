"""Add purchasing quotations/approvals and stock return/disposal metadata.

Revision ID: 20261209_0006
Revises: 20261209_0005
"""

import uuid
from collections.abc import Sequence
from datetime import UTC, datetime

import sqlalchemy as sa

from alembic import op

revision: str = "20261209_0006"
down_revision: str | None = "20261209_0005"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_PERMISSIONS = {
    "suppliers:manage": "Register and update suppliers.",
    "purchase_orders:read": "View purchase orders and commitments.",
    "quarantine:manage": "Quarantine and inspect stock.",
    "disposals:manage": "Prepare and post approved stock disposals.",
    "disposals:approve": "Approve or reject stock disposals.",
}
_GRANTS = {
    "procurement": ("suppliers:manage", "purchase_orders:read"),
    "finance": ("purchase_orders:read",),
    "stores": ("quarantine:manage", "disposals:manage"),
    "system_administrator": ("disposals:approve",),
}


def _stable_id(kind: str, code: str) -> uuid.UUID:
    return uuid.uuid5(uuid.NAMESPACE_URL, f"clz-stores:{kind}:{code}")


def upgrade() -> None:
    op.create_table(
        "purchase_request_approvals",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("purchase_request_id", sa.Uuid(), nullable=False),
        sa.Column("approver_id", sa.Uuid(), nullable=False),
        sa.Column("decision", sa.String(length=32), nullable=False),
        sa.Column("decided_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("comments", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint("decision IN ('Approved', 'Rejected')", name=op.f("ck_purchase_request_approvals_decision_valid")),
        sa.ForeignKeyConstraint(
            ["approver_id"],
            ["users.id"],
            name=op.f("fk_purchase_request_approvals_approver_id_users"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["purchase_request_id"],
            ["purchase_requests.id"],
            name=op.f("fk_purchase_request_approvals_purchase_request_id_purchase_requests"),
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_purchase_request_approvals")),
    )
    op.create_index(
        op.f("ix_purchase_request_approvals_approver_id"),
        "purchase_request_approvals",
        ["approver_id"],
    )
    op.create_index(
        op.f("ix_purchase_request_approvals_purchase_request_id"),
        "purchase_request_approvals",
        ["purchase_request_id"],
    )

    op.create_table(
        "supplier_quotations",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("purchase_request_id", sa.Uuid(), nullable=False),
        sa.Column("supplier_id", sa.Uuid(), nullable=False),
        sa.Column("quote_reference", sa.String(length=150), nullable=False),
        sa.Column("received_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("valid_until", sa.Date(), nullable=True),
        sa.Column("currency_code", sa.String(length=20), nullable=False),
        sa.Column("total_amount", sa.Numeric(precision=20, scale=6), nullable=True),
        sa.Column("document_reference", sa.String(length=1000), nullable=True),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("created_by_id", sa.Uuid(), nullable=True),
        sa.Column("updated_by_id", sa.Uuid(), nullable=True),
        sa.CheckConstraint("length(trim(quote_reference)) > 0", name=op.f("ck_supplier_quotations_reference_nonempty")),
        sa.CheckConstraint("total_amount IS NULL OR total_amount >= 0", name=op.f("ck_supplier_quotations_total_nonnegative")),
        sa.ForeignKeyConstraint(
            ["created_by_id"],
            ["users.id"],
            name=op.f("fk_supplier_quotations_created_by_id_users"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["purchase_request_id"],
            ["purchase_requests.id"],
            name=op.f("fk_supplier_quotations_purchase_request_id_purchase_requests"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["supplier_id"],
            ["suppliers.id"],
            name=op.f("fk_supplier_quotations_supplier_id_suppliers"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["updated_by_id"],
            ["users.id"],
            name=op.f("fk_supplier_quotations_updated_by_id_users"),
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_supplier_quotations")),
        sa.UniqueConstraint(
            "purchase_request_id",
            "supplier_id",
            "quote_reference",
            name="supplier_quotation_reference",
        ),
    )
    for column in ("created_by_id", "purchase_request_id", "supplier_id", "updated_by_id"):
        op.create_index(
            op.f(f"ix_supplier_quotations_{column}"),
            "supplier_quotations",
            [column],
        )

    op.create_table(
        "supplier_quotation_items",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("supplier_quotation_id", sa.Uuid(), nullable=False),
        sa.Column("purchase_request_item_id", sa.Uuid(), nullable=True),
        sa.Column("line_number", sa.Integer(), nullable=False),
        sa.Column("description", sa.String(length=500), nullable=False),
        sa.Column("quantity_quoted", sa.Numeric(precision=20, scale=6), nullable=False),
        sa.Column("unit_price", sa.Numeric(precision=20, scale=6), nullable=False),
        sa.Column("currency_code", sa.String(length=20), nullable=False),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("created_by_id", sa.Uuid(), nullable=True),
        sa.Column("updated_by_id", sa.Uuid(), nullable=True),
        sa.CheckConstraint("line_number > 0", name=op.f("ck_supplier_quotation_items_line_number_positive")),
        sa.CheckConstraint("quantity_quoted > 0", name=op.f("ck_supplier_quotation_items_quantity_positive")),
        sa.CheckConstraint("unit_price >= 0", name=op.f("ck_supplier_quotation_items_unit_price_nonnegative")),
        sa.CheckConstraint("length(trim(description)) > 0", name=op.f("ck_supplier_quotation_items_description_nonempty")),
        sa.ForeignKeyConstraint(
            ["created_by_id"],
            ["users.id"],
            name=op.f("fk_supplier_quotation_items_created_by_id_users"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["purchase_request_item_id"],
            ["purchase_request_items.id"],
            name=op.f("fk_supplier_quotation_items_purchase_request_item_id_purchase_request_items"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["supplier_quotation_id"],
            ["supplier_quotations.id"],
            name=op.f("fk_supplier_quotation_items_supplier_quotation_id_supplier_quotations"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["updated_by_id"],
            ["users.id"],
            name=op.f("fk_supplier_quotation_items_updated_by_id_users"),
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_supplier_quotation_items")),
        sa.UniqueConstraint("supplier_quotation_id", "line_number", name="supplier_quotation_line_number"),
    )
    for column in (
        "created_by_id",
        "purchase_request_item_id",
        "supplier_quotation_id",
        "updated_by_id",
    ):
        op.create_index(
            op.f(f"ix_supplier_quotation_items_{column}"),
            "supplier_quotation_items",
            [column],
        )

    op.add_column("purchase_orders", sa.Column("supplier_quotation_id", sa.Uuid(), nullable=True))
    op.create_foreign_key(
        op.f("fk_purchase_orders_supplier_quotation_id_supplier_quotations"),
        "purchase_orders",
        "supplier_quotations",
        ["supplier_quotation_id"],
        ["id"],
        ondelete="RESTRICT",
    )
    op.create_index(
        op.f("ix_purchase_orders_supplier_quotation_id"),
        "purchase_orders",
        ["supplier_quotation_id"],
    )
    op.add_column(
        "purchase_order_items",
        sa.Column("purchase_request_item_id", sa.Uuid(), nullable=True),
    )
    op.create_foreign_key(
        op.f("fk_purchase_order_items_purchase_request_item_id_purchase_request_items"),
        "purchase_order_items",
        "purchase_request_items",
        ["purchase_request_item_id"],
        ["id"],
        ondelete="RESTRICT",
    )
    op.create_index(
        op.f("ix_purchase_order_items_purchase_request_item_id"),
        "purchase_order_items",
        ["purchase_request_item_id"],
    )

    op.add_column("quarantine_records", sa.Column("source_store_id", sa.Uuid(), nullable=True))
    op.add_column("quarantine_records", sa.Column("source_bin_location_id", sa.Uuid(), nullable=True))
    op.add_column("quarantine_records", sa.Column("stock_transfer_id", sa.Uuid(), nullable=True))
    op.add_column(
        "quarantine_records",
        sa.Column("quantity_disposed", sa.Numeric(precision=20, scale=6), server_default="0", nullable=False),
    )
    op.add_column("quarantine_records", sa.Column("condition", sa.Text(), nullable=True))
    op.add_column("quarantine_records", sa.Column("inspected_by_id", sa.Uuid(), nullable=True))
    op.add_column("quarantine_records", sa.Column("inspected_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("quarantine_records", sa.Column("inspection_findings", sa.Text(), nullable=True))
    op.add_column("quarantine_records", sa.Column("recommendation", sa.Text(), nullable=True))
    op.create_foreign_key(
        "fk_quarantine_records_source_store_id_stores",
        "quarantine_records",
        "stores",
        ["source_store_id"],
        ["id"],
        ondelete="RESTRICT",
    )
    op.create_foreign_key(
        "fk_quarantine_records_source_bin_store",
        "quarantine_records",
        "bin_locations",
        ["source_store_id", "source_bin_location_id"],
        ["store_id", "id"],
        ondelete="RESTRICT",
    )
    op.create_foreign_key(
        "fk_quarantine_records_stock_transfer_id_stock_transfers",
        "quarantine_records",
        "stock_transfers",
        ["stock_transfer_id"],
        ["id"],
        ondelete="RESTRICT",
    )
    op.create_foreign_key(
        "fk_quarantine_records_inspected_by_id_users",
        "quarantine_records",
        "users",
        ["inspected_by_id"],
        ["id"],
        ondelete="RESTRICT",
    )
    op.create_unique_constraint(
        "quarantine_transfer",
        "quarantine_records",
        ["stock_transfer_id"],
    )
    for column in ("source_store_id", "source_bin_location_id", "stock_transfer_id", "inspected_by_id"):
        op.create_index(
            op.f(f"ix_quarantine_records_{column}"),
            "quarantine_records",
            [column],
        )
    op.create_check_constraint(
        op.f("ck_quarantine_records_quantity_disposed_nonnegative"),
        "quarantine_records",
        "quantity_disposed >= 0",
    )
    op.create_check_constraint(
        op.f("ck_quarantine_records_quantity_disposed_within_quarantined"),
        "quarantine_records",
        "quantity_disposed <= quantity_quarantined",
    )

    op.add_column("disposal_requests", sa.Column("disposed_by_id", sa.Uuid(), nullable=True))
    op.add_column("disposal_requests", sa.Column("approved_by_id", sa.Uuid(), nullable=True))
    op.add_column("disposal_requests", sa.Column("approved_at", sa.DateTime(timezone=True), nullable=True))
    for column in ("disposed_by_id", "approved_by_id"):
        op.create_foreign_key(
            op.f(f"fk_disposal_requests_{column}_users"),
            "disposal_requests",
            "users",
            [column],
            ["id"],
            ondelete="RESTRICT",
        )
        op.create_index(
            op.f(f"ix_disposal_requests_{column}"),
            "disposal_requests",
            [column],
        )

    seeded_at = datetime.now(UTC)
    permissions = sa.table(
        "permissions",
        sa.column("id", sa.Uuid()),
        sa.column("code", sa.String()),
        sa.column("description", sa.Text()),
        sa.column("created_at", sa.DateTime(timezone=True)),
        sa.column("updated_at", sa.DateTime(timezone=True)),
    )
    op.bulk_insert(
        permissions,
        [
            {
                "id": _stable_id("permission", code),
                "code": code,
                "description": description,
                "created_at": seeded_at,
                "updated_at": seeded_at,
            }
            for code, description in _PERMISSIONS.items()
        ],
    )
    role_permissions = sa.table(
        "role_permissions",
        sa.column("id", sa.Uuid()),
        sa.column("role_id", sa.Uuid()),
        sa.column("permission_id", sa.Uuid()),
    )
    op.bulk_insert(
        role_permissions,
        [
            {
                "id": _stable_id("role-permission", f"{role_code}:{permission_code}"),
                "role_id": _stable_id("role", role_code),
                "permission_id": _stable_id("permission", permission_code),
            }
            for role_code, permission_codes in _GRANTS.items()
            for permission_code in permission_codes
        ],
    )


def downgrade() -> None:
    role_permissions = sa.table("role_permissions", sa.column("id", sa.Uuid()))
    op.execute(
        role_permissions.delete().where(
            role_permissions.c.id.in_(
                [
                    _stable_id("role-permission", f"{role_code}:{permission_code}")
                    for role_code, permission_codes in _GRANTS.items()
                    for permission_code in permission_codes
                ]
            )
        )
    )
    permissions = sa.table("permissions", sa.column("id", sa.Uuid()))
    op.execute(
        permissions.delete().where(
            permissions.c.id.in_([_stable_id("permission", code) for code in _PERMISSIONS])
        )
    )

    for column in ("disposed_by_id", "approved_by_id"):
        op.drop_index(op.f(f"ix_disposal_requests_{column}"), table_name="disposal_requests")
        op.drop_constraint(
            op.f(f"fk_disposal_requests_{column}_users"),
            "disposal_requests",
            type_="foreignkey",
        )
    op.drop_column("disposal_requests", "approved_at")
    op.drop_column("disposal_requests", "approved_by_id")
    op.drop_column("disposal_requests", "disposed_by_id")

    op.drop_constraint(
        op.f("ck_quarantine_records_quantity_disposed_within_quarantined"),
        "quarantine_records",
        type_="check",
    )
    op.drop_constraint(
        op.f("ck_quarantine_records_quantity_disposed_nonnegative"),
        "quarantine_records",
        type_="check",
    )
    for column in ("source_store_id", "source_bin_location_id", "stock_transfer_id", "inspected_by_id"):
        op.drop_index(op.f(f"ix_quarantine_records_{column}"), table_name="quarantine_records")
    op.drop_constraint("quarantine_transfer", "quarantine_records", type_="unique")
    op.drop_constraint(
        "fk_quarantine_records_inspected_by_id_users",
        "quarantine_records",
        type_="foreignkey",
    )
    op.drop_constraint(
        "fk_quarantine_records_stock_transfer_id_stock_transfers",
        "quarantine_records",
        type_="foreignkey",
    )
    op.drop_constraint(
        "fk_quarantine_records_source_bin_store",
        "quarantine_records",
        type_="foreignkey",
    )
    op.drop_constraint(
        "fk_quarantine_records_source_store_id_stores",
        "quarantine_records",
        type_="foreignkey",
    )
    for column in (
        "recommendation",
        "inspection_findings",
        "inspected_at",
        "inspected_by_id",
        "condition",
        "quantity_disposed",
        "stock_transfer_id",
        "source_bin_location_id",
        "source_store_id",
    ):
        op.drop_column("quarantine_records", column)

    op.drop_index(
        op.f("ix_purchase_order_items_purchase_request_item_id"),
        table_name="purchase_order_items",
    )
    op.drop_constraint(
        op.f("fk_purchase_order_items_purchase_request_item_id_purchase_request_items"),
        "purchase_order_items",
        type_="foreignkey",
    )
    op.drop_column("purchase_order_items", "purchase_request_item_id")
    op.drop_index(
        op.f("ix_purchase_orders_supplier_quotation_id"),
        table_name="purchase_orders",
    )
    op.drop_constraint(
        op.f("fk_purchase_orders_supplier_quotation_id_supplier_quotations"),
        "purchase_orders",
        type_="foreignkey",
    )
    op.drop_column("purchase_orders", "supplier_quotation_id")

    for column in (
        "created_by_id",
        "purchase_request_item_id",
        "supplier_quotation_id",
        "updated_by_id",
    ):
        op.drop_index(
            op.f(f"ix_supplier_quotation_items_{column}"),
            table_name="supplier_quotation_items",
        )
    op.drop_table("supplier_quotation_items")
    for column in ("created_by_id", "purchase_request_id", "supplier_id", "updated_by_id"):
        op.drop_index(op.f(f"ix_supplier_quotations_{column}"), table_name="supplier_quotations")
    op.drop_table("supplier_quotations")
    op.drop_index(
        op.f("ix_purchase_request_approvals_purchase_request_id"),
        table_name="purchase_request_approvals",
    )
    op.drop_index(
        op.f("ix_purchase_request_approvals_approver_id"),
        table_name="purchase_request_approvals",
    )
    op.drop_table("purchase_request_approvals")
