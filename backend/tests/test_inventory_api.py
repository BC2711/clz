from collections.abc import Iterator
from decimal import Decimal
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.core.config import get_settings
from app.db.models import Base
from app.db.session import get_db
from app.main import app
from app.modules.identity.models import Permission, Role, RolePermission, User, UserRole
from app.modules.identity.policies import ROLE_NAMES, ROLE_PERMISSIONS, PermissionCode, RoleCode
from app.modules.identity.security import hash_password
from app.modules.inventory.models import (
    StockBalance,
)
from app.modules.platform.models import AuditLog
from app.modules.stock_control.models import StockAdjustment, StockTransaction

PASSWORD = "Inventory-Test-Passphrase-123"


@pytest.fixture
def inventory_api(
    monkeypatch: pytest.MonkeyPatch,
) -> Iterator[tuple[TestClient, dict[str, UUID], Engine]]:
    monkeypatch.setenv("JWT_SECRET_KEY", "inventory-test-signing-key-with-at-least-32-bytes")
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
                username=f"{role_code.value}.user",
                display_name=ROLE_NAMES[role_code],
                password_hash=hash_password(PASSWORD),
                is_active=True,
                auth_version=0,
            )
            session.add(user)
            session.flush()
            session.add(UserRole(user_id=user.id, role_id=role.id))
            user_ids[role_code.value] = user.id
        session.commit()

    def override_get_db() -> Iterator[Session]:
        with Session(engine, autoflush=False, expire_on_commit=False) as session:
            yield session

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as client:
        yield client, user_ids, engine
    app.dependency_overrides.clear()
    engine.dispose()
    get_settings.cache_clear()


def _token(client: TestClient, role: RoleCode) -> str:
    response = client.post(
        "/api/v1/auth/login",
        json={"username": f"{role.value}.user", "password": PASSWORD},
    )
    assert response.status_code == 200
    return response.json()["access_token"]


def _headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def _catalog(client: TestClient, token: str) -> tuple[str, str, str]:
    category_response = client.post(
        "/api/v1/inventory/categories",
        headers=_headers(token),
        json={"code": "FUEL", "name": "Fuel"},
    )
    unit_response = client.post(
        "/api/v1/inventory/units",
        headers=_headers(token),
        json={"code": "L", "name": "Litre", "symbol": "L"},
    )
    store_response = client.post(
        "/api/v1/inventory/stores",
        headers=_headers(token),
        json={"code": "MAIN", "name": "Main Store"},
    )
    assert category_response.status_code == 201
    assert unit_response.status_code == 201
    assert store_response.status_code == 201
    return (
        category_response.json()["id"],
        unit_response.json()["id"],
        store_response.json()["id"],
    )


