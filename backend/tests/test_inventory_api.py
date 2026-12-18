import csv
from collections.abc import Iterator
from datetime import UTC, datetime
from decimal import Decimal
from io import BytesIO, StringIO
from uuid import UUID, uuid4

import pytest
from fastapi import Request
from fastapi.testclient import TestClient
from openpyxl import load_workbook
from sqlalchemy import create_engine, select
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.core.config import get_settings
from app.db.models import Base
from app.db.session import get_db
from app.main import app
from app.modules.identity.models import Department, Permission, Role, RolePermission, User, UserRole
from app.modules.identity.policies import ROLE_NAMES, ROLE_PERMISSIONS, PermissionCode, RoleCode
from app.modules.identity.security import hash_password
from app.modules.identity.service import record_audit_event
from app.modules.inventory.models import (
    StockBalance,
)
from app.modules.platform.models import AuditLog
from app.modules.reporting.export import xlsx_bytes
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

    second_created = client.post(
        "/api/v1/inventory/items",
        headers=_headers(stores_token),
        json={
            "part_number": "FUEL-002",
            "name": "Petrol",
            "unit_id": unit_id,
            "minimum_stock_level": "30",
        },
    )
    assert second_created.status_code == 201
    sorted_items = client.get(
        "/api/v1/inventory/items",
        headers=_headers(stores_token),
        params={"sort_by": "minimum_stock_level", "sort_order": "desc"},
    )
    assert sorted_items.status_code == 200
    assert [entry["id"] for entry in sorted_items.json()["items"]] == [
        second_created.json()["id"],
        item["id"],
    ]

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
    assert active_items.json()["total"] == 1
    assert active_items.json()["items"][0]["id"] == second_created.json()["id"]
    archived_item = next(entry for entry in all_items.json()["items"] if entry["id"] == item["id"])
    assert archived_item["is_active"] is False


def test_zero_quantity_stock_transfer_is_rejected_by_validation(
    inventory_api: tuple[TestClient, dict[str, UUID], Engine],
) -> None:
    client, _, _ = inventory_api
    stores_token = _token(client, RoleCode.STORES)
    category_id, unit_id, store_id = _catalog(client, stores_token)
    item = client.post(
        "/api/v1/inventory/items",
        headers=_headers(stores_token),
        json={
            "part_number": "ZERO-TRANSFER",
            "name": "Zero quantity test",
            "category_id": category_id,
            "unit_id": unit_id,
        },
    )
    assert item.status_code == 201

    invalid_transfer = client.post(
        "/api/v1/stock-transfers",
        headers=_headers(stores_token),
        json={
            "items": [
                {
                    "item_id": item.json()["id"],
                    "from_store_id": store_id,
                    "to_store_id": store_id,
                    "quantity_transferred": "0",
                }
            ]
        },
    )

    assert invalid_transfer.status_code == 422
    assert invalid_transfer.json()["error"]["code"] == "VALIDATION_ERROR"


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
    blank_search = client.get(
        "/api/v1/inventory/items",
        headers=_headers(department_token),
        params={"search": "   "},
    )
    assert unfiltered_list.status_code == 403
    assert blank_search.status_code == 403
    assert denied_create.status_code == 403
    assert denied_balances.status_code == 403


