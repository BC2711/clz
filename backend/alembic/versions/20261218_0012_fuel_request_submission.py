"""Record fuel request submission times.

Revision ID: 20261218_0012
Revises: 20261217_0011
"""

import sqlalchemy as sa

from alembic import op

revision = "20261218_0012"
down_revision = "20261217_0011"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "fuel_requests", sa.Column("submitted_at", sa.DateTime(timezone=True), nullable=True)
    )


def downgrade() -> None:
    op.execute(
        """
        DO $$ BEGIN
            IF EXISTS (SELECT 1 FROM fuel_requests WHERE submitted_at IS NOT NULL) THEN
                RAISE EXCEPTION 'Cannot discard recorded fuel request submission times';
            END IF;
        END $$
        """
    )
    op.drop_column("fuel_requests", "submitted_at")
