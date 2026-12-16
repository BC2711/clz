from collections.abc import Iterator
from decimal import Decimal

import pytest
from fastapi import HTTPException
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

from app.db.models import Base
from app.modules.identity.dependencies import AuthenticatedUser
from app.modules.identity.models import Department, User
from app.modules.inventory.models import Item, Unit
from app.modules.procurement.models import PurchaseRequestApproval, PurchaseRequestItem
from app.modules.procurement.purchasing_service import (
    add_purchase_order_items,
    create_purchase_order,
    create_purchase_request,
    create_supplier_quotation,
    decide_purchase_request,
    place_purchase_order,
    submit_purchase_request,
)
from app.modules.procurement.schemas import (
    PurchaseOrderCreate,
    PurchaseOrderItemInput,
    PurchaseRequestCreate,
    PurchaseRequestDecision,
    PurchaseRequestItemInput,
    SupplierCreate,
    SupplierQuotationCreate,
    SupplierQuotationItemInput,
)
from app.modules.procurement.supplier_service import create_supplier


@pytest.fixture
def procurement_context() -> Iterator[
    tuple[Session, AuthenticatedUser, AuthenticatedUser, dict[str, object]]
]:
    engine = create_engine("sqlite+pysqlite:///:memory:")
    Base.metadata.create_all(engine)
    session = Session(engine, expire_on_commit=False)
    requester_user = User(
        username="procurement.user",
        display_name="Procurement User",
        password_hash="unused",
        is_active=True,
        auth_version=0,
    )
    finance_user = User(
        username="finance.user",
        display_name="Finance User",
        password_hash="unused",
        is_active=True,
        auth_version=0,
    )
    department = Department(code="OPERATIONS", name="Operations", is_active=True)
    unit = Unit(code="EA", name="Each", is_active=True)
    session.add_all([requester_user, finance_user, department, unit])
    session.flush()
    item = Item(
        part_number="REQ-001",
        name="Procurement item",
        unit_id=unit.id,
        minimum_stock_level=Decimal("0"),
        is_active=True,
    )
    session.add(item)
    session.commit()

    requester = AuthenticatedUser(
        user=requester_user,
        role_codes=frozenset({"procurement"}),
        permissions=frozenset(
            {
                "purchase_requests:manage",
                "supplier_quotations:manage",
                "purchase_orders:manage",
                "suppliers:manage",
            }
        ),
        department_ids=frozenset({department.id}),
    )
    finance = AuthenticatedUser(
        user=finance_user,
        role_codes=frozenset({"finance"}),
        permissions=frozenset(
            {
                "expenditure_requests:read",
                "expenditure_requests:review",
            }
        ),
        department_ids=frozenset(),
    )
    objects: dict[str, object] = {"department": department, "item": item}
    try:
        yield session, requester, finance, objects
    finally:
        session.close()
        engine.dispose()


def test_finance_approval_is_separate_and_required_before_po_placement(
    procurement_context,
) -> None:
    session, requester, finance, objects = procurement_context
    department = objects["department"]
    item = objects["item"]
    assert isinstance(department, Department)
    assert isinstance(item, Item)
    supplier = create_supplier(
        session,
        payload=SupplierCreate(code="SUP-1", name="Supplier One"),
        actor=requester,
        remote_address=None,
    )
    purchase_request = create_purchase_request(
        session,
        payload=PurchaseRequestCreate(
            department_id=department.id,
            items=[
                PurchaseRequestItemInput(
                    item_id=item.id,
                    description=item.name,
                    quantity_requested=Decimal("4"),
                    estimated_unit_price=Decimal("12.5"),
                    currency_code="USD",
                )
            ],
        ),
        actor=requester,
        remote_address=None,
    )
    request_item = session.scalar(
        select(PurchaseRequestItem).where(
            PurchaseRequestItem.purchase_request_id == purchase_request.id
        )
    )
    assert request_item is not None
    submitted = submit_purchase_request(
        session,
        request_id=purchase_request.id,
        actor=requester,
        remote_address=None,
    )
    assert submitted.status == "Pending Finance Approval"

    finance_approved = decide_purchase_request(
        session,
        request_id=purchase_request.id,
        payload=PurchaseRequestDecision(decision="Approved", comments="Budget approved"),
        actor=finance,
        remote_address=None,
    )
    assert finance_approved.status == "Finance Approved"
    approval = session.scalar(
        select(PurchaseRequestApproval).where(
            PurchaseRequestApproval.purchase_request_id == purchase_request.id
        )
    )
    assert approval is not None
    assert approval.approver_id == finance.id

    quotation = create_supplier_quotation(
        session,
        request_id=purchase_request.id,
        payload=SupplierQuotationCreate(
            supplier_id=supplier.id,
            quote_reference="QUOTE-1",
            currency_code="USD",
            items=[
                SupplierQuotationItemInput(
                    purchase_request_item_id=request_item.id,
                    description=item.name,
                    quantity_quoted=Decimal("4"),
                    unit_price=Decimal("12.5"),
                )
            ],
        ),
        actor=requester,
        remote_address=None,
    )
    purchase_order = create_purchase_order(
        session,
        payload=PurchaseOrderCreate(
            supplier_id=supplier.id,
            purchase_request_id=purchase_request.id,
            supplier_quotation_id=quotation.id,
        ),
        actor=requester,
        remote_address=None,
    )
    add_purchase_order_items(
        session,
        order_id=purchase_order.id,
        payload=[
            PurchaseOrderItemInput(
                purchase_request_item_id=request_item.id,
                item_id=item.id,
                description=item.name,
                quantity_ordered=Decimal("4"),
                unit_price=Decimal("12.5"),
                currency_code="USD",
            )
        ],
        actor=requester,
        remote_address=None,
    )
    placed = place_purchase_order(
        session,
        order_id=purchase_order.id,
        actor=requester,
        remote_address=None,
    )

    assert placed.status == "Ordered"
    assert placed.ordered_at is not None


def test_purchase_order_cannot_be_placed_before_finance_approval(procurement_context) -> None:
    session, requester, _, objects = procurement_context
    department = objects["department"]
    item = objects["item"]
    assert isinstance(department, Department)
    assert isinstance(item, Item)
    supplier = create_supplier(
        session,
        payload=SupplierCreate(code="SUP-2", name="Supplier Two"),
        actor=requester,
        remote_address=None,
    )
    purchase_request = create_purchase_request(
        session,
        payload=PurchaseRequestCreate(
            department_id=department.id,
            items=[
                PurchaseRequestItemInput(
                    item_id=item.id,
                    description=item.name,
                    quantity_requested=Decimal("1"),
                )
            ],
        ),
        actor=requester,
        remote_address=None,
    )
    request_item = session.scalar(
        select(PurchaseRequestItem).where(
            PurchaseRequestItem.purchase_request_id == purchase_request.id
        )
    )
    assert request_item is not None
    purchase_order = create_purchase_order(
        session,
        payload=PurchaseOrderCreate(
            supplier_id=supplier.id,
            purchase_request_id=purchase_request.id,
        ),
        actor=requester,
        remote_address=None,
    )
    add_purchase_order_items(
        session,
        order_id=purchase_order.id,
        payload=[
            PurchaseOrderItemInput(
                purchase_request_item_id=request_item.id,
                item_id=item.id,
                quantity_ordered=Decimal("1"),
            )
        ],
        actor=requester,
        remote_address=None,
    )

    with pytest.raises(HTTPException) as not_approved:
        place_purchase_order(
            session,
            order_id=purchase_order.id,
            actor=requester,
            remote_address=None,
        )

    assert not_approved.value.status_code == 409
