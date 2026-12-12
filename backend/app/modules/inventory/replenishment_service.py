from __future__ import annotations

import ast
import operator
import uuid
from datetime import UTC, datetime
from decimal import Decimal, DecimalException
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.modules.identity.dependencies import AuthenticatedUser
from app.modules.identity.service import record_audit_event
from app.modules.inventory.models import BinLocation, Category, Item, StockBalance, Store
from app.modules.inventory.schemas import (
    ReorderFormula,
    ReplenishmentItem,
    ReplenishmentLocation,
    ReplenishmentReport,
)
from app.modules.platform.models import SystemSetting
from app.modules.procurement.models import Supplier

_REORDER_FORMULA_KEY = "inventory.reorder_formula"
_VARIABLES = {"current_quantity", "minimum_level"}
_BINARY_OPERATORS = {
    ast.Add: operator.add,
    ast.Sub: operator.sub,
    ast.Mult: operator.mul,
    ast.Div: operator.truediv,
}


def _fail(status: int, code: str, message: str) -> None:
    raise HTTPException(status_code=status, detail={"code": code, "message": message})


def _formula_expression(session: Session) -> str | None:
    setting = session.scalar(select(SystemSetting).where(SystemSetting.key == _REORDER_FORMULA_KEY))
    if setting is None:
        return None
    value = setting.value
    if not isinstance(value, dict) or not isinstance(value.get("expression"), str):
        _fail(
            409,
            "INVALID_REORDER_FORMULA",
            "The configured reorder formula has an invalid stored format.",
        )
    return value["expression"]


def _validate_formula(expression: str) -> None:
    try:
        root = ast.parse(expression, mode="eval")
    except SyntaxError:
        _fail(422, "INVALID_REORDER_FORMULA", "The reorder formula is not a valid expression.")
    if sum(1 for _ in ast.walk(root)) > 60:
        _fail(422, "INVALID_REORDER_FORMULA", "The reorder formula is too complex.")

    def validate(node: ast.AST) -> None:
        if isinstance(node, ast.Expression):
            validate(node.body)
        elif isinstance(node, ast.Constant):
            if isinstance(node.value, bool) or not isinstance(node.value, (int, float)):
                _fail(422, "INVALID_REORDER_FORMULA", "Only numeric constants are allowed.")
        elif isinstance(node, ast.Name):
            if node.id not in _VARIABLES:
                _fail(422, "INVALID_REORDER_FORMULA", f"Unknown formula variable: {node.id}.")
        elif isinstance(node, ast.BinOp) and type(node.op) in _BINARY_OPERATORS:
            validate(node.left)
            validate(node.right)
        elif isinstance(node, ast.UnaryOp) and isinstance(node.op, (ast.UAdd, ast.USub)):
            validate(node.operand)
        elif (
            isinstance(node, ast.Call)
            and isinstance(node.func, ast.Name)
            and node.func.id in {"min", "max"}
            and node.args
            and not node.keywords
        ):
            for argument in node.args:
                validate(argument)
        else:
            _fail(
                422,
                "INVALID_REORDER_FORMULA",
                "Use numeric arithmetic, current_quantity, minimum_level, and min/max only.",
            )

    validate(root)


def _evaluate_formula(
    expression: str,
    *,
    current_quantity: Decimal,
    minimum_level: Decimal,
) -> Decimal:
    _validate_formula(expression)
    root = ast.parse(expression, mode="eval")
    values = {
        "current_quantity": current_quantity,
        "minimum_level": minimum_level,
    }

    def evaluate(node: ast.AST) -> Decimal:
        if isinstance(node, ast.Expression):
            return evaluate(node.body)
        if isinstance(node, ast.Constant):
            return Decimal(str(node.value))
        if isinstance(node, ast.Name):
            return values[node.id]
        if isinstance(node, ast.BinOp):
            operation = _BINARY_OPERATORS[type(node.op)]
            return operation(evaluate(node.left), evaluate(node.right))
        if isinstance(node, ast.UnaryOp):
            operand = evaluate(node.operand)
            return operand if isinstance(node.op, ast.UAdd) else -operand
        if isinstance(node, ast.Call):
            arguments = [evaluate(argument) for argument in node.args]
            return (min if node.func.id == "min" else max)(arguments)
        raise ValueError("Unsupported reorder formula node.")

    try:
        result = evaluate(root)
    except (DecimalException, ZeroDivisionError, OverflowError):
        _fail(
            409,
            "INVALID_REORDER_RESULT",
            "The configured formula cannot calculate a reorder quantity for this item.",
        )
    try:
        normalized = result.normalize()
    except DecimalException:
        _fail(
            409,
            "INVALID_REORDER_RESULT",
            "The configured formula returned a quantity outside the supported precision.",
        )
    if not result.is_finite() or normalized.as_tuple().exponent < -6 or result >= Decimal("1e14"):
        _fail(
            409,
            "INVALID_REORDER_RESULT",
            "The configured formula returned a quantity outside the supported precision.",
        )
    return result


def get_reorder_formula(session: Session) -> ReorderFormula:
    return ReorderFormula(expression=_formula_expression(session))


