from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy.types import JSON

from app.db.model_base import CreatedEntity, ImmutableAuditedEntity, MutableEntity


class AuditLog(ImmutableAuditedEntity):
    __tablename__ = "audit_logs"
    __table_args__ = (
        Index("ix_audit_logs_entity", "entity_type", "entity_id"),
        Index("ix_audit_logs_module_created", "module", "created_at"),
    )

    actor_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"),
        index=True,
    )
    action: Mapped[str] = mapped_column(String(100), nullable=False)
    module: Mapped[str] = mapped_column(
        String(100), nullable=False, default="system", server_default="system"
    )
    entity_type: Mapped[str] = mapped_column(String(150), nullable=False)
    entity_id: Mapped[uuid.UUID] = mapped_column(nullable=False)
    before_data: Mapped[dict[str, object] | None] = mapped_column(
        JSON().with_variant(JSONB, "postgresql")
    )
    after_data: Mapped[dict[str, object] | None] = mapped_column(
        JSON().with_variant(JSONB, "postgresql")
    )
    remote_address: Mapped[str | None] = mapped_column(String(64))
    request_metadata: Mapped[dict[str, object] | None] = mapped_column(
        JSON().with_variant(JSONB, "postgresql")
    )


class Notification(CreatedEntity):
    __tablename__ = "notifications"
    __table_args__ = (
        CheckConstraint("length(trim(title)) > 0", name="title_nonempty"),
        Index("ix_notifications_user_created", "user_id", "created_at"),
        UniqueConstraint("user_id", "dedupe_key", name="notification_user_dedupe_key"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    title: Mapped[str] = mapped_column(String(250), nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    notification_type: Mapped[str] = mapped_column(
        String(64), nullable=False, default="general", server_default="general"
    )
    dedupe_key: Mapped[str | None] = mapped_column(String(250))
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    payload: Mapped[dict[str, object] | None] = mapped_column(
        JSON().with_variant(JSONB, "postgresql")
    )


class SystemSetting(MutableEntity):
    __tablename__ = "system_settings"
    __table_args__ = (Index("uq_system_settings_key_ci", text("lower(key)"), unique=True),)

    key: Mapped[str] = mapped_column(String(150), nullable=False)
    value: Mapped[object] = mapped_column(JSON().with_variant(JSONB, "postgresql"), nullable=False)
    description: Mapped[str | None] = mapped_column(Text)


class BackupLog(CreatedEntity):
    __tablename__ = "backup_logs"
    __table_args__ = (
        CheckConstraint("length(trim(status)) > 0", name="status_nonempty"),
        CheckConstraint(
            "completed_at IS NULL OR completed_at >= started_at",
            name="completion_after_start",
        ),
        CheckConstraint("size_bytes IS NULL OR size_bytes >= 0", name="size_nonnegative"),
        Index("ix_backup_logs_started_at", "started_at"),
    )

    status: Mapped[str] = mapped_column(String(32), nullable=False)
    started_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    location: Mapped[str | None] = mapped_column(String(1000))
    size_bytes: Mapped[int | None] = mapped_column(BigInteger)
    checksum: Mapped[str | None] = mapped_column(String(200))
    error_message: Mapped[str | None] = mapped_column(Text)
    initiated_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"),
        index=True,
    )
