from __future__ import annotations

import json
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel
from sqlalchemy import Select, and_, func, select
from sqlalchemy.orm import Session, aliased

from app.modules.fuel.asset_service import consumption_response
from app.modules.fuel.models import (
    FuelAdjustment,
    FuelAsset,
    FuelConsumptionMeasurement,
    FuelIssue,
    FuelIssueLine,
    FuelPump,
    FuelReceipt,
    FuelReceiptLine,
    FuelReconciliation,
    FuelRequest,
    FuelReversal,
    FuelStockMovement,
    FuelStorageUnit,
    FuelType,
)
from app.modules.fuel.schemas import FuelConsumptionResponse
from app.modules.fuel.service import list_storage
from app.modules.platform.models import AuditLog

FuelReportName = Literal[
    "receipts",
    "issues",
    "daily-issues",
    "weekly-issues",
    "monthly-issues",
    "stock",
    "drum-movements",
    "departmental-usage",
    "vehicle-issues",
    "vehicle-consumption",
    "boat-issues",
    "boat-consumption",
    "reconciliations",
    "variances",
    "adjustments",
    "user-activity",
]


class FuelReportFilters(BaseModel):
    start_date: date | None = None
    end_date: date | None = None
    fuel_type_id: UUID | None = None
    storage_unit_id: UUID | None = None
    department_id: UUID | None = None
    asset_id: UUID | None = None


class FuelReportResponse(BaseModel):
    report: FuelReportName
    generated_at: datetime
    filters: dict[str, object]
    columns: list[str]
    rows: list[dict[str, object]]
    offset: int
    limit: int
    total: int


DATE_FILTERS = {"start_date", "end_date"}
STORAGE_FILTERS = {"fuel_type_id", "storage_unit_id"}
ISSUE_FILTERS = DATE_FILTERS | STORAGE_FILTERS | {"department_id", "asset_id"}
SUPPORTED_FILTERS = {
    "receipts": DATE_FILTERS | STORAGE_FILTERS,
    "issues": ISSUE_FILTERS,
    "daily-issues": ISSUE_FILTERS,
    "weekly-issues": ISSUE_FILTERS,
    "monthly-issues": ISSUE_FILTERS,
    "stock": STORAGE_FILTERS,
    "drum-movements": DATE_FILTERS | STORAGE_FILTERS,
    "departmental-usage": ISSUE_FILTERS,
    "vehicle-issues": ISSUE_FILTERS,
    "boat-issues": ISSUE_FILTERS,
    "vehicle-consumption": DATE_FILTERS | {"fuel_type_id", "department_id", "asset_id"},
    "boat-consumption": DATE_FILTERS | {"fuel_type_id", "department_id", "asset_id"},
    "reconciliations": DATE_FILTERS | STORAGE_FILTERS,
    "variances": DATE_FILTERS | STORAGE_FILTERS,
    "adjustments": DATE_FILTERS | STORAGE_FILTERS,
    "user-activity": DATE_FILTERS,
}


def _date_range(statement: Select, column, filters: FuelReportFilters) -> Select:
    if filters.start_date is not None:
        statement = statement.where(column >= datetime.combine(filters.start_date, time.min, UTC))
    if filters.end_date is not None:
        statement = statement.where(
            column < datetime.combine(filters.end_date + timedelta(days=1), time.min, UTC)
        )
    return statement


def _movement_filters(statement: Select, filters: FuelReportFilters) -> Select:
    if filters.fuel_type_id is not None:
        statement = statement.where(FuelStockMovement.fuel_type_id == filters.fuel_type_id)
    if filters.storage_unit_id is not None:
        statement = statement.where(FuelStockMovement.storage_unit_id == filters.storage_unit_id)
    return statement


def _reversed_litres(filters: FuelReportFilters):
    reversal_movement = aliased(FuelStockMovement)
    query = (
        select(func.coalesce(func.sum(reversal_movement.litres_delta), 0))
        .join(FuelReversal, FuelReversal.id == reversal_movement.reversal_id)
        .where(
            FuelReversal.original_movement_id == FuelStockMovement.id,
            FuelReversal.status == "posted",
        )
    )
    if filters.end_date is not None:
        query = query.where(
            reversal_movement.occurred_at
            < datetime.combine(filters.end_date + timedelta(days=1), time.min, UTC)
        )
    return query.correlate(FuelStockMovement).scalar_subquery()


