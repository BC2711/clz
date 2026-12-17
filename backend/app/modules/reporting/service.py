from __future__ import annotations

from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from typing import Any
from uuid import UUID

from sqlalchemy import and_, case, func, literal, select
from sqlalchemy.orm import Session

from app.modules.disposal.models import DisposalItem, DisposalRequest, QuarantineRecord
from app.modules.identity.models import Department, User, UserDepartment
from app.modules.inventory.models import (
    BinLocation,
    Category,
    Item,
    StockBalance,
    Store,
    Unit,
)
from app.modules.platform.models import AuditLog
from app.modules.procurement.models import (
    GoodsReceivedItem,
    GoodsReceivedNote,
)
from app.modules.reporting.schemas import ReportFilters, ReportName
from app.modules.requisitions.models import (
    ApprovalRecord,
    Requisition,
    RequisitionItem,
    StockIssue,
    StockIssueItem,
)
from app.modules.stock_control.models import (
    StockReturn,
    StockReturnItem,
    Stocktake,
    StocktakeCount,
    StockTransaction,
)

REPORT_COLUMNS: dict[str, list[str]] = {
    "current-stock": [
        "part_number",
        "item",
        "category",
        "unit",
        "store",
        "bin",
        "quantity_on_hand",
        "minimum_stock_level",
        "expiry_date",
    ],
    "departmental-stock": [
        "department",
        "part_number",
        "item",
        "store",
        "quantity_issued",
        "quantity_returned",
        "net_movement",
    ],
    "stock-movements": [
        "created_at",
        "movement_type",
        "part_number",
        "item",
        "store",
        "bin",
        "quantity_delta",
        "previous_balance",
        "new_balance",
        "reference_number",
        "note",
    ],
    "goods-received": [
        "received_at",
        "reference",
        "supplier",
        "part_number",
        "item",
        "store",
        "quantity_delivered",
        "quantity_accepted",
        "quantity_rejected",
        "quantity_missing",
        "received_by",
    ],
    "stock-issuing": [
        "issued_at",
        "reference",
        "department",
        "part_number",
        "item",
        "store",
        "quantity_issued",
        "issued_by",
    ],
    "outstanding-requisitions": [
        "reference",
        "status",
        "requested_at",
        "department",
        "requester",
        "part_number",
        "item",
        "quantity_requested",
    ],
    "approved-rejected-requisitions": [
        "reference",
        "decision",
        "decided_at",
        "department",
        "requester",
        "part_number",
        "item",
        "quantity_requested",
        "comments",
    ],
    "low-stock": [
        "part_number",
        "item",
        "category",
        "store",
        "quantity_on_hand",
        "minimum_stock_level",
        "shortfall",
    ],
    "stocktake-variance": [
        "stocktake_reference",
        "completed_at",
        "store",
        "part_number",
        "item",
        "bin",
        "quantity_expected",
        "quantity_counted",
        "variance",
    ],
    "expired-damaged-stock": [
        "condition",
        "part_number",
        "item",
        "store",
        "quantity",
        "expiry_date",
        "recorded_at",
        "stock_condition",
        "reason",
    ],
    "disposals": [
        "reference",
        "status",
        "requested_at",
        "approved_at",
        "disposed_at",
        "part_number",
        "item",
        "store",
        "quantity_to_dispose",
        "responsible_officer",
        "reason",
    ],
    "user-activity": [
        "created_at",
        "username",
        "user_id",
        "action",
        "module",
        "record_type",
        "record_id",
        "remote_address",
    ],
}

SUPPORTED_FILTERS: dict[str, set[str]] = {
    "current-stock": {"category_id", "store_id", "item_id"},
    "departmental-stock": {
        "start_date",
        "end_date",
        "category_id",
        "department_id",
        "store_id",
        "item_id",
    },
    "stock-movements": {
        "start_date",
        "end_date",
        "category_id",
        "store_id",
        "item_id",
        "transaction_type",
    },
    "goods-received": {"start_date", "end_date", "category_id", "store_id", "item_id"},
    "stock-issuing": {
        "start_date",
        "end_date",
        "category_id",
        "department_id",
        "store_id",
        "item_id",
    },
    "outstanding-requisitions": {
        "start_date",
        "end_date",
        "category_id",
        "department_id",
        "item_id",
    },
    "approved-rejected-requisitions": {
        "start_date",
        "end_date",
        "category_id",
        "department_id",
        "item_id",
    },
    "low-stock": {"category_id", "store_id", "item_id"},
    "stocktake-variance": {
        "start_date",
        "end_date",
        "category_id",
        "store_id",
        "item_id",
    },
    "expired-damaged-stock": {
        "start_date",
        "end_date",
        "category_id",
        "store_id",
        "item_id",
    },
    "disposals": {
        "start_date",
        "end_date",
        "category_id",
        "store_id",
        "item_id",
    },
    "user-activity": {"start_date", "end_date", "department_id"},
}


