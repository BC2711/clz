from __future__ import annotations

from datetime import UTC, datetime, timedelta
from uuid import UUID

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.modules.fuel.models import FuelRequest
from app.modules.identity.models import (
    Permission,
    Role,
    RolePermission,
    User,
    UserRole,
)
from app.modules.inventory.models import BinLocation, Item, StockBalance
from app.modules.platform.models import Notification
from app.modules.procurement.models import PurchaseRequest
from app.modules.requisitions.models import Requisition
from app.modules.stock_control.models import Stocktake, StocktakeCount


def create_notification(
    session: Session,
    *,
    user_id: UUID,
    title: str,
    message: str,
    notification_type: str,
    dedupe_key: str | None,
    payload: dict[str, object] | None = None,
) -> Notification:
    if dedupe_key is not None:
        existing = session.scalar(
            select(Notification).where(
                Notification.user_id == user_id,
                Notification.dedupe_key == dedupe_key,
            )
        )
        if existing is not None:
            return existing
    notification = Notification(
        user_id=user_id,
        title=title,
        message=message,
        notification_type=notification_type,
        dedupe_key=dedupe_key,
        payload=payload,
    )
    session.add(notification)
    return notification


def _users_with_permissions(session: Session, permission_codes: set[str]) -> list[UUID]:
    if not permission_codes:
        return []
    return list(
        session.scalars(
            select(User.id)
            .join(UserRole, UserRole.user_id == User.id)
            .join(Role, Role.id == UserRole.role_id)
            .join(RolePermission, RolePermission.role_id == Role.id)
            .join(Permission, Permission.id == RolePermission.permission_id)
            .where(
                User.is_active.is_(True),
                Role.is_active.is_(True),
                Permission.code.in_(permission_codes),
            )
            .distinct()
        )
    )


def _notify_permissions(
    session: Session,
    *,
    permission_codes: set[str],
    title: str,
    message: str,
    notification_type: str,
    dedupe_key: str,
    payload: dict[str, object],
) -> None:
    for user_id in _users_with_permissions(session, permission_codes):
        create_notification(
            session,
            user_id=user_id,
            title=title,
            message=message,
            notification_type=notification_type,
            dedupe_key=dedupe_key,
            payload=payload,
        )


def _mark_unread_notifications_read(
    session: Session,
    *,
    notification_type: str,
    payload_key: str,
    reference_id: UUID,
) -> None:
    reference = str(reference_id)
    for notification in session.scalars(
        select(Notification).where(
            Notification.notification_type == notification_type,
            Notification.read_at.is_(None),
        )
    ):
        if (notification.payload or {}).get(payload_key) == reference:
            notification.read_at = datetime.now(UTC)