def test_procurement_can_search_purchase_items_without_unrestricted_inventory_access(
    inventory_api: tuple[TestClient, dict[str, UUID], Engine],
) -> None:
    client, _, _ = inventory_api
    stores = _token(client, RoleCode.STORES)
    procurement = _token(client, RoleCode.PROCUREMENT)
    finance = _token(client, RoleCode.FINANCE)
    _, unit_id, _ = _catalog(client, stores)
    created = client.post(
        "/api/v1/inventory/items",
        headers=_headers(stores),
        json={"part_number": "BUY-001", "name": "Purchase item", "unit_id": unit_id},
    )
    assert created.status_code == 201
    item_id = created.json()["id"]

    search = client.get(
        "/api/v1/inventory/items",
        headers=_headers(procurement),
        params={"search": "BUY-001"},
    )
    assert search.status_code == 200
    assert [item["id"] for item in search.json()["items"]] == [item_id]
    assert (
        client.get(f"/api/v1/inventory/items/{item_id}", headers=_headers(procurement)).status_code
        == 200
    )
    assert client.get("/api/v1/inventory/items", headers=_headers(procurement)).status_code == 403
    assert (
        client.get("/api/v1/inventory/stock-balances", headers=_headers(procurement)).status_code
        == 403
    )
    assert (
        client.get(
            "/api/v1/inventory/items", headers=_headers(finance), params={"search": "BUY"}
        ).status_code
        == 403
    )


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
    formula = client.get("/api/v1/inventory/reorder-formula", headers=_headers(administrator_token))
    assert formula.status_code == 200
    assert formula.json()["expression"] == "max(0, minimum_level - current_quantity)"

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
    assignments = client.put(
        f"/api/v1/stocktakes/{stocktake_id}/assignments",
        headers=_headers(stores_token),
        json={
            "assignments": [
                {
                    "count_id": blind_line["count_id"],
                    "counter_id": str(user_ids[RoleCode.STORES.value]),
                }
            ]
        },
    )
    assert assignments.status_code == 200
    counted = client.put(
        f"/api/v1/stocktakes/{stocktake_id}/counts/{blind_line['count_id']}",
        headers=_headers(stores_token),
        json={"physical_quantity": "2", "remarks": "Physical count"},
    )
    assert counted.status_code == 200
    closed = client.post(
        f"/api/v1/stocktakes/{stocktake_id}/close",
        headers=_headers(stores_token),
    )
    assert closed.status_code == 409
    assert closed.json()["error"]["code"] == "VERIFICATIONS_INCOMPLETE"
    verifier_token = _token(client, RoleCode.SYSTEM_ADMINISTRATOR)
    verified = client.put(
        f"/api/v1/stocktakes/{stocktake_id}/verification-counts/{blind_line['count_id']}",
        headers=_headers(verifier_token),
        json={"physical_quantity": "2", "remarks": "Verification count"},
    )
    assert verified.status_code == 200
    closed = client.post(
        f"/api/v1/stocktakes/{stocktake_id}/close",
        headers=_headers(stores_token),
    )
    assert closed.status_code == 200
    variance_report = client.get(
        "/api/v1/reports/stocktake-variance",
        headers=_headers(stores_token),
    )
    assert variance_report.status_code == 200
    assert variance_report.json()["rows"][0]["variance"] == "2.000000"
    stocktake_notifications = client.get(
        "/api/v1/notifications?unread_only=true",
        headers=_headers(stores_token),
    )
    assert any(
        row["notification_type"] == "stocktake.discrepancy"
        for row in stocktake_notifications.json()["items"]
    )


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


def test_finance_expenditure_approval_is_separate_from_stock_requisition_approval(
    inventory_api: tuple[TestClient, dict[str, UUID], Engine],
) -> None:
    client, _, _ = inventory_api
    finance_token = _token(client, RoleCode.FINANCE)
    procurement_token = _token(client, RoleCode.PROCUREMENT)
    denied_stock_approval = client.post(
        f"/api/v1/requisitions/{uuid4()}/approve",
        headers=_headers(finance_token),
        json={},
    )
    assert denied_stock_approval.status_code == 403

    created = client.post(
        "/api/v1/purchase-requests",
        headers=_headers(procurement_token),
        json={
            "items": [
                {
                    "description": "Replacement equipment",
                    "quantity_requested": "2",
                }
            ]
        },
    )
    assert created.status_code == 201
    request_id = created.json()["id"]
    submitted = client.post(
        f"/api/v1/purchase-requests/{request_id}/submit",
        headers=_headers(procurement_token),
    )
    assert submitted.status_code == 200
    assert submitted.json()["status"] == "Pending Finance Approval"

    pending_finance_notifications = client.get(
        "/api/v1/notifications?unread_only=true",
        headers=_headers(finance_token),
    )
    assert any(
        row["notification_type"] == "purchase_request.pending_approval"
        and row["payload"]["purchase_request_id"] == request_id
        for row in pending_finance_notifications.json()["items"]
    )

    finance_decision = client.post(
        f"/api/v1/purchase-requests/{request_id}/finance-decision",
        headers=_headers(finance_token),
        json={"decision": "Approved", "comments": "Within budget"},
    )
    assert finance_decision.status_code == 200
    assert finance_decision.json()["status"] == "Finance Approved"
    requester_notifications = client.get(
        "/api/v1/notifications",
        headers=_headers(procurement_token),
    )
    assert any(
        row["notification_type"] == "purchase_request.approved"
        and row["payload"]["purchase_request_id"] == request_id
        for row in requester_notifications.json()["items"]
    )


