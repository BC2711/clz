"""Add stocktake assignment/verification and approved adjustments.

Revision ID: 20261209_0005
Revises: 20261209_0004
"""

import uuid
from collections.abc import Sequence
from datetime import UTC, datetime

import sqlalchemy as sa

from alembic import op

revision: str = "20261209_0005"
down_revision: str | None = "20261209_0004"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_PERMISSIONS = {
    "stocktakes:verify": "View and record stocktake verification counts.",
    "stock_adjustments:manage": "Prepare and post approved stock adjustments.",
    "stock_adjustments:approve": "Approve stock adjustment requests.",
}
_GRANTS = {
    "stores": ("stock_adjustments:manage",),
    "system_administrator": (
        "stocktakes:verify",
        "stock_adjustments:manage",
        "stock_adjustments:approve",
    ),
}


def _stable_id(kind: str, code: str) -> uuid.UUID:
    return uuid.uuid5(uuid.NAMESPACE_URL, f"clz-stores:{kind}:{code}")


def upgrade() -> None:
    op.alter_column("stocktake_counts", "quantity_counted", nullable=True)
    op.add_column(
        "stocktake_counts",
        sa.Column("assigned_counter_id", sa.Uuid(), nullable=True),
    )
    op.add_column(
        "stocktake_counts",
        sa.Column("quantity_verified", sa.Numeric(20, 6), nullable=True),
    )
    op.add_column(
        "stocktake_counts",
        sa.Column("verified_by_id", sa.Uuid(), nullable=True),
    )
    op.add_column(
        "stocktake_counts",
        sa.Column("verified_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "stocktake_counts",
        sa.Column("verification_notes", sa.Text(), nullable=True),
    )
    op.create_foreign_key(
        "fk_stocktake_counts_assigned_counter_users",
        "stocktake_counts",
        "users",
        ["assigned_counter_id"],
        ["id"],
        ondelete="RESTRICT",
    )
    op.create_foreign_key(
        "fk_stocktake_counts_verified_by_users",
        "stocktake_counts",
        "users",
        ["verified_by_id"],
        ["id"],
        ondelete="RESTRICT",
    )
    op.create_index(
        "ix_stocktake_counts_assigned_counter_id",
        "stocktake_counts",
        ["assigned_counter_id"],
    )
    op.create_index(
        "ix_stocktake_counts_verified_by_id",
        "stocktake_counts",
        ["verified_by_id"],
    )
    op.create_check_constraint(
        op.f("ck_stocktake_counts_verified_nonnegative"),
        "stocktake_counts",
        "quantity_verified >= 0",
    )

    op.create_table(
        "stocktake_categories",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("stocktake_id", sa.Uuid(), nullable=False),
        sa.Column("category_id", sa.Uuid(), nullable=False),
        sa.ForeignKeyConstraint(
            ["category_id"],
            ["categories.id"],
            name="fk_stocktake_categories_category_categories",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["stocktake_id"],
            ["stocktakes.id"],
            name="fk_stocktake_categories_stocktake_stocktakes",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_stocktake_categories")),
        sa.UniqueConstraint("stocktake_id", "category_id", name="stocktake_category"),
    )
    op.create_index(
        "ix_stocktake_categories_category_id",
        "stocktake_categories",
        ["category_id"],
    )
    op.create_index(
        "ix_stocktake_categories_stocktake_id",
        "stocktake_categories",
        ["stocktake_id"],
    )
    op.create_table(
        "stocktake_counters",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("stocktake_id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.ForeignKeyConstraint(
            ["stocktake_id"],
            ["stocktakes.id"],
            name="fk_stocktake_counters_stocktake_stocktakes",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name="fk_stocktake_counters_user_users",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_stocktake_counters")),
        sa.UniqueConstraint("stocktake_id", "user_id", name="stocktake_counter"),
    )
    op.create_index(
        "ix_stocktake_counters_stocktake_id",
        "stocktake_counters",
        ["stocktake_id"],
    )
    op.create_index(
        "ix_stocktake_counters_user_id",
        "stocktake_counters",
        ["user_id"],
    )

    op.add_column(
        "stock_adjustments",
        sa.Column("previous_balance", sa.Numeric(20, 6), nullable=True),
    )
    op.add_column(
        "stock_adjustments",
        sa.Column("proposed_balance", sa.Numeric(20, 6), nullable=True),
    )
    op.add_column("stock_adjustments", sa.Column("notes", sa.Text(), nullable=True))
    op.add_column(
        "stock_adjustments",
        sa.Column("supporting_document", sa.Text(), nullable=True),
    )
    op.add_column(
        "stock_adjustments",
        sa.Column("approved_by_id", sa.Uuid(), nullable=True),
    )
    op.add_column(
        "stock_adjustments",
        sa.Column("approved_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "stock_adjustments",
        sa.Column("approval_comments", sa.Text(), nullable=True),
    )
    op.create_foreign_key(
        "fk_stock_adjustments_approved_by_users",
        "stock_adjustments",
        "users",
        ["approved_by_id"],
        ["id"],
        ondelete="RESTRICT",
    )
    op.create_index(
        "ix_stock_adjustments_approved_by_id",
        "stock_adjustments",
        ["approved_by_id"],
    )
    op.create_check_constraint(
        op.f("ck_stock_adjustments_previous_balance_nonnegative"),
        "stock_adjustments",
        "previous_balance IS NULL OR previous_balance >= 0",
    )
    op.create_check_constraint(
        op.f("ck_stock_adjustments_proposed_balance_nonnegative"),
        "stock_adjustments",
        "proposed_balance IS NULL OR proposed_balance >= 0",
    )
    op.create_check_constraint(
        op.f("ck_stock_adjustments_proposed_balance_matches_delta"),
        "stock_adjustments",
        "previous_balance IS NULL OR proposed_balance IS NULL OR "
        "quantity_delta = proposed_balance - previous_balance",
    )
    op.execute(
        """
        CREATE FUNCTION clz_require_stock_adjustment_approval()
        RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            IF NEW.posted_at IS NOT NULL AND (
                NEW.approved_by_id IS NULL
                OR NEW.approved_at IS NULL
                OR NEW.approved_by_id IS NOT DISTINCT FROM NEW.created_by_id
                OR NEW.previous_balance IS NULL
                OR NEW.proposed_balance IS NULL
                OR NEW.quantity_delta <> NEW.proposed_balance - NEW.previous_balance
            ) THEN
                RAISE EXCEPTION 'A stock adjustment must be approved before posting'
                    USING ERRCODE = 'check_violation';
            END IF;
            RETURN NEW;
        END;
        $$;
        """
    )
    op.execute(
        "CREATE TRIGGER clz_stock_adjustment_requires_approval "
        "BEFORE INSERT OR UPDATE ON stock_adjustments "
        "FOR EACH ROW EXECUTE FUNCTION clz_require_stock_adjustment_approval()"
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
    op.execute("DROP TRIGGER IF EXISTS clz_stock_adjustment_requires_approval ON stock_adjustments")
    op.execute("DROP FUNCTION IF EXISTS clz_require_stock_adjustment_approval()")
    role_permissions = sa.table(
        "role_permissions",
        sa.column("id", sa.Uuid()),
    )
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
    op.drop_constraint(
        op.f("ck_stock_adjustments_proposed_balance_matches_delta"),
        "stock_adjustments",
        type_="check",
    )
    op.drop_constraint(
        op.f("ck_stock_adjustments_proposed_balance_nonnegative"),
        "stock_adjustments",
        type_="check",
    )
    op.drop_constraint(
        op.f("ck_stock_adjustments_previous_balance_nonnegative"),
        "stock_adjustments",
        type_="check",
    )
    op.drop_index("ix_stock_adjustments_approved_by_id", table_name="stock_adjustments")
    op.drop_constraint(
        "fk_stock_adjustments_approved_by_users",
        "stock_adjustments",
        type_="foreignkey",
    )
    op.drop_column("stock_adjustments", "approved_at")
    op.drop_column("stock_adjustments", "approval_comments")
    op.drop_column("stock_adjustments", "approved_by_id")
    op.drop_column("stock_adjustments", "supporting_document")
    op.drop_column("stock_adjustments", "notes")
    op.drop_column("stock_adjustments", "proposed_balance")
    op.drop_column("stock_adjustments", "previous_balance")

    op.drop_index("ix_stocktake_counters_user_id", table_name="stocktake_counters")
    op.drop_index("ix_stocktake_counters_stocktake_id", table_name="stocktake_counters")
    op.drop_table("stocktake_counters")
    op.drop_index("ix_stocktake_categories_stocktake_id", table_name="stocktake_categories")
    op.drop_index("ix_stocktake_categories_category_id", table_name="stocktake_categories")
    op.drop_table("stocktake_categories")

    op.drop_constraint(
        op.f("ck_stocktake_counts_verified_nonnegative"),
        "stocktake_counts",
        type_="check",
    )
    op.drop_index("ix_stocktake_counts_verified_by_id", table_name="stocktake_counts")
    op.drop_index(
        "ix_stocktake_counts_assigned_counter_id",
        table_name="stocktake_counts",
    )
    op.drop_constraint(
        "fk_stocktake_counts_verified_by_users",
        "stocktake_counts",
        type_="foreignkey",
    )
    op.drop_constraint(
        "fk_stocktake_counts_assigned_counter_users",
        "stocktake_counts",
        type_="foreignkey",
    )
    op.drop_column("stocktake_counts", "verification_notes")
    op.drop_column("stocktake_counts", "verified_at")
    op.drop_column("stocktake_counts", "verified_by_id")
    op.drop_column("stocktake_counts", "quantity_verified")
    op.drop_column("stocktake_counts", "assigned_counter_id")
    op.alter_column("stocktake_counts", "quantity_counted", nullable=False)
