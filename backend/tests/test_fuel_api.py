import re
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from io import BytesIO
from uuid import UUID, uuid4

import pytest
from fastapi.testclient import TestClient
from openpyxl import load_workbook
from sqlalchemy import create_engine, event, select
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.core.config import get_settings
from app.db.models import Base
from app.db.session import get_db
from app.main import app
from app.modules.fuel.models import (
    FuelAsset,
    FuelIssue,
    FuelIssueLine,
    FuelReceipt,
    FuelReceiptLine,
    FuelRequest,
    FuelStockMovement,
    FuelType,
)
from app.modules.identity.models import (
    Department,
    Permission,
    Role,
    RolePermission,
    User,
    UserDepartment,
    UserRole,
)
from app.modules.identity.policies import ROLE_NAMES, ROLE_PERMISSIONS, PermissionCode, RoleCode
from app.modules.identity.security import hash_password
from app.modules.platform.models import AuditLog, Notification
from app.modules.procurement.models import Supplier
from app.modules.reporting.export import xlsx_bytes

PASSWORD = "Fuel-Test-Passphrase-123"


def test_fuel_excel_preserves_decimal_precision() -> None:
    value = Decimal("99999999999999.123456")
    data = xlsx_bytes("fuel", ["litres"], [{"litres": value}], preserve_decimal=True)
    sheet = load_workbook(BytesIO(data), read_only=True).active
    assert sheet is not None
    assert list(sheet.values)[1][0] == str(value)


def test_client_transaction_retries_are_actor_and_payload_bound(fuel_api) -> None:
    client, engine, ids = fuel_api
    stores = _headers(client)
    admin = _headers(client, RoleCode.SYSTEM_ADMINISTRATOR)
    requester = _headers(client, RoleCode.DEPARTMENT_USER)
    drum = _storage(client, stores, ids["diesel"], "RETRY-DRUM")
    asset = client.post(
        "/api/v1/fuel/assets",
        headers=stores,
        json={
            "code": "RETRY-VEHICLE",
            "name": "Vehicle",
            "asset_type": "vehicle",
            "department_id": str(ids["department"]),
            "registration_number": "RETRY-REG",
        },
    ).json()
    request_payload = {
        "reference": "RETRY-REQUEST",
        "client_transaction_id": str(uuid4()),
        "department_id": str(ids["department"]),
        "asset_id": asset["id"],
        "fuel_type_id": str(ids["diesel"]),
        "litres_requested": "10",
        "destination": "Depot",
        "purpose": "Trip",
        "required_date": datetime.now(UTC).date().isoformat(),
    }
    request = client.post("/api/v1/fuel/requests", headers=requester, json=request_payload)
    assert request.status_code == 201, request.text
    request_id = request.json()["id"]
    with Session(engine) as session:
        role = session.scalar(select(Role).where(Role.code == RoleCode.DEPARTMENT_USER.value))
        permission = session.scalar(
            select(Permission).where(Permission.code == PermissionCode.FUEL_REVIEW_REQUESTS.value)
        )
        session.add(RolePermission(role_id=role.id, permission_id=permission.id))
        session.commit()
    assert (
        client.post(
            f"/api/v1/fuel/requests/{request_id}/decision",
            headers=requester,
            json={"decision": "approved"},
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/api/v1/fuel/requests/{request_id}/decision",
            headers=admin,
            json={"decision": "approved"},
        ).status_code
        == 200
    )
    retried = client.post("/api/v1/fuel/requests", headers=requester, json=request_payload)
    assert retried.status_code == 201 and retried.json()["id"] == request_id
    assert retried.json()["status"] == "approved"
    assert (
        client.post(
            "/api/v1/fuel/requests",
            headers=requester,
            json={**request_payload, "destination": "Different"},
        ).status_code
        == 409
    )

    issue_payload = {
        "reference": "RETRY-ISSUE",
        "client_transaction_id": str(uuid4()),
        "request_id": request_id,
        "driver_or_operator": "Operator",
    }
    issue = client.post("/api/v1/fuel/issues", headers=stores, json=issue_payload)
    assert issue.status_code == 201, issue.text
    assert (
        client.post("/api/v1/fuel/issues", headers=stores, json=issue_payload).json()["id"]
        == issue.json()["id"]
    )
    assert client.post("/api/v1/fuel/issues", headers=admin, json=issue_payload).status_code == 409

    receipt_payload = {
        "reference": "RETRY-RECEIPT",
        "client_transaction_id": str(uuid4()),
        "supplier_id": str(ids["supplier"]),
        "delivery_reference": "NOTE",
        "fuel_type_id": str(ids["diesel"]),
        "litres_received": "10",
        "received_at": datetime.now(UTC).isoformat(),
        "lines": [{"storage_unit_id": drum["id"], "litres": "10"}],
    }
    receipt = client.post("/api/v1/fuel/receipts", headers=stores, json=receipt_payload)
    assert receipt.status_code == 201, receipt.text
    receipt_id = receipt.json()["id"]
    assert (
        client.post(f"/api/v1/fuel/receipts/{receipt_id}/post", headers=stores).status_code == 200
    )
    replay = client.post("/api/v1/fuel/receipts", headers=stores, json=receipt_payload)
    assert replay.status_code == 201 and replay.json()["id"] == receipt_id
    assert replay.json()["status"] == "posted"
    assert (
        client.post(
            "/api/v1/fuel/receipts", headers=stores, json={**receipt_payload, "notes": "changed"}
        ).status_code
        == 409
    )
    assert (
        client.post("/api/v1/fuel/receipts", headers=admin, json=receipt_payload).status_code == 409
    )
    assert (
        len(client.get(f"/api/v1/fuel/storage-units/{drum['id']}/movements", headers=stores).json())
        == 1
    )

    now = datetime.now(UTC)
    measurement = {
        "client_transaction_id": str(uuid4()),
        "fuel_type_id": str(ids["diesel"]),
        "period_start": (now - timedelta(days=2)).isoformat(),
        "period_end": (now - timedelta(days=1)).isoformat(),
        "start_reading": "1",
        "end_reading": "101",
        "litres_consumed": "10",
        "evidence_reference": "Log",
    }
    endpoint = f"/api/v1/fuel/assets/{asset['id']}/consumption"
    created = client.post(endpoint, headers=stores, json=measurement)
    assert created.status_code == 201, created.text
    assert (
        client.post(endpoint, headers=stores, json=measurement).json()["id"] == created.json()["id"]
    )
    assert (
        client.post(
            endpoint, headers=stores, json={**measurement, "litres_consumed": "11"}
        ).status_code
        == 409
    )
    assert (
        client.post(
            f"/api/v1/fuel/assets/{uuid4()}/consumption", headers=stores, json=measurement
        ).status_code
        == 409
    )
    with Session(engine) as session:
        assert (
            session.scalar(
                select(AuditLog).where(
                    AuditLog.action == "fuel.request_self_review_denied",
                    AuditLog.entity_id == UUID(request_id),
                    AuditLog.actor_id == ids["department_user"],
                )
            )
            is not None
        )
        assert (
            len(
                list(
                    session.scalars(
                        select(AuditLog).where(
                            AuditLog.action == "fuel.receipt_created",
                            AuditLog.entity_id == UUID(receipt_id),
                        )
                    )
                )
            )
            == 1
        )


def test_limited_fuel_report_permissions_and_denials_are_audited(fuel_api) -> None:
    client, engine, ids = fuel_api
    procurement = _headers(client, RoleCode.PROCUREMENT)
    finance = _headers(client, RoleCode.FINANCE)
    requester = _headers(client, RoleCode.DEPARTMENT_USER)
    assert client.get("/api/v1/fuel/reports/stock", headers=procurement).status_code == 200
    assert client.get("/api/v1/fuel/reports/issues", headers=procurement).status_code == 403
    assert client.get("/api/v1/fuel/dashboard", headers=procurement).status_code == 403
    assert client.get("/api/v1/fuel/reports/departmental-usage", headers=finance).status_code == 200
    assert client.get("/api/v1/fuel/reports/stock", headers=finance).status_code == 403
    assert client.get("/api/v1/fuel/reports/user-activity", headers=finance).status_code == 403
    assert client.post("/api/v1/fuel/receipts", headers=requester, json={}).status_code == 403
    with Session(engine) as session:
        denied = list(
            session.scalars(
                select(AuditLog).where(
                    AuditLog.action == "authorization.permission_denied",
                    AuditLog.actor_id == ids["finance"],
                )
            )
        )
        assert any(
            row.after_data and row.after_data.get("report") == "fuel-stock" for row in denied
        )


def test_all_fuel_endpoints_require_authentication(fuel_api) -> None:
    client, _, _ = fuel_api
    routes = {
        path: operations
        for path, operations in app.openapi()["paths"].items()
        if path.startswith("/api/v1/fuel")
    }
    assert routes
    for template, operations in routes.items():
        path = re.sub(
            r"\{([^}]+)\}",
            lambda match: "stock" if match.group(1) == "report_name" else str(uuid4()),
            template,
        )
        for method in operations:
            response = client.request(
                method, path, json={} if method in {"post", "patch"} else None
            )
            assert response.status_code == 401, (method, path, response.text)