def _issue_rows(filters: FuelReportFilters) -> Select:
    reversed_litres = _reversed_litres(filters)
    statement = (
        select(
            FuelStockMovement.id.label("movement_id"),
            FuelIssue.reference.label("issue_reference"),
            FuelRequest.reference.label("request_reference"),
            FuelIssue.issued_at.label("issued_at"),
            FuelStockMovement.fuel_type_id.label("fuel_type_id"),
            FuelType.code.label("fuel_type"),
            FuelStockMovement.storage_unit_id.label("storage_unit_id"),
            FuelStorageUnit.code.label("drum"),
            FuelRequest.department_id.label("department_id"),
            FuelRequest.asset_id.label("asset_id"),
            FuelAsset.code.label("asset_code"),
            FuelAsset.asset_type.label("asset_type"),
            FuelIssue.driver_or_operator.label("driver_or_operator"),
            FuelRequest.destination.label("destination"),
            FuelRequest.purpose.label("purpose"),
            FuelIssue.odometer.label("odometer"),
            FuelIssue.engine_hours.label("engine_hours"),
            FuelIssue.issued_by_id.label("issued_by_id"),
            FuelRequest.decided_by_id.label("authorised_by_id"),
            (-FuelStockMovement.litres_delta).label("litres_issued"),
            reversed_litres.label("litres_reversed"),
            (-FuelStockMovement.litres_delta - reversed_litres).label("net_litres_issued"),
        )
        .join(FuelIssueLine, FuelIssueLine.id == FuelStockMovement.issue_line_id)
        .join(FuelIssue, FuelIssue.id == FuelIssueLine.issue_id)
        .join(FuelRequest, FuelRequest.id == FuelIssue.request_id)
        .join(FuelAsset, FuelAsset.id == FuelRequest.asset_id)
        .join(FuelStorageUnit, FuelStorageUnit.id == FuelStockMovement.storage_unit_id)
        .join(FuelType, FuelType.id == FuelStockMovement.fuel_type_id)
        .where(FuelIssue.status == "posted")
    )
    statement = _date_range(statement, FuelIssue.issued_at, filters)
    statement = _movement_filters(statement, filters)
    if filters.department_id is not None:
        statement = statement.where(FuelRequest.department_id == filters.department_id)
    if filters.asset_id is not None:
        statement = statement.where(FuelRequest.asset_id == filters.asset_id)
    return statement


def _receipts(filters: FuelReportFilters) -> Select:
    reversed_litres = -_reversed_litres(filters)
    statement = (
        select(
            FuelStockMovement.id.label("movement_id"),
            FuelReceipt.reference.label("receipt_reference"),
            FuelReceipt.delivery_reference.label("delivery_reference"),
            FuelReceipt.supplier_id.label("supplier_id"),
            FuelReceipt.received_at.label("received_at"),
            FuelReceipt.received_by_id.label("received_by_id"),
            FuelStockMovement.fuel_type_id.label("fuel_type_id"),
            FuelType.code.label("fuel_type"),
            FuelStockMovement.storage_unit_id.label("storage_unit_id"),
            FuelStorageUnit.code.label("drum"),
            FuelStockMovement.litres_delta.label("litres_received"),
            reversed_litres.label("litres_reversed"),
            (FuelStockMovement.litres_delta - reversed_litres).label("net_litres_received"),
        )
        .join(FuelReceiptLine, FuelReceiptLine.id == FuelStockMovement.receipt_line_id)
        .join(FuelReceipt, FuelReceipt.id == FuelReceiptLine.receipt_id)
        .join(FuelStorageUnit, FuelStorageUnit.id == FuelStockMovement.storage_unit_id)
        .join(FuelType, FuelType.id == FuelStockMovement.fuel_type_id)
        .where(FuelReceipt.status == "posted")
    )
    return _movement_filters(_date_range(statement, FuelReceipt.received_at, filters), filters)


