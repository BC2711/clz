from __future__ import annotations

import re
from datetime import datetime
from decimal import Decimal
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import case, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db.model_base import AuditedEntity
from app.modules.disposal.models import QuarantineRecord
from app.modules.identity.service import record_audit_event
from app.modules.inventory.models import (
    BinLocation,
    Category,
    Item,
    StockBalance,
    Store,
    Unit,
)
from app.modules.inventory.schemas import (
    StockStatus,
)
from app.modules.platform.models import SystemSetting
from app.modules.procurement.models import Supplier
from app.modules.stock_control.models import StockTransaction

_CONVENTION_KEYS = {
    "part_number_pattern": "inventory.part_number_pattern",
    "bin_location_pattern": "inventory.bin_location_pattern",
}


class InventoryNotFoundError(Exception):
    pass


class InventoryConflictError(Exception):
    pass


class InvalidInventoryDataError(Exception):
    pass


def _record_change(
    session: Session,
    *,
    action: str,
    entity_type: str,
    entity_id: UUID,
    actor_id: UUID,
    remote_address: str | None,
    before: dict[str, object] | None = None,
    after: dict[str, object] | None = None,
) -> None:
    record_audit_event(
        session,
        action=action,
        entity_type=entity_type,
        entity_id=entity_id,
        actor_id=actor_id,
        remote_address=remote_address,
        before_data=before,
        after_data=after,
    )


def _commit_or_conflict(session: Session, message: str) -> None:
    try:
        session.commit()
    except IntegrityError:
        session.rollback()
        raise InventoryConflictError(message) from None


def get_conventions(session: Session) -> dict[str, str | None]:
    settings = {
        row.key: row.value
        for row in session.scalars(
            select(SystemSetting).where(SystemSetting.key.in_(set(_CONVENTION_KEYS.values())))
        )
    }
    return {
        field: settings.get(key) if isinstance(settings.get(key), str) else None
        for field, key in _CONVENTION_KEYS.items()
    }


def _validate_convention_value(
    session: Session,
    *,
    field: str,
    value: str,
) -> None:
    pattern = get_conventions(session)[field]
    if pattern is None:
        return
    try:
        matches = re.fullmatch(pattern, value)
    except re.error as error:
        raise InvalidInventoryDataError(
            f"The configured {field.replace('_', ' ')} is invalid."
        ) from error
    if matches is None:
        raise InvalidInventoryDataError(
            f"The value does not match the configured {field.replace('_', ' ')}."
        )


def update_conventions(
    session: Session,
    *,
    values: dict[str, str | None],
    actor_id: UUID,
    remote_address: str | None,
) -> dict[str, str | None]:
    before = get_conventions(session)
    for field, pattern in values.items():
        if pattern is not None:
            try:
                re.compile(pattern)
            except re.error as error:
                raise InvalidInventoryDataError(
                    f"The {field.replace('_', ' ')} is not a valid regular expression."
                ) from error
    for field, key in _CONVENTION_KEYS.items():
        if field not in values:
            continue
        row = session.execute(
            select(SystemSetting).where(SystemSetting.key == key)
        ).scalar_one_or_none()
        if row is None:
            row = SystemSetting(
                key=key,
                value=values[field],
                description=(
                    f"Optional full-match regular expression for {field.replace('_', ' ')}."
                ),
            )
            session.add(row)
        else:
            row.value = values[field]
    after = {**before, **values}
    _record_change(
        session,
        action="inventory.conventions_updated",
        entity_type="system_settings",
        entity_id=uuid4(),
        actor_id=actor_id,
        remote_address=remote_address,
        before=before,
        after=after,
    )
    _commit_or_conflict(session, "The inventory conventions could not be saved.")
    return after


def _active_entity(session: Session, model: type[Any], entity_id: UUID, label: str) -> Any:
    entity = session.execute(
        select(model).where(model.id == entity_id, model.is_active.is_(True))
    ).scalar_one_or_none()
    if entity is None:
        raise InvalidInventoryDataError(f"The selected {label} does not exist or is inactive.")
    return entity