def test_procurement_api_exposes_supplier_request_quotation_and_order_lifecycle(
    inventory_api: tuple[TestClient, dict[str, UUID], Engine],
) -> None:
    client, _, _ = inventory_api
    procurement_token = _token(client, RoleCode.PROCUREMENT)
    finance_token = _token(client, RoleCode.FINANCE)
    procurement_headers = _headers(procurement_token)
    finance_headers = _headers(finance_token)

    supplier = client.post(
        "/api/v1/suppliers",
        headers=procurement_headers,
        json={"code": "SUP-API-1", "name": "API Supplier"},
    )
    assert supplier.status_code == 201
    supplier_id = supplier.json()["id"]
    assert client.get("/api/v1/suppliers", headers=procurement_headers).json()["total"] == 1
    assert (
        client.get(
            f"/api/v1/suppliers/{supplier_id}",
            headers=procurement_headers,
        ).status_code
        == 200
    )
    assert (
        client.patch(
            f"/api/v1/suppliers/{supplier_id}",
            headers=procurement_headers,
            json={"phone": "555-0100"},
        ).json()["phone"]
        == "555-0100"
    )

    created_request = client.post(
        "/api/v1/purchase-requests",
        headers=procurement_headers,
        json={"notes": "Quarterly supplies"},
    )
    assert created_request.status_code == 201
    request_id = created_request.json()["id"]
    added_items = client.post(
        f"/api/v1/purchase-requests/{request_id}/items",
        headers=procurement_headers,
        json={
            "items": [
                {
                    "description": "Replacement equipment",
                    "quantity_requested": "3",
                    "estimated_unit_price": "10",
                    "currency_code": "USD",
                }
            ]
        },
    )
    assert added_items.status_code == 200
    request_item_id = added_items.json()["items"][0]["id"]
    submitted = client.post(
        f"/api/v1/purchase-requests/{request_id}/submit",
        headers=procurement_headers,
    )
    assert submitted.json()["status"] == "Pending Finance Approval"
    approved = client.post(
        f"/api/v1/purchase-requests/{request_id}/finance-decision",
        headers=finance_headers,
        json={"decision": "Approved", "comments": "Approved"},
    )
    assert approved.json()["status"] == "Finance Approved"
    assert (
        len(
            client.get(
                f"/api/v1/purchase-requests/{request_id}/approvals",
                headers=finance_headers,
            ).json()
        )
        == 1
    )
    assert (
        client.get(
            f"/api/v1/purchase-requests/{request_id}/history",
            headers=procurement_headers,
        ).status_code
        == 200
    )

    quotation = client.post(
        f"/api/v1/purchase-requests/{request_id}/quotations",
        headers=procurement_headers,
        json={
            "supplier_id": supplier_id,
            "quote_reference": "QUOTE-API-1",
            "currency_code": "USD",
            "items": [
                {
                    "purchase_request_item_id": request_item_id,
                    "description": "Replacement equipment",
                    "quantity_quoted": "3",
                    "unit_price": "10",
                }
            ],
        },
    )
    assert quotation.status_code == 201
    assert (
        client.get(
            f"/api/v1/purchase-requests/{request_id}/quotations",
            headers=procurement_headers,
        ).json()["total"]
        == 1
    )

    order = client.post(
        "/api/v1/purchase-orders",
        headers=procurement_headers,
        json={
            "supplier_id": supplier_id,
            "purchase_request_id": request_id,
            "supplier_quotation_id": quotation.json()["id"],
        },
    )
    assert order.status_code == 201
    order_id = order.json()["id"]
    added_order_items = client.post(
        f"/api/v1/purchase-orders/{order_id}/items",
        headers=procurement_headers,
        json={
            "items": [
                {
                    "purchase_request_item_id": request_item_id,
                    "description": "Replacement equipment",
                    "quantity_ordered": "3",
                    "unit_price": "10",
                    "currency_code": "USD",
                }
            ]
        },
    )
    assert added_order_items.status_code == 200
    placed = client.post(
        f"/api/v1/purchase-orders/{order_id}/place",
        headers=procurement_headers,
    )
    assert placed.status_code == 200
    assert placed.json()["status"] == "Ordered"
    assert (
        client.get(
            f"/api/v1/purchase-orders/{order_id}",
            headers=procurement_headers,
        ).json()["items"][0]["quantity_outstanding"]
        == "3.000000"
    )
    assert (
        client.get(
            "/api/v1/purchase-orders/outstanding",
            headers=procurement_headers,
        ).json()["total"]
        == 1
    )
    assert (
        client.get(
            "/api/v1/purchase-orders/commitments",
            headers=finance_headers,
        ).json()["total"]
        == 1
    )
    assert (
        client.get(
            f"/api/v1/purchase-orders/{order_id}/history",
            headers=procurement_headers,
        ).status_code
        == 200
    )
    supplier_transactions = client.get(
        f"/api/v1/suppliers/{supplier_id}/transactions",
        headers=procurement_headers,
    )
    assert supplier_transactions.status_code == 200
    assert supplier_transactions.json()["total"] == 2
    assert (
        client.delete(
            f"/api/v1/suppliers/{supplier_id}",
            headers=procurement_headers,
        ).json()["is_active"]
        is False
    )