def test_fuel_self_review_denials_are_audited(fuel_api) -> None:
    client, engine, ids = fuel_api
    stores = _headers(client)
    admin = _headers(client, RoleCode.SYSTEM_ADMINISTRATOR)
    drum = _storage(client, stores, ids["diesel"], "SELF-REVIEW")
    correction = client.post(
        "/api/v1/fuel/adjustments",
        headers=admin,
        json={
            "reference": "SELF-REVIEW",
            "storage_unit_id": drum["id"],
            "adjustment_type": "opening",
            "litres_delta": "1",
            "reason": "Initial count",
        },
    )
    assert correction.status_code == 201
    result = client.post(
        f"/api/v1/fuel/adjustments/{correction.json()['id']}/decision",
        headers=admin,
        json={"decision": "approved"},
    )
    assert result.status_code == 403
    assert (
        Decimal(
            client.get(f"/api/v1/fuel/storage-units/{drum['id']}", headers=stores).json()[
                "balance_litres"
            ]
        )
        == 0
    )
    with Session(engine) as session:
        event = session.scalar(
            select(AuditLog).where(
                AuditLog.action == "fuel.correction_review_denied",
                AuditLog.entity_id == UUID(correction.json()["id"]),
            )
        )
        assert event is not None and event.actor_id == ids["system_administrator"]


def test_reconciliation_approval_and_low_stock_thresholds(fuel_api) -> None:
    client, engine, ids = fuel_api
    stores = _headers(client)
    admin = _headers(client, RoleCode.SYSTEM_ADMINISTRATOR)
    denied = _headers(client, RoleCode.DEPARTMENT_USER)
    drum = _storage(client, stores, ids["diesel"], "COUNT-1")
    threshold_url = f"/api/v1/fuel/types/{ids['diesel']}/threshold"
    assert (
        client.patch(
            threshold_url, headers=denied, json={"low_stock_threshold_litres": "4"}
        ).status_code
        == 403
    )
    assert (
        client.patch(
            threshold_url, headers=stores, json={"low_stock_threshold_litres": "4"}
        ).status_code
        == 200
    )
    assert client.get(f"/api/v1/fuel/storage-units/{drum['id']}", headers=stores).json()[
        "is_low_stock"
    ]
    assert len(client.get("/api/v1/fuel/dashboard", headers=stores).json()["low_stock_alerts"]) == 1
    opening = client.post(
        "/api/v1/fuel/adjustments",
        headers=stores,
        json={
            "reference": "COUNT-OPEN",
            "storage_unit_id": drum["id"],
            "adjustment_type": "opening",
            "litres_delta": "10",
            "reason": "Initial count",
        },
    ).json()
    assert (
        client.post(
            f"/api/v1/fuel/adjustments/{opening['id']}/decision",
            headers=admin,
            json={"decision": "approved"},
        ).status_code
        == 200
    )
    snapshot = client.get(f"/api/v1/fuel/storage-units/{drum['id']}", headers=stores).json()
    assert snapshot["ledger_entries_count"] == 1
    assert not snapshot["is_low_stock"]
    assert client.patch(
        f"/api/v1/fuel/storage-units/{drum['id']}",
        headers=stores,
        json={"low_stock_threshold_litres": "11"},
    ).json()["is_low_stock"]
    count = {
        "reference": "COUNT-1",
        "storage_unit_id": drum["id"],
        "measured_litres": "7",
        "counted_at": datetime.now(UTC).isoformat(),
        "expected_ledger_entries": snapshot["ledger_entries_count"],
    }
    assert (
        client.post("/api/v1/fuel/reconciliations", headers=stores, json=count).status_code == 422
    )
    count["notes"] = "Suspected spillage, investigate"
    result = client.post("/api/v1/fuel/reconciliations", headers=stores, json=count)
    assert result.status_code == 201, result.text
    reconciliation = result.json()
    assert Decimal(reconciliation["book_litres"]) == 10
    assert Decimal(reconciliation["variance_litres"]) == -3
    assert reconciliation["submitted_for_investigation"] is True
    assert (
        Decimal(
            client.get(f"/api/v1/fuel/storage-units/{drum['id']}", headers=stores).json()[
                "balance_litres"
            ]
        )
        == 10
    )
    assert (
        client.get(
            f"/api/v1/fuel/reconciliations/{reconciliation['id']}", headers=denied
        ).status_code
        == 403
    )
    assert (
        client.get("/api/v1/fuel/reconciliations", headers=admin).json()[0]["id"]
        == reconciliation["id"]
    )
    correction = {
        "reference": "COUNT-ADJUST",
        "storage_unit_id": drum["id"],
        "reconciliation_id": reconciliation["id"],
        "adjustment_type": "spillage",
        "litres_delta": "-2",
        "reason": "Investigation confirmed spillage",
    }
    assert (
        client.post("/api/v1/fuel/adjustments", headers=stores, json=correction).status_code == 422
    )
    correction["litres_delta"] = "-3"
    created = client.post("/api/v1/fuel/adjustments", headers=stores, json=correction)
    assert created.status_code == 201, created.text
    correction["reference"] = "COUNT-DUPLICATE"
    assert (
        client.post("/api/v1/fuel/adjustments", headers=stores, json=correction).status_code == 409
    )
    decision = f"/api/v1/fuel/adjustments/{created.json()['id']}/decision"
    assert client.post(decision, headers=stores, json={"decision": "approved"}).status_code == 403
    assert client.post(decision, headers=admin, json={"decision": "approved"}).status_code == 200
    movements = client.get(
        f"/api/v1/fuel/storage-units/{drum['id']}/movements", headers=stores
    ).json()
    movement = next(item for item in movements if item["movement_type"] == "spillage")
    assert movement["movement_type"] == "spillage"
    assert Decimal(movement["previous_balance"]) == 10
    assert Decimal(movement["new_balance"]) == 7
    assert client.post(decision, headers=admin, json={"decision": "approved"}).status_code == 409
    reversal = client.post(
        "/api/v1/fuel/reversals",
        headers=stores,
        json={"original_movement_id": movement["id"], "reason": "Recount required"},
    )
    assert reversal.status_code == 201
    assert (
        client.post(
            f"/api/v1/fuel/reversals/{reversal.json()['id']}/decision",
            headers=admin,
            json={"decision": "approved"},
        ).status_code
        == 200
    )
    assert (
        Decimal(
            client.get(f"/api/v1/fuel/storage-units/{drum['id']}", headers=stores).json()[
                "balance_litres"
            ]
        )
        == 10
    )
    assert (
        client.patch(
            f"/api/v1/fuel/storage-units/{drum['id']}",
            headers=stores,
            json={"low_stock_threshold_litres": None},
        ).json()["effective_low_stock_threshold_litres"]
        == "4.000000"
    )
    with Session(engine) as session:
        actions = set(
            session.scalars(
                select(AuditLog.action).where(
                    AuditLog.action.in_(
                        ["fuel.reconciliation_submitted", "fuel.type_threshold_updated"]
                    )
                )
            )
        )
        assert actions == {"fuel.reconciliation_submitted", "fuel.type_threshold_updated"}
    for report_name in ("reconciliations", "variances", "adjustments"):
        response = client.get(
            f"/api/v1/fuel/reports/{report_name}",
            headers=stores,
            params={"storage_unit_id": drum["id"]},
        )
        assert response.status_code == 200, response.text
        assert response.json()["total"] >= 1
    assert client.get("/api/v1/fuel/reports/user-activity", headers=stores).status_code == 403
    activity = client.get("/api/v1/fuel/reports/user-activity", headers=admin)
    assert activity.status_code == 200, activity.text
    assert any("decision" in str(row["details"]) for row in activity.json()["rows"])
    _assert_fuel_exports(client, stores, ("reconciliations", "variances", "adjustments"))
    _assert_fuel_exports(client, admin, ("user-activity",))
    with Session(engine) as session:
        export_grant = session.scalar(
            select(RolePermission)
            .join(Role, Role.id == RolePermission.role_id)
            .join(Permission, Permission.id == RolePermission.permission_id)
            .where(
                Role.code == RoleCode.SYSTEM_ADMINISTRATOR.value,
                Permission.code == PermissionCode.AUDIT_LOGS_EXPORT.value,
            )
        )
        assert export_grant is not None
        session.delete(export_grant)
        session.commit()
    assert client.get("/api/v1/fuel/reports/user-activity", headers=admin).status_code == 200
    assert (
        client.get(
            "/api/v1/fuel/reports/user-activity", headers=admin, params={"format": "csv"}
        ).status_code
        == 403
    )


def test_reconciliation_rejects_stale_counts_and_adjustments(fuel_api) -> None:
    client, _, ids = fuel_api
    stores = _headers(client)
    admin = _headers(client, RoleCode.SYSTEM_ADMINISTRATOR)
    drum = _storage(client, stores, ids["diesel"], "STALE-1")
    count = {
        "reference": "STALE-COUNT",
        "storage_unit_id": drum["id"],
        "measured_litres": "2",
        "counted_at": datetime.now(UTC).isoformat(),
        "expected_ledger_entries": 0,
        "notes": "Count discrepancy",
    }
    count_id = client.post("/api/v1/fuel/reconciliations", headers=stores, json=count).json()["id"]
    correction = client.post(
        "/api/v1/fuel/adjustments",
        headers=stores,
        json={
            "reference": "STALE-ADJUST",
            "storage_unit_id": drum["id"],
            "reconciliation_id": count_id,
            "litres_delta": "2",
            "reason": "Physical count difference",
        },
    )
    assert correction.status_code == 201, correction.text
    opening = client.post(
        "/api/v1/fuel/adjustments",
        headers=stores,
        json={
            "reference": "STALE-OPEN",
            "storage_unit_id": drum["id"],
            "adjustment_type": "opening",
            "litres_delta": "1",
            "reason": "Opening stock",
        },
    ).json()
    assert (
        client.post(
            f"/api/v1/fuel/adjustments/{opening['id']}/decision",
            headers=admin,
            json={"decision": "approved"},
        ).status_code
        == 200
    )
    decision = client.post(
        f"/api/v1/fuel/adjustments/{correction.json()['id']}/decision",
        headers=admin,
        json={"decision": "approved"},
    )
    assert decision.status_code == 409
    assert decision.json()["error"]["code"] == "FUEL_COUNT_STALE"
    count["reference"] = "STALE-COUNT-2"
    assert (
        client.post("/api/v1/fuel/reconciliations", headers=stores, json=count).status_code == 409
    )
    assert (
        Decimal(
            client.get(f"/api/v1/fuel/storage-units/{drum['id']}", headers=stores).json()[
                "balance_litres"
            ]
        )
        == 1
    )