def _validate_category_parent(
    session: Session,
    *,
    category_id: UUID | None,
    parent_id: UUID | None,
) -> None:
    if parent_id is None:
        return
    if category_id == parent_id:
        raise InvalidInventoryDataError("A category cannot be its own parent.")
    candidate = _active_entity(session, Category, parent_id, "parent category")
    visited: set[UUID] = set()
    while candidate.parent_id is not None:
        if candidate.id in visited or candidate.id == category_id:
            raise InvalidInventoryDataError("Category hierarchy cannot contain a cycle.")
        visited.add(candidate.id)
        if candidate.parent_id == category_id:
            raise InvalidInventoryDataError("Category hierarchy cannot contain a cycle.")
        candidate = session.get(Category, candidate.parent_id)
        if candidate is None:
            break


def _validate_item_references(session: Session, values: dict[str, Any]) -> None:
    if values.get("category_id") is not None:
        _active_entity(session, Category, values["category_id"], "category")
    if values.get("unit_id") is not None:
        _active_entity(session, Unit, values["unit_id"], "unit")
    if values.get("supplier_id") is not None:
        _active_entity(session, Supplier, values["supplier_id"], "supplier")


def _clean_strings(values: dict[str, Any], names: tuple[str, ...]) -> dict[str, Any]:
    cleaned = dict(values)
    for name in names:
        value = cleaned.get(name)
        if isinstance(value, str):
            value = value.strip()
            if name in {"part_number", "name", "code"} and not value:
                raise InvalidInventoryDataError(
                    f"{name.replace('_', ' ').capitalize()} must not be blank."
                )
            cleaned[name] = value or None
    return cleaned


def create_item(
    session: Session,
    *,
    values: dict[str, Any],
    actor_id: UUID,
    remote_address: str | None,
) -> Item:
    data = _clean_strings(values, ("part_number", "name", "description"))
    _validate_convention_value(session, field="part_number_pattern", value=data["part_number"])
    _validate_item_references(session, data)
    item = Item(**data, created_by_id=actor_id, updated_by_id=actor_id)
    session.add(item)
    try:
        session.flush()
    except IntegrityError:
        session.rollback()
        raise InventoryConflictError("An item with that part number already exists.") from None
    _record_change(
        session,
        action="inventory.item_created",
        entity_type="item",
        entity_id=item.id,
        actor_id=actor_id,
        remote_address=remote_address,
        after={"part_number": item.part_number, "name": item.name},
    )
    _commit_or_conflict(session, "The item could not be saved.")
    return item


def update_item(
    session: Session,
    *,
    item_id: UUID,
    values: dict[str, Any],
    actor_id: UUID,
    remote_address: str | None,
) -> Item:
    item = session.execute(
        select(Item).where(Item.id == item_id).with_for_update()
    ).scalar_one_or_none()
    if item is None:
        raise InventoryNotFoundError("The item was not found.")
    data = _clean_strings(values, ("part_number", "name", "description"))
    for required_field in ("part_number", "name", "unit_id", "minimum_stock_level", "is_active"):
        if required_field in data and data[required_field] is None:
            raise InvalidInventoryDataError(
                f"{required_field.replace('_', ' ').capitalize()} cannot be null."
            )
    final_minimum = data.get("minimum_stock_level", item.minimum_stock_level)
    final_maximum = data.get("maximum_stock_level", item.maximum_stock_level)
    if final_maximum is not None and final_maximum < final_minimum:
        raise InvalidInventoryDataError("Maximum stock level must not be below the minimum.")
    if data.get("part_number") is not None:
        _validate_convention_value(session, field="part_number_pattern", value=data["part_number"])
    _validate_item_references(session, data)
    before = {
        key: str(getattr(item, key)) if getattr(item, key) is not None else None for key in data
    }
    for key, value in data.items():
        setattr(item, key, value)
    item.updated_by_id = actor_id
    try:
        session.flush()
    except IntegrityError:
        session.rollback()
        raise InventoryConflictError("The item conflicts with existing master data.") from None
    _record_change(
        session,
        action="inventory.item_updated",
        entity_type="item",
        entity_id=item.id,
        actor_id=actor_id,
        remote_address=remote_address,
        before=before,
        after={
            key: str(getattr(item, key)) if getattr(item, key) is not None else None for key in data
        },
    )
    _commit_or_conflict(session, "The item could not be updated.")
    return item