def _date_range(statement: Any, column: Any, filters: ReportFilters) -> Any:
    if filters.start_date is not None:
        statement = statement.where(
            column >= datetime.combine(filters.start_date, time.min, tzinfo=UTC)
        )
    if filters.end_date is not None:
        statement = statement.where(
            column < datetime.combine(filters.end_date + timedelta(days=1), time.min, tzinfo=UTC)
        )
    return statement


def _item_filters(statement: Any, filters: ReportFilters) -> Any:
    if filters.item_id is not None:
        statement = statement.where(Item.id == filters.item_id)
    if filters.category_id is not None:
        statement = statement.where(Item.category_id == filters.category_id)
    return statement


def _mapping_rows(session: Session, statement: Any) -> list[dict[str, object]]:
    return [dict(row) for row in session.execute(statement).mappings().all()]


def _current_stock(session: Session, filters: ReportFilters) -> list[dict[str, object]]:
    statement = (
        select(
            Item.part_number.label("part_number"),
            Item.name.label("item"),
            Category.name.label("category"),
            Unit.symbol.label("unit"),
            Store.name.label("store"),
            BinLocation.code.label("bin"),
            StockBalance.quantity_on_hand.label("quantity_on_hand"),
            Item.minimum_stock_level.label("minimum_stock_level"),
            Item.expiry_date.label("expiry_date"),
        )
        .join(Item, Item.id == StockBalance.item_id)
        .join(Store, Store.id == StockBalance.store_id)
        .join(Unit, Unit.id == Item.unit_id)
        .outerjoin(Category, Category.id == Item.category_id)
        .outerjoin(BinLocation, BinLocation.id == StockBalance.bin_location_id)
        .where(Item.is_active.is_(True))
        .order_by(Item.part_number, Store.code, BinLocation.code)
    )
    statement = _item_filters(statement, filters)
    if filters.store_id is not None:
        statement = statement.where(StockBalance.store_id == filters.store_id)
    return _mapping_rows(session, statement)


def _departmental_stock(session: Session, filters: ReportFilters) -> list[dict[str, object]]:
    issues = (
        select(
            StockIssue.department_id.label("department_id"),
            Department.name.label("department"),
            Item.id.label("item_id"),
            Item.part_number.label("part_number"),
            Item.name.label("item"),
            StockIssueItem.store_id.label("store_id"),
            Store.name.label("store"),
            func.sum(StockIssueItem.quantity_issued).label("quantity_issued"),
        )
        .join(StockIssue, StockIssue.id == StockIssueItem.stock_issue_id)
        .join(Department, Department.id == StockIssue.department_id)
        .join(Item, Item.id == StockIssueItem.item_id)
        .join(Store, Store.id == StockIssueItem.store_id)
        .where(StockIssue.posted_at.is_not(None))
        .group_by(
            StockIssue.department_id,
            Department.name,
            Item.id,
            Item.part_number,
            Item.name,
            StockIssueItem.store_id,
            Store.name,
        )
    )
    issues = _date_range(issues, StockIssue.posted_at, filters)
    issues = _item_filters(issues, filters)
    if filters.department_id is not None:
        issues = issues.where(StockIssue.department_id == filters.department_id)
    if filters.store_id is not None:
        issues = issues.where(StockIssueItem.store_id == filters.store_id)

    returns = (
        select(
            func.coalesce(StockIssue.department_id, StockReturn.department_id).label(
                "department_id"
            ),
            Department.name.label("department"),
            StockReturnItem.item_id.label("item_id"),
            Item.part_number.label("part_number"),
            Item.name.label("item"),
            func.coalesce(StockIssueItem.store_id, StockReturnItem.store_id).label("store_id"),
            Store.name.label("store"),
            func.sum(StockReturnItem.quantity_accepted).label("quantity_returned"),
        )
        .select_from(StockReturn)
        .outerjoin(StockIssue, StockIssue.id == StockReturn.stock_issue_id)
        .join(StockReturnItem, StockReturnItem.stock_return_id == StockReturn.id)
        .outerjoin(
            StockIssueItem,
            StockIssueItem.id == StockReturnItem.stock_issue_item_id,
        )
        .join(
            Department,
            Department.id == func.coalesce(StockIssue.department_id, StockReturn.department_id),
        )
        .join(Item, Item.id == StockReturnItem.item_id)
        .join(
            Store,
            Store.id == func.coalesce(StockIssueItem.store_id, StockReturnItem.store_id),
        )
        .where(StockReturn.posted_at.is_not(None))
        .group_by(
            func.coalesce(StockIssue.department_id, StockReturn.department_id),
            Department.name,
            StockReturnItem.item_id,
            Item.part_number,
            Item.name,
            func.coalesce(StockIssueItem.store_id, StockReturnItem.store_id),
            Store.name,
        )
    )
    returns = _date_range(returns, StockReturn.posted_at, filters)
    returns = _item_filters(returns, filters)
    if filters.department_id is not None:
        returns = returns.where(
            func.coalesce(StockIssue.department_id, StockReturn.department_id)
            == filters.department_id
        )
    if filters.store_id is not None:
        returns = returns.where(StockIssueItem.store_id == filters.store_id)
    combined: dict[tuple[UUID, UUID, UUID], dict[str, object]] = {}
    for row in session.execute(issues):
        combined[(row.department_id, row.item_id, row.store_id)] = {
            "department": row.department,
            "part_number": row.part_number,
            "item": row.item,
            "store": row.store,
            "quantity_issued": row.quantity_issued,
            "quantity_returned": Decimal("0"),
        }
    for row in session.execute(returns):
        key = (row.department_id, row.item_id, row.store_id)
        values = combined.setdefault(
            key,
            {
                "department": row.department,
                "part_number": row.part_number,
                "item": row.item,
                "store": row.store,
                "quantity_issued": Decimal("0"),
                "quantity_returned": Decimal("0"),
            },
        )
        values["quantity_returned"] = row.quantity_returned
    for values in combined.values():
        values["net_movement"] = values["quantity_issued"] - values["quantity_returned"]
    return list(combined.values())


