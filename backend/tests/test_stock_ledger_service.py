import uuid
from decimal import Decimal

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.db.models import Base
from app.modules.stock_control.service import StockMovement, record_stock_movements


def test_stock_movement_requires_a_callers_transaction() -> None:
    engine = create_engine("sqlite+pysqlite:///:memory:")
    with Session(engine) as session:
        with pytest.raises(RuntimeError, match="inside a database transaction"):
            record_stock_movements(session, [])


def test_stock_movement_maps_source_and_preserves_decimal_quantity() -> None:
    engine = create_engine("sqlite+pysqlite:///:memory:")
    Base.metadata.create_all(engine)
    movement = StockMovement(
        movement_type="receipt",
        source_type="goods_received_item",
        source_id=uuid.uuid4(),
        item_id=uuid.uuid4(),
        store_id=uuid.uuid4(),
        quantity_delta=Decimal("2.375"),
        created_by_id=uuid.uuid4(),
    )

    with Session(engine) as session, session.begin():
        rows = record_stock_movements(session, [movement])

        assert len(rows) == 1
        assert rows[0].goods_received_item_id == movement.source_id
        assert rows[0].quantity_delta == Decimal("2.375000")


def test_stock_movement_rejects_mismatched_source_type() -> None:
    engine = create_engine("sqlite+pysqlite:///:memory:")
    movement = StockMovement(
        movement_type="issue",
        source_type="goods_received_item",
        source_id=uuid.uuid4(),
        item_id=uuid.uuid4(),
        store_id=uuid.uuid4(),
        quantity_delta=Decimal("-1"),
        created_by_id=uuid.uuid4(),
    )

    with Session(engine) as session, session.begin():
        with pytest.raises(ValueError, match="does not match"):
            record_stock_movements(session, [movement])