def _stock(filters: FuelReportFilters) -> Select:
    totals = (
        select(
            FuelStockMovement.storage_unit_id,
            func.sum(FuelStockMovement.litres_delta).label("balance"),
        )
        .group_by(FuelStockMovement.storage_unit_id)
        .subquery()
    )
    threshold = func.coalesce(
        FuelStorageUnit.low_stock_threshold_litres, FuelType.low_stock_threshold_litres
    )
    balance = func.coalesce(totals.c.balance, 0)
    statement = (
        select(
            FuelStorageUnit.id.label("storage_unit_id"),
            FuelStorageUnit.code.label("drum"),
            FuelStorageUnit.fuel_type_id.label("fuel_type_id"),
            FuelType.code.label("fuel_type"),
            FuelStorageUnit.location.label("location"),
            FuelStorageUnit.is_active.label("is_active"),
            balance.label("balance_litres"),
            threshold.label("low_stock_threshold_litres"),
            and_(threshold.is_not(None), balance <= threshold).label("is_low_stock"),
        )
        .join(FuelType, FuelType.id == FuelStorageUnit.fuel_type_id)
        .outerjoin(totals, totals.c.storage_unit_id == FuelStorageUnit.id)
    )
    if filters.fuel_type_id is not None:
        statement = statement.where(FuelStorageUnit.fuel_type_id == filters.fuel_type_id)
    if filters.storage_unit_id is not None:
        statement = statement.where(FuelStorageUnit.id == filters.storage_unit_id)
    return statement


def _movements(filters: FuelReportFilters) -> Select:
    statement = (
        select(
            FuelStockMovement.id.label("movement_id"),
            FuelStockMovement.transaction_reference.label("transaction_reference"),
            FuelStockMovement.related_transaction_reference.label("related_reference"),
            FuelStockMovement.occurred_at.label("occurred_at"),
            FuelStockMovement.fuel_type_id.label("fuel_type_id"),
            FuelType.code.label("fuel_type"),
            FuelStockMovement.storage_unit_id.label("storage_unit_id"),
            FuelStorageUnit.code.label("drum"),
            FuelStockMovement.movement_type.label("movement_type"),
            FuelStockMovement.litres_delta.label("litres_delta"),
            FuelStockMovement.previous_balance.label("previous_balance"),
            FuelStockMovement.new_balance.label("new_balance"),
            FuelStockMovement.created_by_id.label("recorded_by_id"),
        )
        .join(FuelStorageUnit, FuelStorageUnit.id == FuelStockMovement.storage_unit_id)
        .join(FuelType, FuelType.id == FuelStockMovement.fuel_type_id)
    )
    return _movement_filters(
        _date_range(statement, FuelStockMovement.occurred_at, filters), filters
    )


def _reconciliations(filters: FuelReportFilters, *, variance_only: bool) -> Select:
    variance = FuelReconciliation.measured_litres - FuelReconciliation.book_litres
    statement = (
        select(
            FuelReconciliation.id.label("reconciliation_id"),
            FuelReconciliation.reference.label("reference"),
            FuelReconciliation.counted_at.label("counted_at"),
            FuelReconciliation.counted_by_id.label("counted_by_id"),
            FuelStorageUnit.id.label("storage_unit_id"),
            FuelStorageUnit.code.label("drum"),
            FuelType.id.label("fuel_type_id"),
            FuelType.code.label("fuel_type"),
            FuelReconciliation.book_litres.label("system_litres"),
            FuelReconciliation.measured_litres.label("physical_litres"),
            variance.label("variance_litres"),
            FuelReconciliation.notes.label("notes"),
        )
        .join(FuelStorageUnit, FuelStorageUnit.id == FuelReconciliation.storage_unit_id)
        .join(FuelType, FuelType.id == FuelStorageUnit.fuel_type_id)
    )
    if variance_only:
        statement = statement.where(variance != 0)
    if filters.fuel_type_id is not None:
        statement = statement.where(FuelStorageUnit.fuel_type_id == filters.fuel_type_id)
    if filters.storage_unit_id is not None:
        statement = statement.where(FuelStorageUnit.id == filters.storage_unit_id)
    return _date_range(statement, FuelReconciliation.counted_at, filters)


def _adjustments(filters: FuelReportFilters) -> Select:
    statement = (
        select(
            FuelStockMovement.id.label("movement_id"),
            FuelAdjustment.reference.label("reference"),
            FuelAdjustment.adjustment_type.label("adjustment_type"),
            FuelStockMovement.occurred_at.label("posted_at"),
            FuelStockMovement.fuel_type_id.label("fuel_type_id"),
            FuelType.code.label("fuel_type"),
            FuelStockMovement.storage_unit_id.label("storage_unit_id"),
            FuelStorageUnit.code.label("drum"),
            FuelAdjustment.reconciliation_id.label("reconciliation_id"),
            FuelAdjustment.reason.label("reason"),
            FuelAdjustment.created_by_id.label("submitted_by_id"),
            FuelAdjustment.approved_by_id.label("approved_by_id"),
            FuelStockMovement.litres_delta.label("litres_delta"),
            FuelStockMovement.previous_balance.label("previous_balance"),
            FuelStockMovement.new_balance.label("new_balance"),
            _reversed_litres(filters).label("reversal_litres_delta"),
        )
        .join(FuelAdjustment, FuelAdjustment.id == FuelStockMovement.adjustment_id)
        .join(FuelStorageUnit, FuelStorageUnit.id == FuelStockMovement.storage_unit_id)
        .join(FuelType, FuelType.id == FuelStockMovement.fuel_type_id)
        .where(FuelAdjustment.status == "posted")
    )
    return _movement_filters(
        _date_range(statement, FuelStockMovement.occurred_at, filters), filters
    )