def _stock_movements(session: Session, filters: ReportFilters) -> list[dict[str, object]]:
    statement = (
        select(
            StockTransaction.created_at.label("created_at"),
            StockTransaction.movement_type.label("movement_type"),
            Item.part_number.label("part_number"),
            Item.name.label("item"),
            Store.name.label("store"),
            BinLocation.code.label("bin"),
            StockTransaction.quantity_delta.label("quantity_delta"),
            StockTransaction.previous_balance.label("previous_balance"),
            StockTransaction.new_balance.label("new_balance"),
            StockTransaction.reference_number.label("reference_number"),
            StockTransaction.note.label("note"),
        )
        .join(Item, Item.id == StockTransaction.item_id)
        .join(Store, Store.id == StockTransaction.store_id)
        .outerjoin(BinLocation, BinLocation.id == StockTransaction.bin_location_id)
        .order_by(StockTransaction.created_at.desc(), StockTransaction.id)
    )
    statement = _date_range(statement, StockTransaction.created_at, filters)
    statement = _item_filters(statement, filters)
    if filters.store_id is not None:
        statement = statement.where(StockTransaction.store_id == filters.store_id)
    if filters.transaction_type is not None:
        statement = statement.where(StockTransaction.movement_type == filters.transaction_type)
    return _mapping_rows(session, statement)


def _goods_received(session: Session, filters: ReportFilters) -> list[dict[str, object]]:
    from app.modules.procurement.models import Supplier

    statement = (
        select(
            GoodsReceivedNote.received_at.label("received_at"),
            GoodsReceivedNote.reference.label("reference"),
            Supplier.name.label("supplier"),
            Item.part_number.label("part_number"),
            Item.name.label("item"),
            Store.name.label("store"),
            GoodsReceivedItem.quantity_delivered.label("quantity_delivered"),
            GoodsReceivedItem.quantity_accepted.label("quantity_accepted"),
            GoodsReceivedItem.quantity_rejected.label("quantity_rejected"),
            GoodsReceivedItem.quantity_missing.label("quantity_missing"),
            User.display_name.label("received_by"),
        )
        .join(
            GoodsReceivedItem,
            GoodsReceivedItem.goods_received_note_id == GoodsReceivedNote.id,
        )
        .join(Supplier, Supplier.id == GoodsReceivedNote.supplier_id)
        .join(Item, Item.id == GoodsReceivedItem.item_id)
        .join(Store, Store.id == GoodsReceivedNote.receiving_store_id)
        .join(User, User.id == GoodsReceivedNote.received_by_id)
        .where(GoodsReceivedNote.posted_at.is_not(None))
        .order_by(GoodsReceivedNote.received_at.desc(), GoodsReceivedNote.reference)
    )
    statement = _date_range(statement, GoodsReceivedNote.posted_at, filters)
    statement = _item_filters(statement, filters)
    if filters.store_id is not None:
        statement = statement.where(GoodsReceivedNote.receiving_store_id == filters.store_id)
    return _mapping_rows(session, statement)


