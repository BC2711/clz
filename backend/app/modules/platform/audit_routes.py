from __future__ import annotations

import csv
import json
from datetime import UTC, date, datetime, time, timedelta
from io import StringIO
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import Response
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.modules.identity.dependencies import AuthenticatedUser, get_current_user
from app.modules.identity.models import User
from app.modules.identity.service import record_audit_event
from app.modules.platform.models import AuditLog

router = APIRouter(prefix="/audit-logs", tags=["audit"])
DatabaseSession = Annotated[Session, Depends(get_db)]
CurrentUser = Annotated[AuthenticatedUser, Depends(get_current_user)]


class AuditLogResponse(BaseModel):
    id: UUID
    actor_id: UUID | None
    actor_username: str | None
    action: str
    module: str
    entity_type: str
    entity_id: UUID
    before_data: dict[str, object] | None
    after_data: dict[str, object] | None
    created_at: datetime
    remote_address: str | None
    request_metadata: dict[str, object] | None


class AuditLogPage(BaseModel):
    items: list[AuditLogResponse]
    offset: int
    limit: int
    total: int


@router.get(
    "",
    response_model=AuditLogPage,
    responses={
        200: {
            "content": {
                "text/csv": {"schema": {"type": "string", "format": "binary"}},
            }
        }
    },
    name="list-audit-logs",
)
def list_audit_logs(
    request: Request,
    session: DatabaseSession,
    actor: CurrentUser,
    start_date: date | None = None,
    end_date: date | None = None,
    actor_id: UUID | None = None,
    module: Annotated[str | None, Query(max_length=100)] = None,
    action: Annotated[str | None, Query(max_length=100)] = None,
    entity_type: Annotated[str | None, Query(max_length=150)] = None,
    entity_id: UUID | None = None,
    export_format: Annotated[str, Query(alias="format", pattern="^(json|csv)$")] = "json",
    offset: Annotated[int, Query(ge=0)] = 0,
    limit: Annotated[int, Query(ge=1, le=500)] = 100,
    export_all: bool = False,
) -> AuditLogPage | Response:
    if "audit_logs:read" not in actor.permissions:
        _deny(session, actor, request, "audit_logs:read")
    if export_format == "csv" and "audit_logs:export" not in actor.permissions:
        _deny(session, actor, request, "audit_logs:export")
    if start_date is not None and end_date is not None and start_date > end_date:
        raise HTTPException(
            status_code=422,
            detail={
                "code": "INVALID_DATE_RANGE",
                "message": "start_date must be on or before end_date.",
            },
        )

    statement = select(AuditLog, User.username).outerjoin(User, User.id == AuditLog.actor_id)
    if start_date is not None:
        statement = statement.where(
            AuditLog.created_at >= datetime.combine(start_date, time.min, tzinfo=UTC)
        )
    if end_date is not None:
        statement = statement.where(
            AuditLog.created_at
            < datetime.combine(end_date + timedelta(days=1), time.min, tzinfo=UTC)
        )
    if actor_id is not None:
        statement = statement.where(AuditLog.actor_id == actor_id)
    if module is not None:
        statement = statement.where(AuditLog.module == module)
    if action is not None:
        statement = statement.where(AuditLog.action == action)
    if entity_type is not None:
        statement = statement.where(AuditLog.entity_type == entity_type)
    if entity_id is not None:
        statement = statement.where(AuditLog.entity_id == entity_id)
    total = int(
        session.scalar(select(func.count()).select_from(statement.order_by(None).subquery())) or 0
    )
    ordered = statement.order_by(AuditLog.created_at.desc(), AuditLog.id)
    if not (export_all and export_format == "csv"):
        ordered = ordered.offset(offset).limit(limit)
    rows = session.execute(ordered).all()
    items = [
        AuditLogResponse(
            id=row.AuditLog.id,
            actor_id=row.AuditLog.actor_id,
            actor_username=row.username,
            action=row.AuditLog.action,
            module=row.AuditLog.module,
            entity_type=row.AuditLog.entity_type,
            entity_id=row.AuditLog.entity_id,
            before_data=row.AuditLog.before_data,
            after_data=row.AuditLog.after_data,
            created_at=row.AuditLog.created_at,
            remote_address=row.AuditLog.remote_address,
            request_metadata=row.AuditLog.request_metadata,
        )
        for row in rows
    ]
    if export_format == "csv":
        record_audit_event(
            session,
            action="audit_logs.exported",
            entity_type="audit_log_collection",
            entity_id=actor.id,
            actor_id=actor.id,
            remote_address=request.client.host if request.client else None,
            after_data={
                "offset": 0 if export_all else offset,
                "limit": None if export_all else limit,
                "export_all": export_all,
                "result_count": len(items),
            },
        )
        session.commit()
        return _csv_response(items)
    return AuditLogPage(items=items, offset=offset, limit=limit, total=total)


def _deny(
    session: Session,
    actor: AuthenticatedUser,
    request: Request,
    permission: str,
) -> None:
    record_audit_event(
        session,
        action="authorization.permission_denied",
        entity_type="user",
        entity_id=actor.id,
        actor_id=actor.id,
        remote_address=request.client.host if request.client else None,
        after_data={"permission": permission},
    )
    session.commit()
    raise HTTPException(
        status_code=403,
        detail={
            "code": "PERMISSION_DENIED",
            "message": "You do not have permission to access audit logs.",
        },
    )


def _csv_response(items: list[AuditLogResponse]) -> Response:
    output = StringIO(newline="")
    columns = list(AuditLogResponse.model_fields)
    writer = csv.DictWriter(output, fieldnames=columns)
    writer.writeheader()
    for item in items:
        row = item.model_dump(mode="json")
        for key in ("before_data", "after_data", "request_metadata"):
            if row[key] is not None:
                row[key] = json.dumps(row[key], ensure_ascii=True, sort_keys=True)
        for key, value in row.items():
            if isinstance(value, str) and value.lstrip(" \t\r\n").startswith(("=", "+", "-", "@")):
                row[key] = f"'{value}"
        writer.writerow(row)
    return Response(
        output.getvalue().encode("utf-8-sig"),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="audit-logs.csv"'},
    )