def test_item_crud_search_category_and_duplicate_part_number(
    inventory_api: tuple[TestClient, dict[str, UUID], Engine],
) -> None:
    client, _, _ = inventory_api
    stores_token = _token(client, RoleCode.STORES)
    category_id, unit_id, _ = _catalog(client, stores_token)
    payload = {
        "part_number": "FUEL-001",
        "name": "Diesel",
        "description": "Vehicle fuel",
        "category_id": category_id,
        "unit_id": unit_id,
        "minimum_stock_level": "15.250000",
        "maximum_stock_level": "100.000000",
        "expiry_date": "2027-06-30",
    }

    created = client.post(
        "/api/v1/inventory/items",
        headers=_headers(stores_token),
        json=payload,
    )
    assert created.status_code == 201
    item = created.json()
    assert item["minimum_stock_level"] == "15.250000"
    assert item["expiry_date"] == "2027-06-30"

    by_part = client.get(
        "/api/v1/inventory/items",
        headers=_headers(stores_token),
        params={"search": "FUEL-001", "category_id": category_id},
    )
    by_description = client.get(
        "/api/v1/inventory/items",
        headers=_headers(stores_token),
        params={"search": "vehicle fuel"},
    )
    assert by_part.status_code == 200
    assert by_part.json()["total"] == 1
    assert by_part.json()["items"][0]["stock_status"] == "out_of_stock"
    assert by_description.json()["total"] == 1

    updated = client.patch(
        f"/api/v1/inventory/items/{item['id']}",
        headers=_headers(stores_token),
        json={"description": "Diesel fuel", "minimum_stock_level": "20.5"},
    )
    assert updated.status_code == 200
    assert updated.json()["description"] == "Diesel fuel"
    assert updated.json()["minimum_stock_level"] == "20.500000"

    duplicate = client.post(
        "/api/v1/inventory/items",
        headers=_headers(stores_token),
        json={**payload, "part_number": "fuel-001"},
    )
    assert duplicate.status_code == 409
    invalid_limits = client.post(
        "/api/v1/inventory/items",
        headers=_headers(stores_token),
        json={
            **payload,
            "part_number": "FUEL-002",
            "minimum_stock_level": "15",
            "maximum_stock_level": "14",
        },
    )
    assert invalid_limits.status_code == 422
    assert "input" not in str(invalid_limits.json()["error"]["details"])

    archived = client.delete(
        f"/api/v1/inventory/items/{item['id']}",
        headers=_headers(stores_token),
    )
    assert archived.status_code == 204
    active_items = client.get("/api/v1/inventory/items", headers=_headers(stores_token))
    all_items = client.get(
        "/api/v1/inventory/items",
        headers=_headers(stores_token),
        params={"include_inactive": True},
    )
    assert active_items.json()["total"] == 0
    assert all_items.json()["items"][0]["is_active"] is False


def test_store_bin_category_and_unit_crud_uses_soft_deactivation(
    inventory_api: tuple[TestClient, dict[str, UUID], Engine],
) -> None:
    client, _, _ = inventory_api
    token = _token(client, RoleCode.STORES)
    category_id, unit_id, store_id = _catalog(client, token)

    bin_response = client.post(
        f"/api/v1/inventory/stores/{store_id}/bin-locations",
        headers=_headers(token),
        json={"code": "A-01", "name": "Aisle A shelf 1"},
    )
    assert bin_response.status_code == 201
    bin_id = bin_response.json()["id"]
    assert (
        client.get(
            f"/api/v1/inventory/bin-locations/{bin_id}",
            headers=_headers(token),
        ).json()["store_id"]
        == store_id
    )

    assert (
        client.patch(
            f"/api/v1/inventory/categories/{category_id}",
            headers=_headers(token),
            json={"description": "Fuel and lubricants"},
        ).status_code
        == 200
    )
    assert (
        client.patch(
            f"/api/v1/inventory/units/{unit_id}",
            headers=_headers(token),
            json={"symbol": "litre"},
        ).status_code
        == 200
    )
    assert (
        client.patch(
            f"/api/v1/inventory/stores/{store_id}",
            headers=_headers(token),
            json={"description": "Central inventory"},
        ).status_code
        == 200
    )

    assert (
        client.delete(
            f"/api/v1/inventory/bin-locations/{bin_id}",
            headers=_headers(token),
        ).status_code
        == 204
    )
    inactive_bins = client.get(
        f"/api/v1/inventory/stores/{store_id}/bin-locations",
        headers=_headers(token),
        params={"include_inactive": True},
    )
    assert inactive_bins.status_code == 200
    assert inactive_bins.json()[0]["is_active"] is False