def _create_catalog_record(
    session: Session,
    *,
    model: type[Any],
    values: dict[str, Any],
    actor_id: UUID,
    remote_address: str | None,
    entity_type: str,
) -> Any:
    data = _clean_strings(values, ("code", "name", "description", "symbol"))
    if model is Category:
        _validate_category_parent(session, category_id=None, parent_id=data.get("parent_id"))
    if model is BinLocation:
        _active_entity(session, Store, data["store_id"], "store")
        _validate_convention_value(session, field="bin_location_pattern", value=data["code"])
    audit_fields = (
        {"created_by_id": actor_id, "updated_by_id": actor_id}
        if issubclass(model, AuditedEntity)
        else {}
    )
    entity = model(**data, **audit_fields)
    session.add(entity)
    try:
        session.flush()
    except IntegrityError:
        session.rollback()
        raise InventoryConflictError("A record with the same code already exists.") from None
    _record_change(
        session,
        action=f"inventory.{entity_type}_created",
        entity_type=entity_type,
        entity_id=entity.id,
        actor_id=actor_id,
        remote_address=remote_address,
        after={
            "code": entity.code,
            "name": getattr(entity, "name", None),
            "is_quarantine": getattr(entity, "is_quarantine", None),
        },
    )
    _commit_or_conflict(session, "The inventory record could not be saved.")
    return entity


def create_category(
    session: Session, *, values: dict[str, Any], actor_id: UUID, remote_address: str | None
) -> Category:
    return _create_catalog_record(
        session,
        model=Category,
        values=values,
        actor_id=actor_id,
        remote_address=remote_address,
        entity_type="category",
    )


def create_unit(
    session: Session, *, values: dict[str, Any], actor_id: UUID, remote_address: str | None
) -> Unit:
    return _create_catalog_record(
        session,
        model=Unit,
        values=values,
        actor_id=actor_id,
        remote_address=remote_address,
        entity_type="unit",
    )


def create_store(
    session: Session, *, values: dict[str, Any], actor_id: UUID, remote_address: str | None
) -> Store:
    return _create_catalog_record(
        session,
        model=Store,
        values=values,
        actor_id=actor_id,
        remote_address=remote_address,
        entity_type="store",
    )


def create_bin_location(
    session: Session,
    *,
    store_id: UUID,
    values: dict[str, Any],
    actor_id: UUID,
    remote_address: str | None,
) -> BinLocation:
    return _create_catalog_record(
        session,
        model=BinLocation,
        values={**values, "store_id": store_id},
        actor_id=actor_id,
        remote_address=remote_address,
        entity_type="bin_location",
    )


def _update_catalog_record(
    session: Session,
    *,
    model: type[Any],
    entity_id: UUID,
    values: dict[str, Any],
    actor_id: UUID,
    remote_address: str | None,
    entity_type: str,
) -> Any:
    entity = session.execute(
        select(model).where(model.id == entity_id).with_for_update()
    ).scalar_one_or_none()
    if entity is None:
        raise InventoryNotFoundError(f"The {entity_type.replace('_', ' ')} was not found.")
    data = _clean_strings(values, ("code", "name", "description", "symbol"))
    required_fields = {
        Category: ("code", "name", "is_active"),
        Unit: ("code", "name", "is_active"),
        Store: ("code", "name", "is_active"),
        BinLocation: ("code", "is_active", "is_quarantine"),
    }[model]
    for required_field in required_fields:
        if required_field in data and data[required_field] is None:
            raise InvalidInventoryDataError(
                f"{required_field.replace('_', ' ').capitalize()} cannot be null."
            )
    if model is Category and "parent_id" in data:
        _validate_category_parent(session, category_id=entity_id, parent_id=data["parent_id"])
    if model is BinLocation and data.get("code") is not None:
        _validate_convention_value(session, field="bin_location_pattern", value=data["code"])
    if model is BinLocation and data.get("is_quarantine") is False:
        remaining_quarantined = session.scalar(
            select(QuarantineRecord.id)
            .where(
                QuarantineRecord.bin_location_id == entity_id,
                QuarantineRecord.quantity_disposed < QuarantineRecord.quantity_quarantined,
            )
            .limit(1)
        )
        if remaining_quarantined is not None:
            raise InvalidInventoryDataError(
                "A bin with remaining quarantined stock cannot be changed to a regular bin."
            )
    before = {key: getattr(entity, key) for key in data}
    for key, value in data.items():
        setattr(entity, key, value)
    if isinstance(entity, AuditedEntity):
        entity.updated_by_id = actor_id
    try:
        session.flush()
    except IntegrityError:
        session.rollback()
        raise InventoryConflictError("The inventory record conflicts with existing data.") from None
    _record_change(
        session,
        action=f"inventory.{entity_type}_updated",
        entity_type=entity_type,
        entity_id=entity_id,
        actor_id=actor_id,
        remote_address=remote_address,
        before={key: str(value) if value is not None else None for key, value in before.items()},
        after={
            key: str(getattr(entity, key)) if getattr(entity, key) is not None else None
            for key in data
        },
    )
    _commit_or_conflict(session, "The inventory record could not be updated.")
    return entity