def _stock_issuing(session: Session, filters: ReportFilters) -> list[dict[str, object]]:
    statement = (
        select(
            StockIssue.issued_at.label("issued_at"),
            StockIssue.reference.label("reference"),
            Department.name.label("department"),
            Item.part_number.label("part_number"),
            Item.name.label("item"),
            Store.name.label("store"),
            StockIssueItem.quantity_issued.label("quantity_issued"),
            User.display_name.label("issued_by"),
        )
        .join(StockIssueItem, StockIssueItem.stock_issue_id == StockIssue.id)
        .join(Department, Department.id == StockIssue.department_id)
        .join(Item, Item.id == StockIssueItem.item_id)
        .join(Store, Store.id == StockIssueItem.store_id)
        .join(User, User.id == StockIssue.issued_by_id)
        .where(StockIssue.posted_at.is_not(None))
        .order_by(StockIssue.posted_at.desc(), StockIssue.reference)
    )
    statement = _date_range(statement, StockIssue.posted_at, filters)
    statement = _item_filters(statement, filters)
    if filters.department_id is not None:
        statement = statement.where(StockIssue.department_id == filters.department_id)
    if filters.store_id is not None:
        statement = statement.where(StockIssueItem.store_id == filters.store_id)
    return _mapping_rows(session, statement)


def _requisition_lines(
    session: Session, filters: ReportFilters, *, outstanding: bool
) -> list[dict[str, object]]:
    statement = (
        select(
            Requisition.reference.label("reference"),
            Requisition.status.label("status"),
            Requisition.requested_at.label("requested_at"),
            Department.name.label("department"),
            User.display_name.label("requester"),
            Item.part_number.label("part_number"),
            Item.name.label("item"),
            RequisitionItem.quantity_requested.label("quantity_requested"),
        )
        .join(RequisitionItem, RequisitionItem.requisition_id == Requisition.id)
        .join(Department, Department.id == Requisition.department_id)
        .join(User, User.id == Requisition.requested_by_id)
        .join(Item, Item.id == RequisitionItem.item_id)
        .order_by(Requisition.requested_at.desc(), Requisition.reference)
    )
    if outstanding:
        statement = statement.where(
            Requisition.status.in_(("Pending Approval", "Approved", "Partially Issued"))
        )
        statement = _date_range(statement, Requisition.requested_at, filters)
    else:
        statement = (
            statement.add_columns(
                ApprovalRecord.decision.label("decision"),
                ApprovalRecord.decided_at.label("decided_at"),
                ApprovalRecord.comments.label("comments"),
            )
            .join(ApprovalRecord, ApprovalRecord.requisition_id == Requisition.id)
            .where(ApprovalRecord.decision.in_(("Approved", "Rejected")))
        )
        statement = _date_range(statement, ApprovalRecord.decided_at, filters)
    statement = _item_filters(statement, filters)
    if filters.department_id is not None:
        statement = statement.where(Requisition.department_id == filters.department_id)
    return _mapping_rows(session, statement)


def _low_stock(session: Session, filters: ReportFilters) -> list[dict[str, object]]:
    available_quantity = func.sum(
        case(
            (BinLocation.is_quarantine.is_(True), 0),
            else_=func.coalesce(StockBalance.quantity_on_hand, 0),
        )
    )
    balance_join = [StockBalance.item_id == Item.id]
    if filters.store_id is not None:
        balance_join.append(StockBalance.store_id == filters.store_id)
    statement = (
        select(
            Item.part_number.label("part_number"),
            Item.name.label("item"),
            Category.name.label("category"),
            available_quantity.label("quantity_on_hand"),
            Item.minimum_stock_level.label("minimum_stock_level"),
            (Item.minimum_stock_level - available_quantity).label("shortfall"),
        )
        .select_from(Item)
        .outerjoin(StockBalance, and_(*balance_join))
        .outerjoin(BinLocation, BinLocation.id == StockBalance.bin_location_id)
        .outerjoin(Category, Category.id == Item.category_id)
        .where(Item.is_active.is_(True), Item.minimum_stock_level > 0)
        .group_by(
            Item.id,
            Item.part_number,
            Item.name,
            Category.name,
            Item.minimum_stock_level,
        )
        .having(available_quantity < Item.minimum_stock_level)
        .order_by(Item.part_number)
    )
    statement = _item_filters(statement, filters)
    store_name = (
        session.scalar(select(Store.name).where(Store.id == filters.store_id))
        if filters.store_id is not None
        else "All stores"
    )
    return [{**row, "store": store_name} for row in _mapping_rows(session, statement)]


