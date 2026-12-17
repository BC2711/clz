"""Add fuel receiving and immutable ledger snapshots.

Revision ID: 20261217_0011
Revises: 20261217_0010
"""

import uuid

import sqlalchemy as sa

from alembic import op

revision = "20261217_0011"
down_revision = "20261217_0010"
branch_labels = None
depends_on = None

_PERMISSIONS = {
    "fuel:request": "Create and view own fuel requests.",
    "fuel:review_requests": "Review fuel requests.",
    "fuel:approve_corrections": "Approve fuel openings, adjustments, losses, and reversals.",
}
_GRANTS = {
    "department_user": ("fuel:request",),
    "procurement": ("fuel:review_requests",),
    "system_administrator": ("fuel:review_requests", "fuel:approve_corrections"),
}


def _stable_id(kind: str, code: str) -> uuid.UUID:
    return uuid.uuid5(uuid.NAMESPACE_URL, f"clz-stores:{kind}:{code}")


def upgrade() -> None:
    op.execute(
        """
        DO $$ BEGIN
            IF EXISTS (SELECT 1 FROM fuel_stock_movements)
               OR EXISTS (SELECT 1 FROM fuel_receipts WHERE status = 'posted')
            THEN
                RAISE EXCEPTION
                    'Existing fuel history needs verified snapshot migration before upgrade';
            END IF;
        END $$
        """
    )
    op.add_column("fuel_receipts", sa.Column("fuel_type_id", sa.Uuid()))
    op.add_column("fuel_receipts", sa.Column("delivery_reference", sa.String(150)))
    op.add_column("fuel_receipts", sa.Column("litres_received", sa.Numeric(20, 6)))
    op.create_foreign_key(
        op.f("fk_fuel_receipts_fuel_type_id_fuel_types"),
        "fuel_receipts",
        "fuel_types",
        ["fuel_type_id"],
        ["id"],
        ondelete="RESTRICT",
    )
    op.create_index(op.f("ix_fuel_receipts_fuel_type_id"), "fuel_receipts", ["fuel_type_id"])
    op.create_check_constraint(
        op.f("ck_fuel_receipts_posted_has_delivery_details"),
        "fuel_receipts",
        "status != 'posted' OR (supplier_id IS NOT NULL AND fuel_type_id IS NOT NULL "
        "AND delivery_reference IS NOT NULL AND litres_received IS NOT NULL)",
    )
    op.create_check_constraint(
        op.f("ck_fuel_receipts_litres_received_positive"),
        "fuel_receipts",
        "litres_received IS NULL OR litres_received > 0",
    )
    op.add_column(
        "fuel_adjustments",
        sa.Column("adjustment_type", sa.String(20), nullable=False, server_default="adjustment"),
    )
    op.create_check_constraint(
        op.f("ck_fuel_adjustments_adjustment_type_valid"),
        "fuel_adjustments",
        "adjustment_type IN ('opening', 'adjustment', 'loss', 'spillage')",
    )
    op.create_check_constraint(
        op.f("ck_fuel_adjustments_adjustment_type_sign"),
        "fuel_adjustments",
        "(adjustment_type != 'opening' OR litres_delta > 0) AND "
        "(adjustment_type NOT IN ('loss', 'spillage') OR litres_delta < 0)",
    )
    for table in ("fuel_adjustments", "fuel_reversals"):
        op.create_check_constraint(
            op.f(f"ck_{table}_independent_approver"),
            table,
            "status NOT IN ('approved', 'posted') OR "
            "(created_by_id IS NOT NULL AND approved_by_id != created_by_id)",
        )
    op.drop_constraint("fuel_reversal_original", "fuel_reversals", type_="unique")
    op.create_index(
        "uq_fuel_reversal_active_original",
        "fuel_reversals",
        ["original_movement_id"],
        unique=True,
        postgresql_where=sa.text("status != 'rejected'"),
    )
    for column in (
        sa.Column("fuel_type_id", sa.Uuid(), nullable=False),
        sa.Column("transaction_reference", sa.String(64), nullable=False),
        sa.Column("related_transaction_reference", sa.String(100), nullable=False),
        sa.Column("movement_type", sa.String(20), nullable=False),
        sa.Column("previous_balance", sa.Numeric(20, 6), nullable=False),
        sa.Column("new_balance", sa.Numeric(20, 6), nullable=False),
    ):
        op.add_column("fuel_stock_movements", column)
    op.create_foreign_key(
        op.f("fk_fuel_stock_movements_fuel_type_id_fuel_types"),
        "fuel_stock_movements",
        "fuel_types",
        ["fuel_type_id"],
        ["id"],
        ondelete="RESTRICT",
    )
    op.create_index(
        op.f("ix_fuel_stock_movements_fuel_type_id"), "fuel_stock_movements", ["fuel_type_id"]
    )
    op.create_unique_constraint(
        "fuel_movement_transaction_reference", "fuel_stock_movements", ["transaction_reference"]
    )
    op.create_check_constraint(
        op.f("ck_fuel_stock_movements_movement_type_valid"),
        "fuel_stock_movements",
        "movement_type IN ('opening', 'receipt', 'issue', 'adjustment', "
        "'loss', 'spillage', 'reversal')",
    )
    op.create_check_constraint(
        op.f("ck_fuel_stock_movements_balances_valid"),
        "fuel_stock_movements",
        "previous_balance >= 0 AND new_balance >= 0 "
        "AND new_balance = previous_balance + litres_delta",
    )
    connection = op.get_bind()
    for code, description in _PERMISSIONS.items():
        connection.execute(
            sa.text(
                "INSERT INTO permissions (id, code, description) VALUES (:id, :code, :description) "
                "ON CONFLICT (code) DO NOTHING"
            ).bindparams(sa.bindparam("id", type_=sa.Uuid())),
            {"id": _stable_id("permission", code), "code": code, "description": description},
        )
    for role, codes in _GRANTS.items():
        for code in codes:
            connection.execute(
                sa.text(
                    "INSERT INTO role_permissions (id, role_id, permission_id) "
                    "SELECT :id, roles.id, permissions.id FROM roles, permissions "
                    "WHERE roles.code = :role AND permissions.code = :code "
                    "ON CONFLICT (role_id, permission_id) DO NOTHING"
                ).bindparams(sa.bindparam("id", type_=sa.Uuid())),
                {
                    "id": _stable_id("role-permission", f"{role}:{code}"),
                    "role": role,
                    "code": code,
                },
            )
    op.execute(
        """
        CREATE FUNCTION fuel_fill_movement_snapshot() RETURNS trigger AS $$
        DECLARE
            current_balance numeric;
            unit_fuel uuid;
            source_fuel uuid;
            source_ref text;
            kind text;
        BEGIN
            SELECT fuel_type_id INTO unit_fuel FROM fuel_storage_units
            WHERE id = NEW.storage_unit_id FOR UPDATE;
            IF NOT FOUND THEN RAISE EXCEPTION 'Fuel storage unit does not exist'; END IF;
            SELECT COALESCE(SUM(litres_delta), 0) INTO current_balance
            FROM fuel_stock_movements WHERE storage_unit_id = NEW.storage_unit_id;
            IF NEW.receipt_line_id IS NOT NULL THEN
                SELECT r.reference, r.fuel_type_id INTO source_ref, source_fuel
                FROM fuel_receipt_lines l JOIN fuel_receipts r ON r.id = l.receipt_id
                WHERE l.id = NEW.receipt_line_id AND r.status = 'posted';
                kind := 'receipt';
                IF source_fuel IS DISTINCT FROM unit_fuel THEN
                    RAISE EXCEPTION 'Receipt fuel type does not match storage unit';
                END IF;
            ELSIF NEW.issue_line_id IS NOT NULL THEN
                SELECT i.reference INTO source_ref FROM fuel_issue_lines l
                JOIN fuel_issues i ON i.id = l.issue_id WHERE l.id = NEW.issue_line_id;
                kind := 'issue';
            ELSIF NEW.adjustment_id IS NOT NULL THEN
                SELECT reference, adjustment_type INTO source_ref, kind
                FROM fuel_adjustments WHERE id = NEW.adjustment_id;
                IF kind = 'opening' AND EXISTS (
                    SELECT 1 FROM fuel_stock_movements WHERE storage_unit_id = NEW.storage_unit_id
                ) THEN
                    RAISE EXCEPTION 'Opening balance must be the first movement';
                END IF;
            ELSIF NEW.reversal_id IS NOT NULL THEN
                SELECT original.transaction_reference INTO source_ref FROM fuel_reversals r
                JOIN fuel_stock_movements original ON original.id = r.original_movement_id
                WHERE r.id = NEW.reversal_id;
                kind := 'reversal';
            END IF;
            IF source_ref IS NULL OR kind IS NULL THEN
                RAISE EXCEPTION 'Fuel movement source reference is missing';
            END IF;
            NEW.fuel_type_id := unit_fuel;
            NEW.transaction_reference := 'FUEL-' || replace(NEW.id::text, '-', '');
            NEW.related_transaction_reference := source_ref;
            NEW.movement_type := kind;
            NEW.previous_balance := current_balance;
            NEW.new_balance := current_balance + NEW.litres_delta;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql
        """
    )
    op.execute(
        """
        CREATE TRIGGER fuel_movement_snapshot BEFORE INSERT ON fuel_stock_movements
        FOR EACH ROW EXECUTE FUNCTION fuel_fill_movement_snapshot()
        """
    )
    op.execute(
        """
        CREATE FUNCTION fuel_check_posted_receipt() RETURNS trigger AS $$
        DECLARE
            line_total numeric;
            line_count integer;
            movement_count integer;
        BEGIN
            IF NEW.status <> 'posted' THEN RETURN NULL; END IF;
            SELECT COALESCE(SUM(litres), 0), COUNT(*) INTO line_total, line_count
            FROM fuel_receipt_lines WHERE receipt_id = NEW.id;
            SELECT COUNT(*) INTO movement_count FROM fuel_stock_movements m
            JOIN fuel_receipt_lines l ON l.id = m.receipt_line_id WHERE l.receipt_id = NEW.id;
            IF line_count = 0 OR line_total <> NEW.litres_received OR movement_count <> line_count
            THEN RAISE EXCEPTION 'Posted fuel receipt must have complete matching movements';
            END IF;
            RETURN NULL;
        END;
        $$ LANGUAGE plpgsql
        """
    )
    op.execute(
        """
        CREATE CONSTRAINT TRIGGER fuel_receipt_complete
        AFTER INSERT OR UPDATE ON fuel_receipts DEFERRABLE INITIALLY DEFERRED
        FOR EACH ROW EXECUTE FUNCTION fuel_check_posted_receipt()
        """
    )


