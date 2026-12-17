from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from uuid import UUID

import pytest
from fastapi.testclient import TestClient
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
from app.modules.identity.models import Department, Permission, Role, RolePermission, User, UserRole
from app.modules.identity.policies import ROLE_NAMES, ROLE_PERMISSIONS, PermissionCode, RoleCode
from app.modules.identity.security import hash_password
from app.modules.platform.models import AuditLog

PASSWORD = "Fuel-Test-Passphrase-123"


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
        permissions = {code: Permission(code=code.value) for code in PermissionCode}
        session.add_all(permissions.values())
        session.flush()
        for role_code in (RoleCode.STORES, RoleCode.SYSTEM_ADMINISTRATOR, RoleCode.DEPARTMENT_USER):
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
    pump = _pump(client, headers, "PUMP-1", "resettable")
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