def update_category(
    session: Session,
    *,
    entity_id: UUID,
    values: dict[str, Any],
    actor_id: UUID,
    remote_address: str | None,
) -> Category:
    return _update_catalog_record(
        session,
        model=Category,
        entity_id=entity_id,
        values=values,
        actor_id=actor_id,
        remote_address=remote_address,
        entity_type="category",
    )


def update_unit(
    session: Session,
    *,
    entity_id: UUID,
    values: dict[str, Any],
    actor_id: UUID,
    remote_address: str | None,
) -> Unit:
    return _update_catalog_record(
        session,
        model=Unit,
        entity_id=entity_id,
        values=values,
        actor_id=actor_id,
        remote_address=remote_address,
        entity_type="unit",
    )


def update_store(
    session: Session,
    *,
    entity_id: UUID,
    values: dict[str, Any],
    actor_id: UUID,
    remote_address: str | None,
) -> Store:
    return _update_catalog_record(
        session,
        model=Store,
        entity_id=entity_id,
        values=values,
        actor_id=actor_id,
        remote_address=remote_address,
        entity_type="store",
    )


def update_bin_location(
    session: Session,
    *,
    entity_id: UUID,
    values: dict[str, Any],
    actor_id: UUID,
    remote_address: str | None,
) -> BinLocation:
    return _update_catalog_record(
        session,
        model=BinLocation,
        entity_id=entity_id,
        values=values,
        actor_id=actor_id,
        remote_address=remote_address,
        entity_type="bin_location",
    )


def deactivate_record(
    session: Session,
    *,
    model: type[Any],
    entity_id: UUID,
    actor_id: UUID,
    remote_address: str | None,
    entity_type: str,
) -> None:
    entity = session.execute(
        select(model).where(model.id == entity_id).with_for_update()
    ).scalar_one_or_none()
    if entity is None:
        raise InventoryNotFoundError(f"The {entity_type.replace('_', ' ')} was not found.")
    if entity.is_active:
        entity.is_active = False
        if isinstance(entity, AuditedEntity):
            entity.updated_by_id = actor_id
        _record_change(
            session,
            action=f"inventory.{entity_type}_deactivated",
            entity_type=entity_type,
            entity_id=entity_id,
            actor_id=actor_id,
            remote_address=remote_address,
            before={"is_active": True},
            after={"is_active": False},
        )
        _commit_or_conflict(session, "The inventory record could not be deactivated.")


def list_items(
    session: Session,
    *,
    search: str | None,
    category_id: UUID | None,
    store_id: UUID | None,
    stock_status: StockStatus | None,
    active_only: bool,
    offset: int,
    limit: int,
    sort_by: str = "part_number",
    sort_order: str = "asc",
) -> tuple[list[tuple[Item, Decimal, StockStatus]], int]:
    balances = select(
        StockBalance.item_id.label("item_id"),
        func.sum(StockBalance.quantity_on_hand).label("total_quantity"),
    ).group_by(StockBalance.item_id)
    if store_id is not None:
        balances = balances.where(StockBalance.store_id == store_id)
    balance_subquery = balances.subquery()
    quantity = func.coalesce(balance_subquery.c.total_quantity, Decimal("0"))
    status_expression = case(
        (quantity <= 0, StockStatus.OUT_OF_STOCK.value),
        (quantity <= Item.minimum_stock_level, StockStatus.LOW_STOCK.value),
        else_=StockStatus.IN_STOCK.value,
    )
    computed_status = select(
        Item,
        quantity.label("quantity_on_hand"),
        status_expression.label("stock_status"),
    ).outerjoin(balance_subquery, balance_subquery.c.item_id == Item.id)
    filters = []
    if active_only:
        filters.append(Item.is_active.is_(True))
    if category_id is not None:
        filters.append(Item.category_id == category_id)
    if search:
        escaped = search.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        search_pattern = f"%{escaped}%"
        filters.append(
            or_(
                Item.part_number.ilike(search_pattern, escape="\\"),
                Item.name.ilike(search_pattern, escape="\\"),
                Item.description.ilike(search_pattern, escape="\\"),
            )
        )
    if stock_status is not None:
        if stock_status is StockStatus.OUT_OF_STOCK:
            filters.append(quantity <= 0)
        elif stock_status is StockStatus.LOW_STOCK:
            filters.append(quantity <= Item.minimum_stock_level)
        else:
            filters.append(quantity > Item.minimum_stock_level)

    count_query = (
        select(func.count())
        .select_from(Item)
        .outerjoin(balance_subquery, balance_subquery.c.item_id == Item.id)
    )
    if filters:
        computed_status = computed_status.where(*filters)
        count_query = count_query.where(*filters)
    total = int(session.scalar(count_query) or 0)
    sort_fields = {
        "part_number": Item.part_number,
        "name": Item.name,
        "quantity_on_hand": quantity,
        "minimum_stock_level": Item.minimum_stock_level,
        "maximum_stock_level": Item.maximum_stock_level,
        "expiry_date": Item.expiry_date,
        "stock_status": status_expression,
    }
    sort_expression = sort_fields[sort_by]
    ordered_sort = (
        sort_expression.asc().nulls_last()
        if sort_order == "asc"
        else sort_expression.desc().nulls_last()
    )
    rows = session.execute(
        computed_status.order_by(ordered_sort, Item.part_number).offset(offset).limit(limit)
    ).all()
    return [(row[0], row[1], StockStatus(row[2])) for row in rows], total