def test_stock_return_transfer_quarantine_and_disposal_api_lifecycle(
    inventory_api: tuple[TestClient, dict[str, UUID], Engine],
) -> None:
    client, _, engine = inventory_api
    stores_token = _token(client, RoleCode.STORES)
    administrator_token = _token(client, RoleCode.SYSTEM_ADMINISTRATOR)
    stores_headers = _headers(stores_token)
    _, unit_id, source_store_id = _catalog(client, stores_token)
    destination_store = client.post(
        "/api/v1/inventory/stores",
        headers=stores_headers,
        json={"code": "QUARANTINE-STORE", "name": "Quarantine Store"},
    )
    assert destination_store.status_code == 201
    destination_store_id = destination_store.json()["id"]
    quarantine_bin = client.post(
        f"/api/v1/inventory/stores/{destination_store_id}/bin-locations",
        headers=stores_headers,
        json={"code": "HOLD", "name": "Quarantine hold", "is_quarantine": True},
    )
    assert quarantine_bin.status_code == 201
    assert quarantine_bin.json()["is_quarantine"] is True
    item = client.post(
        "/api/v1/inventory/items",
        headers=stores_headers,
        json={"part_number": "ADV-OPS-001", "name": "Advanced stock", "unit_id": unit_id},
    )
    assert item.status_code == 201
    item_id = UUID(item.json()["id"])
    department = Department(code="RETURNS", name="Returns Department", is_active=True)
    with Session(engine) as session:
        session.add(department)
        session.flush()
        department_id = department.id
        session.add(
            StockBalance(
                item_id=item_id,
                store_id=UUID(source_store_id),
                bin_location_id=None,
                quantity_on_hand=Decimal("10"),
            )
        )
        session.commit()

    returned = client.post(
        "/api/v1/stock-returns",
        headers=stores_headers,
        json={
            "department_id": str(department_id),
            "remarks": "Unused stock returned",
            "items": [
                {
                    "item_id": str(item_id),
                    "store_id": source_store_id,
                    "quantity_returned": "3",
                    "condition": "Good",
                }
            ],
        },
    )
    assert returned.status_code == 201, returned.text
    return_id = returned.json()["id"]
    return_item_id = returned.json()["items"][0]["id"]
    confirmed_return = client.post(
        f"/api/v1/stock-returns/{return_id}/confirm",
        headers=stores_headers,
        json={
            "items": [
                {
                    "stock_return_item_id": return_item_id,
                    "quantity_accepted": "2",
                }
            ]
        },
    )
    assert confirmed_return.status_code == 200
    return_ledger = client.get(
        f"/api/v1/stock-returns/{return_id}/ledger",
        headers=stores_headers,
    )
    assert return_ledger.status_code == 200
    assert return_ledger.json()[0]["quantity_in"] == "2.000000"

    transfer = client.post(
        "/api/v1/stock-transfers",
        headers=stores_headers,
        json={
            "remarks": "Move stock to destination",
            "items": [
                {
                    "item_id": str(item_id),
                    "from_store_id": source_store_id,
                    "to_store_id": destination_store_id,
                    "quantity_transferred": "2",
                }
            ],
        },
    )
    assert transfer.status_code == 201
    transfer_id = transfer.json()["id"]
    assert (
        client.post(
            f"/api/v1/stock-transfers/{transfer_id}/confirm",
            headers=stores_headers,
        ).status_code
        == 200
    )
    transfer_ledger = client.get(
        f"/api/v1/stock-transfers/{transfer_id}/ledger",
        headers=stores_headers,
    )
    assert transfer_ledger.status_code == 200
    assert len(transfer_ledger.json()) == 2
    assert {row["transaction_type"] for row in transfer_ledger.json()} == {"transfer"}
    assert all(row["item_part_number"] == "ADV-OPS-001" for row in transfer_ledger.json())

    quarantined = client.post(
        "/api/v1/quarantine-records",
        headers=stores_headers,
        json={
            "item_id": str(item_id),
            "source_store_id": source_store_id,
            "quarantine_store_id": destination_store_id,
            "quarantine_bin_location_id": quarantine_bin.json()["id"],
            "quantity_quarantined": "2",
            "reason_type": "damaged",
            "reason": "Damaged packaging",
            "condition": "Packaging is torn",
        },
    )
    assert quarantined.status_code == 201
    quarantine_id = quarantined.json()["id"]
    assert quarantined.json()["recorded_by_id"] is not None
    assert (
        client.patch(
            f"/api/v1/inventory/bin-locations/{quarantine_bin.json()['id']}",
            headers=stores_headers,
            json={"is_quarantine": False},
        ).status_code
        == 422
    )
    with Session(engine) as session:
        session.add(
            StockBalance(
                item_id=item_id,
                store_id=UUID(destination_store_id),
                bin_location_id=UUID(quarantine_bin.json()["id"]),
                quantity_on_hand=Decimal("2"),
            )
        )
        session.commit()
    quarantine_ledger = client.get(
        f"/api/v1/quarantine-records/{quarantine_id}/ledger",
        headers=stores_headers,
    )
    assert quarantine_ledger.status_code == 200
    assert len(quarantine_ledger.json()) == 2
    inspected = client.post(
        f"/api/v1/quarantine-records/{quarantine_id}/inspection",
        headers=stores_headers,
        json={
            "findings": "Not fit for use",
            "recommendation": "Dispose of the damaged item",
        },
    )
    assert inspected.status_code == 200
    disposal = client.post(
        "/api/v1/disposal-requests",
        headers=stores_headers,
        json={
            "reason": "Damaged item",
            "items": [
                {
                    "quarantine_record_id": quarantine_id,
                    "quantity_to_dispose": "1",
                }
            ],
        },
    )
    assert disposal.status_code == 201
    disposal_id = disposal.json()["id"]
    denied_approval = client.post(
        f"/api/v1/disposal-requests/{disposal_id}/decision",
        headers=stores_headers,
        json={"decision": "Approved"},
    )
    assert denied_approval.status_code == 403
    approved_disposal = client.post(
        f"/api/v1/disposal-requests/{disposal_id}/decision",
        headers=_headers(administrator_token),
        json={"decision": "Approved", "comments": "Approved"},
    )
    assert approved_disposal.status_code == 200
    completed_disposal = client.post(
        f"/api/v1/disposal-requests/{disposal_id}/complete",
        headers=stores_headers,
    )
    assert completed_disposal.status_code == 200
    assert completed_disposal.json()["disposed_by_id"] is not None
    disposal_ledger = client.get(
        f"/api/v1/disposal-requests/{disposal_id}/ledger",
        headers=stores_headers,
    )
    assert disposal_ledger.status_code == 200
    assert disposal_ledger.json()[0]["quantity_out"] == "1.000000"
    damaged_report = client.get(
        "/api/v1/reports/expired-damaged-stock",
        headers=stores_headers,
    )
    assert damaged_report.status_code == 200
    assert any(row["condition"] == "Damaged" for row in damaged_report.json()["rows"])
    disposal_report = client.get(
        "/api/v1/reports/disposals",
        headers=stores_headers,
    )
    assert disposal_report.status_code == 200
    assert disposal_report.json()["rows"][0]["reference"] == disposal.json()["reference"]