def downgrade() -> None:
    op.execute(
        """
        DO $$ BEGIN
            IF EXISTS (SELECT 1 FROM fuel_stock_movements)
               OR EXISTS (SELECT 1 FROM fuel_receipts WHERE fuel_type_id IS NOT NULL)
               OR EXISTS (SELECT 1 FROM fuel_adjustments WHERE adjustment_type <> 'adjustment')
               OR EXISTS (
                   SELECT 1 FROM fuel_reversals
                   GROUP BY original_movement_id HAVING COUNT(*) > 1
               )
            THEN RAISE EXCEPTION 'Cannot downgrade while new fuel ledger data exists';
            END IF;
        END $$
        """
    )
    op.execute("DROP TRIGGER fuel_receipt_complete ON fuel_receipts")
    op.execute("DROP FUNCTION fuel_check_posted_receipt()")
    op.execute("DROP TRIGGER fuel_movement_snapshot ON fuel_stock_movements")
    op.execute("DROP FUNCTION fuel_fill_movement_snapshot()")
    op.drop_constraint(
        op.f("ck_fuel_stock_movements_balances_valid"), "fuel_stock_movements", type_="check"
    )
    op.drop_constraint(
        op.f("ck_fuel_stock_movements_movement_type_valid"), "fuel_stock_movements", type_="check"
    )
    op.drop_constraint(
        "fuel_movement_transaction_reference", "fuel_stock_movements", type_="unique"
    )
    op.drop_index(op.f("ix_fuel_stock_movements_fuel_type_id"), table_name="fuel_stock_movements")
    op.drop_constraint(
        op.f("fk_fuel_stock_movements_fuel_type_id_fuel_types"),
        "fuel_stock_movements",
        type_="foreignkey",
    )
    for name in (
        "new_balance",
        "previous_balance",
        "movement_type",
        "related_transaction_reference",
        "transaction_reference",
        "fuel_type_id",
    ):
        op.drop_column("fuel_stock_movements", name)
    op.drop_constraint(
        op.f("ck_fuel_adjustments_adjustment_type_sign"), "fuel_adjustments", type_="check"
    )
    op.drop_index("uq_fuel_reversal_active_original", table_name="fuel_reversals")
    op.create_unique_constraint(
        "fuel_reversal_original", "fuel_reversals", ["original_movement_id"]
    )
    for table in ("fuel_adjustments", "fuel_reversals"):
        op.drop_constraint(op.f(f"ck_{table}_independent_approver"), table, type_="check")
    op.drop_constraint(
        op.f("ck_fuel_adjustments_adjustment_type_valid"), "fuel_adjustments", type_="check"
    )
    op.drop_column("fuel_adjustments", "adjustment_type")
    op.drop_constraint(
        op.f("ck_fuel_receipts_litres_received_positive"), "fuel_receipts", type_="check"
    )
    op.drop_constraint(
        op.f("ck_fuel_receipts_posted_has_delivery_details"), "fuel_receipts", type_="check"
    )
    op.drop_index(op.f("ix_fuel_receipts_fuel_type_id"), table_name="fuel_receipts")
    op.drop_constraint(
        op.f("fk_fuel_receipts_fuel_type_id_fuel_types"), "fuel_receipts", type_="foreignkey"
    )
    op.drop_column("fuel_receipts", "litres_received")
    op.drop_column("fuel_receipts", "delivery_reference")
    op.drop_column("fuel_receipts", "fuel_type_id")