def test_part_number_and_bin_conventions_are_configurable_and_enforced(
    inventory_api: tuple[TestClient, dict[str, UUID], Engine],
) -> None:
    client, _, _ = inventory_api
    admin_token = _token(client, RoleCode.SYSTEM_ADMINISTRATOR)
    stores_token = _token(client, RoleCode.STORES)
    _, unit_id, store_id = _catalog(client, stores_token)

    configured = client.put(
        "/api/v1/inventory/conventions",
        headers=_headers(admin_token),
        json={
            "part_number_pattern": "CLZ-[0-9]{3}",
            "bin_location_pattern": "R[0-9]-B[0-9]{2}",
        },
    )
    assert configured.status_code == 200
    assert (
        client.get(
            "/api/v1/inventory/conventions",
            headers=_headers(admin_token),
        ).json()["part_number_pattern"]
        == "CLZ-[0-9]{3}"
    )
    invalid_pattern = client.put(
        "/api/v1/inventory/conventions",
        headers=_headers(admin_token),
        json={"part_number_pattern": "[", "bin_location_pattern": None},
    )
    assert invalid_pattern.status_code == 422

    valid_item = client.post(
        "/api/v1/inventory/items",
        headers=_headers(stores_token),
        json={"part_number": "CLZ-001", "name": "Radio", "unit_id": unit_id},
    )
    invalid_item = client.post(
        "/api/v1/inventory/items",
        headers=_headers(stores_token),
        json={"part_number": "RADIO-002", "name": "Radio", "unit_id": unit_id},
    )
    assert valid_item.status_code == 201
    assert invalid_item.status_code == 422

    valid_bin = client.post(
        f"/api/v1/inventory/stores/{store_id}/bin-locations",
        headers=_headers(stores_token),
        json={"code": "R1-B02"},
    )
    invalid_bin = client.post(
        f"/api/v1/inventory/stores/{store_id}/bin-locations",
        headers=_headers(stores_token),
        json={"code": "BIN-02"},
    )
    assert valid_bin.status_code == 201
    assert invalid_bin.status_code == 422

    denied_change = client.put(
        "/api/v1/inventory/conventions",
        headers=_headers(stores_token),
        json={"part_number_pattern": None, "bin_location_pattern": None},
    )
    assert denied_change.status_code == 403


def test_stock_balance_and_ledger_are_read_only_and_show_recorded_movements(
    inventory_api: tuple[TestClient, dict[str, UUID], Engine],
) -> None:
    client, user_ids, engine = inventory_api
    token = _token(client, RoleCode.STORES)
    category_id, unit_id, store_id = _catalog(client, token)
    item_response = client.post(
        "/api/v1/inventory/items",
        headers=_headers(token),
        json={
            "part_number": "OIL-001",
            "name": "Engine oil",
            "category_id": category_id,
            "unit_id": unit_id,
            "minimum_stock_level": "5.0",
        },
    )
    bin_response = client.post(
        f"/api/v1/inventory/stores/{store_id}/bin-locations",
        headers=_headers(token),
        json={"code": "OIL-01"},
    )
    assert item_response.status_code == bin_response.status_code == 201
    item_id = UUID(item_response.json()["id"])
    bin_id = UUID(bin_response.json()["id"])
    actor_id = user_ids[RoleCode.STORES.value]
    with Session(engine) as session:
        session.add(
            StockBalance(
                item_id=item_id,
                store_id=UUID(store_id),
                bin_location_id=bin_id,
                quantity_on_hand=Decimal("2.375"),
                created_by_id=actor_id,
                updated_by_id=actor_id,
            )
        )
        session.add(
            StockTransaction(
                movement_type="receipt",
                item_id=item_id,
                store_id=UUID(store_id),
                bin_location_id=bin_id,
                quantity_delta=Decimal("2.375"),
                previous_balance=Decimal("0"),
                new_balance=Decimal("2.375"),
                reference_number="GRN-TEST-1",
                goods_received_item_id=uuid4(),
                created_by_id=actor_id,
                note="received",
            )
        )
        session.commit()

    balances = client.get(
        "/api/v1/inventory/stock-balances",
        headers=_headers(token),
        params={"item_id": str(item_id), "store_id": store_id, "bin_location_id": str(bin_id)},
    )
    history = client.get(
        f"/api/v1/inventory/items/{item_id}/movements",
        headers=_headers(token),
    )
    low_stock = client.get(
        "/api/v1/inventory/stock-balances/low-stock",
        headers=_headers(token),
        params={"store_id": store_id},
    )
    assert balances.status_code == 200
    assert balances.json()[0]["quantity_on_hand"] == "2.375000"
    assert balances.json()[0]["stock_status"] == "low_stock"
    assert history.status_code == 200
    assert history.json()[0]["quantity_in"] == "2.375000"
    assert history.json()[0]["quantity_out"] == "0.000000"
    assert history.json()[0]["previous_balance"] == "0.000000"
    assert history.json()[0]["new_balance"] == "2.375000"
    assert history.json()[0]["reference_number"] == "GRN-TEST-1"
    assert history.json()[0]["responsible_user_id"] == str(actor_id)
    assert low_stock.json()["total"] == 1
    procurement_token = _token(client, RoleCode.PROCUREMENT)
    procurement_low_stock = client.get(
        "/api/v1/inventory/stock-balances/low-stock",
        headers=_headers(procurement_token),
        params={"store_id": store_id},
    )
    procurement_item_list = client.get(
        "/api/v1/inventory/items",
        headers=_headers(procurement_token),
    )
    assert procurement_low_stock.status_code == 200
    assert procurement_low_stock.json()["total"] == 1
    assert procurement_item_list.status_code == 403

    no_balance_write = client.post(
        "/api/v1/inventory/stock-balances",
        headers=_headers(token),
    )
    no_ledger_write = client.post(
        "/api/v1/inventory/stock-transactions",
        headers=_headers(token),
    )
    assert no_balance_write.status_code == 405
    assert no_ledger_write.status_code == 405
    with Session(engine) as session:
        row = session.scalar(select(StockBalance).where(StockBalance.item_id == item_id))
        assert row is not None
        assert row.quantity_on_hand == Decimal("2.375000")


