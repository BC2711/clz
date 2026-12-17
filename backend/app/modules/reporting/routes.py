from datetime import UTC, date, datetime
from typing import Annotated
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import Response
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.modules.identity.dependencies import AuthenticatedUser, get_current_user
from app.modules.identity.service import record_audit_event
from app.modules.reporting.export import csv_bytes, pdf_bytes, xlsx_bytes
from app.modules.reporting.schemas import (
    ReportFilters,
    ReportFormat,
    ReportName,
    ReportResponse,
)
from app.modules.reporting.service import generate_report

router = APIRouter(prefix="/reports", tags=["reports"])
DatabaseSession = Annotated[Session, Depends(get_db)]
CurrentUser = Annotated[AuthenticatedUser, Depends(get_current_user)]

_REPORT_PERMISSIONS: dict[str, set[str]] = {
    "current-stock": {"stock_reports:read"},
    "departmental-stock": {"stock_reports:read"},
    "stock-movements": {"stock_reports:read"},
    "goods-received": {"stock_reports:read"},
    "stock-issuing": {"stock_reports:read"},
    "outstanding-requisitions": {"requisitions:read"},
    "approved-rejected-requisitions": {"requisitions:read"},
    "low-stock": {"stock_reports:read", "low_stock:read"},
    "stocktake-variance": {"stock_reports:read"},
    "expired-damaged-stock": {"stock_reports:read"},
    "disposals": {"stock_reports:read"},
    "user-activity": {"audit_logs:read"},
}


def _csv_export(
    report_name: str,
    columns: list[str],
    rows: list[dict[str, object]],
) -> bytes:
    return csv_bytes(columns, rows)


_FORMAT_TYPES = {
    "csv": ("text/csv; charset=utf-8", _csv_export),
    "xlsx": (
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        xlsx_bytes,
    ),
    "pdf": ("application/pdf", pdf_bytes),
}
_EXPORT_RESPONSE_CONTENT = {
    media_type: {"schema": {"type": "string", "format": "binary"}}
    for media_type in (
        "text/csv",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "application/pdf",
    )
}


def _deny_report_access(
    session: Session,
    request: Request,
    actor: AuthenticatedUser,
    *,
    report_name: str,
    required_permissions: set[str],
) -> None:
    record_audit_event(
        session,
        action="authorization.permission_denied",
        entity_type="user",
        entity_id=actor.id,
        actor_id=actor.id,
        remote_address=request.client.host if request.client else None,
        after_data={
            "permissions": sorted(required_permissions),
            "report": report_name,
        },
    )
    session.commit()
    raise HTTPException(
        status_code=403,
        detail={
            "code": "PERMISSION_DENIED",
            "message": "You do not have permission to access this report.",
        },
    )


@router.get(
    "/{report_name}",
    name="generate-report",
    response_model=ReportResponse,
    responses={200: {"content": _EXPORT_RESPONSE_CONTENT}},
)
def report_endpoint(
    report_name: ReportName,
    request: Request,
    session: DatabaseSession,
    actor: CurrentUser,
    start_date: date | None = None,
    end_date: date | None = None,
    category_id: UUID | None = None,
    department_id: UUID | None = None,
    store_id: UUID | None = None,
    item_id: UUID | None = None,
    transaction_type: Annotated[str | None, Query(max_length=24)] = None,
    export_format: Annotated[ReportFormat, Query(alias="format")] = "json",
    offset: Annotated[int, Query(ge=0)] = 0,
    limit: Annotated[int, Query(ge=1, le=50000)] = 10000,
    export_all: bool = False,
) -> ReportResponse | Response:
    required_permissions = _REPORT_PERMISSIONS[report_name]
    if not required_permissions.intersection(actor.permissions):
        _deny_report_access(
            session,
            request,
            actor,
            report_name=report_name,
            required_permissions=required_permissions,
        )
    if (
        report_name == "user-activity"
        and export_format != "json"
        and "audit_logs:export" not in actor.permissions
    ):
        _deny_report_access(
            session,
            request,
            actor,
            report_name=report_name,
            required_permissions={"audit_logs:export"},
        )

    try:
        filters = ReportFilters(
            start_date=start_date,
            end_date=end_date,
            category_id=category_id,
            department_id=department_id,
            store_id=store_id,
            item_id=item_id,
            transaction_type=transaction_type,
        )
        rows, columns, total = generate_report(
            session,
            report_name=report_name,
            filters=filters,
            offset=0 if export_all and export_format != "json" else offset,
            limit=None if export_all and export_format != "json" else limit,
        )
    except ValueError as error:
        raise HTTPException(
            status_code=422,
            detail={"code": "INVALID_REPORT_FILTER", "message": str(error)},
        ) from None

    record_audit_event(
        session,
        action=(
            "audit_logs.exported"
            if report_name == "user-activity" and export_format != "json"
            else "reports.generated"
        ),
        entity_type="report",
        entity_id=uuid4(),
        actor_id=actor.id,
        remote_address=request.client.host if request.client else None,
        after_data={
            "report": report_name,
            "format": export_format,
            "row_count": len(rows),
            "total": total,
            "offset": offset,
            "limit": limit,
            "export_all": export_all and export_format != "json",
        },
    )
    session.commit()

    if export_format == "json":
        return ReportResponse(
            report=report_name,
            generated_at=datetime.now(UTC),
            filters=filters.model_dump(exclude_none=True),
            columns=columns,
            rows=rows,
            offset=offset,
            limit=limit,
            total=total,
        )

    media_type, exporter = _FORMAT_TYPES[export_format]
    content = exporter(report_name, columns, rows)
    extension = "xlsx" if export_format == "xlsx" else export_format
    return Response(
        content=content,
        media_type=media_type,
        headers={
            "Content-Disposition": f'attachment; filename="{report_name}.{extension}"',
            "X-Total-Count": str(total),
            "X-Report-Offset": str(0 if export_all else offset),
            "X-Report-Limit": str(total if export_all else limit),
        },
    )