def _stocktake_variance(session: Session, filters: ReportFilters) -> list[dict[str, object]]:
    count_quantity = func.coalesce(
        StocktakeCount.quantity_verified, StocktakeCount.quantity_counted
    )
    statement = (
        select(
            Stocktake.reference.label("stocktake_reference"),
            Stocktake.completed_at.label("completed_at"),
            Store.name.label("store"),
            Item.part_number.label("part_number"),
            Item.name.label("item"),
            BinLocation.code.label("bin"),
            StocktakeCount.quantity_expected.label("quantity_expected"),
            count_quantity.label("quantity_counted"),
            (count_quantity - StocktakeCount.quantity_expected).label("variance"),
        )
        .join(Stocktake, Stocktake.id == StocktakeCount.stocktake_id)
        .join(Store, Store.id == Stocktake.store_id)
        .join(Item, Item.id == StocktakeCount.item_id)
        .outerjoin(BinLocation, BinLocation.id == StocktakeCount.bin_location_id)
        .where(
            StocktakeCount.quantity_counted.is_not(None),
            count_quantity != StocktakeCount.quantity_expected,
        )
        .order_by(Stocktake.completed_at.desc(), Stocktake.reference)
    )
    if filters.start_date is not None:
        statement = statement.where(
            Stocktake.completed_at >= datetime.combine(filters.start_date, time.min, tzinfo=UTC)
        )
    if filters.end_date is not None:
        statement = statement.where(
            Stocktake.completed_at
            < datetime.combine(filters.end_date + timedelta(days=1), time.min, tzinfo=UTC)
        )
    statement = _item_filters(statement, filters)
    if filters.store_id is not None:
        statement = statement.where(Stocktake.store_id == filters.store_id)
    return _mapping_rows(session, statement)


def _expired_damaged(session: Session, filters: ReportFilters) -> list[dict[str, object]]:
    today = date.today()
    expired = (
        select(
            Item.part_number.label("part_number"),
            Item.name.label("item"),
            Store.name.label("store"),
            StockBalance.quantity_on_hand.label("quantity"),
            Item.expiry_date.label("expiry_date"),
            StockBalance.updated_at.label("recorded_at"),
            literal(None).label("stock_condition"),
            Item.description.label("reason"),
        )
        .join(StockBalance, StockBalance.item_id == Item.id)
        .join(Store, Store.id == StockBalance.store_id)
        .where(Item.expiry_date.is_not(None), Item.expiry_date < today)
    )
    expired = _item_filters(expired, filters)
    if filters.store_id is not None:
        expired = expired.where(StockBalance.store_id == filters.store_id)
    if filters.start_date is not None:
        expired = expired.where(Item.expiry_date >= filters.start_date)
    if filters.end_date is not None:
        expired = expired.where(Item.expiry_date <= filters.end_date)
    result = [
        {"condition": "Expired", **row}
        for row in _mapping_rows(session, expired)
        if row["quantity"] > 0
    ]

    damaged = (
        select(
            Item.part_number.label("part_number"),
            Item.name.label("item"),
            Store.name.label("store"),
            (QuarantineRecord.quantity_quarantined - QuarantineRecord.quantity_disposed).label(
                "quantity"
            ),
            Item.expiry_date.label("expiry_date"),
            QuarantineRecord.recorded_at.label("recorded_at"),
            QuarantineRecord.condition.label("stock_condition"),
            QuarantineRecord.reason.label("reason"),
        )
        .join(Item, Item.id == QuarantineRecord.item_id)
        .join(Store, Store.id == QuarantineRecord.store_id)
        .where(
            QuarantineRecord.reason_type == "damaged",
            QuarantineRecord.quantity_disposed < QuarantineRecord.quantity_quarantined,
        )
    )
    damaged = _item_filters(damaged, filters)
    damaged = _date_range(damaged, QuarantineRecord.recorded_at, filters)
    if filters.store_id is not None:
        damaged = damaged.where(QuarantineRecord.store_id == filters.store_id)
    result.extend(
        {"condition": "Damaged", **row}
        for row in _mapping_rows(session, damaged)
        if row["quantity"] > 0
    )
    return result


