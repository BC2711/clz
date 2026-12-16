"""Add quarantine bin classification and quarantine reason codes.

Revision ID: 20261213_0007
Revises: 20261209_0006
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "20261213_0007"
down_revision: str | None = "20261209_0006"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "bin_locations",
        sa.Column(
            "is_quarantine",
            sa.Boolean(),
            server_default=sa.text("false"),
            nullable=False,
        ),
    )
    op.add_column(
        "quarantine_records",
        sa.Column(
            "reason_type",
            sa.String(length=32),
            server_default="other",
            nullable=False,
        ),
    )


def downgrade() -> None:
    op.drop_column("quarantine_records", "reason_type")
    op.drop_column("bin_locations", "is_quarantine")
