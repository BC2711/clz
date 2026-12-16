from datetime import UTC, datetime
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.modules.identity.dependencies import AuthenticatedUser, get_current_user
from app.modules.platform.models import Notification
from app.modules.platform.notification_service import refresh_system_notifications

router = APIRouter(prefix="/notifications", tags=["notifications"])
DatabaseSession = Annotated[Session, Depends(get_db)]
CurrentUser = Annotated[AuthenticatedUser, Depends(get_current_user)]


class NotificationResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    title: str
    message: str
    notification_type: str
    created_at: datetime
    read_at: datetime | None
    payload: dict[str, object] | None


class NotificationPage(BaseModel):
    items: list[NotificationResponse]
    offset: int
    limit: int
    total: int
    unread_count: int


class NotificationReadResponse(BaseModel):
    id: UUID
    read_at: datetime


@router.get("", response_model=NotificationPage, name="list-notifications")
def list_notifications(
    session: DatabaseSession,
    actor: CurrentUser,
    offset: Annotated[int, Query(ge=0)] = 0,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
    unread_only: bool = False,
) -> NotificationPage:
    refresh_system_notifications(session)
    statement = select(Notification).where(Notification.user_id == actor.id)
    count_statement = (
        select(func.count()).select_from(Notification).where(Notification.user_id == actor.id)
    )
    if unread_only:
        statement = statement.where(Notification.read_at.is_(None))
        count_statement = count_statement.where(Notification.read_at.is_(None))
    total = int(session.scalar(count_statement) or 0)
    unread_count = int(
        session.scalar(
            select(func.count())
            .select_from(Notification)
            .where(Notification.user_id == actor.id, Notification.read_at.is_(None))
        )
        or 0
    )
    rows = list(
        session.scalars(
            statement.order_by(Notification.created_at.desc(), Notification.id)
            .offset(offset)
            .limit(limit)
        )
    )
    session.commit()
    return NotificationPage(
        items=[NotificationResponse.model_validate(row) for row in rows],
        offset=offset,
        limit=limit,
        total=total,
        unread_count=unread_count,
    )


@router.patch(
    "/{notification_id}/read",
    response_model=NotificationReadResponse,
    name="mark-notification-read",
)
def mark_notification_read(
    notification_id: UUID,
    session: DatabaseSession,
    actor: CurrentUser,
) -> NotificationReadResponse:
    notification = session.scalar(
        select(Notification).where(
            Notification.id == notification_id,
            Notification.user_id == actor.id,
        )
    )
    if notification is None:
        raise HTTPException(
            status_code=404,
            detail={
                "code": "NOTIFICATION_NOT_FOUND",
                "message": "The notification was not found.",
            },
        )
    if notification.read_at is None:
        notification.read_at = datetime.now(UTC)
        session.commit()
    return NotificationReadResponse(id=notification.id, read_at=notification.read_at)
