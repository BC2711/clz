"""Extend audit records and add notification delivery metadata.

Revision ID: 20261213_0008
Revises: 20261213_0007
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "20261213_0008"
down_revision: str | None = "20261213_0007"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "audit_logs",
        sa.Column("module", sa.String(length=100), server_default="legacy", nullable=False),
    )
    op.alter_column("audit_logs", "module", server_default="system")
    op.add_column("audit_logs", sa.Column("request_metadata", sa.JSON(), nullable=True))
    op.create_index(
        "ix_audit_logs_module_created",
        "audit_logs",
        ["module", "created_at"],
    )

    op.add_column(
        "notifications",
        sa.Column(
            "notification_type",
            sa.String(length=64),
            server_default="general",
            nullable=False,
        ),
    )
    op.add_column(
        "notifications",
        sa.Column("dedupe_key", sa.String(length=250), nullable=True),
    )
    op.create_index(
        "uq_notifications_user_dedupe_key",
        "notifications",
        ["user_id", "dedupe_key"],
        unique=True,
    )


def downgrade() -> None:
    op.drop_index("uq_notifications_user_dedupe_key", table_name="notifications")
    op.drop_column("notifications", "dedupe_key")
    op.drop_column("notifications", "notification_type")
    op.drop_index("ix_audit_logs_module_created", table_name="audit_logs")
    op.drop_column("audit_logs", "request_metadata")
    op.drop_column("audit_logs", "module")