def test_reports_export_formats_and_audit_logs_are_read_only(
    inventory_api: tuple[TestClient, dict[str, UUID], Engine],
) -> None:
    client, _, engine = inventory_api
    stores_token = _token(client, RoleCode.STORES)
    stores_headers = _headers(stores_token)
    category_id, unit_id, store_id = _catalog(client, stores_token)
    item = client.post(
        "/api/v1/inventory/items",
        headers=stores_headers,
        json={
            "part_number": "REPORT-001",
            "name": "Report test item",
            "category_id": category_id,
            "unit_id": unit_id,
            "minimum_stock_level": "5",
        },
    )
    assert item.status_code == 201
    with Session(engine) as session:
        session.add(
            StockBalance(
                item_id=UUID(item.json()["id"]),
                store_id=UUID(store_id),
                bin_location_id=None,
                quantity_on_hand=Decimal("3"),
            )
        )
        session.commit()

    report = client.get("/api/v1/reports/current-stock", headers=stores_headers)
    assert report.status_code == 200
    assert report.json()["total"] == 1
    assert report.json()["rows"][0]["part_number"] == "REPORT-001"
    assert report.json()["rows"][0]["quantity_on_hand"] == "3.000000"
    low_stock_report = client.get(
        "/api/v1/reports/low-stock",
        headers=stores_headers,
    )
    assert low_stock_report.status_code == 200
    assert low_stock_report.json()["rows"][0]["part_number"] == "REPORT-001"
    next_page = client.get(
        "/api/v1/reports/current-stock?offset=1&limit=1",
        headers=stores_headers,
    )
    assert next_page.status_code == 200
    assert next_page.json()["rows"] == []
    assert next_page.json()["total"] == 1
    assert (
        client.get(
            "/api/v1/reports/current-stock?start_date=2026-01-01",
            headers=stores_headers,
        ).status_code
        == 422
    )

    csv_report = client.get(
        "/api/v1/reports/current-stock?format=csv",
        headers=stores_headers,
    )
    assert csv_report.status_code == 200
    assert "REPORT-001" in csv_report.text

    excel_report = client.get(
        "/api/v1/reports/current-stock?format=xlsx",
        headers=stores_headers,
    )
    workbook = load_workbook(BytesIO(excel_report.content), read_only=True)
    assert excel_report.status_code == 200
    assert list(workbook.active.values)[1][0] == "REPORT-001"

    pdf_report = client.get(
        "/api/v1/reports/current-stock?format=pdf",
        headers=stores_headers,
    )
    assert pdf_report.status_code == 200
    assert pdf_report.content.startswith(b"%PDF")

    second_item = client.post(
        "/api/v1/inventory/items",
        headers=stores_headers,
        json={
            "part_number": "REPORT-002",
            "name": "Second report item",
            "category_id": category_id,
            "unit_id": unit_id,
            "minimum_stock_level": "5",
        },
    )
    assert second_item.status_code == 201
    with Session(engine) as session:
        session.add(
            StockBalance(
                item_id=UUID(second_item.json()["id"]),
                store_id=UUID(store_id),
                bin_location_id=None,
                quantity_on_hand=Decimal("2"),
            )
        )
        session.commit()
    for export_format in ("csv", "xlsx", "pdf"):
        full_report = client.get(
            "/api/v1/reports/current-stock",
            headers=stores_headers,
            params={"format": export_format, "limit": 1, "export_all": True},
        )
        assert full_report.status_code == 200
        if export_format == "csv":
            assert "REPORT-001" in full_report.text
            assert "REPORT-002" in full_report.text
        elif export_format == "xlsx":
            workbook = load_workbook(BytesIO(full_report.content), read_only=True)
            assert {row[0] for row in list(workbook.active.values)[1:]} == {
                "REPORT-001",
                "REPORT-002",
            }
        else:
            assert full_report.content.startswith(b"%PDF")

    admin_headers = _headers(_token(client, RoleCode.SYSTEM_ADMINISTRATOR))
    audit_logs = client.get("/api/v1/audit-logs", headers=admin_headers)
    assert audit_logs.status_code == 200
    assert any(row["action"] == "reports.generated" for row in audit_logs.json()["items"])
    assert client.patch("/api/v1/audit-logs", headers=admin_headers).status_code == 405


