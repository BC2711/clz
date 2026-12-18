from datetime import UTC, date, datetime
from typing import Annotated
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import Response
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.modules.fuel.reporting import (
    FuelReportFilters,
    FuelReportName,
    FuelReportResponse,
    fuel_dashboard,
    generate_fuel_report,
)
from app.modules.identity.dependencies import AuthenticatedUser, require_any_permission
from app.modules.identity.service import record_audit_event
from app.modules.reporting.export import csv_bytes, pdf_bytes, xlsx_bytes
from app.modules.reporting.routes import _deny_report_access
from app.modules.reporting.schemas import ReportFormat

router = APIRouter(prefix="/fuel", tags=["fuel reporting"])
DatabaseSession = Annotated[Session, Depends(get_db)]
FuelReader = Annotated[
    AuthenticatedUser, Depends(require_any_permission("fuel:read", "fuel:manage"))
]
FuelReportReader = Annotated[
    AuthenticatedUser,
    Depends(
        require_any_permission(
            "fuel:read", "fuel:manage", "fuel:stock_read", "fuel:usage_reports_read"
        )
    ),
]
USAGE_REPORTS = {"daily-issues", "weekly-issues", "monthly-issues", "departmental-usage"}


@router.get("/dashboard")
def dashboard(session: DatabaseSession, actor: FuelReader) -> dict[str, object]:
    return fuel_dashboard(session)


@router.get("/reports/{report_name}", response_model=FuelReportResponse)
def report(
    report_name: FuelReportName,
    request: Request,
    session: DatabaseSession,
    actor: FuelReportReader,
    start_date: date | None = None,
    end_date: date | None = None,
    fuel_type_id: UUID | None = None,
    storage_unit_id: UUID | None = None,
    department_id: UUID | None = None,
    asset_id: UUID | None = None,
    export_format: Annotated[ReportFormat, Query(alias="format")] = "json",
    offset: Annotated[int, Query(ge=0)] = 0,
    limit: Annotated[int, Query(ge=1, le=5000)] = 100,
    require_complete: bool = False,
) -> FuelReportResponse | Response:
    if not (
        {"fuel:read", "fuel:manage"}.intersection(actor.permissions)
        or (report_name == "stock" and actor.has_permission("fuel:stock_read"))
        or (report_name in USAGE_REPORTS and actor.has_permission("fuel:usage_reports_read"))
    ):
        _deny_report_access(
            session,
            request,
            actor,
            report_name=f"fuel-{report_name}",
            required_permissions={"fuel:read", "fuel:manage"},
        )
    if report_name == "user-activity" and "audit_logs:read" not in actor.permissions:
        _deny_report_access(
            session,
            request,
            actor,
            report_name="fuel-user-activity",
            required_permissions={"audit_logs:read"},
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
            report_name="fuel-user-activity",
            required_permissions={"audit_logs:export"},
        )
    filters = FuelReportFilters(
        start_date=start_date,
        end_date=end_date,
        fuel_type_id=fuel_type_id,
        storage_unit_id=storage_unit_id,
        department_id=department_id,
        asset_id=asset_id,
    )
    try:
        rows, columns, total = generate_fuel_report(
            session, report_name, filters, offset=offset, limit=limit
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=422, detail={"code": "INVALID_REPORT_FILTER", "message": str(exc)}
        ) from exc
    if export_format != "json" and require_complete and (offset != 0 or len(rows) != total):
        raise HTTPException(
            status_code=422,
            detail={
                "code": "REPORT_EXPORT_INCOMPLETE",
                "message": "The report exceeds the export limit; narrow the filters and retry.",
            },
        )
    content = b""
    media_type = ""
    if export_format == "csv":
        content = csv_bytes(columns, rows)
        media_type = "text/csv; charset=utf-8"
    elif export_format == "xlsx":
        if any(
            isinstance(value, str)
            and len(value) + int(value.lstrip(" \t\r\n").startswith(("=", "+", "-", "@"))) > 32767
            for row in rows
            for value in row.values()
        ):
            raise HTTPException(
                status_code=422,
                detail={
                    "code": "REPORT_CELL_TOO_LONG",
                    "message": "A value exceeds Excel's cell limit; use CSV or PDF.",
                },
            )
        content = xlsx_bytes(report_name, columns, rows, preserve_decimal=True)
        media_type = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    elif export_format == "pdf":
        content = pdf_bytes(report_name, columns, rows)
        media_type = "application/pdf"
    record_audit_event(
        session,
        action="fuel.report_generated",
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
        },
    )
    session.commit()
    if export_format == "json":
        return FuelReportResponse(
            report=report_name,
            generated_at=datetime.now(UTC),
            filters=filters.model_dump(exclude_none=True),
            columns=columns,
            rows=rows,
            offset=offset,
            limit=limit,
            total=total,
        )
    return Response(
        content=content,
        media_type=media_type,
        headers={
            "Content-Disposition": f'attachment; filename="fuel-{report_name}.{export_format}"',
            "X-Total-Count": str(total),
            "X-Report-Offset": str(offset),
            "X-Report-Limit": str(limit),
        },
    )