def get_item(session: Session, item_id: UUID) -> Item:
    item = session.get(Item, item_id)
    if item is None:
        raise InventoryNotFoundError("The item was not found.")
    return item


def list_stock_balances(
    session: Session,
    *,
    item_id: UUID | None,
    store_id: UUID | None,
    bin_location_id: UUID | None,
    offset: int,
    limit: int,
) -> tuple[list[tuple[StockBalance, Item, Store, BinLocation | None]], int]:
    query = (
        select(StockBalance, Item, Store, BinLocation)
        .join(Item, Item.id == StockBalance.item_id)
        .join(Store, Store.id == StockBalance.store_id)
        .outerjoin(BinLocation, BinLocation.id == StockBalance.bin_location_id)
    )
    count = select(func.count()).select_from(StockBalance)
    for column, value in (
        (StockBalance.item_id, item_id),
        (StockBalance.store_id, store_id),
        (StockBalance.bin_location_id, bin_location_id),
    ):
        if value is not None:
            query = query.where(column == value)
            count = count.where(column == value)
    rows = session.execute(
        query.order_by(Item.part_number, Store.code, BinLocation.code).offset(offset).limit(limit)
    ).all()
    total = int(session.scalar(count) or 0)
    return [(row[0], row[1], row[2], row[3]) for row in rows], total


def list_stock_transactions(
    session: Session,
    *,
    item_id: UUID | None,
    store_id: UUID | None,
    bin_location_id: UUID | None,
    transaction_type: str | None,
    from_time: datetime | None,
    to_time: datetime | None,
    offset: int,
    limit: int,
) -> tuple[list[tuple[StockTransaction, Item, Store, BinLocation | None]], int]:
    query = (
        select(StockTransaction, Item, Store, BinLocation)
        .join(Item, Item.id == StockTransaction.item_id)
        .join(Store, Store.id == StockTransaction.store_id)
        .outerjoin(BinLocation, BinLocation.id == StockTransaction.bin_location_id)
    )
    count = select(func.count()).select_from(StockTransaction)
    for column, value in (
        (StockTransaction.item_id, item_id),
        (StockTransaction.store_id, store_id),
        (StockTransaction.bin_location_id, bin_location_id),
        (StockTransaction.movement_type, transaction_type),
    ):
        if value is not None:
            query = query.where(column == value)
            count = count.where(column == value)
    if from_time is not None:
        query = query.where(StockTransaction.created_at >= from_time)
        count = count.where(StockTransaction.created_at >= from_time)
    if to_time is not None:
        query = query.where(StockTransaction.created_at <= to_time)
        count = count.where(StockTransaction.created_at <= to_time)
    rows = session.execute(
        query.order_by(StockTransaction.created_at.desc(), StockTransaction.id)
        .offset(offset)
        .limit(limit)
    ).all()
    return [(row[0], row[1], row[2], row[3]) for row in rows], int(session.scalar(count) or 0)