def test_full_audit_csv_preserves_rows_and_multiline_values(
    inventory_api: tuple[TestClient, dict[str, UUID], Engine],
) -> None:
    client, _, engine = inventory_api
    admin_headers = _headers(_token(client, RoleCode.SYSTEM_ADMINISTRATOR))
    with Session(engine) as session:
        for index in range(3):
            session.add(
                AuditLog(
                    action=f"test.export_{index}",
                    module="export_test",
                    entity_type="test",
                    entity_id=uuid4(),
                    remote_address="line one\nline two",
                )
            )
        session.commit()

    response = client.get(
        "/api/v1/audit-logs",
        headers=admin_headers,
        params={"format": "csv", "module": "export_test", "limit": 1, "export_all": True},
    )
    assert response.status_code == 200
    rows = list(csv.DictReader(StringIO(response.content.decode("utf-8-sig"), newline="")))
    assert {row["action"] for row in rows} == {f"test.export_{index}" for index in range(3)}
    assert all(row["remote_address"] == "line one\nline two" for row in rows)


def test_excel_export_handles_timezone_aware_datetimes() -> None:
    timestamp = datetime(2026, 12, 17, 8, 30, tzinfo=UTC)
    content = xlsx_bytes("activity", ["timestamp"], [{"timestamp": timestamp}])
    workbook = load_workbook(BytesIO(content), read_only=True)
    assert list(workbook.active.values)[1][0] == timestamp.isoformat()