def notify_for_audit_event(
    session: Session,
    *,
    action: str,
    entity_type: str,
    entity_id: UUID,
    after_data: dict[str, object] | None,
) -> None:
    if entity_type == "fuel_request" and action == "fuel.request_submitted":
        fuel_request = session.get(FuelRequest, entity_id)
        if fuel_request is not None:
            _notify_permissions(
                session,
                permission_codes={"fuel:review_requests"},
                title="Fuel request awaiting Procurement",
                message=f"Fuel request {fuel_request.reference} is awaiting review.",
                notification_type="fuel_request.pending_approval",
                dedupe_key=f"fuel-request-pending:{fuel_request.id}",
                payload={
                    "fuel_request_id": str(fuel_request.id),
                    "reference": fuel_request.reference,
                },
            )
        return

    if entity_type == "fuel_request" and action == "fuel.request_reviewed":
        fuel_request = session.get(FuelRequest, entity_id)
        if fuel_request is None:
            return
        decision = (after_data or {}).get("decision")
        if decision not in ("approved", "rejected"):
            raise ValueError("Fuel request review requires an approved or rejected decision.")
        _mark_unread_notifications_read(
            session,
            notification_type="fuel_request.pending_approval",
            payload_key="fuel_request_id",
            reference_id=fuel_request.id,
        )
        create_notification(
            session,
            user_id=fuel_request.requested_by_id,
            title=f"Fuel request {decision}",
            message=f"Fuel request {fuel_request.reference} was {decision}.",
            notification_type=f"fuel_request.{decision}",
            dedupe_key=f"fuel-request-decision:{fuel_request.id}:{decision}",
            payload={
                "fuel_request_id": str(fuel_request.id),
                "reference": fuel_request.reference,
                "comments": (after_data or {}).get("comments"),
            },
        )
        return

    if entity_type == "requisition" and action == "requisitions.submitted":
        requisition = session.get(Requisition, entity_id)
        if requisition is not None:
            _notify_permissions(
                session,
                permission_codes={"requisitions:review"},
                title="Requisition awaiting approval",
                message=f"Requisition {requisition.reference} is awaiting a decision.",
                notification_type="requisition.pending_approval",
                dedupe_key=f"requisition-submitted:{requisition.id}",
                payload={"requisition_id": str(requisition.id), "reference": requisition.reference},
            )
        return

    if entity_type == "requisition" and action in {
        "requisitions.approved",
        "requisitions.rejected",
    }:
        requisition = session.get(Requisition, entity_id)
        if requisition is None:
            return
        decision = "approved" if action.endswith(".approved") else "rejected"
        _mark_unread_notifications_read(
            session,
            notification_type="requisition.pending_approval",
            payload_key="requisition_id",
            reference_id=requisition.id,
        )
        create_notification(
            session,
            user_id=requisition.requested_by_id,
            title=f"Requisition {decision}",
            message=f"Requisition {requisition.reference} was {decision}.",
            notification_type=f"requisition.{decision}",
            dedupe_key=f"requisition-decision:{requisition.id}:{decision}",
            payload={
                "requisition_id": str(requisition.id),
                "reference": requisition.reference,
                "comments": (after_data or {}).get("comments"),
            },
        )
        if decision == "approved":
            _notify_permissions(
                session,
                permission_codes={"stock_issues:post"},
                title="Approved requisition awaiting Stores",
                message=f"Requisition {requisition.reference} is ready for issuing.",
                notification_type="requisition.awaiting_stores",
                dedupe_key=f"requisition-awaiting-stores:{requisition.id}",
                payload={"requisition_id": str(requisition.id), "reference": requisition.reference},
            )
        return

    if entity_type == "requisition" and action == "requisitions.issued":
        for notification in session.scalars(
            select(Notification).where(
                Notification.notification_type == "requisition.awaiting_stores",
                Notification.read_at.is_(None),
            )
        ):
            if (notification.payload or {}).get("requisition_id") == str(entity_id):
                notification.read_at = datetime.now(UTC)
        return

    if entity_type == "purchase_request" and action == "purchase_requests.submitted":
        purchase_request = session.get(PurchaseRequest, entity_id)
        if purchase_request is not None:
            _notify_permissions(
                session,
                permission_codes={"expenditure_requests:review"},
                title="Purchase request awaiting Finance",
                message=f"Purchase request {purchase_request.reference} is awaiting review.",
                notification_type="purchase_request.pending_approval",
                dedupe_key=f"purchase-request-pending:{purchase_request.id}",
                payload={
                    "purchase_request_id": str(purchase_request.id),
                    "reference": purchase_request.reference,
                },
            )
        return

    if entity_type == "purchase_request" and action in {
        "purchase_requests.finance_approved",
        "purchase_requests.finance_rejected",
    }:
        purchase_request = session.get(PurchaseRequest, entity_id)
        if purchase_request is not None:
            decision = "approved" if action.endswith("_approved") else "rejected"
            _mark_unread_notifications_read(
                session,
                notification_type="purchase_request.pending_approval",
                payload_key="purchase_request_id",
                reference_id=purchase_request.id,
            )
            create_notification(
                session,
                user_id=purchase_request.requested_by_id,
                title=f"Purchase request {decision}",
                message=f"Purchase request {purchase_request.reference} was {decision}.",
                notification_type=f"purchase_request.{decision}",
                dedupe_key=f"purchase-request-decision:{purchase_request.id}:{decision}",
                payload={
                    "purchase_request_id": str(purchase_request.id),
                    "reference": purchase_request.reference,
                    "comments": (after_data or {}).get("comments"),
                },
            )
        return

    if entity_type == "stocktake" and action == "stocktakes.closed":
        stocktake = session.get(Stocktake, entity_id)
        if stocktake is None:
            return
        _notify_stocktake_discrepancies(session, stocktake)


