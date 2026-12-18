"""Extend fuel assets and record measured consumption.

Revision ID: 20261218_0014
Revises: 20261218_0013
"""

import sqlalchemy as sa

from alembic import op

revision = "20261218_0014"
down_revision = "20261218_0013"
branch_labels = None
depends_on = None


def upgrade() -> None:
    for column in ("registration_number", "boat_identifier", "engine_identifier"):
        op.add_column("fuel_assets", sa.Column(column, sa.String(150)))
    op.create_table(
        "fuel_consumption_measurements",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("client_transaction_id", sa.Uuid()),
        sa.Column("asset_id", sa.Uuid(), nullable=False),
        sa.Column("fuel_type_id", sa.Uuid(), nullable=False),
        sa.Column("reading_type", sa.String(20), nullable=False),
        sa.Column("start_reading", sa.Numeric(20, 6), nullable=False),
        sa.Column("end_reading", sa.Numeric(20, 6), nullable=False),
        sa.Column("litres_consumed", sa.Numeric(20, 6), nullable=False),
        sa.Column("period_start", sa.DateTime(timezone=True), nullable=False),
        sa.Column("period_end", sa.DateTime(timezone=True), nullable=False),
        sa.Column("evidence_reference", sa.String(1000), nullable=False),
        sa.Column("recorded_by_id", sa.Uuid(), nullable=False),
        sa.Column("created_by_id", sa.Uuid()),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_fuel_consumption_measurements")),
        sa.UniqueConstraint("client_transaction_id", name="fuel_consumption_client_transaction"),
        sa.ForeignKeyConstraint(
            ["asset_id"],
            ["fuel_assets.id"],
            ondelete="RESTRICT",
            name=op.f("fk_fuel_consumption_measurements_asset_id_fuel_assets"),
        ),
        sa.ForeignKeyConstraint(
            ["fuel_type_id"],
            ["fuel_types.id"],
            ondelete="RESTRICT",
            name=op.f("fk_fuel_consumption_measurements_fuel_type_id_fuel_types"),
        ),
        sa.ForeignKeyConstraint(
            ["recorded_by_id"],
            ["users.id"],
            ondelete="RESTRICT",
            name=op.f("fk_fuel_consumption_measurements_recorded_by_id_users"),
        ),
        sa.ForeignKeyConstraint(
            ["created_by_id"],
            ["users.id"],
            ondelete="RESTRICT",
            name=op.f("fk_fuel_consumption_measurements_created_by_id_users"),
        ),
        sa.CheckConstraint(
            "reading_type IN ('odometer', 'engine_hours')",
            name=op.f("ck_fuel_consumption_measurements_reading_type_valid"),
        ),
        sa.CheckConstraint(
            "start_reading >= 0 AND end_reading > start_reading",
            name=op.f("ck_fuel_consumption_measurements_reading_interval_valid"),
        ),
        sa.CheckConstraint(
            "litres_consumed >= 0", name=op.f("ck_fuel_consumption_measurements_litres_nonnegative")
        ),
        sa.CheckConstraint(
            "period_end > period_start", name=op.f("ck_fuel_consumption_measurements_period_valid")
        ),
        sa.CheckConstraint(
            "length(trim(evidence_reference)) > 0",
            name=op.f("ck_fuel_consumption_measurements_evidence_nonempty"),
        ),
    )
    for column in ("asset_id", "fuel_type_id", "recorded_by_id", "created_by_id"):
        op.create_index(
            op.f(f"ix_fuel_consumption_measurements_{column}"),
            "fuel_consumption_measurements",
            [column],
        )
    op.execute(
        "CREATE TRIGGER fuel_consumption_immutable BEFORE UPDATE OR DELETE "
        "ON fuel_consumption_measurements FOR EACH ROW "
        "EXECUTE FUNCTION fuel_reject_measurement_change()"
    )


def downgrade() -> None:
    op.execute(
        """
        DO $$ BEGIN
            IF EXISTS (SELECT 1 FROM fuel_consumption_measurements)
               OR EXISTS (SELECT 1 FROM fuel_assets WHERE registration_number IS NOT NULL
                          OR boat_identifier IS NOT NULL OR engine_identifier IS NOT NULL)
            THEN RAISE EXCEPTION 'Cannot discard fuel asset or consumption records';
            END IF;
        END $$
        """
    )
    op.drop_table("fuel_consumption_measurements")
    for column in ("engine_identifier", "boat_identifier", "registration_number"):
        op.drop_column("fuel_assets", column)
