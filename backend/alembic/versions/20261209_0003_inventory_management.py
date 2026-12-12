"""Add inventory master data and stock ledger snapshots.

Revision ID: 20261209_0003
Revises: 20261209_0002
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "20261209_0003"
down_revision: str | None = "20261209_0002"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "categories",
        sa.Column("is_active", sa.Boolean(), server_default=sa.true(), nullable=False),
    )
    op.add_column(
        "units",
        sa.Column("is_active", sa.Boolean(), server_default=sa.true(), nullable=False),
    )
    op.add_column(
        "items",
        sa.Column(
            "minimum_stock_level",
            sa.Numeric(20, 6),
            server_default="0",
            nullable=False,
        ),
    )
    op.add_column("items", sa.Column("maximum_stock_level", sa.Numeric(20, 6), nullable=True))
    op.add_column("items", sa.Column("expiry_date", sa.Date(), nullable=True))
    op.add_column("items", sa.Column("supplier_id", sa.Uuid(), nullable=True))
    op.create_foreign_key(
        "fk_items_supplier_id_suppliers",
        "items",
        "suppliers",
        ["supplier_id"],
        ["id"],
        ondelete="RESTRICT",
    )
    op.create_index("ix_items_supplier_id", "items", ["supplier_id"], unique=False)
    op.create_check_constraint(
        op.f("ck_items_minimum_stock_nonnegative"),
        "items",
        "minimum_stock_level >= 0",
    )
    op.create_check_constraint(
        op.f("ck_items_maximum_stock_not_below_minimum"),
        "items",
        "maximum_stock_level IS NULL OR maximum_stock_level >= minimum_stock_level",
    )

    op.add_column("stock_transactions", sa.Column("previous_balance", sa.Numeric(20, 6)))
    op.add_column("stock_transactions", sa.Column("new_balance", sa.Numeric(20, 6)))
    op.add_column("stock_transactions", sa.Column("reference_number", sa.String(100)))

    op.execute(
        """
        WITH ledger_balances AS (
            SELECT
                id,
                SUM(quantity_delta) OVER (
                    PARTITION BY item_id, store_id, bin_location_id
                    ORDER BY created_at, id
                    ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
                ) AS balance_after
            FROM stock_transactions
        )
        UPDATE stock_transactions AS t
        SET new_balance = ledger_balances.balance_after,
            previous_balance = ledger_balances.balance_after - t.quantity_delta
        FROM ledger_balances
        WHERE t.id = ledger_balances.id
        """
    )
    op.execute(
        """
        UPDATE stock_transactions AS t
        SET reference_number = COALESCE(
            (
                SELECT note.reference
                FROM goods_received_items AS line
                JOIN goods_received_notes AS note
                  ON note.id = line.goods_received_note_id
                WHERE line.id = t.goods_received_item_id
            ),
            (
                SELECT issue.reference
                FROM stock_issue_items AS line
                JOIN stock_issues AS issue ON issue.id = line.stock_issue_id
                WHERE line.id = t.stock_issue_item_id
            ),
            (
                SELECT stock_return.reference
                FROM stock_return_items AS line
                JOIN stock_returns AS stock_return ON stock_return.id = line.stock_return_id
                WHERE line.id = t.stock_return_item_id
            ),
            (
                SELECT transfer.reference
                FROM stock_transfer_items AS line
                JOIN stock_transfers AS transfer ON transfer.id = line.stock_transfer_id
                WHERE line.id = t.stock_transfer_item_id
            ),
            (
                SELECT 'ADJUSTMENT-' || adjustment.id::text
                FROM stock_adjustments AS adjustment
                WHERE adjustment.id = t.stock_adjustment_id
            ),
            (
                SELECT disposal.reference
                FROM disposal_items AS line
                JOIN disposal_requests AS disposal ON disposal.id = line.disposal_request_id
                WHERE line.id = t.disposal_item_id
            )
        )
        """
    )
    op.execute(
        """
        UPDATE stock_transactions AS t
        SET created_by_id = COALESCE(
            t.created_by_id,
            (
                SELECT note.received_by_id
                FROM goods_received_items AS line
                JOIN goods_received_notes AS note
                  ON note.id = line.goods_received_note_id
                WHERE line.id = t.goods_received_item_id
            ),
            (
                SELECT issue.issued_by_id
                FROM stock_issue_items AS line
                JOIN stock_issues AS issue ON issue.id = line.stock_issue_id
                WHERE line.id = t.stock_issue_item_id
            ),
            (
                SELECT stock_return.returned_by_id
                FROM stock_return_items AS line
                JOIN stock_returns AS stock_return ON stock_return.id = line.stock_return_id
                WHERE line.id = t.stock_return_item_id
            ),
            (
                SELECT transfer.requested_by_id
                FROM stock_transfer_items AS line
                JOIN stock_transfers AS transfer ON transfer.id = line.stock_transfer_id
                WHERE line.id = t.stock_transfer_item_id
            ),
            (
                SELECT COALESCE(adjustment.updated_by_id, adjustment.created_by_id)
                FROM stock_adjustments AS adjustment
                WHERE adjustment.id = t.stock_adjustment_id
            ),
            (
                SELECT disposal.requested_by_id
                FROM disposal_items AS line
                JOIN disposal_requests AS disposal ON disposal.id = line.disposal_request_id
                WHERE line.id = t.disposal_item_id
            )
        )
        """
    )
    op.alter_column("stock_transactions", "previous_balance", nullable=False)
    op.alter_column("stock_transactions", "new_balance", nullable=False)
    op.alter_column("stock_transactions", "reference_number", nullable=False)
    op.create_check_constraint(
        op.f("ck_stock_transactions_previous_balance_nonnegative"),
        "stock_transactions",
        "previous_balance >= 0",
    )
    op.create_check_constraint(
        op.f("ck_stock_transactions_new_balance_nonnegative"),
        "stock_transactions",
        "new_balance >= 0",
    )
    op.create_check_constraint(
        op.f("ck_stock_transactions_reference_nonempty"),
        "stock_transactions",
        "length(trim(reference_number)) > 0",
    )

    op.execute(
        r"""
        CREATE OR REPLACE FUNCTION clz_capture_stock_transaction()
        RETURNS trigger LANGUAGE plpgsql AS $$
        DECLARE
            current_quantity numeric(20, 6);
            source_reference text;
            source_actor uuid;
        BEGIN
            PERFORM 1 FROM items WHERE id = NEW.item_id FOR UPDATE;
            IF NOT FOUND THEN
                RAISE EXCEPTION 'Stock transaction item does not exist'
                    USING ERRCODE = 'foreign_key_violation';
            END IF;

            SELECT quantity_on_hand
              INTO current_quantity
              FROM stock_balances
             WHERE item_id = NEW.item_id
               AND store_id = NEW.store_id
               AND bin_location_id IS NOT DISTINCT FROM NEW.bin_location_id
             FOR UPDATE;
            IF NOT FOUND THEN
                current_quantity := 0;
            END IF;

            NEW.previous_balance := current_quantity;
            NEW.new_balance := current_quantity + NEW.quantity_delta;
            IF NEW.new_balance < 0 THEN
                RAISE EXCEPTION 'Stock balance cannot be negative'
                    USING ERRCODE = 'check_violation';
            END IF;

            IF NEW.goods_received_item_id IS NOT NULL THEN
                SELECT note.reference, note.received_by_id
                  INTO source_reference, source_actor
                  FROM goods_received_items AS line
                  JOIN goods_received_notes AS note
                    ON note.id = line.goods_received_note_id
                 WHERE line.id = NEW.goods_received_item_id;
            ELSIF NEW.stock_issue_item_id IS NOT NULL THEN
                SELECT issue.reference, issue.issued_by_id
                  INTO source_reference, source_actor
                  FROM stock_issue_items AS line
                  JOIN stock_issues AS issue ON issue.id = line.stock_issue_id
                 WHERE line.id = NEW.stock_issue_item_id;
            ELSIF NEW.stock_return_item_id IS NOT NULL THEN
                SELECT stock_return.reference, stock_return.returned_by_id
                  INTO source_reference, source_actor
                  FROM stock_return_items AS line
                  JOIN stock_returns AS stock_return ON stock_return.id = line.stock_return_id
                 WHERE line.id = NEW.stock_return_item_id;
            ELSIF NEW.stock_transfer_item_id IS NOT NULL THEN
                SELECT transfer.reference, transfer.requested_by_id
                  INTO source_reference, source_actor
                  FROM stock_transfer_items AS line
                  JOIN stock_transfers AS transfer ON transfer.id = line.stock_transfer_id
                 WHERE line.id = NEW.stock_transfer_item_id;
            ELSIF NEW.stock_adjustment_id IS NOT NULL THEN
                SELECT 'ADJUSTMENT-' || adjustment.id::text,
                       COALESCE(adjustment.updated_by_id, adjustment.created_by_id)
                  INTO source_reference, source_actor
                  FROM stock_adjustments AS adjustment
                 WHERE adjustment.id = NEW.stock_adjustment_id;
            ELSIF NEW.disposal_item_id IS NOT NULL THEN
                SELECT disposal.reference, disposal.requested_by_id
                  INTO source_reference, source_actor
                  FROM disposal_items AS line
                  JOIN disposal_requests AS disposal
                    ON disposal.id = line.disposal_request_id
                 WHERE line.id = NEW.disposal_item_id;
            END IF;

            NEW.reference_number := COALESCE(source_reference, NEW.reference_number);
            NEW.created_by_id := COALESCE(NEW.created_by_id, source_actor);
            NEW.created_at := COALESCE(NEW.created_at, now());
            RETURN NEW;
        END;
        $$;
        """
    )
    op.execute(
        "CREATE TRIGGER clz_stock_transaction_capture "
        "BEFORE INSERT ON stock_transactions FOR EACH ROW "
        "EXECUTE FUNCTION clz_capture_stock_transaction()"
    )


def downgrade() -> None:
    op.execute("DROP TRIGGER IF EXISTS clz_stock_transaction_capture ON stock_transactions")
    op.execute("DROP FUNCTION IF EXISTS clz_capture_stock_transaction()")
    op.drop_constraint(
        op.f("ck_stock_transactions_reference_nonempty"),
        "stock_transactions",
        type_="check",
    )
    op.drop_constraint(
        op.f("ck_stock_transactions_new_balance_nonnegative"),
        "stock_transactions",
        type_="check",
    )
    op.drop_constraint(
        op.f("ck_stock_transactions_previous_balance_nonnegative"),
        "stock_transactions",
        type_="check",
    )
    op.drop_column("stock_transactions", "reference_number")
    op.drop_column("stock_transactions", "new_balance")
    op.drop_column("stock_transactions", "previous_balance")

    op.drop_constraint(
        op.f("ck_items_maximum_stock_not_below_minimum"),
        "items",
        type_="check",
    )
    op.drop_constraint(op.f("ck_items_minimum_stock_nonnegative"), "items", type_="check")
    op.drop_index("ix_items_supplier_id", table_name="items")
    op.drop_constraint("fk_items_supplier_id_suppliers", "items", type_="foreignkey")
    op.drop_column("items", "supplier_id")
    op.drop_column("items", "expiry_date")
    op.drop_column("items", "maximum_stock_level")
    op.drop_column("items", "minimum_stock_level")
    op.drop_column("units", "is_active")
    op.drop_column("categories", "is_active")