@pytest.fixture
def fuel_api(
    monkeypatch: pytest.MonkeyPatch,
) -> Iterator[tuple[TestClient, Engine, dict[str, UUID]]]:
    monkeypatch.setenv("JWT_SECRET_KEY", "fuel-test-signing-key-with-at-least-32-bytes")
    get_settings.cache_clear()
    engine = create_engine(
        "sqlite+pysqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )

    @event.listens_for(engine, "connect")
    def enable_foreign_keys(connection, _record) -> None:
        connection.execute("PRAGMA foreign_keys=ON")

    Base.metadata.create_all(engine)
    ids: dict[str, UUID] = {}
    with Session(engine) as session:
        for code in ("diesel", "petrol"):
            fuel = FuelType(code=code, name=code.title())
            session.add(fuel)
            session.flush()
            ids[code] = fuel.id
        supplier = Supplier(code="FUEL-SUPPLIER", name="Fuel supplier")
        session.add(supplier)
        session.flush()
        ids["supplier"] = supplier.id
        permissions = {code: Permission(code=code.value) for code in PermissionCode}
        session.add_all(permissions.values())
        session.flush()
        for role_code in (
            RoleCode.STORES,
            RoleCode.SYSTEM_ADMINISTRATOR,
            RoleCode.DEPARTMENT_USER,
            RoleCode.PROCUREMENT,
            RoleCode.FINANCE,
        ):
            role = Role(code=role_code.value, name=ROLE_NAMES[role_code])
            user = User(
                username=role_code.value,
                display_name=role_code.value,
                password_hash=hash_password(PASSWORD),
            )
            session.add_all([role, user])
            session.flush()
            ids[role_code.value] = user.id
            session.add(UserRole(user_id=user.id, role_id=role.id))
            session.add_all(
                RolePermission(role_id=role.id, permission_id=permissions[permission].id)
                for permission in ROLE_PERMISSIONS[role_code]
            )
        department = Department(code="FUEL-DEP", name="Fuel department")
        session.add(department)
        session.flush()
        ids["department"] = department.id
        session.add(UserDepartment(user_id=ids["department_user"], department_id=department.id))
        session.commit()

    def override_db() -> Iterator[Session]:
        with Session(engine, autoflush=False, expire_on_commit=False) as session:
            yield session

    app.dependency_overrides[get_db] = override_db
    with TestClient(app) as client:
        yield client, engine, ids
    app.dependency_overrides.clear()
    engine.dispose()
    get_settings.cache_clear()


def _headers(client: TestClient, role: RoleCode = RoleCode.STORES) -> dict[str, str]:
    response = client.post(
        "/api/v1/auth/login", json={"username": role.value, "password": PASSWORD}
    )
    assert response.status_code == 200
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def test_fuel_form_catalogs_are_minimal_active_and_permission_controlled(fuel_api) -> None:
    client, engine, ids = fuel_api
    with Session(engine) as session:
        session.add_all(
            [
                Supplier(code="INACTIVE", name="Inactive", is_active=False),
                Department(code="INACTIVE", name="Inactive", is_active=False),
            ]
        )
        session.commit()
    stores = _headers(client)
    requester = _headers(client, RoleCode.DEPARTMENT_USER)
    admin = _headers(client, RoleCode.SYSTEM_ADMINISTRATOR)
    suppliers = client.get("/api/v1/fuel/supplier-options", headers=stores)
    assert suppliers.status_code == 200
    assert suppliers.json() == [
        {"id": str(ids["supplier"]), "code": "FUEL-SUPPLIER", "name": "Fuel supplier"}
    ]
    departments = client.get("/api/v1/departments", headers=stores)
    assert departments.status_code == 200
    assert departments.json() == [
        {
            "id": str(ids["department"]),
            "code": "FUEL-DEP",
            "name": "Fuel department",
            "is_active": True,
        }
    ]
    assert client.get("/api/v1/departments", headers=admin).json() == departments.json()
    assert client.get("/api/v1/fuel/supplier-options", headers=requester).status_code == 403
    assert client.get("/api/v1/departments", headers=requester).status_code == 403
    assert (
        client.get("/api/v1/departments?include_inactive=true", headers=stores).status_code == 403
    )


def test_fuel_type_registration_is_permission_controlled_and_audited(fuel_api) -> None:
    client, engine, _ = fuel_api
    stores = _headers(client)
    requester = _headers(client, RoleCode.DEPARTMENT_USER)
    payload = {"code": "  BioDiesel  ", "name": " Biodiesel "}
    assert client.post("/api/v1/fuel/types", headers=requester, json=payload).status_code == 403
    created = client.post("/api/v1/fuel/types", headers=stores, json=payload)
    assert created.status_code == 201
    assert created.json()["code"] == "biodiesel"
    assert created.json()["name"] == "Biodiesel"
    assert client.post("/api/v1/fuel/types", headers=stores, json=payload).status_code == 409
    with Session(engine) as session:
        audit = session.scalar(
            select(AuditLog).where(
                AuditLog.action == "fuel.type_created",
                AuditLog.entity_id == UUID(created.json()["id"]),
            )
        )
        assert audit is not None


def test_complete_fuel_export_rejects_truncated_results(fuel_api) -> None:
    client, _, ids = fuel_api
    stores = _headers(client)
    _storage(client, stores, ids["diesel"], "EXPORT-ONE")
    _storage(client, stores, ids["diesel"], "EXPORT-TWO")
    url = "/api/v1/fuel/reports/stock"
    incomplete = client.get(
        url, headers=stores, params={"format": "csv", "limit": 1, "require_complete": True}
    )
    assert incomplete.status_code == 422
    complete = client.get(
        url, headers=stores, params={"format": "csv", "limit": 2, "require_complete": True}
    )
    assert complete.status_code == 200
    assert "EXPORT-ONE" in complete.text
    assert "EXPORT-TWO" in complete.text


def _storage(client: TestClient, headers: dict[str, str], fuel_id: UUID, code: str) -> dict:
    response = client.post(
        "/api/v1/fuel/storage-units",
        headers=headers,
        json={"code": code, "fuel_type_id": str(fuel_id), "location": "Depot"},
    )
    assert response.status_code == 201, response.text
    return response.json()


def _pump(client: TestClient, headers: dict[str, str], code: str, meter_type: str) -> dict:
    response = client.post(
        "/api/v1/fuel/pumps",
        headers=headers,
        json={"code": code, "serial_number": "SERIAL-1", "meter_type": meter_type},
    )
    assert response.status_code == 201, response.text
    return response.json()


def _assert_fuel_exports(
    client: TestClient, headers: dict[str, str], names: tuple[str, ...]
) -> None:
    for name in names:
        for export_format in ("csv", "xlsx", "pdf"):
            result = client.get(
                f"/api/v1/fuel/reports/{name}", headers=headers, params={"format": export_format}
            )
            assert result.status_code == 200, (name, export_format, result.text)
            if export_format == "csv":
                assert result.content.decode("utf-8-sig").splitlines()[0]
            elif export_format == "xlsx":
                sheet = load_workbook(BytesIO(result.content), read_only=True).active
                assert sheet is not None
                assert next(sheet.values)
            else:
                assert result.content.startswith(b"%PDF-")


def test_storage_permissions_capacity_balance_and_history(fuel_api) -> None:
    client, engine, ids = fuel_api
    assert client.get("/api/v1/fuel/storage-units").status_code == 401
    denied = _headers(client, RoleCode.DEPARTMENT_USER)
    assert client.get("/api/v1/fuel/storage-units", headers=denied).status_code == 403
    headers = _headers(client)
    assert client.get("/api/v1/fuel/types", headers=headers).status_code == 200
    first = _storage(client, headers, ids["diesel"], "DRUM-1")
    _storage(client, headers, ids["diesel"], "DRUM-2")
    assert first["capacity_litres"] is None
    assert Decimal(first["balance_litres"]) == 0
    duplicate = client.post(
        "/api/v1/fuel/storage-units",
        headers=headers,
        json={"code": "DRUM-1", "fuel_type_id": str(ids["diesel"]), "location": "Depot"},
    )
    assert duplicate.status_code == 409
    updated = client.patch(
        f"/api/v1/fuel/storage-units/{first['id']}",
        headers=headers,
        json={"capacity_litres": "100", "is_active": False},
    )
    assert updated.status_code == 200
    assert updated.json()["capacity_verified_by_id"] == str(ids[RoleCode.STORES.value])
    assert updated.json()["is_active"] is False
    with Session(engine) as session:
        now = datetime.now(UTC)
        receipt = FuelReceipt(reference="RCPT", received_by_id=ids["stores"], received_at=now)
        session.add(receipt)
        session.flush()
        line = FuelReceiptLine(
            receipt_id=receipt.id,
            storage_unit_id=UUID(first["id"]),
            line_number=1,
            litres=Decimal("3.250000"),
        )
        session.add(line)
        session.flush()
        session.add(
            FuelStockMovement(
                storage_unit_id=UUID(first["id"]),
                fuel_type_id=ids["diesel"],
                transaction_reference=f"FUEL-{uuid4().hex}",
                related_transaction_reference="RCPT",
                movement_type="receipt",
                previous_balance=Decimal("0"),
                new_balance=Decimal("3.250000"),
                receipt_line_id=line.id,
                litres_delta=Decimal("3.250000"),
                created_by_id=ids["stores"],
            )
        )
        session.commit()
    detail = client.get(f"/api/v1/fuel/storage-units/{first['id']}", headers=headers)
    assert Decimal(detail.json()["balance_litres"]) == Decimal("3.250000")
    movements = client.get(f"/api/v1/fuel/storage-units/{first['id']}/movements", headers=headers)
    assert len(movements.json()) == 1
    assert Decimal(movements.json()[0]["litres_delta"]) == Decimal("3.250000")
    too_small = client.patch(
        f"/api/v1/fuel/storage-units/{first['id']}",
        headers=headers,
        json={"capacity_litres": "2"},
    )
    assert too_small.status_code == 422


def test_receipt_posting_is_atomic_and_rejects_duplicate_and_mixed_fuel(fuel_api) -> None:
    client, _, ids = fuel_api
    headers = _headers(client)
    first = _storage(client, headers, ids["diesel"], "RECEIPT-1")
    second = _storage(client, headers, ids["diesel"], "RECEIPT-2")
    petrol = _storage(client, headers, ids["petrol"], "RECEIPT-PETROL")
    payload = {
        "reference": "DELIVERY-1",
        "supplier_id": str(ids["supplier"]),
        "delivery_reference": "NOTE-1",
        "fuel_type_id": str(ids["diesel"]),
        "litres_received": "12.5",
        "received_at": datetime.now(UTC).isoformat(),
        "lines": [
            {"storage_unit_id": first["id"], "litres": "5"},
            {"storage_unit_id": second["id"], "litres": "7.5"},
        ],
    }
    bad = {**payload, "lines": [payload["lines"][0]]}
    assert client.post("/api/v1/fuel/receipts", headers=headers, json=bad).status_code == 422
    mixed = {**payload, "lines": [{"storage_unit_id": petrol["id"], "litres": "12.5"}]}
    assert client.post("/api/v1/fuel/receipts", headers=headers, json=mixed).status_code == 422
    created = client.post("/api/v1/fuel/receipts", headers=headers, json=payload)
    assert created.status_code == 201, created.text
    receipt_id = created.json()["id"]
    assert created.json()["status"] == "draft"
    posted = client.post(f"/api/v1/fuel/receipts/{receipt_id}/post", headers=headers)
    assert posted.status_code == 200, posted.text
    assert posted.json()["status"] == "posted"
    assert (
        client.post(f"/api/v1/fuel/receipts/{receipt_id}/post", headers=headers).status_code == 409
    )
    for drum, quantity in ((first, "5"), (second, "7.5")):
        history = client.get(
            f"/api/v1/fuel/storage-units/{drum['id']}/movements", headers=headers
        ).json()
        assert len(history) == 1
        assert history[0]["movement_type"] == "receipt"
        assert history[0]["related_transaction_reference"] == "DELIVERY-1"
        assert Decimal(history[0]["previous_balance"]) == 0
        assert Decimal(history[0]["new_balance"]) == Decimal(quantity)
    report = client.get(
        "/api/v1/fuel/reports/receipts",
        headers=headers,
        params={"storage_unit_id": first["id"], "fuel_type_id": str(ids["diesel"])},
    )
    assert report.status_code == 200, report.text
    assert report.json()["total"] == 1
    assert Decimal(report.json()["rows"][0]["litres_received"]) == 5
    dashboard = client.get("/api/v1/fuel/dashboard", headers=headers)
    assert dashboard.status_code == 200, dashboard.text
    assert Decimal(dashboard.json()["diesel_balance_litres"]) == Decimal("12.5")
    assert Decimal(dashboard.json()["litres_received"]) == Decimal("12.5")
    assert dashboard.json()["active_drums"] == 3
    _assert_fuel_exports(client, headers, ("receipts",))


def test_approved_corrections_require_another_user_and_are_auditable(fuel_api) -> None:
    client, _, ids = fuel_api
    stores = _headers(client)
    admin = _headers(client, RoleCode.SYSTEM_ADMINISTRATOR)
    drum = _storage(client, stores, ids["diesel"], "CORRECTION-1")
    opening = client.post(
        "/api/v1/fuel/adjustments",
        headers=admin,
        json={
            "reference": "OPENING-1",
            "storage_unit_id": drum["id"],
            "adjustment_type": "opening",
            "litres_delta": "10",
            "reason": "Initial count",
        },
    )
    assert opening.status_code == 201, opening.text
    endpoint = f"/api/v1/fuel/adjustments/{opening.json()['id']}/decision"
    assert client.post(endpoint, headers=stores, json={"decision": "approved"}).status_code == 403
    assert client.post(endpoint, headers=admin, json={"decision": "approved"}).status_code == 403
    loss = client.post(
        "/api/v1/fuel/adjustments",
        headers=stores,
        json={
            "reference": "OPENING-2",
            "storage_unit_id": drum["id"],
            "adjustment_type": "opening",
            "litres_delta": "10",
            "reason": "Initial count",
        },
    )
    assert loss.status_code == 201, loss.text
    approved = client.post(
        f"/api/v1/fuel/adjustments/{loss.json()['id']}/decision",
        headers=admin,
        json={"decision": "approved"},
    )
    assert approved.status_code == 200, approved.text
    history = client.get(
        f"/api/v1/fuel/storage-units/{drum['id']}/movements", headers=stores
    ).json()
    assert len(history) == 1
    assert history[0]["movement_type"] == "opening"
    reversal = client.post(
        "/api/v1/fuel/reversals",
        headers=stores,
        json={"original_movement_id": history[0]["id"], "reason": "Incorrect count"},
    )
    assert reversal.status_code == 201, reversal.text
    rejected = client.post(
        f"/api/v1/fuel/reversals/{reversal.json()['id']}/decision",
        headers=admin,
        json={"decision": "rejected", "comments": "Clarification required"},
    )
    assert rejected.status_code == 200, rejected.text
    reversal = client.post(
        "/api/v1/fuel/reversals",
        headers=stores,
        json={"original_movement_id": history[0]["id"], "reason": "Corrected count"},
    )
    assert reversal.status_code == 201, reversal.text
    result = client.post(
        f"/api/v1/fuel/reversals/{reversal.json()['id']}/decision",
        headers=admin,
        json={"decision": "approved"},
    )
    assert result.status_code == 200, result.text
    detail = client.get(f"/api/v1/fuel/storage-units/{drum['id']}", headers=stores)
    assert Decimal(detail.json()["balance_litres"]) == 0


def test_request_approval_and_issue_enforce_remaining_quantity(fuel_api) -> None:
    client, engine, ids = fuel_api
    stores = _headers(client)
    admin = _headers(client, RoleCode.SYSTEM_ADMINISTRATOR)
    requester = _headers(client, RoleCode.DEPARTMENT_USER)
    drum = _storage(client, stores, ids["diesel"], "ISSUE-DRUM")
    pump = _pump(client, stores, "ISSUE-PUMP", "unknown")
    assignment = client.post(
        f"/api/v1/fuel/pumps/{pump['id']}/assignments",
        headers=stores,
        json={
            "storage_unit_id": drum["id"],
            "starts_at": (datetime.now(UTC) - timedelta(hours=1)).isoformat(),
        },
    )
    assert assignment.status_code == 201, assignment.text
    asset = client.post(
        "/api/v1/fuel/assets",
        headers=stores,
        json={
            "code": "V-1",
            "name": "Vehicle",
            "asset_type": "vehicle",
            "department_id": str(ids["department"]),
            "registration_number": "VEH-1",
        },
    )
    assert asset.status_code == 201, asset.text
    opening = client.post(
        "/api/v1/fuel/adjustments",
        headers=stores,
        json={
            "reference": "ISSUE-OPENING",
            "storage_unit_id": drum["id"],
            "adjustment_type": "opening",
            "litres_delta": "20",
            "reason": "Initial count",
        },
    ).json()
    assert (
        client.post(
            f"/api/v1/fuel/adjustments/{opening['id']}/decision",
            headers=admin,
            json={"decision": "approved"},
        ).status_code
        == 200
    )
    request = client.post(
        "/api/v1/fuel/requests",
        headers=requester,
        json={
            "reference": "REQ-1",
            "department_id": str(ids["department"]),
            "asset_id": asset.json()["id"],
            "fuel_type_id": str(ids["diesel"]),
            "litres_requested": "7",
            "destination": "Depot",
            "purpose": "Trip " + "x" * 2000,
            "required_date": datetime.now(UTC).date().isoformat(),
        },
    )
    assert request.status_code == 201, request.text
    request_id = request.json()["id"]
    assert client.get("/api/v1/fuel/dashboard", headers=stores).json()["pending_requests"] == 1
    assert (
        client.post(
            f"/api/v1/fuel/requests/{request_id}/decision",
            headers=admin,
            json={"decision": "approved"},
        ).status_code
        == 200
    )
    assert (
        client.post(
            "/api/v1/fuel/issues",
            headers=stores,
            json={"reference": "MISSING-DRIVER", "request_id": request_id},
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/api/v1/fuel/issues",
            headers=stores,
            json={
                "reference": "WRONG-READING",
                "request_id": request_id,
                "driver_or_operator": "Operator",
                "engine_hours": "10",
            },
        ).status_code
        == 422
    )
    assert (
        client.patch(
            f"/api/v1/fuel/assets/{asset.json()['id']}", headers=stores, json={"is_active": False}
        ).status_code
        == 200
    )
    assert (
        client.post(
            "/api/v1/fuel/issues",
            headers=stores,
            json={
                "reference": "INACTIVE-ASSET",
                "request_id": request_id,
                "driver_or_operator": "Operator",
            },
        ).status_code
        == 422
    )
    assert (
        client.patch(
            f"/api/v1/fuel/assets/{asset.json()['id']}", headers=stores, json={"is_active": True}
        ).status_code
        == 200
    )
    for index, (quantity, status_code) in enumerate((("5", 200), ("3", 409)), 1):
        issue = client.post(
            "/api/v1/fuel/issues",
            headers=stores,
            json={
                "reference": f"ISSUE-{index}",
                "request_id": request_id,
                "driver_or_operator": "=Operator",
                "odometer": "1234",
            },
        )
        assert issue.status_code == 201, issue.text
        issue_id = issue.json()["id"]
        if index == 1:
            missing_pump = client.post(
                f"/api/v1/fuel/issues/{issue_id}/lines",
                headers=stores,
                json={
                    "storage_unit_id": drum["id"],
                    "line_number": 1,
                    "litres": quantity,
                    "measurement_method": "manual",
                    "manual_reason": "Manual measure",
                },
            )
            assert missing_pump.status_code == 422
        line = client.post(
            f"/api/v1/fuel/issues/{issue_id}/lines",
            headers=stores,
            json={
                "storage_unit_id": drum["id"],
                "pump_assignment_id": assignment.json()["id"],
                "line_number": 1,
                "litres": quantity,
                "measurement_method": "manual",
                "manual_reason": "Manual measure",
            },
        )
        assert line.status_code == 201, line.text
        if index == 1:
            assert (
                client.patch(
                    f"/api/v1/fuel/pumps/{pump['id']}", headers=stores, json={"is_active": False}
                ).status_code
                == 200
            )
            assert (
                client.post(f"/api/v1/fuel/issues/{issue_id}/post", headers=stores).status_code
                == 422
            )
            assert (
                client.patch(
                    f"/api/v1/fuel/pumps/{pump['id']}", headers=stores, json={"is_active": True}
                ).status_code
                == 200
            )
        posted = client.post(f"/api/v1/fuel/issues/{issue_id}/post", headers=stores)
        assert posted.status_code == status_code, posted.text
        if index == 1:
            assert (
                client.post(f"/api/v1/fuel/issues/{issue_id}/post", headers=stores).status_code
                == 409
            )
    detail = client.get(f"/api/v1/fuel/storage-units/{drum['id']}", headers=stores)
    assert Decimal(detail.json()["balance_litres"]) == Decimal("15")
    history = client.get(
        f"/api/v1/fuel/storage-units/{drum['id']}/movements", headers=stores
    ).json()
    issued_movement = next(item for item in history if item["movement_type"] == "issue")
    reversal = client.post(
        "/api/v1/fuel/reversals",
        headers=stores,
        json={"original_movement_id": issued_movement["id"], "reason": "Incorrect issue"},
    )
    assert reversal.status_code == 201, reversal.text
    assert (
        client.post(
            f"/api/v1/fuel/reversals/{reversal.json()['id']}/decision",
            headers=admin,
            json={"decision": "approved"},
        ).status_code
        == 200
    )
    assert client.post(f"/api/v1/fuel/issues/{issue_id}/post", headers=stores).status_code == 200
    history = client.get(f"/api/v1/fuel/assets/{asset.json()['id']}/issues", headers=stores)
    assert history.status_code == 200, history.text
    by_reference = {row["issue_reference"]: row for row in history.json()}
    assert Decimal(by_reference["ISSUE-1"]["litres_issued"]) == 5
    assert Decimal(by_reference["ISSUE-1"]["litres_reversed"]) == 5
    assert Decimal(by_reference["ISSUE-1"]["net_litres_issued"]) == 0
    assert Decimal(by_reference["ISSUE-2"]["net_litres_issued"]) == 3
    assert Decimal(by_reference["ISSUE-2"]["odometer"]) == 1234
    assert by_reference["ISSUE-2"]["driver_or_operator"] == "=Operator"
    assert by_reference["ISSUE-2"]["destination"] == "Depot"
    assert (
        client.get(f"/api/v1/fuel/assets/{asset.json()['id']}/consumption", headers=stores).json()
        == []
    )
    path = "/api/v1/fuel/reports/issues"
    assert client.get(path, headers=requester).status_code == 403
    issues = client.get(
        path,
        headers=stores,
        params={"department_id": str(ids["department"]), "asset_id": asset.json()["id"]},
    )
    assert issues.status_code == 200, issues.text
    report_rows = {row["issue_reference"]: row for row in issues.json()["rows"]}
    assert issues.json()["total"] == 2
    assert report_rows["ISSUE-1"]["purpose"] == "Trip " + "x" * 2000
    assert Decimal(report_rows["ISSUE-1"]["litres_reversed"]) == 5
    assert Decimal(report_rows["ISSUE-2"]["net_litres_issued"]) == 3
    page = client.get(path, headers=stores, params={"limit": 1, "offset": 1}).json()
    assert page["total"] == 2 and len(page["rows"]) == 1
    assert (
        client.get(path, headers=stores, params={"fuel_type_id": str(ids["petrol"])}).json()[
            "total"
        ]
        == 0
    )
    assert (
        client.get(path, headers=stores, params={"start_date": "2100-01-01"}).json()["total"] == 0
    )
    for name in ("daily-issues", "weekly-issues", "monthly-issues", "departmental-usage"):
        grouped = client.get(f"/api/v1/fuel/reports/{name}", headers=stores)
        assert grouped.status_code == 200, grouped.text
        assert Decimal(grouped.json()["rows"][0]["litres_issued"]) == 8
        assert Decimal(grouped.json()["rows"][0]["net_litres_issued"]) == 3
    assert client.get("/api/v1/fuel/reports/vehicle-issues", headers=stores).json()["total"] == 2
    assert client.get("/api/v1/fuel/reports/boat-issues", headers=stores).json()["total"] == 0
    assert client.get("/api/v1/fuel/reports/drum-movements", headers=stores).json()["total"] == 4
    assert client.get("/api/v1/fuel/reports/stock", headers=stores).json()["total"] == 1
    assert (
        client.get(
            "/api/v1/fuel/reports/stock",
            headers=stores,
            params={"department_id": str(ids["department"])},
        ).status_code
        == 422
    )
    dashboard = client.get("/api/v1/fuel/dashboard", headers=stores).json()
    assert Decimal(dashboard["diesel_balance_litres"]) == 17
    assert Decimal(dashboard["litres_issued"]) == 8
    assert Decimal(dashboard["net_litres_issued"]) == 3
    assert dashboard["active_pumps"] == 1
    assert len(dashboard["recent_transactions"]) == 4
    csv = client.get(path, headers=stores, params={"format": "csv", "limit": 1})
    assert csv.status_code == 200 and "issue_reference" in csv.text
    assert "'=Operator" in csv.text
    assert csv.headers["x-total-count"] == "2"
    excel = client.get(path, headers=stores, params={"format": "xlsx"})
    assert excel.status_code == 200
    sheet = load_workbook(BytesIO(excel.content), read_only=True).active
    assert sheet is not None
    spreadsheet_rows = list(sheet.values)
    assert "issue_reference" in spreadsheet_rows[0]
    issued_column = spreadsheet_rows[0].index("litres_issued")
    assert isinstance(spreadsheet_rows[1][issued_column], str)
    operator_column = spreadsheet_rows[0].index("driver_or_operator")
    assert spreadsheet_rows[1][operator_column] == "'=Operator"
    pdf = client.get(path, headers=stores, params={"format": "pdf"})
    assert pdf.status_code == 200 and pdf.content.startswith(b"%PDF-")
    _assert_fuel_exports(
        client,
        stores,
        (
            "daily-issues",
            "weekly-issues",
            "monthly-issues",
            "departmental-usage",
            "vehicle-issues",
            "boat-issues",
            "drum-movements",
            "stock",
        ),
    )
    yesterday = (datetime.now(UTC) - timedelta(days=1)).date()
    with Session(engine) as session:
        old_issue = session.scalar(select(FuelIssue).where(FuelIssue.reference == "ISSUE-1"))
        assert old_issue is not None
        old_issue.issued_at = datetime.combine(yesterday, datetime.min.time(), UTC)
        session.commit()
    historical = client.get(path, headers=stores, params={"end_date": yesterday.isoformat()}).json()
    assert historical["total"] == 1
    assert Decimal(historical["rows"][0]["litres_reversed"]) == 0
    assert Decimal(historical["rows"][0]["net_litres_issued"]) == 5
    with Session(engine) as session:
        original_request = session.scalar(
            select(FuelRequest).where(FuelRequest.reference == "REQ-1")
        )
        assert original_request is not None
        original_request.purpose = "x" * 32768
        session.commit()
    oversized = client.get(path, headers=stores, params={"format": "xlsx"})
    assert oversized.status_code == 422
    assert oversized.json()["error"]["code"] == "REPORT_CELL_TOO_LONG"
    assert "x" * 32768 in client.get(path, headers=stores, params={"format": "csv"}).text


def test_asset_register_and_separate_measured_consumption(fuel_api) -> None:
    client, engine, ids = fuel_api
    stores = _headers(client)
    requester = _headers(client, RoleCode.DEPARTMENT_USER)
    vehicle_payload = {
        "code": "V-REGISTER",
        "name": "Vehicle description",
        "asset_type": "vehicle",
        "registration_number": "REG-123",
        "department_id": str(ids["department"]),
    }
    boat_payload = {
        "code": "B-REGISTER",
        "name": "Boat description",
        "asset_type": "boat",
        "boat_identifier": "BOAT-123",
        "engine_identifier": "ENGINE-1",
        "department_id": str(ids["department"]),
    }
    assert (
        client.post("/api/v1/fuel/assets", headers=requester, json=vehicle_payload).status_code
        == 403
    )
    assert (
        client.post(
            "/api/v1/fuel/assets",
            headers=stores,
            json={
                key: value for key, value in vehicle_payload.items() if key != "registration_number"
            },
        ).status_code
        == 422
    )
    vehicle = client.post("/api/v1/fuel/assets", headers=stores, json=vehicle_payload)
    boat = client.post("/api/v1/fuel/assets", headers=stores, json=boat_payload)
    assert vehicle.status_code == 201, vehicle.text
    assert boat.status_code == 201, boat.text
    assert (
        client.post("/api/v1/fuel/assets", headers=stores, json=vehicle_payload).status_code == 409
    )
    vehicle_id, boat_id = vehicle.json()["id"], boat.json()["id"]
    updated = client.patch(
        f"/api/v1/fuel/assets/{boat_id}",
        headers=stores,
        json={"engine_identifier": "ENGINE-2", "is_active": False},
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["engine_identifier"] == "ENGINE-2"
    assert updated.json()["is_active"] is False
    assert (
        client.patch(
            f"/api/v1/fuel/assets/{boat_id}",
            headers=stores,
            json={"registration_number": "WRONG"},
        ).status_code
        == 422
    )
    assert client.get(f"/api/v1/fuel/assets/{vehicle_id}", headers=requester).status_code == 200
    assert client.get(f"/api/v1/fuel/assets/{vehicle_id}/consumption", headers=stores).json() == []
    now = datetime.now(UTC)
    measurement = {
        "fuel_type_id": str(ids["diesel"]),
        "period_start": (now - timedelta(days=2)).isoformat(),
        "period_end": (now - timedelta(days=1)).isoformat(),
        "start_reading": "1000",
        "end_reading": "1250",
        "litres_consumed": "20",
        "evidence_reference": "Measured tank record 10",
        "client_transaction_id": str(uuid4()),
    }
    assert (
        client.post(
            f"/api/v1/fuel/assets/{vehicle_id}/consumption", headers=requester, json=measurement
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/api/v1/fuel/assets/{vehicle_id}/consumption",
            headers=stores,
            json={**measurement, "end_reading": "1000"},
        ).status_code
        == 422
    )
    assert (
        client.post(
            f"/api/v1/fuel/assets/{vehicle_id}/consumption",
            headers=stores,
            json={**measurement, "evidence_reference": " "},
        ).status_code
        == 422
    )
    vehicle_result = client.post(
        f"/api/v1/fuel/assets/{vehicle_id}/consumption", headers=stores, json=measurement
    )
    assert vehicle_result.status_code == 201, vehicle_result.text
    assert vehicle_result.json()["rate_unit"] == "litres_per_100_km"
    assert Decimal(vehicle_result.json()["consumption_rate"]) == 8
    replay = client.post(
        f"/api/v1/fuel/assets/{vehicle_id}/consumption", headers=stores, json=measurement
    )
    assert replay.status_code == 201 and replay.json()["id"] == vehicle_result.json()["id"]
    boat_result = client.post(
        f"/api/v1/fuel/assets/{boat_id}/consumption",
        headers=stores,
        json={
            **measurement,
            "client_transaction_id": str(uuid4()),
            "start_reading": "10",
            "end_reading": "15",
            "litres_consumed": "12.5",
        },
    )
    assert boat_result.status_code == 201, boat_result.text
    assert boat_result.json()["rate_unit"] == "litres_per_engine_hour"
    assert Decimal(boat_result.json()["consumption_rate"]) == Decimal("2.5")
    assert len(client.get(f"/api/v1/fuel/assets/{boat_id}/consumption", headers=stores).json()) == 1
    with Session(engine) as session:
        assert session.scalar(select(FuelStockMovement.id)) is None
    for kind, asset_id, expected_rate in (
        ("vehicle", vehicle_id, Decimal("8")),
        ("boat", boat_id, Decimal("2.5")),
    ):
        report = client.get(
            f"/api/v1/fuel/reports/{kind}-consumption",
            headers=stores,
            params={"asset_id": asset_id, "department_id": str(ids["department"])},
        )
        assert report.status_code == 200, report.text
        assert report.json()["total"] == 1
        assert Decimal(report.json()["rows"][0]["consumption_rate"]) == expected_rate
        assert "litres_issued" not in report.json()["rows"][0]
        for export_format in ("csv", "xlsx", "pdf"):
            exported = client.get(
                f"/api/v1/fuel/reports/{kind}-consumption",
                headers=stores,
                params={"format": export_format, "asset_id": asset_id},
            )
            assert exported.status_code == 200, exported.text
            assert exported.content


def test_vehicle_and_boat_issue_histories_are_independent(fuel_api) -> None:
    client, _, ids = fuel_api
    stores = _headers(client)
    requester = _headers(client, RoleCode.DEPARTMENT_USER)
    procurement = _headers(client, RoleCode.PROCUREMENT)
    drum = _storage(client, stores, ids["diesel"], "HISTORY-DRUM")
    pump = _pump(client, stores, "HISTORY-PUMP", "unknown")
    assignment = client.post(
        f"/api/v1/fuel/pumps/{pump['id']}/assignments",
        headers=stores,
        json={
            "storage_unit_id": drum["id"],
            "starts_at": (datetime.now(UTC) - timedelta(hours=1)).isoformat(),
        },
    )
    assert assignment.status_code == 201, assignment.text
    receipt = client.post(
        "/api/v1/fuel/receipts",
        headers=stores,
        json={
            "reference": "HISTORY-RECEIPT",
            "supplier_id": str(ids["supplier"]),
            "delivery_reference": "NOTE",
            "fuel_type_id": str(ids["diesel"]),
            "litres_received": "20",
            "received_at": datetime.now(UTC).isoformat(),
            "lines": [{"storage_unit_id": drum["id"], "litres": "20"}],
        },
    )
    assert receipt.status_code == 201, receipt.text
    assert (
        client.post(
            f"/api/v1/fuel/receipts/{receipt.json()['id']}/post", headers=stores
        ).status_code
        == 200
    )
    asset_ids = []
    for category, identifier in (("vehicle", "registration_number"), ("boat", "boat_identifier")):
        asset = client.post(
            "/api/v1/fuel/assets",
            headers=stores,
            json={
                "code": f"HISTORY-{category}",
                "name": category,
                "asset_type": category,
                "department_id": str(ids["department"]),
                identifier: f"ID-{category}",
            },
        )
        assert asset.status_code == 201, asset.text
        asset_ids.append(asset.json()["id"])
        request = client.post(
            "/api/v1/fuel/requests",
            headers=requester,
            json={
                "reference": f"HISTORY-REQUEST-{category}",
                "department_id": str(ids["department"]),
                "asset_id": asset.json()["id"],
                "fuel_type_id": str(ids["diesel"]),
                "litres_requested": "5",
                "destination": "Route",
                "purpose": "Patrol",
                "required_date": datetime.now(UTC).date().isoformat(),
            },
        )
        assert request.status_code == 201, request.text
        assert (
            client.post(
                f"/api/v1/fuel/requests/{request.json()['id']}/decision",
                headers=procurement,
                json={"decision": "approved"},
            ).status_code
            == 200
        )
        issue = client.post(
            "/api/v1/fuel/issues",
            headers=stores,
            json={
                "reference": f"HISTORY-ISSUE-{category}",
                "request_id": request.json()["id"],
                "driver_or_operator": "Operator",
                "odometer" if category == "vehicle" else "engine_hours": "100",
            },
        )
        assert issue.status_code == 201, issue.text
        line = client.post(
            f"/api/v1/fuel/issues/{issue.json()['id']}/lines",
            headers=stores,
            json={
                "storage_unit_id": drum["id"],
                "pump_assignment_id": assignment.json()["id"],
                "line_number": 1,
                "litres": "5",
                "measurement_method": "manual",
                "manual_reason": "Meter unavailable",
            },
        )
        assert line.status_code == 201, line.text
        posted = client.post(f"/api/v1/fuel/issues/{issue.json()['id']}/post", headers=stores)
        assert posted.status_code == 200, posted.text
    for asset_id, category in zip(asset_ids, ("vehicle", "boat"), strict=True):
        response = client.get(f"/api/v1/fuel/assets/{asset_id}/issues", headers=stores)
        assert response.status_code == 200
        assert len(response.json()) == 1
        assert response.json()[0]["issue_reference"] == f"HISTORY-ISSUE-{category}"
        assert Decimal(response.json()[0]["net_litres_issued"]) == 5


def test_resettable_dispensing_details_and_draft_cancellation(fuel_api) -> None:
    client, engine, ids = fuel_api
    stores = _headers(client)
    admin = _headers(client, RoleCode.SYSTEM_ADMINISTRATOR)
    unit = _storage(client, stores, ids["diesel"], "RESET-DRUM")
    pump = _pump(client, stores, "RESET-PUMP", "resettable")
    start = datetime.now(UTC) - timedelta(hours=1)
    assignment = client.post(
        f"/api/v1/fuel/pumps/{pump['id']}/assignments",
        headers=stores,
        json={"storage_unit_id": unit["id"], "starts_at": start.isoformat()},
    )
    assert assignment.status_code == 201, assignment.text
    with Session(engine) as session:
        asset = FuelAsset(code="RESET-BOAT", name="Boat", asset_type="boat")
        session.add(asset)
        session.flush()
        request = FuelRequest(
            reference="RESET-REQUEST",
            department_id=ids["department"],
            asset_id=asset.id,
            fuel_type_id=ids["diesel"],
            requested_by_id=ids["department_user"],
            litres_requested=Decimal("20"),
            destination="Depot",
            purpose="Test",
            required_date=start.date(),
            status="approved",
            decided_by_id=ids["system_administrator"],
            decided_at=start,
        )
        session.add(request)
        session.commit()
        request_id, asset_id = str(request.id), str(asset.id)
    opening = client.post(
        "/api/v1/fuel/adjustments",
        headers=stores,
        json={
            "reference": "RESET-OPEN",
            "storage_unit_id": unit["id"],
            "adjustment_type": "opening",
            "litres_delta": "15",
            "reason": "Initial count",
        },
    ).json()
    assert (
        client.post(
            f"/api/v1/fuel/adjustments/{opening['id']}/decision",
            headers=admin,
            json={"decision": "approved"},
        ).status_code
        == 200
    )

    def create_line(reference: str, quantity: str) -> tuple[str, str]:
        issue = client.post(
            "/api/v1/fuel/issues",
            headers=stores,
            json={
                "reference": reference,
                "request_id": request_id,
                "driver_or_operator": "Boat operator",
                "engine_hours": "345.5",
            },
        )
        assert issue.status_code == 201, issue.text
        issue_id = issue.json()["id"]
        line = client.post(
            f"/api/v1/fuel/issues/{issue_id}/lines",
            headers=stores,
            json={
                "storage_unit_id": unit["id"],
                "pump_assignment_id": assignment.json()["id"],
                "line_number": 1,
                "litres": quantity,
                "measurement_method": "meter",
            },
        )
        assert line.status_code == 201, line.text
        return issue_id, line.json()["id"]

    first_issue, first_line = create_line("RESET-ISSUE-1", "3")
    reading_path = f"/api/v1/fuel/pumps/{pump['id']}/readings"
    reading = {
        "pump_assignment_id": assignment.json()["id"],
        "issue_line_id": first_line,
        "reading_type": "closing",
        "reading": "4",
        "read_at": (start + timedelta(minutes=1)).isoformat(),
    }
    assert client.post(reading_path, headers=stores, json=reading).status_code == 422
    reading["reading"] = "3"
    result = client.post(reading_path, headers=stores, json=reading)
    assert result.status_code == 201, result.text
    assert Decimal(result.json()["delta_litres"]) == 3
    posted = client.post(f"/api/v1/fuel/issues/{first_issue}/post", headers=stores)
    assert posted.status_code == 200, posted.text
    detail = client.get(f"/api/v1/fuel/issues/{first_issue}", headers=stores)
    assert detail.status_code == 200, detail.text
    body = detail.json()
    assert body["driver_or_operator"] == "Boat operator"
    assert body["request"]["reference"] == "RESET-REQUEST"
    assert body["request"]["decided_by_id"] == str(ids["system_administrator"])
    assert body["lines"][0]["pump_id"] == pump["id"]
    assert body["lines"][0]["meter_type_snapshot"] == "resettable"
    assert Decimal(body["lines"][0]["readings"][0]["reading"]) == 3
    assert client.post(f"/api/v1/fuel/issues/{first_issue}/post", headers=stores).status_code == 409
    assert (
        client.post(
            f"/api/v1/fuel/issues/{first_issue}/cancel", headers=stores, json={"reason": "Mistake"}
        ).status_code
        == 409
    )

    second_issue, second_line = create_line("RESET-ISSUE-2", "2")
    reading.update(
        {
            "issue_line_id": second_line,
            "reading": "2",
            "read_at": (start + timedelta(minutes=2)).isoformat(),
        }
    )
    assert client.post(reading_path, headers=stores, json=reading).status_code == 201
    assert (
        client.post(f"/api/v1/fuel/issues/{second_issue}/post", headers=stores).status_code == 200
    )
    assert (
        Decimal(
            client.get(f"/api/v1/fuel/storage-units/{unit['id']}", headers=stores).json()[
                "balance_litres"
            ]
        )
        == 10
    )
    boat_history = client.get(f"/api/v1/fuel/assets/{asset_id}/issues", headers=stores)
    assert boat_history.status_code == 200, boat_history.text
    assert len(boat_history.json()) == 2
    assert all(Decimal(item["engine_hours"]) == Decimal("345.5") for item in boat_history.json())

    third_issue, third_line = create_line("RESET-ISSUE-3", "14")
    reading.update(
        {
            "issue_line_id": third_line,
            "reading": "14",
            "read_at": (start + timedelta(minutes=3)).isoformat(),
        }
    )
    assert client.post(reading_path, headers=stores, json=reading).status_code == 201
    assert client.post(f"/api/v1/fuel/issues/{third_issue}/post", headers=stores).status_code == 409
    cancelled = client.post(
        f"/api/v1/fuel/issues/{third_issue}/cancel",
        headers=stores,
        json={"reason": "Insufficient fuel"},
    )
    assert cancelled.status_code == 200 and cancelled.json()["status"] == "cancelled"
    assert client.post(f"/api/v1/fuel/issues/{third_issue}/post", headers=stores).status_code == 409
    after_cancel = client.post(reading_path, headers=stores, json=reading)
    assert after_cancel.status_code == 422
    assert after_cancel.json()["error"]["code"] == "INVALID_METER_ISSUE"
    assert (
        Decimal(
            client.get(f"/api/v1/fuel/storage-units/{unit['id']}", headers=stores).json()[
                "balance_litres"
            ]
        )
        == 10
    )
    with Session(engine) as session:
        audit = session.scalar(
            select(AuditLog).where(
                AuditLog.entity_id == UUID(third_issue), AuditLog.action == "fuel.issue_cancelled"
            )
        )
        assert audit is not None and audit.after_data["reason"] == "Insufficient fuel"


def test_fuel_request_review_authorization_history_and_notifications(fuel_api) -> None:
    client, engine, ids = fuel_api
    stores = _headers(client)
    requester = _headers(client, RoleCode.DEPARTMENT_USER)
    procurement = _headers(client, RoleCode.PROCUREMENT)
    asset = client.post(
        "/api/v1/fuel/assets",
        headers=stores,
        json={
            "code": "BOAT-1",
            "name": "Boat",
            "asset_type": "boat",
            "department_id": str(ids["department"]),
            "boat_identifier": "BOAT-REG-1",
        },
    )
    assert asset.status_code == 201, asset.text
    payload = {
        "reference": "REQ-REVIEW",
        "department_id": str(ids["department"]),
        "asset_id": asset.json()["id"],
        "fuel_type_id": str(ids["diesel"]),
        "litres_requested": "12.5",
        "destination": "Depot",
        "purpose": "Patrol",
        "required_date": datetime.now(UTC).date().isoformat(),
    }
    assert client.post("/api/v1/fuel/requests", json=payload).status_code == 401
    assert client.post("/api/v1/fuel/requests", headers=stores, json=payload).status_code == 403
    assert (
        client.post(
            "/api/v1/fuel/requests",
            headers=requester,
            json={**payload, "department_id": str(uuid4())},
        ).status_code
        == 403
    )
    submitted = client.post("/api/v1/fuel/requests", headers=requester, json=payload)
    assert submitted.status_code == 201, submitted.text
    body = submitted.json()
    request_id = body["id"]
    assert body["status"] == "submitted"
    assert datetime.fromisoformat(body["submitted_at"]).tzinfo is not None
    assert body["requested_by_id"] == str(ids["department_user"])
    assert client.get(f"/api/v1/fuel/requests/{request_id}", headers=requester).status_code == 200
    assert (
        len(client.get("/api/v1/fuel/requests?status=submitted", headers=procurement).json()) == 1
    )
    assert client.get("/api/v1/fuel/requests?status=approved", headers=stores).json() == []
    with Session(engine) as session:
        role = session.scalar(select(Role).where(Role.code == RoleCode.DEPARTMENT_USER.value))
        assert role is not None
        other = User(username="other", display_name="Other", password_hash=hash_password(PASSWORD))
        session.add(other)
        session.flush()
        session.add(UserRole(user_id=other.id, role_id=role.id))
        session.commit()
    token = client.post(
        "/api/v1/auth/login", json={"username": "other", "password": PASSWORD}
    ).json()["access_token"]
    other_headers = {"Authorization": f"Bearer {token}"}
    assert client.get("/api/v1/fuel/requests", headers=other_headers).json() == []
    assert (
        client.get(f"/api/v1/fuel/requests/{request_id}", headers=other_headers).status_code == 404
    )
    assert (
        client.post(
            f"/api/v1/fuel/requests/{request_id}/decision",
            headers=stores,
            json={"decision": "approved"},
        ).status_code
        == 403
    )

    with Session(engine) as session:
        role = session.scalar(select(Role).where(Role.code == RoleCode.PROCUREMENT.value))
        assert role is not None
        session.add(UserRole(user_id=ids["department_user"], role_id=role.id))
        session.commit()
    assert (
        client.post(
            f"/api/v1/fuel/requests/{request_id}/decision",
            headers=requester,
            json={"decision": "approved"},
        ).status_code
        == 403
    )
    decision = client.post(
        f"/api/v1/fuel/requests/{request_id}/decision",
        headers=procurement,
        json={"decision": "approved", "comments": "Approved for patrol"},
    )
    assert decision.status_code == 200, decision.text
    assert decision.json()["decided_by_id"] == str(ids["procurement"])
    assert decision.json()["decided_at"]
    assert (
        client.post(
            f"/api/v1/fuel/requests/{request_id}/decision",
            headers=procurement,
            json={"decision": "approved"},
        ).status_code
        == 409
    )
    assert len(client.get("/api/v1/fuel/requests?status=approved", headers=stores).json()) == 1
    with Session(engine) as session:
        events = list(
            session.scalars(
                select(AuditLog).where(
                    AuditLog.entity_type == "fuel_request", AuditLog.entity_id == UUID(request_id)
                )
            )
        )
        reviewed = [event for event in events if event.action == "fuel.request_reviewed"]
        assert len(reviewed) == 1
        assert reviewed[0].actor_id == ids["procurement"]
        assert reviewed[0].before_data == {"status": "submitted"}
        assert reviewed[0].after_data["decision"] == "approved"
        assert session.scalar(select(FuelStockMovement.id)) is None
        notifications = list(
            session.scalars(
                select(Notification).where(
                    Notification.notification_type.in_(
                        ["fuel_request.pending_approval", "fuel_request.approved"]
                    )
                )
            )
        )
        assert any(n.user_id == ids["procurement"] and n.read_at for n in notifications)
        assert any(
            n.user_id == ids["department_user"] and n.notification_type == "fuel_request.approved"
            for n in notifications
        )

    rejected = client.post(
        "/api/v1/fuel/requests",
        headers=requester,
        json={**payload, "reference": "REQ-REJECT"},
    )
    assert rejected.status_code == 201, rejected.text
    rejected_id = rejected.json()["id"]
    assert (
        client.post(
            f"/api/v1/fuel/requests/{rejected_id}/decision",
            headers=procurement,
            json={"decision": "rejected"},
        ).status_code
        == 422
    )
    assert (
        client.post(
            f"/api/v1/fuel/requests/{rejected_id}/decision",
            headers=procurement,
            json={"decision": "rejected", "comments": "Not required"},
        ).status_code
        == 200
    )
    assert (
        client.post(
            "/api/v1/fuel/issues",
            headers=stores,
            json={
                "reference": "INVALID-ISSUE",
                "request_id": rejected_id,
                "driver_or_operator": "Operator",
            },
        ).status_code
        == 422
    )
    with Session(engine) as session:
        rejected_event = session.scalar(
            select(AuditLog).where(
                AuditLog.entity_id == UUID(rejected_id),
                AuditLog.action == "fuel.request_reviewed",
            )
        )
        assert rejected_event is not None
        assert rejected_event.after_data["decision"] == "rejected"
        assert rejected_event.after_data["comments"] == "Not required"
        assert session.scalar(select(FuelStockMovement.id)) is None


def test_assignment_history_prevents_overlap_mixing_and_inactive_use(fuel_api) -> None:
    client, _, ids = fuel_api
    headers = _headers(client, RoleCode.SYSTEM_ADMINISTRATOR)
    diesel = _storage(client, headers, ids["diesel"], "D1")
    petrol = _storage(client, headers, ids["petrol"], "P1")
    pump = _pump(client, headers, "PUMP-1", "unknown")
    assert pump["serial_number"] == "SERIAL-1"
    start = datetime.now(UTC) - timedelta(hours=4)
    base = f"/api/v1/fuel/pumps/{pump['id']}/assignments"
    first = client.post(
        base,
        headers=headers,
        json={"storage_unit_id": diesel["id"], "starts_at": start.isoformat()},
    )
    assert first.status_code == 201, first.text
    overlap = client.post(
        base,
        headers=headers,
        json={
            "storage_unit_id": diesel["id"],
            "starts_at": (start + timedelta(hours=1)).isoformat(),
        },
    )
    assert overlap.status_code == 409
    end = start + timedelta(hours=1)
    closed = client.post(
        f"{base}/{first.json()['id']}/close", headers=headers, json={"ends_at": end.isoformat()}
    )
    assert closed.status_code == 200
    incompatible = client.post(
        base, headers=headers, json={"storage_unit_id": petrol["id"], "starts_at": end.isoformat()}
    )
    assert incompatible.status_code == 409
    assert client.delete(f"{base}/{first.json()['id']}", headers=headers).status_code == 404
    assert len(client.get(base, headers=headers).json()) == 1
    assert (
        client.patch(
            f"/api/v1/fuel/pumps/{pump['id']}", headers=headers, json={"is_active": False}
        ).status_code
        == 200
    )
    inactive = client.post(
        base, headers=headers, json={"storage_unit_id": diesel["id"], "starts_at": end.isoformat()}
    )
    assert inactive.status_code == 422


def test_meter_readings_resets_and_configuration_history(fuel_api) -> None:
    client, engine, ids = fuel_api
    headers = _headers(client)
    unit = _storage(client, headers, ids["diesel"], "D1")
    pump = _pump(client, headers, "PUMP-1", "cumulative")
    start = datetime.now(UTC) - timedelta(hours=2)
    response = client.post(
        f"/api/v1/fuel/pumps/{pump['id']}/assignments",
        headers=headers,
        json={"storage_unit_id": unit["id"], "starts_at": start.isoformat()},
    )
    assert response.status_code == 201
    assignment_id = response.json()["id"]
    path = f"/api/v1/fuel/pumps/{pump['id']}/readings"

    def reading(minutes: int, amount: str, kind: str = "closing", reason: str | None = None):
        return client.post(
            path,
            headers=headers,
            json={
                "pump_assignment_id": assignment_id,
                "reading_type": kind,
                "reading": amount,
                "read_at": (start + timedelta(minutes=minutes)).isoformat(),
                "reason": reason,
            },
        )

    first = reading(1, "100", "opening")
    assert first.status_code == 201, first.text
    assert first.json()["delta_litres"] is None
    second = reading(2, "105.25")
    assert second.status_code == 201
    assert Decimal(second.json()["delta_litres"]) == Decimal("5.25")
    assert reading(3, "2").json()["error"]["code"] == "METER_RESET_REQUIRED"
    assert reading(3, "2", "reset").status_code == 422
    reset = reading(3, "2", "reset", "Meter serviced")
    assert reset.status_code == 201
    assert reset.json()["delta_litres"] is None
    assert Decimal(reading(4, "4").json()["delta_litres"]) == Decimal("2")
    pump_url = f"/api/v1/fuel/pumps/{pump['id']}"
    assert (
        client.patch(pump_url, headers=headers, json={"meter_type": "unknown"}).status_code == 422
    )
    change = client.patch(
        pump_url,
        headers=headers,
        json={"meter_type": "unknown", "meter_change_reason": "Meter replaced"},
    )
    assert change.status_code == 200
    assert change.json()["meter_version"] == 1
    unknown = reading(5, "1")
    assert unknown.status_code == 201
    assert unknown.json()["delta_litres"] is None
    assert unknown.json()["meter_type_snapshot"] == "unknown"
    assert reading(4, "3").json()["error"]["code"] == "READING_OUT_OF_ORDER"
    with Session(engine) as session:
        audit = session.scalar(
            select(AuditLog).where(
                AuditLog.action == "fuel.pump_updated", AuditLog.entity_id == UUID(pump["id"])
            )
        )
        assert audit is not None
        assert audit.after_data["meter_change_reason"] == "Meter replaced"


def test_meter_issue_readings_match_litres_and_reject_inactive_pump(fuel_api) -> None:
    client, engine, ids = fuel_api
    headers = _headers(client)
    unit = _storage(client, headers, ids["diesel"], "D1")
    pump = _pump(client, headers, "PUMP-1", "cumulative")
    start = datetime.now(UTC) - timedelta(hours=1)
    assignment = client.post(
        f"/api/v1/fuel/pumps/{pump['id']}/assignments",
        headers=headers,
        json={"storage_unit_id": unit["id"], "starts_at": start.isoformat()},
    ).json()
    with Session(engine) as session:
        department = Department(code="TEST", name="Test")
        asset = FuelAsset(code="TEST", name="Truck", asset_type="vehicle")
        session.add_all([department, asset])
        session.flush()
        request = FuelRequest(
            reference="REQ",
            department_id=department.id,
            asset_id=asset.id,
            fuel_type_id=ids["diesel"],
            requested_by_id=ids["stores"],
            litres_requested=Decimal("3"),
            destination="Depot",
            purpose="Test",
            required_date=start.date(),
        )
        session.add(request)
        session.flush()
        issue = FuelIssue(reference="ISSUE", request_id=request.id)
        session.add(issue)
        session.flush()
        line = FuelIssueLine(
            issue_id=issue.id,
            storage_unit_id=UUID(unit["id"]),
            pump_assignment_id=UUID(assignment["id"]),
            line_number=1,
            litres=Decimal("3"),
            measurement_method="meter",
            recorded_by_id=ids["stores"],
        )
        session.add(line)
        session.commit()
        line_id = str(line.id)
    path = f"/api/v1/fuel/pumps/{pump['id']}/readings"
    payload = {
        "pump_assignment_id": assignment["id"],
        "issue_line_id": line_id,
        "reading_type": "opening",
        "reading": "50",
        "read_at": (start + timedelta(minutes=1)).isoformat(),
    }
    assert client.post(path, headers=headers, json=payload).status_code == 201
    closing = {
        **payload,
        "reading_type": "closing",
        "reading": "54",
        "read_at": (start + timedelta(minutes=2)).isoformat(),
    }
    assert client.post(path, headers=headers, json=closing).json()["error"]["code"] == (
        "INVALID_METER_CALCULATION"
    )
    closing["reading"] = "53"
    valid = client.post(path, headers=headers, json=closing)
    assert valid.status_code == 201
    assert Decimal(valid.json()["delta_litres"]) == 3
    assert (
        client.patch(
            f"/api/v1/fuel/pumps/{pump['id']}", headers=headers, json={"is_active": False}
        ).status_code
        == 200
    )
    inactive = client.post(
        path,
        headers=headers,
        json={
            "pump_assignment_id": assignment["id"],
            "reading_type": "closing",
            "reading": "54",
            "read_at": (start + timedelta(minutes=3)).isoformat(),
        },
    )
    assert inactive.json()["error"]["code"] == "INACTIVE_FUEL_EQUIPMENT"