def test_department_user_can_search_but_cannot_manage_or_read_balances(
    inventory_api: tuple[TestClient, dict[str, UUID], Engine],
) -> None:
    client, _, _ = inventory_api
    stores_token = _token(client, RoleCode.STORES)
    department_token = _token(client, RoleCode.DEPARTMENT_USER)
    _, unit_id, _ = _catalog(client, stores_token)
    created = client.post(
        "/api/v1/inventory/items",
        headers=_headers(stores_token),
        json={"part_number": "SEARCH-001", "name": "Searchable item", "unit_id": unit_id},
    )
    assert created.status_code == 201

    search_response = client.get(
        "/api/v1/inventory/items",
        headers=_headers(department_token),
        params={"search": "searchable"},
    )
    denied_create = client.post(
        "/api/v1/inventory/items",
        headers=_headers(department_token),
        json={"part_number": "NO-ACCESS", "name": "Denied", "unit_id": unit_id},
    )
    denied_balances = client.get(
        "/api/v1/inventory/stock-balances",
        headers=_headers(department_token),
    )
    assert search_response.status_code == 200
    assert search_response.json()["total"] == 1
    unfiltered_list = client.get(
        "/api/v1/inventory/items",
        headers=_headers(department_token),
    )
    assert unfiltered_list.status_code == 403
    assert denied_create.status_code == 403
    assert denied_balances.status_code == 403


def test_category_parent_cycle_is_rejected(
    inventory_api: tuple[TestClient, dict[str, UUID], Engine],
) -> None:
    client, _, _ = inventory_api
    token = _token(client, RoleCode.STORES)
    parent = client.post(
        "/api/v1/inventory/categories",
        headers=_headers(token),
        json={"code": "PARENT", "name": "Parent"},
    )
    child = client.post(
        "/api/v1/inventory/categories",
        headers=_headers(token),
        json={"code": "CHILD", "name": "Child", "parent_id": parent.json()["id"]},
    )
    assert parent.status_code == child.status_code == 201
    cycle = client.patch(
        f"/api/v1/inventory/categories/{parent.json()['id']}",
        headers=_headers(token),
        json={"parent_id": child.json()["id"]},
    )
    assert cycle.status_code == 422