def set_reorder_formula(
    session: Session,
    *,
    payload: ReorderFormula,
    actor: AuthenticatedUser,
    remote_address: str | None,
) -> ReorderFormula:
    expression = payload.expression
    if expression is not None:
        _validate_formula(expression)
    setting = session.scalar(
        select(SystemSetting).where(SystemSetting.key == _REORDER_FORMULA_KEY).with_for_update()
    )
    previous = _formula_expression(session)
    setting_id = setting.id if setting is not None else uuid.uuid4()
    if expression is None:
        if setting is not None:
            session.delete(setting)
    elif setting is None:
        session.add(
            SystemSetting(
                id=setting_id,
                key=_REORDER_FORMULA_KEY,
                value={"expression": expression},
                description=(
                    "CLZ-approved expression for suggested reorder quantity. "
                    "Available variables: current_quantity and minimum_level."
                ),
            )
        )
    else:
        setting.value = {"expression": expression}
        setting.updated_by_id = actor.id
    record_audit_event(
        session,
        action="inventory.reorder_formula_updated",
        entity_type="system_settings",
        entity_id=setting_id,
        actor_id=actor.id,
        remote_address=remote_address,
        before_data={"expression": previous},
        after_data={"expression": expression},
    )
    try:
        session.commit()
    except IntegrityError:
        session.rollback()
        _fail(
            409,
            "REORDER_FORMULA_CONFLICT",
            "The reorder formula changed concurrently; retrieve the latest setting and retry.",
        )
    return ReorderFormula(expression=expression)


def generate_replenishment_report(
    session: Session,
    *,
    actor: AuthenticatedUser,
    remote_address: str | None,
    search: str | None,
    category_id: UUID | None,
    store_id: UUID | None,
    offset: int,
    limit: int,
) -> ReplenishmentReport:
    expression = _formula_expression(session)
    if expression is None:
        _fail(
            409,
            "REORDER_FORMULA_NOT_CONFIGURED",
            "A CLZ-approved reorder formula must be configured before generating this report.",
        )
    if store_id is not None:
        store = session.get(Store, store_id)
        if store is None or not store.is_active:
            _fail(422, "INVALID_STORE", "The selected store does not exist or is inactive.")

    balances = select(
        StockBalance.item_id.label("item_id"),
        func.sum(StockBalance.quantity_on_hand).label("current_quantity"),
    ).group_by(StockBalance.item_id)
    if store_id is not None:
        balances = balances.where(StockBalance.store_id == store_id)
    quantities = balances.subquery()
    quantity = func.coalesce(quantities.c.current_quantity, Decimal("0"))
    statement = (
        select(Item, quantity, Category, Supplier)
        .outerjoin(quantities, quantities.c.item_id == Item.id)
        .outerjoin(Category, Category.id == Item.category_id)
        .outerjoin(Supplier, Supplier.id == Item.supplier_id)
        .where(Item.is_active.is_(True), quantity <= Item.minimum_stock_level)
    )
    if category_id is not None:
        statement = statement.where(Item.category_id == category_id)
    if search:
        escaped = search.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        pattern = f"%{escaped}%"
        statement = statement.where(
            or_(
                Item.part_number.ilike(pattern, escape="\\"),
                Item.name.ilike(pattern, escape="\\"),
                Item.description.ilike(pattern, escape="\\"),
            )
        )
    total = int(session.scalar(select(func.count()).select_from(statement.subquery())) or 0)
    page_rows = list(
        session.execute(statement.order_by(Item.part_number).offset(offset).limit(limit))
    )
    item_ids = [row[0].id for row in page_rows]
    location_statement = (
        select(StockBalance, Store, BinLocation)
        .join(Store, Store.id == StockBalance.store_id)
        .outerjoin(BinLocation, BinLocation.id == StockBalance.bin_location_id)
        .where(StockBalance.item_id.in_(item_ids))
    )
    if store_id is not None:
        location_statement = location_statement.where(StockBalance.store_id == store_id)
    locations_by_item: dict[UUID, list[ReplenishmentLocation]] = {}
    for balance, location_store, bin_location in session.execute(
        location_statement.order_by(Store.code, BinLocation.code)
    ):
        locations_by_item.setdefault(balance.item_id, []).append(
            ReplenishmentLocation(
                store_id=location_store.id,
                store_code=location_store.code,
                bin_location_id=bin_location.id if bin_location is not None else None,
                bin_location_code=bin_location.code if bin_location is not None else None,
                quantity_on_hand=balance.quantity_on_hand,
            )
        )

    report_items: list[ReplenishmentItem] = []
    try:
        for item, current_quantity, category, supplier in page_rows:
            suggested_quantity = _evaluate_formula(
                expression,
                current_quantity=current_quantity,
                minimum_level=item.minimum_stock_level,
            )
            if suggested_quantity < 0:
                _fail(
                    409,
                    "INVALID_REORDER_RESULT",
                    "The configured formula returned a negative reorder quantity.",
                )
            report_items.append(
                ReplenishmentItem(
                    item_id=item.id,
                    part_number=item.part_number,
                    description=item.description or item.name,
                    category_id=category.id if category is not None else None,
                    category=category.name if category is not None else None,
                    current_quantity=current_quantity,
                    minimum_level=item.minimum_stock_level,
                    suggested_reorder_quantity=suggested_quantity,
                    supplier_id=supplier.id if supplier is not None else None,
                    supplier=supplier.name if supplier is not None else None,
                    locations=locations_by_item.get(item.id, []),
                )
            )
    except (DecimalException, ValueError):
        _fail(
            409,
            "INVALID_REORDER_RESULT",
            "The configured formula cannot calculate a reorder quantity for this item.",
        )

    generated_at = datetime.now(UTC)
    record_audit_event(
        session,
        action="inventory.replenishment_report_generated",
        entity_type="replenishment_report",
        entity_id=uuid.uuid4(),
        actor_id=actor.id,
        remote_address=remote_address,
        after_data={
            "generated_at": generated_at.isoformat(),
            "formula": expression,
            "category_id": str(category_id) if category_id else None,
            "store_id": str(store_id) if store_id else None,
            "search": search,
            "offset": offset,
            "limit": limit,
            "total": total,
        },
    )
    session.commit()
    return ReplenishmentReport(
        generated_at=generated_at,
        formula=expression,
        items=report_items,
        offset=offset,
        limit=limit,
        total=total,
    )