def test_all_report_types_export_each_format(
    inventory_api: tuple[TestClient, dict[str, UUID], Engine],
) -> None:
    client, _, engine = inventory_api
    with Session(engine) as session:
        role = session.scalar(select(Role).where(Role.code == RoleCode.SYSTEM_ADMINISTRATOR))
        assert role is not None
        existing = set(
            session.scalars(
                select(RolePermission.permission_id).where(RolePermission.role_id == role.id)
            )
        )
        for permission in session.scalars(select(Permission)):
            if permission.id not in existing:
                session.add(RolePermission(role_id=role.id, permission_id=permission.id))
        session.commit()
    headers = _headers(_token(client, RoleCode.SYSTEM_ADMINISTRATOR))
    for report in (
        "current-stock",
        "departmental-stock",
        "stock-movements",
        "goods-received",
        "stock-issuing",
        "outstanding-requisitions",
        "approved-rejected-requisitions",
        "low-stock",
        "stocktake-variance",
        "expired-damaged-stock",
        "disposals",
        "user-activity",
    ):
        for export_format in ("csv", "xlsx", "pdf"):
            response = client.get(
                f"/api/v1/reports/{report}",
                headers=headers,
                params={"format": export_format, "export_all": True},
            )
            assert response.status_code == 200, (report, export_format, response.text)
            if export_format == "csv":
                assert next(csv.reader(StringIO(response.content.decode("utf-8-sig"))))
            elif export_format == "xlsx":
                workbook = load_workbook(BytesIO(response.content), read_only=True)
                assert next(workbook.active.values)
            else:
                assert response.content.startswith(b"%PDF")


