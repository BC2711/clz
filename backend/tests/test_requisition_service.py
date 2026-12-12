from decimal import Decimal
from uuid import uuid4

import pytest
from fastapi import HTTPException
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

from app.db.models import Base
from app.modules.identity.dependencies import AuthenticatedUser
from app.modules.identity.models import Department, User
from app.modules.inventory.models import Item, StockBalance, Store
from app.modules.requisitions.models import Requisition, RequisitionItem
from app.modules.requisitions.schemas import StockIssueCreate, StockIssueItemInput
from app.modules.requisitions.service import create_stock_issue, post_stock_issue
from app.modules.stock_control.models import StockTransaction


def _workflow_session(
    quantity_on_hand: Decimal,
) -> tuple[Session, AuthenticatedUser, Requisition, RequisitionItem, Store]:
    engine = create_engine("sqlite+pysqlite:///:memory:")
    Base.metadata.create_all(engine)
    session = Session(engine, expire_on_commit=False)
    actor_user = User(
        username="stores.workflow",
        display_name="Stores Operator",
        password_hash="not-used-by-this-unit-test",
        is_active=True,
        auth_version=0,
    )
    requester = User(
        username="department.workflow",
        display_name="Department User",
        password_hash="not-used-by-this-unit-test",
        is_active=True,
        auth_version=0,
    )
    department = Department(code="UNIT", name="Unit Test", is_active=True)
    item = Item(
        part_number="UNIT-001",
        name="Unit Test Item",
        unit_id=uuid4(),
        minimum_stock_level=Decimal("0"),
        is_active=True,
    )
    store = Store(code="UNIT", name="Unit Store", is_active=True)
    session.add_all([actor_user, requester, department, item, store])
    session.flush()
    requisition = Requisition(
        reference="REQ-UNIT-001",
        requested_by_id=requester.id,
        department_id=department.id,
        status="Approved",
        created_by_id=requester.id,
        updated_by_id=requester.id,
    )
    session.add(requisition)
    session.flush()
    requisition_item = RequisitionItem(
        requisition_id=requisition.id,
        line_number=1,
        item_id=item.id,
        quantity_requested=Decimal("5"),
        created_by_id=requester.id,
        updated_by_id=requester.id,
    )
    session.add(requisition_item)
    session.add(
        StockBalance(
            item_id=item.id,
            store_id=store.id,
            bin_location_id=None,
            quantity_on_hand=quantity_on_hand,
        )
    )
    session.commit()
    actor = AuthenticatedUser(
        user=actor_user,
        role_codes=frozenset({"stores"}),
        permissions=frozenset({"stock_issues:post"}),
        department_ids=frozenset(),
    )
    return session, actor, requisition, requisition_item, store


def test_partial_issue_posts_only_actual_quantity_and_leaves_remainder_open() -> None:
    session, actor, requisition, requisition_item, store = _workflow_session(Decimal("5"))
    second_store = Store(code="UNIT-2", name="Second Store", is_active=True)
    session.add(second_store)
    session.flush()
    session.add(
        StockBalance(
            item_id=requisition_item.item_id,
            store_id=second_store.id,
            bin_location_id=None,
            quantity_on_hand=Decimal("4"),
        )
    )
    session.commit()
    issue = create_stock_issue(
        session,
        payload=StockIssueCreate(
            requisition_id=requisition.id,
            items=[
                StockIssueItemInput(
                    requisition_item_id=requisition_item.id,
                    quantity_issued=Decimal("1.25"),
                    store_id=store.id,
                ),
                StockIssueItemInput(
                    requisition_item_id=requisition_item.id,
                    quantity_issued=Decimal("1"),
                    store_id=second_store.id,
                ),
            ],
        ),
        actor=actor,
        remote_address=None,
    )

    post_stock_issue(
        session,
        issue_id=issue.id,
        actor=actor,
        remote_address=None,
    )

    session.refresh(requisition)
    movements = list(session.scalars(select(StockTransaction)))
    assert requisition.status == "Partially Issued"
    assert len(movements) == 2
    assert sum((movement.quantity_delta for movement in movements), Decimal("0")) == Decimal(
        "-2.250000"
    )
    session.close()


def test_insufficient_stock_prevents_service_layer_posting() -> None:
    session, actor, requisition, requisition_item, store = _workflow_session(Decimal("1"))
    issue = create_stock_issue(
        session,
        payload=StockIssueCreate(
            requisition_id=requisition.id,
            items=[
                StockIssueItemInput(
                    requisition_item_id=requisition_item.id,
                    quantity_issued=Decimal("2"),
                    store_id=store.id,
                )
            ],
        ),
        actor=actor,
        remote_address=None,
    )

    with pytest.raises(HTTPException) as error:
        post_stock_issue(
            session,
            issue_id=issue.id,
            actor=actor,
            remote_address=None,
        )

    assert error.value.status_code == 409
    assert error.value.detail["code"] == "INSUFFICIENT_STOCK"
    assert session.scalar(select(StockTransaction)) is None
    session.close()