def _disposals(session: Session, filters: ReportFilters) -> list[dict[str, object]]:
    statement = (
        select(
            DisposalRequest.reference.label("reference"),
            DisposalRequest.status.label("status"),
            DisposalRequest.requested_at.label("requested_at"),
            DisposalRequest.approved_at.label("approved_at"),
            DisposalRequest.posted_at.label("disposed_at"),
            Item.part_number.label("part_number"),
            Item.name.label("item"),
            Store.name.label("store"),
            DisposalItem.quantity_to_dispose.label("quantity_to_dispose"),
            User.display_name.label("responsible_officer"),
            DisposalRequest.reason.label("reason"),
        )
        .join(DisposalItem, DisposalItem.disposal_request_id == DisposalRequest.id)
        .join(Item, Item.id == DisposalItem.item_id)
        .join(Store, Store.id == DisposalItem.store_id)
        .outerjoin(User, User.id == DisposalRequest.disposed_by_id)
        .order_by(DisposalRequest.requested_at.desc(), DisposalRequest.reference)
    )
    date_column = func.coalesce(
        DisposalRequest.posted_at,
        DisposalRequest.approved_at,
        DisposalRequest.requested_at,
    )
    statement = _date_range(statement, date_column, filters)
    statement = _item_filters(statement, filters)
    if filters.store_id is not None:
        statement = statement.where(DisposalItem.store_id == filters.store_id)
    return _mapping_rows(session, statement)


def _user_activity(session: Session, filters: ReportFilters) -> list[dict[str, object]]:
    statement = (
        select(
            AuditLog.created_at.label("created_at"),
            User.username.label("username"),
            AuditLog.actor_id.label("user_id"),
            AuditLog.action.label("action"),
            AuditLog.module.label("module"),
            AuditLog.entity_type.label("record_type"),
            AuditLog.entity_id.label("record_id"),
            AuditLog.remote_address.label("remote_address"),
        )
        .outerjoin(User, User.id == AuditLog.actor_id)
        .order_by(AuditLog.created_at.desc(), AuditLog.id)
    )
    statement = _date_range(statement, AuditLog.created_at, filters)
    if filters.department_id is not None:
        department_users = select(UserDepartment.user_id).where(
            UserDepartment.department_id == filters.department_id
        )
        statement = statement.where(AuditLog.actor_id.in_(department_users))
    return _mapping_rows(session, statement)


_REPORTS = {
    "current-stock": _current_stock,
    "departmental-stock": _departmental_stock,
    "stock-movements": _stock_movements,
    "goods-received": _goods_received,
    "stock-issuing": _stock_issuing,
    "outstanding-requisitions": lambda session, filters: _requisition_lines(
        session, filters, outstanding=True
    ),
    "approved-rejected-requisitions": lambda session, filters: _requisition_lines(
        session, filters, outstanding=False
    ),
    "low-stock": _low_stock,
    "stocktake-variance": _stocktake_variance,
    "expired-damaged-stock": _expired_damaged,
    "disposals": _disposals,
    "user-activity": _user_activity,
}


def generate_report(
    session: Session,
    *,
    report_name: ReportName,
    filters: ReportFilters,
    offset: int,
    limit: int | None,
) -> tuple[list[dict[str, object]], list[str], int]:
    if (
        filters.start_date is not None
        and filters.end_date is not None
        and filters.start_date > filters.end_date
    ):
        raise ValueError("start_date must be on or before end_date.")
    if filters.transaction_type is not None and filters.transaction_type not in {
        "receipt",
        "issue",
        "return",
        "transfer",
        "adjustment",
        "disposal",
    }:
        raise ValueError("transaction_type is not a supported stock movement.")
    supplied_filters = set(filters.model_dump(exclude_none=True))
    unsupported = supplied_filters - SUPPORTED_FILTERS[report_name]
    if unsupported:
        raise ValueError(
            f"Filters are not supported for {report_name}: {', '.join(sorted(unsupported))}."
        )

    rows = _REPORTS[report_name](session, filters)
    columns = REPORT_COLUMNS[report_name]
    total = len(rows)
    return (
        [
            {column: row.get(column) for column in columns}
            for row in rows[offset : offset + limit if limit is not None else None]
        ],
        columns,
        total,
    )