def test_replenishment_requires_configured_formula_and_includes_zero_stock(
    inventory_api: tuple[TestClient, dict[str, UUID], Engine],
) -> None:
    client, user_ids, engine = inventory_api
    stores_token = _token(client, RoleCode.STORES)
    procurement_token = _token(client, RoleCode.PROCUREMENT)
    administrator_token = _token(client, RoleCode.SYSTEM_ADMINISTRATOR)
    category_id, unit_id, store_id = _catalog(client, stores_token)
    item_response = client.post(
        "/api/v1/inventory/items",
        headers=_headers(stores_token),
        json={
            "part_number": "LOW-001",
            "name": "Low stock item",
            "category_id": category_id,
            "unit_id": unit_id,
            "minimum_stock_level": "10",
        },
    )
    bin_response = client.post(
        f"/api/v1/inventory/stores/{store_id}/bin-locations",
        headers=_headers(stores_token),
        json={"code": "LOW-01"},
    )
    assert item_response.status_code == bin_response.status_code == 201
    item_id = UUID(item_response.json()["id"])
    bin_id = UUID(bin_response.json()["id"])
    with Session(engine) as session:
        session.add(
            StockBalance(
                item_id=item_id,
                store_id=UUID(store_id),
                bin_location_id=bin_id,
                quantity_on_hand=Decimal("0"),
                created_by_id=user_ids[RoleCode.STORES.value],
                updated_by_id=user_ids[RoleCode.STORES.value],
            )
        )
        session.commit()

    unconfigured = client.get(
        "/api/v1/inventory/replenishment",
        headers=_headers(procurement_token),
        params={"store_id": store_id},
    )
    assert unconfigured.status_code == 409
    assert unconfigured.json()["error"]["code"] == "REORDER_FORMULA_NOT_CONFIGURED"

    denied_configuration = client.put(
        "/api/v1/inventory/reorder-formula",
        headers=_headers(procurement_token),
        json={"expression": "max(0, minimum_level - current_quantity)"},
    )
    assert denied_configuration.status_code == 403
    configured = client.put(
        "/api/v1/inventory/reorder-formula",
        headers=_headers(administrator_token),
        json={"expression": "max(0, minimum_level - current_quantity)"},
    )
    invalid_formula = client.put(
        "/api/v1/inventory/reorder-formula",
        headers=_headers(administrator_token),
        json={"expression": "__import__('os').system('echo unsafe')"},
    )
    assert configured.status_code == 200
    assert invalid_formula.status_code == 422

    low_stock = client.get(
        "/api/v1/inventory/stock-balances/low-stock",
        headers=_headers(procurement_token),
        params={"store_id": store_id},
    )
    report = client.get(
        "/api/v1/inventory/replenishment",
        headers=_headers(procurement_token),
        params={"store_id": store_id, "category_id": category_id},
    )
    assert low_stock.status_code == 200
    assert low_stock.json()["total"] == 1
    assert low_stock.json()["items"][0]["stock_status"] == "out_of_stock"
    assert report.status_code == 200
    assert report.json()["total"] == 1
    assert report.json()["items"][0]["current_quantity"] == "0.000000"
    assert report.json()["items"][0]["minimum_level"] == "10.000000"
    assert report.json()["items"][0]["suggested_reorder_quantity"] == "10.000000"
    assert report.json()["items"][0]["locations"][0]["bin_location_code"] == "LOW-01"
    assert report.json()["generated_at"]