def _consumption(filters: FuelReportFilters, asset_type: str) -> Select:
    statement = (
        select(FuelConsumptionMeasurement)
        .join(FuelAsset, FuelAsset.id == FuelConsumptionMeasurement.asset_id)
        .where(FuelAsset.asset_type == asset_type)
    )
    if filters.fuel_type_id is not None:
        statement = statement.where(FuelConsumptionMeasurement.fuel_type_id == filters.fuel_type_id)
    if filters.department_id is not None:
        statement = statement.where(FuelAsset.department_id == filters.department_id)
    if filters.asset_id is not None:
        statement = statement.where(FuelAsset.id == filters.asset_id)
    return _date_range(statement, FuelConsumptionMeasurement.period_end, filters)


def _activity(filters: FuelReportFilters) -> Select:
    statement = select(
        AuditLog.id.label("audit_id"),
        AuditLog.created_at.label("occurred_at"),
        AuditLog.actor_id.label("actor_id"),
        AuditLog.action.label("action"),
        AuditLog.entity_type.label("entity_type"),
        AuditLog.entity_id.label("entity_id"),
        AuditLog.after_data.label("details"),
    ).where(AuditLog.action.like("fuel.%"))
    return _date_range(statement, AuditLog.created_at, filters)


def _grouped_issues(session: Session, filters: FuelReportFilters, name: str) -> Select:
    issues = _issue_rows(filters).subquery()
    columns = [
        func.sum(issues.c.litres_issued).label("litres_issued"),
        func.sum(issues.c.litres_reversed).label("litres_reversed"),
        func.sum(issues.c.net_litres_issued).label("net_litres_issued"),
    ]
    if name == "departmental-usage":
        return (
            select(issues.c.department_id, issues.c.fuel_type_id, issues.c.fuel_type, *columns)
            .group_by(issues.c.department_id, issues.c.fuel_type_id, issues.c.fuel_type)
            .order_by(issues.c.department_id, issues.c.fuel_type_id)
        )
    issued_at = issues.c.issued_at
    if session.get_bind().dialect.name == "sqlite":
        modifiers = {
            "daily-issues": (),
            "weekly-issues": ("weekday 0", "-6 days"),
            "monthly-issues": ("start of month",),
        }
        period = func.date(issued_at, *modifiers[name])
    else:
        grain = {"daily-issues": "day", "weekly-issues": "week", "monthly-issues": "month"}[name]
        period = func.date(func.date_trunc(grain, func.timezone("UTC", issued_at)))
    return (
        select(period.label("period_start"), issues.c.fuel_type_id, issues.c.fuel_type, *columns)
        .group_by(period, issues.c.fuel_type_id, issues.c.fuel_type)
        .order_by(period.desc(), issues.c.fuel_type_id)
    )


