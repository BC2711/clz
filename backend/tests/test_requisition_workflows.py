from collections.abc import Iterator
from datetime import UTC, datetime
from decimal import Decimal
from uuid import UUID

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.db.models import Base
from app.db.session import get_db
from app.main import app
from app.modules.identity.models import (
    Department,
    Permission,
    Role,
    RolePermission,
    User,
    UserDepartment,
    UserRole,
)
from app.modules.identity.policies import (
    ROLE_NAMES,
    ROLE_PERMISSIONS,
    PermissionCode,
    RoleCode,
)
from app.modules.identity.security import hash_password
from app.modules.inventory.models import StockBalance, Store, Unit
from app.modules.procurement.models import PurchaseOrder, PurchaseOrderItem, Supplier
from app.modules.requisitions.models import Requisition
from app.modules.stock_control.models import StockTransaction

PASSWORD = "Workflow-Test-Passphrase-123"


@pytest.fixture
def workflow_api(
    monkeypatch: pytest.MonkeyPatch,
) -> Iterator[tuple[TestClient, dict[str, UUID], Engine, dict[str, UUID]]]:
    monkeypatch.setenv("JWT_SECRET_KEY", "workflow-test-signing-key-with-at-least-32-bytes")
    from app.core.config import get_settings

    get_settings.cache_clear()
    engine = create_engine(
        "sqlite+pysqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(engine)
    user_ids: dict[str, UUID] = {}
    with Session(engine) as session:
        roles = {
            code: Role(code=code.value, name=ROLE_NAMES[code], is_active=True) for code in RoleCode
        }
        permissions = {
            code: Permission(code=code.value, description=code.value) for code in PermissionCode
        }
        session.add_all([*roles.values(), *permissions.values()])
        session.flush()
        session.add_all(
            [
                RolePermission(role_id=roles[role].id, permission_id=permissions[permission].id)
                for role, grants in ROLE_PERMISSIONS.items()
                for permission in grants
            ]
        )
        for role_code, role in roles.items():
            user = User(
                username=f"workflow.{role_code.value}",
                display_name=ROLE_NAMES[role_code],
                password_hash=hash_password(PASSWORD),
                is_active=True,
                auth_version=0,
            )
            session.add(user)
            session.flush()
            session.add(UserRole(user_id=user.id, role_id=role.id))
            user_ids[role_code.value] = user.id
        department = Department(code="FIELD", name="Field Operations", is_active=True)
        store = Store(code="CENTRAL", name="Central Store", is_active=True)
        unit = Unit(code="EA", name="Each", is_active=True)
        supplier = Supplier(code="SUP-1", name="Supplier One", is_active=True)
        session.add_all([department, store, unit, supplier])
        session.flush()
        session.add(
            UserDepartment(
                user_id=user_ids[RoleCode.DEPARTMENT_USER.value],
                department_id=department.id,
            )
        )
        session.commit()
        refs = {
            "department_id": department.id,
            "store_id": store.id,
            "unit_id": unit.id,
            "supplier_id": supplier.id,
        }

    def override_get_db() -> Iterator[Session]:
        with Session(engine, autoflush=False, expire_on_commit=False) as session:
            yield session

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as client:
        yield client, user_ids, engine, refs
    app.dependency_overrides.clear()
    engine.dispose()
    get_settings.cache_clear()


def _token(client: TestClient, role: RoleCode) -> str:
    response = client.post(
        "/api/v1/auth/login",
        json={"username": f"workflow.{role.value}", "password": PASSWORD},
    )
    assert response.status_code == 200
    return response.json()["access_token"]


def _headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _create_item(client: TestClient, token: str, unit_id: UUID) -> UUID:
    response = client.post(
        "/api/v1/inventory/items",
        headers=_headers(token),
        json={"part_number": "WF-001", "name": "Field Radio", "unit_id": str(unit_id)},
    )
    assert response.status_code == 201
    return UUID(response.json()["id"])


def _create_purchase_order(
    engine: Engine,
    *,
    supplier_id: UUID,
    item_id: UUID,
    ordered: Decimal,
) -> tuple[UUID, UUID]:
    with Session(engine) as session:
        order = PurchaseOrder(
            reference="PO-WF-001",
            supplier_id=supplier_id,
            status="Approved",
            ordered_at=datetime.now(UTC),
        )
        session.add(order)
        session.flush()
        line = PurchaseOrderItem(
            purchase_order_id=order.id,
            line_number=1,
            item_id=item_id,
            description="Field Radio",
            quantity_ordered=ordered,
        )
        session.add(line)
        session.commit()
        return order.id, line.id


def _create_requisition(
    client: TestClient,
    department_token: str,
    department_id: UUID,
    item_id: UUID,
    quantity: str,
) -> str:
    created = client.post(
        "/api/v1/requisitions",
        headers=_headers(department_token),
        json={
            "department_id": str(department_id),
            "items": [{"item_id": str(item_id), "quantity_requested": quantity}],
        },
    )
    assert created.status_code == 201
    submitted = client.post(
        f"/api/v1/requisitions/{created.json()['id']}/submit",
        headers=_headers(department_token),
    )
    assert submitted.status_code == 200
    return created.json()["id"]


def test_receipt_approval_and_partial_issue_are_separate_ledger_workflows(
    workflow_api: tuple[TestClient, dict[str, UUID], Engine, dict[str, UUID]],
) -> None:
    client, user_ids, engine, refs = workflow_api
    stores_token = _token(client, RoleCode.STORES)
    procurement_token = _token(client, RoleCode.PROCUREMENT)
    department_token = _token(client, RoleCode.DEPARTMENT_USER)
    item_id = _create_item(client, stores_token, refs["unit_id"])
    order_id, po_item_id = _create_purchase_order(
        engine,
        supplier_id=refs["supplier_id"],
        item_id=item_id,
        ordered=Decimal("10"),
    )
    outstanding_orders = client.get(
        "/api/v1/purchase-orders/outstanding",
        headers=_headers(stores_token),
    )
    assert outstanding_orders.status_code == 200
    assert any(order["id"] == str(order_id) for order in outstanding_orders.json()["items"])
    grn = client.post(
        "/api/v1/goods-received-notes",
        headers=_headers(stores_token),
        json={
            "supplier_id": str(refs["supplier_id"]),
            "purchase_order_id": str(order_id),
            "receiving_store_id": str(refs["store_id"]),
            "delivery_reference": "DELIVERY-1",
            "items": [
                {
                    "purchase_order_item_id": str(po_item_id),
                    "quantity_received": "10",
                    "quantity_damaged": "1",
                    "quantity_missing": "0",
                }
            ],
        },
    )
    assert grn.status_code == 201
    grn_id = grn.json()["id"]
    assert grn.json()["items"][0]["quantity_accepted"] == "9.000000"
    assert grn.json()["received_by_display_name"] == "Stores"
    with Session(engine) as session:
        assert session.scalar(
            select(StockBalance.quantity_on_hand).where(
                StockBalance.item_id == item_id,
                StockBalance.store_id == refs["store_id"],
            )
        ) is None
    confirmed_grn = client.post(
        f"/api/v1/goods-received-notes/{grn_id}/confirm",
        headers=_headers(stores_token),
    )
    assert confirmed_grn.status_code == 200
    goods_received_report = client.get(
        "/api/v1/reports/goods-received",
        headers=_headers(stores_token),
    )
    assert goods_received_report.status_code == 200
    assert goods_received_report.json()["rows"][0]["quantity_accepted"] == "9.000000"
    duplicate_grn_post = client.post(
        f"/api/v1/goods-received-notes/{grn_id}/confirm",
        headers=_headers(stores_token),
    )
    assert duplicate_grn_post.status_code == 409
    duplicate_receipt = client.post(
        "/api/v1/goods-received-notes",
        headers=_headers(stores_token),
        json={
            "supplier_id": str(refs["supplier_id"]),
            "purchase_order_id": str(order_id),
            "receiving_store_id": str(refs["store_id"]),
            "items": [
                {
                    "purchase_order_item_id": str(po_item_id),
                    "quantity_received": "1",
                    "quantity_damaged": "0",
                    "quantity_missing": "9",
                }
            ],
        },
    )
    assert duplicate_receipt.status_code == 201
    over_receipt = client.post(
        f"/api/v1/goods-received-notes/{duplicate_receipt.json()['id']}/confirm",
        headers=_headers(stores_token),
    )
    assert over_receipt.status_code == 409

    requisition_id = _create_requisition(
        client,
        department_token,
        refs["department_id"],
        item_id,
        "5",
    )
    before_approval_count: int
    with Session(engine) as session:
        before_approval_count = len(list(session.scalars(select(StockTransaction))))
    approved = client.post(
        f"/api/v1/requisitions/{requisition_id}/approve",
        headers=_headers(procurement_token),
        json={"comments": "Approved for issue."},
    )
    assert approved.status_code == 200
    assert approved.json()["status"] == "Approved"
    assert approved.json()["requested_by_display_name"] == "Department User"
    assert approved.json()["department_name"] == "Field Operations"
    assert approved.json()["items"][0]["item_part_number"] == "WF-001"
    assert approved.json()["items"][0]["quantity_issued"] == "0.000000"
    assert approved.json()["latest_approval"]["decision"] == "Approved"
    approvals = client.get(
        f"/api/v1/requisitions/{requisition_id}/approvals",
        headers=_headers(department_token),
    )
    assert approvals.status_code == 200
    assert approvals.json()[0]["approver_username"] == "workflow.procurement"
    with Session(engine) as session:
        assert len(list(session.scalars(select(StockTransaction)))) == before_approval_count
        # SQLite does not run the PostgreSQL ledger-to-balance trigger.
        session.add(
            StockBalance(
                item_id=item_id,
                store_id=refs["store_id"],
                bin_location_id=None,
                quantity_on_hand=Decimal("9"),
            )
        )
        session.commit()

    issue = client.post(
        "/api/v1/stock-issues",
        headers=_headers(stores_token),
        json={
            "requisition_id": requisition_id,
            "items": [
                {
                    "requisition_item_id": approved.json()["items"][0]["id"],
                    "quantity_issued": "2",
                    "store_id": str(refs["store_id"]),
                }
            ],
        },
    )
    assert issue.status_code == 201
    posted = client.post(
        f"/api/v1/stock-issues/{issue.json()['id']}/confirm",
        headers=_headers(stores_token),
    )
    assert posted.status_code == 200
    assert posted.json()["status"] == "Completed"
    assert posted.json()["issued_by_display_name"] == "Stores"
    issuing_report = client.get(
        "/api/v1/reports/stock-issuing",
        headers=_headers(stores_token),
    )
    assert issuing_report.status_code == 200
    assert issuing_report.json()["rows"][0]["quantity_issued"] == "2.000000"
    movement_report = client.get(
        "/api/v1/reports/stock-movements",
        headers=_headers(stores_token),
    )
    assert {row["movement_type"] for row in movement_report.json()["rows"]} >= {
        "issue",
        "receipt",
    }
    department_report = client.get(
        "/api/v1/reports/departmental-stock",
        headers=_headers(stores_token),
    )
    assert department_report.status_code == 200
    assert department_report.json()["rows"][0]["net_movement"] == "2.000000"
    outstanding_report = client.get(
        "/api/v1/reports/outstanding-requisitions",
        headers=_headers(procurement_token),
    )
    assert outstanding_report.status_code == 200
    assert outstanding_report.json()["rows"][0]["status"] == "Partially Issued"
    decisions_report = client.get(
        "/api/v1/reports/approved-rejected-requisitions",
        headers=_headers(procurement_token),
    )
    assert decisions_report.status_code == 200
    assert decisions_report.json()["rows"][0]["decision"] == "Approved"
    repeated_issue_post = client.post(
        f"/api/v1/stock-issues/{issue.json()['id']}/confirm",
        headers=_headers(stores_token),
    )
    assert repeated_issue_post.status_code == 409
    with Session(engine) as session:
        requisition = session.get(Requisition, UUID(requisition_id))
        ledger = list(session.scalars(select(StockTransaction)))
        assert requisition is not None and requisition.status == "Partially Issued"
        receipt_transactions = [row for row in ledger if row.movement_type == "receipt"]
        assert len(receipt_transactions) == 1
        assert receipt_transactions[0].quantity_delta == Decimal("9")
        issue_transactions = [row for row in ledger if row.movement_type == "issue"]
        assert len(issue_transactions) == 1
        assert issue_transactions[0].quantity_delta == Decimal("-2")
        # A partial issue stays open; remaining-quantity disposition requires CLZ policy.


def test_insufficient_stock_and_self_approval_do_not_post_movements(
    workflow_api: tuple[TestClient, dict[str, UUID], Engine, dict[str, UUID]],
) -> None:
    client, user_ids, engine, refs = workflow_api
    stores_token = _token(client, RoleCode.STORES)
    department_token = _token(client, RoleCode.DEPARTMENT_USER)
    item_id = _create_item(client, stores_token, refs["unit_id"])
    requisition_id = _create_requisition(
        client,
        department_token,
        refs["department_id"],
        item_id,
        "4",
    )
    with Session(engine) as session:
        dept_user = session.get(User, user_ids[RoleCode.DEPARTMENT_USER.value])
        procurement_role = session.scalar(
            select(Role).where(Role.code == RoleCode.PROCUREMENT.value)
        )
        assert dept_user is not None and procurement_role is not None
        session.add(UserRole(user_id=dept_user.id, role_id=procurement_role.id))
        session.add(
            StockBalance(
                item_id=item_id,
                store_id=refs["store_id"],
                bin_location_id=None,
                quantity_on_hand=Decimal("1"),
            )
        )
        session.commit()
    multi_role_token = _token(client, RoleCode.DEPARTMENT_USER)
    self_approval = client.post(
        f"/api/v1/requisitions/{requisition_id}/approve",
        headers=_headers(multi_role_token),
        json={},
    )
    assert self_approval.status_code == 403

    procurement_token = _token(client, RoleCode.PROCUREMENT)
    approved = client.post(
        f"/api/v1/requisitions/{requisition_id}/approve",
        headers=_headers(procurement_token),
        json={},
    )
    assert approved.status_code == 200
    issue = client.post(
        "/api/v1/stock-issues",
        headers=_headers(stores_token),
        json={
            "requisition_id": requisition_id,
            "items": [
                {
                    "requisition_item_id": approved.json()["items"][0]["id"],
                    "quantity_issued": "2",
                    "store_id": str(refs["store_id"]),
                }
            ],
        },
    )
    assert issue.status_code == 201
    confirmation = client.post(
        f"/api/v1/stock-issues/{issue.json()['id']}/confirm",
        headers=_headers(stores_token),
    )
    assert confirmation.status_code == 409
    assert confirmation.json()["error"]["code"] == "INSUFFICIENT_STOCK"
    with Session(engine) as session:
        assert len(list(session.scalars(select(StockTransaction)))) == 0


def test_rejection_requires_reason_and_unauthorised_role_cannot_issue(
    workflow_api: tuple[TestClient, dict[str, UUID], Engine, dict[str, UUID]],
) -> None:
    client, _, engine, refs = workflow_api
    stores_token = _token(client, RoleCode.STORES)
    finance_token = _token(client, RoleCode.FINANCE)
    department_token = _token(client, RoleCode.DEPARTMENT_USER)
    item_id = _create_item(client, stores_token, refs["unit_id"])
    requisition_id = _create_requisition(
        client,
        department_token,
        refs["department_id"],
        item_id,
        "1",
    )
    rejected = client.post(
        f"/api/v1/requisitions/{requisition_id}/reject",
        headers=_headers(_token(client, RoleCode.PROCUREMENT)),
        json={"reason": "Not currently required."},
    )
    assert rejected.status_code == 200
    assert rejected.json()["status"] == "Rejected"
    forbidden_issue = client.post(
        "/api/v1/stock-issues",
        headers=_headers(finance_token),
        json={"requisition_id": requisition_id, "items": []},
    )
    assert forbidden_issue.status_code == 403
    with Session(engine) as session:
        requisition = session.get(Requisition, UUID(requisition_id))
        assert requisition is not None and requisition.status == "Rejected"
