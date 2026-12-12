from __future__ import annotations

import uuid
from collections.abc import Sequence
from dataclasses import dataclass
from decimal import Decimal
from typing import Literal

from sqlalchemy.orm import Session

from app.modules.stock_control.models import StockTransaction

MovementType = Literal["receipt", "issue", "return", "transfer", "adjustment", "disposal"]
SourceType = Literal[
    "goods_received_item",
    "stock_issue_item",
    "stock_return_item",
    "stock_transfer_item",
    "stock_adjustment",
    "disposal_item",
]
TransferDirection = Literal["in", "out"]

_SOURCE_COLUMNS: dict[SourceType, str] = {
    "goods_received_item": "goods_received_item_id",
    "stock_issue_item": "stock_issue_item_id",
    "stock_return_item": "stock_return_item_id",
    "stock_transfer_item": "stock_transfer_item_id",
    "stock_adjustment": "stock_adjustment_id",
    "disposal_item": "disposal_item_id",
}
_SOURCE_MOVEMENTS: dict[SourceType, MovementType] = {
    "goods_received_item": "receipt",
    "stock_issue_item": "issue",
    "stock_return_item": "return",
    "stock_transfer_item": "transfer",
    "stock_adjustment": "adjustment",
    "disposal_item": "disposal",
}


@dataclass(frozen=True)
class StockMovement:
    movement_type: MovementType
    source_type: SourceType
    source_id: uuid.UUID
    item_id: uuid.UUID
    store_id: uuid.UUID
    quantity_delta: Decimal
    created_by_id: uuid.UUID
    bin_location_id: uuid.UUID | None = None
    transfer_direction: TransferDirection | None = None
    note: str | None = None
    reference_number: str | None = None


def record_stock_movements(
    session: Session,
    movements: Sequence[StockMovement],
) -> list[StockTransaction]:
    """Insert ledger rows inside the caller's document-posting transaction.

    PostgreSQL applies each balance delta and rejects ledger edits/deletes in
    database triggers. The caller must commit or roll back the source document
    changes and these rows together.
    """
    if not session.in_transaction():
        raise RuntimeError("Stock movements must be recorded inside a database transaction.")

    transactions: list[StockTransaction] = []
    for movement in movements:
        if movement.created_by_id is None:
            raise ValueError("Every stock movement must identify the responsible user.")
        if movement.movement_type != _SOURCE_MOVEMENTS[movement.source_type]:
            raise ValueError("Movement type does not match the source record type.")
        if (movement.source_type == "stock_transfer_item") != (
            movement.transfer_direction is not None
        ):
            raise ValueError("Transfer movements require a transfer direction only.")

        source_column = _SOURCE_COLUMNS[movement.source_type]
        transaction = StockTransaction(
            movement_type=movement.movement_type,
            item_id=movement.item_id,
            store_id=movement.store_id,
            bin_location_id=movement.bin_location_id,
            quantity_delta=movement.quantity_delta,
            previous_balance=Decimal("0"),
            new_balance=Decimal("0"),
            reference_number=movement.reference_number or str(movement.source_id),
            transfer_direction=movement.transfer_direction,
            created_by_id=movement.created_by_id,
            note=movement.note,
            **{source_column: movement.source_id},
        )
        transactions.append(transaction)

    session.add_all(transactions)
    session.flush()
    return transactions
