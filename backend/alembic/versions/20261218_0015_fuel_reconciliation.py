"""Add reconciliation ledger snapshots and fuel-type low-stock thresholds.

Revision ID: 20261218_0015
Revises: 20261218_0014
"""

import sqlalchemy as sa

from alembic import op

revision = "20261218_0015"
down_revision = "20261218_0014"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("fuel_types", sa.Column("low_stock_threshold_litres", sa.Numeric(20, 6)))
    op.create_check_constraint(
        op.f("ck_fuel_types_threshold_nonnegative"),
        "fuel_types",
        "low_stock_threshold_litres IS NULL OR low_stock_threshold_litres >= 0",
    )
    op.add_column("fuel_reconciliations", sa.Column("ledger_entries_count", sa.Integer()))
    op.create_check_constraint(
        op.f("ck_fuel_reconciliations_ledger_entries_nonnegative"),
        "fuel_reconciliations",
        "ledger_entries_count IS NULL OR ledger_entries_count >= 0",
    )
    op.create_index(
        "uq_fuel_adjustment_active_reconciliation",
        "fuel_adjustments",
        ["reconciliation_id"],
        unique=True,
        postgresql_where=sa.text("reconciliation_id IS NOT NULL AND status != 'rejected'"),
    )


def downgrade() -> None:
    op.execute(
        """
        DO $$ BEGIN
            IF EXISTS (SELECT 1 FROM fuel_reconciliations WHERE ledger_entries_count IS NOT NULL)
               OR EXISTS (SELECT 1 FROM fuel_types WHERE low_stock_threshold_litres IS NOT NULL)
            THEN RAISE EXCEPTION 'Cannot discard fuel reconciliation snapshots or thresholds';
            END IF;
        END $$
        """
    )
    op.drop_index("uq_fuel_adjustment_active_reconciliation", table_name="fuel_adjustments")
    op.drop_constraint(
        op.f("ck_fuel_reconciliations_ledger_entries_nonnegative"),
        "fuel_reconciliations",
        type_="check",
    )
    op.drop_column("fuel_reconciliations", "ledger_entries_count")
    op.drop_constraint(op.f("ck_fuel_types_threshold_nonnegative"), "fuel_types", type_="check")
    op.drop_column("fuel_types", "low_stock_threshold_litres")