def test_notifications_cover_requisitions_and_low_stock_and_are_user_scoped(
    inventory_api: tuple[TestClient, dict[str, UUID], Engine],
) -> None:
    client, user_ids, engine = inventory_api
    stores_token = _token(client, RoleCode.STORES)
    procurement_token = _token(client, RoleCode.PROCUREMENT)
    department_token = _token(client, RoleCode.DEPARTMENT_USER)
    category_id, unit_id, store_id = _catalog(client, stores_token)
    item = client.post(
        "/api/v1/inventory/items",
        headers=_headers(stores_token),
        json={
            "part_number": "ALERT-001",
            "name": "Low stock test item",
            "category_id": category_id,
            "unit_id": unit_id,
            "minimum_stock_level": "10",
        },
    )
    assert item.status_code == 201
    with Session(engine) as session:
        session.add(
            StockBalance(
                item_id=UUID(item.json()["id"]),
                store_id=UUID(store_id),
                bin_location_id=None,
                quantity_on_hand=Decimal("2"),
            )
        )
        department = Department(code="ALERTS", name="Alerts Department", is_active=True)
        session.add(department)
        session.flush()
        from app.modules.requisitions.models import Requisition

        requisition = Requisition(
            reference="REQ-ALERT-001",
            requested_by_id=user_ids[RoleCode.DEPARTMENT_USER.value],
            department_id=department.id,
            status="Pending Approval",
        )
        session.add(requisition)
        session.flush()
        record_audit_event(
            session,
            action="requisitions.submitted",
            entity_type="requisition",
            entity_id=requisition.id,
            actor_id=requisition.requested_by_id,
            remote_address=None,
            after_data={"status": "Pending Approval"},
        )
        requisition_id = requisition.id
        session.commit()

    pending_notifications = client.get(
        "/api/v1/notifications?unread_only=true",
        headers=_headers(procurement_token),
    )
    assert {row["notification_type"] for row in pending_notifications.json()["items"]} >= {
        "inventory.low_stock",
        "requisition.pending_approval",
    }

    with Session(engine) as session:
        record_audit_event(
            session,
            action="requisitions.approved",
            entity_type="requisition",
            entity_id=requisition_id,
            actor_id=user_ids[RoleCode.PROCUREMENT.value],
            remote_address=None,
            after_data={"status": "Approved"},
        )
        session.commit()

    procurement_notifications = client.get(
        "/api/v1/notifications?unread_only=true",
        headers=_headers(procurement_token),
    )
    assert procurement_notifications.status_code == 200
    assert {row["notification_type"] for row in procurement_notifications.json()["items"]} == {
        "inventory.low_stock"
    }

    store_notifications = client.get(
        "/api/v1/notifications",
        headers=_headers(stores_token),
    )
    awaiting_stores = next(
        row
        for row in store_notifications.json()["items"]
        if row["notification_type"] == "requisition.awaiting_stores"
    )
    marked_read = client.patch(
        f"/api/v1/notifications/{awaiting_stores['id']}/read",
        headers=_headers(stores_token),
    )
    assert marked_read.status_code == 200
    assert marked_read.json()["read_at"] is not None
    assert (
        client.patch(
            f"/api/v1/notifications/{awaiting_stores['id']}/read",
            headers=_headers(department_token),
        ).status_code
        == 404
    )

    requester_notifications = client.get(
        "/api/v1/notifications",
        headers=_headers(department_token),
    )
    assert any(
        row["notification_type"] == "requisition.approved"
        for row in requester_notifications.json()["items"]
    )


def test_audit_event_captures_api_request_metadata(
    inventory_api: tuple[TestClient, dict[str, UUID], Engine],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _, user_ids, engine = inventory_api
    request = Request(
        {
            "type": "http",
            "http_version": "1.1",
            "method": "POST",
            "scheme": "http",
            "server": ("testserver", 80),
            "client": ("127.0.0.1", 1234),
            "path": "/api/v1/test-audit",
            "query_string": b"private=value",
            "headers": [
                (b"user-agent", b"CLZ test client"),
                (b"x-request-id", b"trace-123"),
            ],
        }
    )
    monkeypatch.setattr("app.db.session.get_engine", lambda: engine)
    database = get_db(request)
    session = next(database)
    record_audit_event(
        session,
        action="test.request_recorded",
        entity_type="user",
        entity_id=user_ids[RoleCode.STORES.value],
        actor_id=user_ids[RoleCode.STORES.value],
        remote_address=request.client.host,
    )
    session.commit()
    database.close()

    with Session(engine) as session:
        event = session.scalar(select(AuditLog).where(AuditLog.action == "test.request_recorded"))
    assert event is not None
    assert event.module == "test"
    assert event.request_metadata == {
        "method": "POST",
        "path": "/api/v1/test-audit",
        "request_id": "trace-123",
        "user_agent": "CLZ test client",
    }
