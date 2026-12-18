import runpy
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path
from uuid import UUID

import jwt
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.core.config import get_settings
from app.db.models import Base
from app.db.session import get_db
from app.main import app
from app.modules.identity.dependencies import (
    AuthenticatedUser,
    ensure_not_requester,
    ensure_requisition_read_access,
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
from app.modules.identity.policies import (
    ROLE_NAMES,
    ROLE_PERMISSIONS,
    PermissionCode,
    RoleCode,
)
from app.modules.identity.security import (
    JWT_ALGORITHM,
    JWT_ISSUER,
    get_jwt_signing_key,
    hash_password,
    verify_and_update_password,
)
from app.modules.platform.models import AuditLog

TEST_PASSWORD = "Initial-Passphrase-123"
NEW_PASSWORD = "Changed-Passphrase-456"


@pytest.fixture
def identity_api(
    monkeypatch: pytest.MonkeyPatch,
) -> Iterator[tuple[TestClient, dict[str, UUID], Engine]]:
    monkeypatch.setenv("JWT_SECRET_KEY", "test-only-signing-key-that-is-at-least-32-bytes")
    get_settings.cache_clear()
    engine = create_engine(
        "sqlite+pysqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(engine)

    ids: dict[str, UUID] = {}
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
        department_a = Department(code="FIELD", name="Field Operations", is_active=True)
        department_b = Department(code="FIN", name="Finance", is_active=True)
        session.add_all([department_a, department_b])
        session.flush()
        ids["department_a"] = department_a.id
        ids["department_b"] = department_b.id

        for role_code in RoleCode:
            user = User(
                username=f"{role_code.value}.user",
                email=f"{role_code.value}@example.org",
                display_name=ROLE_NAMES[role_code],
                password_hash=hash_password(TEST_PASSWORD),
                is_active=True,
                auth_version=0,
            )
            session.add(user)
            session.flush()
            session.add(UserRole(user_id=user.id, role_id=roles[role_code].id))
            ids[role_code.value] = user.id
            if role_code is RoleCode.DEPARTMENT_USER:
                session.add(UserDepartment(user_id=user.id, department_id=department_a.id))
        session.commit()

    def override_get_db() -> Iterator[Session]:
        with Session(engine, autoflush=False, expire_on_commit=False) as session:
            yield session

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as client:
        yield client, ids, engine
    app.dependency_overrides.clear()
    engine.dispose()
    get_settings.cache_clear()


def _login(client: TestClient, username: str, password: str = TEST_PASSWORD) -> str:
    response = client.post("/api/v1/auth/login", json={"username": username, "password": password})
    assert response.status_code == 200
    return response.json()["access_token"]


def _authorization(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def test_department_catalog_management_is_audited_and_restricted(
    identity_api: tuple[TestClient, dict[str, UUID], Engine],
) -> None:
    client, _, engine = identity_api
    admin = _authorization(_login(client, "system_administrator.user"))
    department_user = _authorization(_login(client, "department_user.user"))
    payload = {"code": " ops ", "name": " Operations "}
    assert (
        client.post("/api/v1/departments", headers=department_user, json=payload).status_code == 403
    )
    created = client.post("/api/v1/departments", headers=admin, json=payload)
    assert created.status_code == 201
    department = created.json()
    assert department["code"] == "OPS"
    assert department["name"] == "Operations"
    assert client.post("/api/v1/departments", headers=admin, json=payload).status_code == 409
    update = client.put(
        f"/api/v1/departments/{department['id']}",
        headers=admin,
        json={"code": "OPS", "name": "Field ops", "is_active": False},
    )
    assert update.status_code == 200
    assert not update.json()["is_active"]
    active = client.get("/api/v1/departments", headers=admin).json()
    all_departments = client.get("/api/v1/departments?include_inactive=true", headers=admin).json()
    assert department["id"] not in [row["id"] for row in active]
    assert department["id"] in [row["id"] for row in all_departments]
    with Session(engine) as session:
        actions = set(
            session.scalars(
                select(AuditLog.action).where(AuditLog.entity_id == UUID(department["id"]))
            )
        )
        assert {"department.created", "department.updated"} <= actions


def test_login_current_user_and_expiry(
    identity_api: tuple[TestClient, dict[str, UUID], Engine],
) -> None:
    client, _, _ = identity_api
    response = client.post(
        "/api/v1/auth/login",
        json={"username": "department_user.user", "password": TEST_PASSWORD},
    )

    assert response.status_code == 200
    token = response.json()["access_token"]
    claims = jwt.decode(token, options={"verify_signature": False, "verify_exp": False})
    assert claims["exp"] - claims["iat"] == 30 * 60

    current = client.get("/api/v1/auth/me", headers=_authorization(token))
    assert current.status_code == 200
    body = current.json()
    assert body["username"] == "department_user.user"
    assert "requisitions:create" in body["permissions"]
    assert "password_hash" not in body


def test_login_accepts_case_insensitive_email(
    identity_api: tuple[TestClient, dict[str, UUID], Engine],
) -> None:
    client, _, _ = identity_api
    response = client.post(
        "/api/v1/auth/login",
        json={"username": "DEPARTMENT_USER@EXAMPLE.ORG", "password": TEST_PASSWORD},
    )

    assert response.status_code == 200
    current = client.get(
        "/api/v1/auth/me",
        headers=_authorization(response.json()["access_token"]),
    )
    assert current.status_code == 200
    assert current.json()["username"] == "department_user.user"


def test_openapi_documents_authentication_and_bearer_protection(
    identity_api: tuple[TestClient, dict[str, UUID], Engine],
) -> None:
    client, _, _ = identity_api
    schema = client.get("/openapi.json").json()

    assert "/api/v1/auth/login" in schema["paths"]
    assert "/api/v1/auth/me" in schema["paths"]
    assert "/api/v1/admin/users" in schema["paths"]
    assert "HTTPBearer" in schema["components"]["securitySchemes"]


def test_unauthenticated_and_invalid_login_return_401(
    identity_api: tuple[TestClient, dict[str, UUID], object],
) -> None:
    client, _, engine = identity_api

    assert client.get("/api/v1/auth/me").status_code == 401
    invalid = client.post(
        "/api/v1/auth/login",
        json={"username": "department_user.user", "password": "wrong-password"},
    )
    assert invalid.status_code == 401
    assert invalid.json()["error"]["code"] == "INVALID_CREDENTIALS"

    with Session(engine) as session:
        failed_events = session.scalars(
            select(AuditLog).where(AuditLog.action == "authentication.login_failed")
        ).all()
    assert len(failed_events) == 1
    assert "wrong-password" not in str(failed_events[0].after_data)


def test_token_validation_rejects_expired_or_invalid_tokens(
    identity_api: tuple[TestClient, dict[str, UUID], Engine],
) -> None:
    client, ids, _ = identity_api
    now = datetime.now(UTC)
    expired_token = jwt.encode(
        {
            "sub": str(ids[RoleCode.DEPARTMENT_USER.value]),
            "ver": 0,
            "iat": int((now - timedelta(minutes=3)).timestamp()),
            "exp": int((now - timedelta(minutes=1)).timestamp()),
            "jti": "expired-test-token",
            "iss": JWT_ISSUER,
        },
        get_jwt_signing_key(),
        algorithm=JWT_ALGORITHM,
    )

    expired = client.get("/api/v1/auth/me", headers=_authorization(expired_token))
    invalid = client.get("/api/v1/auth/me", headers=_authorization("not-a-jwt"))
    assert expired.status_code == 401
    assert invalid.status_code == 401


def test_each_initial_role_has_only_its_declared_permissions(
    identity_api: tuple[TestClient, dict[str, UUID], object],
) -> None:
    client, _, _ = identity_api
    positive_and_negative = {
        RoleCode.STORES: (
            {"inventory:manage", "goods_receiving:manage", "stock_issues:post"},
            {"requisitions:review", "stock_balances:write"},
        ),
        RoleCode.PROCUREMENT: (
            {"requisitions:review", "purchase_orders:manage", "low_stock:read"},
            {"stock_issues:post", "inventory:manage", "stock_balances:write"},
        ),
        RoleCode.FINANCE: (
            {"expenditure_requests:review", "finance_reports:read"},
            {"requisitions:review", "stock_issues:post", "stock_balances:write"},
        ),
        RoleCode.DEPARTMENT_USER: (
            {"inventory:search", "requisitions:create", "requisitions:read_own"},
            {"requisitions:review", "users:manage", "stock_balances:write"},
        ),
        RoleCode.SYSTEM_ADMINISTRATOR: (
            {"users:manage", "departments:manage", "permissions:manage", "audit_logs:read"},
            {"stock_issues:post", "stock_balances:write", "requisitions:review"},
        ),
    }

    for role, (allowed, denied) in positive_and_negative.items():
        token = _login(client, f"{role.value}.user")
        response = client.get("/api/v1/auth/me", headers=_authorization(token))
        assert response.status_code == 200
        actual = set(response.json()["permissions"])
        assert allowed <= actual
        assert denied.isdisjoint(actual)


def test_seed_migration_grants_match_the_runtime_permission_policy() -> None:
    migration_directory = Path(__file__).resolve().parents[1] / "alembic" / "versions"
    initial_migration = runpy.run_path(
        str(migration_directory / "20261209_0002_authentication_and_rbac.py")
    )
    stock_control_migration = runpy.run_path(
        str(migration_directory / "20261209_0005_stocktakes_adjustments.py")
    )
    advanced_stores_migration = runpy.run_path(
        str(migration_directory / "20261209_0006_advanced_procurement_stock_controls.py")
    )
    fuel_migration = runpy.run_path(str(migration_directory / "20261217_0010_fuel_pumps.py"))
    fuel_ledger_migration = runpy.run_path(
        str(migration_directory / "20261217_0011_fuel_ledger.py")
    )
    fuel_report_migration = runpy.run_path(
        str(migration_directory / "20261218_0016_fuel_report_permissions.py")
    )
    migration_grants = {
        role_code: set(permission_codes)
        for role_code, permission_codes in initial_migration["PERMISSION_GRANTS"].items()
    }
    for role_code, permission_codes in stock_control_migration["_GRANTS"].items():
        migration_grants.setdefault(role_code, set()).update(permission_codes)
    for role_code, permission_codes in advanced_stores_migration["_GRANTS"].items():
        migration_grants.setdefault(role_code, set()).update(permission_codes)
    for role_code, permission_codes in fuel_migration["_GRANTS"].items():
        migration_grants.setdefault(role_code, set()).update(permission_codes)
    for role_code, permission_codes in fuel_ledger_migration["_GRANTS"].items():
        migration_grants.setdefault(role_code, set()).update(permission_codes)
    for role_code, permission_code in fuel_report_migration["GRANTS"].items():
        migration_grants.setdefault(role_code, set()).add(permission_code)
    runtime_grants = {
        role_code.value: {permission.value for permission in permission_codes}
        for role_code, permission_codes in ROLE_PERMISSIONS.items()
    }

    assert migration_grants == runtime_grants


def test_administration_endpoints_require_permissions_and_department_scope(
    identity_api: tuple[TestClient, dict[str, UUID], object],
) -> None:
    client, ids, _ = identity_api
    admin_token = _login(client, "system_administrator.user")
    assert client.get("/api/v1/admin/users", headers=_authorization(admin_token)).status_code == 200

    for role in (
        RoleCode.STORES,
        RoleCode.PROCUREMENT,
        RoleCode.FINANCE,
        RoleCode.DEPARTMENT_USER,
    ):
        token = _login(client, f"{role.value}.user")
        denied = client.get("/api/v1/admin/users", headers=_authorization(token))
        assert denied.status_code == 403

    department_token = _login(client, "department_user.user")
    assigned = client.get(
        f"/api/v1/departments/{ids['department_a']}",
        headers=_authorization(department_token),
    )
    other_department = client.get(
        f"/api/v1/departments/{ids['department_b']}",
        headers=_authorization(department_token),
    )
    assert assigned.status_code == 200
    assert other_department.status_code == 403

    admin_can_view_department = client.get(
        f"/api/v1/departments/{ids['department_b']}",
        headers=_authorization(admin_token),
    )
    assert admin_can_view_department.status_code == 200


def test_role_and_permission_catalogs_return_database_grants_and_enforce_access(
    identity_api: tuple[TestClient, dict[str, UUID], Engine],
) -> None:
    client, _, _ = identity_api
    administrator_token = _login(client, "system_administrator.user")
    role_response = client.get(
        "/api/v1/admin/roles",
        headers=_authorization(administrator_token),
    )
    permission_response = client.get(
        "/api/v1/admin/permissions",
        headers=_authorization(administrator_token),
    )

    assert role_response.status_code == 200
    assert permission_response.status_code == 200
    roles = {role["code"]: role for role in role_response.json()}
    permissions = {permission["code"]: permission for permission in permission_response.json()}
    assert set(roles) == {role.value for role in RoleCode}
    assert "inventory:manage" in roles[RoleCode.STORES.value]["permission_codes"]
    assert "stores" in permissions["inventory:manage"]["role_codes"]
    assert roles[RoleCode.SYSTEM_ADMINISTRATOR.value]["is_active"] is True

    stores_token = _login(client, "stores.user")
    assert (
        client.get("/api/v1/admin/roles", headers=_authorization(stores_token)).status_code == 403
    )
    assert (
        client.get("/api/v1/admin/permissions", headers=_authorization(stores_token)).status_code
        == 403
    )


def test_admin_can_create_roles_and_custom_permissions_and_manage_grants(
    identity_api: tuple[TestClient, dict[str, UUID], Engine],
) -> None:
    client, _, engine = identity_api
    administrator_token = _login(client, "system_administrator.user")
    headers = _authorization(administrator_token)

    created_role = client.post(
        "/api/v1/admin/roles",
        headers=headers,
        json={
            "code": "warehouse_lead",
            "name": "Warehouse Lead",
            "description": "Leads warehouse operations.",
        },
    )
    created_permission = client.post(
        "/api/v1/admin/permissions",
        headers=headers,
        json={"code": "custom:inspect", "description": "Inspect assigned stock."},
    )
    assert created_role.status_code == 201
    assert created_permission.status_code == 201
    assert created_permission.json()["is_builtin"] is False
    role_id = created_role.json()["id"]

    grant_response = client.put(
        f"/api/v1/admin/roles/{role_id}/permissions",
        headers=headers,
        json={"permission_codes": ["custom:inspect", "custom:inspect"]},
    )
    assert grant_response.status_code == 200
    assert (
        client.patch(
            f"/api/v1/admin/roles/{role_id}",
            headers=headers,
            json={"name": "Senior Warehouse Lead"},
        ).status_code
        == 200
    )
    assert (
        client.patch(
            "/api/v1/admin/permissions/custom:inspect",
            headers=headers,
            json={"description": "Inspect and count assigned stock."},
        ).status_code
        == 200
    )
    custom_user = client.post(
        "/api/v1/admin/users",
        headers=headers,
        json={
            "username": "custom.permission.user",
            "display_name": "Custom Permission User",
            "password": TEST_PASSWORD,
            "role_codes": ["warehouse_lead"],
        },
    )
    assert custom_user.status_code == 201
    assert custom_user.json()["role_codes"] == ["warehouse_lead"]
    custom_user_token = _login(client, "custom.permission.user")
    current_user = client.get(
        "/api/v1/auth/me",
        headers=_authorization(custom_user_token),
    )
    assert current_user.status_code == 200
    assert "custom:inspect" in current_user.json()["permissions"]

    roles = client.get("/api/v1/admin/roles", headers=headers).json()
    permissions = client.get("/api/v1/admin/permissions", headers=headers).json()
    role = next(entry for entry in roles if entry["id"] == role_id)
    permission = next(entry for entry in permissions if entry["code"] == "custom:inspect")
    assert role["name"] == "Senior Warehouse Lead"
    assert role["permission_codes"] == ["custom:inspect"]
    assert permission["description"] == "Inspect and count assigned stock."
    assert permission["role_codes"] == ["warehouse_lead"]

    assigned_permission_delete = client.delete(
        "/api/v1/admin/permissions/custom:inspect",
        headers=headers,
    )
    assert assigned_permission_delete.status_code == 409
    assert (
        client.put(
            f"/api/v1/admin/roles/{role_id}/permissions",
            headers=headers,
            json={"permission_codes": []},
        ).status_code
        == 200
    )
    assert (
        client.delete(
            "/api/v1/admin/permissions/custom:inspect",
            headers=headers,
        ).status_code
        == 200
    )
    assert (
        client.delete(
            "/api/v1/admin/permissions/users:manage",
            headers=headers,
        ).status_code
        == 409
    )

    with Session(engine) as session:
        recorded_actions = set(
            session.scalars(
                select(AuditLog.action).where(
                    AuditLog.action.in_(
                        {
                            "roles.created",
                            "roles.updated",
                            "roles.permissions_replaced",
                            "permissions.created",
                            "permissions.updated",
                            "permissions.deleted",
                        }
                    )
                )
            )
        )
    assert {
        "roles.created",
        "roles.updated",
        "roles.permissions_replaced",
        "permissions.created",
        "permissions.updated",
        "permissions.deleted",
    } <= recorded_actions


def test_rbac_mutations_cannot_remove_the_last_active_access_administrator(
    identity_api: tuple[TestClient, dict[str, UUID], Engine],
) -> None:
    client, ids, _ = identity_api
    administrator_token = _login(client, "system_administrator.user")
    headers = _authorization(administrator_token)

    roles = client.get("/api/v1/admin/roles", headers=headers).json()
    administrator_role = next(
        role for role in roles if role["code"] == RoleCode.SYSTEM_ADMINISTRATOR.value
    )
    role_id = administrator_role["id"]

    responses = [
        client.put(
            f"/api/v1/admin/roles/{role_id}/permissions",
            headers=headers,
            json={"permission_codes": ["users:manage"]},
        ),
        client.patch(
            f"/api/v1/admin/roles/{role_id}",
            headers=headers,
            json={"is_active": False},
        ),
        client.put(
            f"/api/v1/admin/users/{ids[RoleCode.SYSTEM_ADMINISTRATOR.value]}/roles",
            headers=headers,
            json={"role_codes": []},
        ),
        client.patch(
            f"/api/v1/admin/users/{ids[RoleCode.SYSTEM_ADMINISTRATOR.value]}/activation",
            headers=headers,
            json={"is_active": False},
        ),
    ]

    assert [response.status_code for response in responses] == [409, 409, 409, 409]
    assert all(
        response.json()["error"]["code"] == "LAST_ACCESS_ADMIN_PROTECTED" for response in responses
    )
    current_roles = client.get("/api/v1/admin/roles", headers=headers).json()
    still_active_admin_role = next(role for role in current_roles if role["id"] == role_id)
    assert still_active_admin_role["is_active"] is True
    assert "roles:manage" in still_active_admin_role["permission_codes"]
    assert "permissions:manage" in still_active_admin_role["permission_codes"]


def test_password_change_invalidates_existing_tokens_and_never_stores_plaintext(
    identity_api: tuple[TestClient, dict[str, UUID], object],
) -> None:
    client, ids, engine = identity_api
    user_token = _login(client, "department_user.user")
    changed = client.post(
        "/api/v1/auth/change-password",
        headers=_authorization(user_token),
        json={"current_password": TEST_PASSWORD, "new_password": NEW_PASSWORD},
    )

    assert changed.status_code == 200
    assert client.get("/api/v1/auth/me", headers=_authorization(user_token)).status_code == 401
    assert (
        client.post(
            "/api/v1/auth/login",
            json={"username": "department_user.user", "password": TEST_PASSWORD},
        ).status_code
        == 401
    )
    assert (
        client.post(
            "/api/v1/auth/login",
            json={"username": "department_user.user", "password": NEW_PASSWORD},
        ).status_code
        == 200
    )

    with Session(engine) as session:
        user = session.get(User, ids[RoleCode.DEPARTMENT_USER.value])
        assert user is not None
        assert user.password_hash != NEW_PASSWORD
        assert verify_and_update_password(NEW_PASSWORD, user.password_hash)[0]
        assert session.scalar(
            select(AuditLog.id).where(
                AuditLog.action == "authentication.password_changed",
                AuditLog.entity_id == user.id,
            )
        )


def test_admin_reset_and_activation_revoke_user_tokens_and_are_audited(
    identity_api: tuple[TestClient, dict[str, UUID], object],
) -> None:
    client, ids, engine = identity_api
    admin_token = _login(client, "system_administrator.user")
    target_token = _login(client, "finance.user")
    reset = client.post(
        f"/api/v1/admin/users/{ids[RoleCode.FINANCE.value]}/password-reset",
        headers=_authorization(admin_token),
        json={"new_password": NEW_PASSWORD},
    )
    assert reset.status_code == 200
    assert client.get("/api/v1/auth/me", headers=_authorization(target_token)).status_code == 401

    new_token = _login(client, "finance.user", NEW_PASSWORD)
    deactivated = client.patch(
        f"/api/v1/admin/users/{ids[RoleCode.FINANCE.value]}/activation",
        headers=_authorization(admin_token),
        json={"is_active": False},
    )
    assert deactivated.status_code == 200
    assert client.get("/api/v1/auth/me", headers=_authorization(new_token)).status_code == 401
    assert (
        client.post(
            "/api/v1/auth/login",
            json={"username": "finance.user", "password": NEW_PASSWORD},
        ).status_code
        == 401
    )

    reactivated = client.patch(
        f"/api/v1/admin/users/{ids[RoleCode.FINANCE.value]}/activation",
        headers=_authorization(admin_token),
        json={"is_active": True},
    )
    assert reactivated.status_code == 200

    with Session(engine) as session:
        actions = set(
            session.scalars(
                select(AuditLog.action).where(AuditLog.entity_id == ids[RoleCode.FINANCE.value])
            )
        )
    assert "users.password_reset" in actions
    assert "users.account_activation_changed" in actions


def test_admin_can_create_user_without_exposing_or_storing_plaintext_password(
    identity_api: tuple[TestClient, dict[str, UUID], Engine],
) -> None:
    client, ids, engine = identity_api
    admin_token = _login(client, "system_administrator.user")
    response = client.post(
        "/api/v1/admin/users",
        headers=_authorization(admin_token),
        json={
            "username": "new.department.user",
            "email": "new.department.user@example.org",
            "display_name": "New Department User",
            "password": NEW_PASSWORD,
            "role_codes": [RoleCode.DEPARTMENT_USER.value],
            "department_ids": [str(ids["department_a"])],
        },
    )

    assert response.status_code == 201
    assert "password" not in response.json()
    with Session(engine) as session:
        created = session.scalar(select(User).where(User.username == "new.department.user"))
        assert created is not None
        assert created.password_hash != NEW_PASSWORD
        assert verify_and_update_password(NEW_PASSWORD, created.password_hash)[0]
        assert session.scalar(
            select(AuditLog.id).where(
                AuditLog.action == "users.account_created",
                AuditLog.actor_id == ids[RoleCode.SYSTEM_ADMINISTRATOR.value],
            )
        )


def test_department_users_can_only_read_their_own_requisitions(
    identity_api: tuple[TestClient, dict[str, UUID], object],
) -> None:
    _, ids, engine = identity_api
    with Session(engine) as session:
        requester = session.get(User, ids[RoleCode.DEPARTMENT_USER.value])
        procurement_user = session.get(User, ids[RoleCode.PROCUREMENT.value])
        assert requester is not None
        assert procurement_user is not None
        department_user = AuthenticatedUser(
            user=requester,
            role_codes=frozenset({RoleCode.DEPARTMENT_USER.value}),
            permissions=frozenset(
                permission.value for permission in ROLE_PERMISSIONS[RoleCode.DEPARTMENT_USER]
            ),
            department_ids=frozenset({ids["department_a"]}),
        )
        ensure_requisition_read_access(
            department_user,
            requester_id=requester.id,
            department_id=ids["department_a"],
            approved=False,
        )
        with pytest.raises(HTTPException) as wrong_owner:
            ensure_requisition_read_access(
                department_user,
                requester_id=procurement_user.id,
                department_id=ids["department_a"],
                approved=False,
            )
        assert wrong_owner.value.status_code == 403
        with pytest.raises(HTTPException) as wrong_department:
            ensure_requisition_read_access(
                department_user,
                requester_id=requester.id,
                department_id=ids["department_b"],
                approved=False,
            )
        assert wrong_department.value.status_code == 403

        stores_user = AuthenticatedUser(
            user=session.get(User, ids[RoleCode.STORES.value]),
            role_codes=frozenset({RoleCode.STORES.value}),
            permissions=frozenset(
                permission.value for permission in ROLE_PERMISSIONS[RoleCode.STORES]
            ),
            department_ids=frozenset(),
        )
        ensure_requisition_read_access(
            stores_user,
            requester_id=requester.id,
            department_id=ids["department_a"],
            approved=True,
        )
        with pytest.raises(HTTPException):
            ensure_requisition_read_access(
                stores_user,
                requester_id=requester.id,
                department_id=ids["department_a"],
                approved=False,
            )
        with pytest.raises(HTTPException):
            ensure_not_requester(stores_user, requester_id=stores_user.id)