def test_stocktake_routes_register_and_blind_counts_hide_system_quantity(
    inventory_api: tuple[TestClient, dict[str, UUID], Engine],
) -> None:
    client, user_ids, _ = inventory_api
    stores_token = _token(client, RoleCode.STORES)
    category_id, unit_id, store_id = _catalog(client, stores_token)
    item = client.post(
        "/api/v1/inventory/items",
        headers=_headers(stores_token),
        json={
            "part_number": "COUNT-001",
            "name": "Counted item",
            "category_id": category_id,
            "unit_id": unit_id,
        },
    )
    assert item.status_code == 201
    created = client.post(
        "/api/v1/stocktakes",
        headers=_headers(stores_token),
        json={
            "store_id": store_id,
            "category_ids": [category_id],
            "counter_ids": [str(user_ids[RoleCode.STORES.value])],
        },
    )
    assert created.status_code == 201
    stocktake_id = created.json()["id"]
    started = client.post(
        f"/api/v1/stocktakes/{stocktake_id}/start",
        headers=_headers(stores_token),
    )
    blind_counts = client.get(
        f"/api/v1/stocktakes/{stocktake_id}/blind-counts",
        headers=_headers(stores_token),
    )
    assert started.status_code == 200
    assert blind_counts.status_code == 200
    assert blind_counts.json()["total"] == 1
    blind_line = blind_counts.json()["items"][0]
    assert blind_line["part_number"] == "COUNT-001"
    assert "system_quantity" not in blind_line
    assert "quantity_expected" not in blind_line


def test_stock_adjustment_api_enforces_roles_and_audits_ledger_posting(
    inventory_api: tuple[TestClient, dict[str, UUID], Engine],
) -> None:
    client, user_ids, engine = inventory_api
    stores_token = _token(client, RoleCode.STORES)
    administrator_token = _token(client, RoleCode.SYSTEM_ADMINISTRATOR)
    _, unit_id, store_id = _catalog(client, stores_token)
    item = client.post(
        "/api/v1/inventory/items",
        headers=_headers(stores_token),
        json={"part_number": "ADJ-API-001", "name": "Adjusted item", "unit_id": unit_id},
    )
    assert item.status_code == 201
    created = client.post(
        "/api/v1/stock-adjustments",
        headers=_headers(stores_token),
        json={
            "item_id": item.json()["id"],
            "store_id": store_id,
            "proposed_balance": "3.25",
            "reason": "Approved count variance",
        },
    )
    assert created.status_code == 201
    adjustment_id = UUID(created.json()["id"])
    denied_approval = client.post(
        f"/api/v1/stock-adjustments/{adjustment_id}/approve",
        headers=_headers(stores_token),
        json={"comments": "Should be denied"},
    )
    approved = client.post(
        f"/api/v1/stock-adjustments/{adjustment_id}/approve",
        headers=_headers(administrator_token),
        json={"comments": "Reviewed"},
    )
    posted = client.post(
        f"/api/v1/stock-adjustments/{adjustment_id}/post",
        headers=_headers(stores_token),
    )
    assert denied_approval.status_code == 403
    assert approved.status_code == 200
    assert approved.json()["approved_by_id"] == str(user_ids[RoleCode.SYSTEM_ADMINISTRATOR.value])
    assert posted.status_code == 200
    assert posted.json()["status"] == "Posted"

    with Session(engine) as session:
        adjustment = session.get(StockAdjustment, adjustment_id)
        assert adjustment is not None
        assert adjustment.status == "Posted"
        transaction = session.scalar(
            select(StockTransaction).where(StockTransaction.stock_adjustment_id == adjustment_id)
        )
        assert transaction is not None
        assert transaction.quantity_delta == Decimal("3.25")
        audit_actions = set(
            session.scalars(
                select(AuditLog.action).where(
                    AuditLog.entity_type == "stock_adjustment",
                    AuditLog.entity_id == adjustment_id,
                )
            )
        )
        assert audit_actions == {
            "stock_adjustments.created",
            "stock_adjustments.approved",
            "stock_adjustments.posted",
        }