def generate_fuel_report(
    session: Session,
    name: FuelReportName,
    filters: FuelReportFilters,
    *,
    offset: int,
    limit: int,
) -> tuple[list[dict[str, object]], list[str], int]:
    if filters.end_date == date.max:
        raise ValueError("end_date must be earlier than 9999-12-31.")
    if filters.start_date and filters.end_date and filters.start_date > filters.end_date:
        raise ValueError("start_date must be on or before end_date.")
    unsupported = set(filters.model_dump(exclude_none=True)) - SUPPORTED_FILTERS[name]
    if unsupported:
        raise ValueError(f"Unsupported filters for {name}: {', '.join(sorted(unsupported))}.")
    if name in {"vehicle-consumption", "boat-consumption"}:
        statement = _consumption(filters, "vehicle" if name.startswith("vehicle") else "boat")
        total = session.scalar(select(func.count()).select_from(statement.subquery())) or 0
        measurements = session.scalars(
            statement.order_by(
                FuelConsumptionMeasurement.period_end.desc(), FuelConsumptionMeasurement.id.desc()
            )
            .offset(offset)
            .limit(limit)
        )
        columns = list(FuelConsumptionResponse.model_fields)
        rows = [consumption_response(measurement).model_dump() for measurement in measurements]
        return rows, columns, total
    if name in {"issues", "vehicle-issues", "boat-issues"}:
        statement = _issue_rows(filters)
        if name != "issues":
            statement = statement.where(FuelAsset.asset_type == name.split("-")[0])
        statement = statement.order_by(FuelIssue.issued_at.desc(), FuelStockMovement.id.desc())
    elif name in {"daily-issues", "weekly-issues", "monthly-issues", "departmental-usage"}:
        statement = _grouped_issues(session, filters, name)
    elif name == "receipts":
        statement = _receipts(filters).order_by(
            FuelReceipt.received_at.desc(), FuelStockMovement.id.desc()
        )
    elif name == "stock":
        statement = _stock(filters).order_by(FuelStorageUnit.code, FuelStorageUnit.id)
    elif name == "drum-movements":
        statement = _movements(filters).order_by(
            FuelStockMovement.occurred_at.desc(), FuelStockMovement.id.desc()
        )
    elif name in {"reconciliations", "variances"}:
        statement = _reconciliations(filters, variance_only=name == "variances").order_by(
            FuelReconciliation.counted_at.desc(), FuelReconciliation.id.desc()
        )
    elif name == "adjustments":
        statement = _adjustments(filters).order_by(
            FuelStockMovement.occurred_at.desc(), FuelStockMovement.id.desc()
        )
    else:
        statement = _activity(filters).order_by(AuditLog.created_at.desc(), AuditLog.id.desc())
    total = (
        session.scalar(select(func.count()).select_from(statement.order_by(None).subquery())) or 0
    )
    columns = list(statement.selected_columns.keys())
    rows = [dict(row) for row in session.execute(statement.offset(offset).limit(limit)).mappings()]
    if name == "user-activity":
        for row in rows:
            row["details"] = json.dumps(row["details"], ensure_ascii=False, sort_keys=True)
    return rows, columns, total


def fuel_dashboard(session: Session) -> dict[str, object]:
    drums = list_storage(session, offset=0, limit=None)
    balances: dict[str, Decimal] = {"diesel": Decimal(0), "petrol": Decimal(0)}
    type_codes = dict(session.execute(select(FuelType.id, FuelType.code)).all())
    for drum in drums:
        code = type_codes[drum.fuel_type_id]
        balances[code] = balances.get(code, Decimal(0)) + drum.balance_litres
    totals = session.execute(
        select(FuelStockMovement.movement_type, func.sum(FuelStockMovement.litres_delta))
        .where(FuelStockMovement.movement_type.in_(["receipt", "issue"]))
        .group_by(FuelStockMovement.movement_type)
    ).all()
    by_type = dict(totals)
    original = aliased(FuelStockMovement)
    reversals = dict(
        session.execute(
            select(original.movement_type, func.sum(FuelStockMovement.litres_delta))
            .join(FuelReversal, FuelReversal.id == FuelStockMovement.reversal_id)
            .join(original, original.id == FuelReversal.original_movement_id)
            .where(
                original.movement_type.in_(["receipt", "issue"]), FuelReversal.status == "posted"
            )
            .group_by(original.movement_type)
        ).all()
    )
    recent = [
        dict(row)
        for row in session.execute(
            _movements(FuelReportFilters())
            .order_by(FuelStockMovement.occurred_at.desc(), FuelStockMovement.id.desc())
            .limit(10)
        ).mappings()
    ]
    return {
        "diesel_balance_litres": balances["diesel"],
        "petrol_balance_litres": balances["petrol"],
        "drums": [drum.model_dump() for drum in drums],
        "active_drums": sum(drum.is_active for drum in drums),
        "active_pumps": session.scalar(select(func.count(FuelPump.id)).where(FuelPump.is_active)),
        "litres_received": by_type.get("receipt", Decimal(0)),
        "litres_issued": -by_type.get("issue", Decimal(0)),
        "net_litres_received": by_type.get("receipt", Decimal(0))
        + reversals.get("receipt", Decimal(0)),
        "net_litres_issued": -by_type.get("issue", Decimal(0)) - reversals.get("issue", Decimal(0)),
        "low_stock_alerts": [
            drum.model_dump() for drum in drums if drum.is_active and drum.is_low_stock
        ],
        "pending_requests": session.scalar(
            select(func.count(FuelRequest.id)).where(FuelRequest.status == "submitted")
        ),
        "recent_transactions": recent,
    }