def _notify_stocktake_discrepancies(session: Session, stocktake: Stocktake) -> None:
    rows = session.execute(
        select(StocktakeCount, Item)
        .join(Item, Item.id == StocktakeCount.item_id)
        .where(StocktakeCount.stocktake_id == stocktake.id)
    )
    recipients = _users_with_permissions(session, {"stocktakes:manage", "stocktakes:verify"})
    for count, item in rows:
        actual = count.quantity_verified
        if actual is None:
            actual = count.quantity_counted
        if actual is None or actual == count.quantity_expected:
            continue
        for user_id in recipients:
            create_notification(
                session,
                user_id=user_id,
                title="Stocktake discrepancy",
                message=(
                    f"{item.part_number} in stocktake {stocktake.reference} differs "
                    "from the expected quantity."
                ),
                notification_type="stocktake.discrepancy",
                dedupe_key=f"stocktake-discrepancy:{count.id}",
                payload={
                    "stocktake_id": str(stocktake.id),
                    "stocktake_count_id": str(count.id),
                    "item_id": str(item.id),
                    "quantity_expected": str(count.quantity_expected),
                    "quantity_counted": str(actual),
                },
            )


def refresh_system_notifications(session: Session) -> None:
    now = datetime.now(UTC)
    today = now.date()
    low_stock_key_date = today.isoformat()

    available_balance = (
        select(
            StockBalance.item_id.label("item_id"),
            func.sum(StockBalance.quantity_on_hand).label("quantity"),
        )
        .outerjoin(BinLocation, BinLocation.id == StockBalance.bin_location_id)
        .where(
            or_(
                StockBalance.bin_location_id.is_(None),
                BinLocation.is_quarantine.is_(False),
            )
        )
        .group_by(StockBalance.item_id)
        .subquery()
    )
    stock_rows = session.execute(
        select(
            Item.id,
            Item.part_number,
            Item.name,
            Item.minimum_stock_level,
            func.coalesce(available_balance.c.quantity, 0),
        )
        .outerjoin(available_balance, available_balance.c.item_id == Item.id)
        .where(Item.is_active.is_(True), Item.minimum_stock_level > 0)
    )
    for item_id, part_number, name, minimum, quantity in stock_rows:
        if quantity >= minimum:
            continue
        _notify_permissions(
            session,
            permission_codes={"low_stock:read", "stock_reports:read"},
            title="Low stock alert",
            message=f"{part_number} ({name}) is below its minimum stock level.",
            notification_type="inventory.low_stock",
            dedupe_key=f"low-stock:{item_id}:{low_stock_key_date}",
            payload={
                "item_id": str(item_id),
                "part_number": part_number,
                "quantity_on_hand": str(quantity),
                "minimum_stock_level": str(minimum),
            },
        )

    expiry_limit = today + timedelta(days=30)
    expiring_rows = session.execute(
        select(Item.id, Item.part_number, Item.name, Item.expiry_date)
        .join(available_balance, available_balance.c.item_id == Item.id)
        .where(
            Item.is_active.is_(True),
            Item.expiry_date >= today,
            Item.expiry_date <= expiry_limit,
            available_balance.c.quantity > 0,
        )
    )
    for item_id, part_number, name, expiry_date in expiring_rows:
        _notify_permissions(
            session,
            permission_codes={"stock_reports:read", "inventory:manage"},
            title="Item expiring soon",
            message=f"{part_number} ({name}) expires on {expiry_date.isoformat()}.",
            notification_type="inventory.expiring",
            dedupe_key=f"item-expiry:{item_id}:{expiry_date.isoformat()}",
            payload={
                "item_id": str(item_id),
                "part_number": part_number,
                "expiry_date": expiry_date.isoformat(),
            },
        )

    pending_requests = session.scalars(
        select(PurchaseRequest).where(PurchaseRequest.status == "Pending Finance Approval")
    )
    for purchase_request in pending_requests:
        _notify_permissions(
            session,
            permission_codes={"expenditure_requests:review"},
            title="Purchase request awaiting Finance",
            message=f"Purchase request {purchase_request.reference} is awaiting review.",
            notification_type="purchase_request.pending_approval",
            dedupe_key=f"purchase-request-pending:{purchase_request.id}",
            payload={
                "purchase_request_id": str(purchase_request.id),
                "reference": purchase_request.reference,
            },
        )

    completed_stocktakes = session.scalars(select(Stocktake).where(Stocktake.status == "Completed"))
    for stocktake in completed_stocktakes:
        _notify_stocktake_discrepancies(session, stocktake)

    session.flush()
