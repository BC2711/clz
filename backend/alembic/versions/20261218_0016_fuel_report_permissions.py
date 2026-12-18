"""Add limited fuel stock and usage reporting permissions.

Revision ID: 20261218_0016
Revises: 20261218_0015
"""

import uuid

import sqlalchemy as sa

from alembic import op

revision = "20261218_0016"
down_revision = "20261218_0015"
branch_labels = None
depends_on = None

PERMISSIONS = {
    "fuel:stock_read": "View the fuel stock report.",
    "fuel:usage_reports_read": "View aggregate fuel issue and usage reports.",
}
GRANTS = {"procurement": "fuel:stock_read", "finance": "fuel:usage_reports_read"}


def _stable_id(kind: str, code: str) -> uuid.UUID:
    return uuid.uuid5(uuid.NAMESPACE_URL, f"clz-stores:{kind}:{code}")


def upgrade() -> None:
    connection = op.get_bind()
    for code, description in PERMISSIONS.items():
        connection.execute(
            sa.text(
                "INSERT INTO permissions (id, code, description) VALUES (:id, :code, :description) "
                "ON CONFLICT (code) DO NOTHING"
            ).bindparams(sa.bindparam("id", type_=sa.Uuid())),
            {"id": _stable_id("permission", code), "code": code, "description": description},
        )
    for role, code in GRANTS.items():
        connection.execute(
            sa.text(
                "INSERT INTO role_permissions (id, role_id, permission_id) "
                "SELECT :id, roles.id, permissions.id FROM roles, permissions "
                "WHERE roles.code = :role AND permissions.code = :code "
                "ON CONFLICT (role_id, permission_id) DO NOTHING"
            ).bindparams(sa.bindparam("id", type_=sa.Uuid())),
            {
                "id": _stable_id("role-permission", f"{role}:{code}"),
                "role": role,
                "code": code,
            },
        )


def downgrade() -> None:
    connection = op.get_bind()
    for code in PERMISSIONS:
        permission_id = _stable_id("permission", code)
        existing = connection.execute(
            sa.text("SELECT id FROM permissions WHERE code = :code").columns(id=sa.Uuid()),
            {"code": code},
        ).scalar_one_or_none()
        if existing is not None and existing != permission_id:
            raise RuntimeError("Cannot remove a pre-existing fuel report permission.")
        expected = [
            _stable_id("role-permission", f"{role}:{grant}")
            for role, grant in GRANTS.items()
            if grant == code
        ]
        grants = connection.execute(
            sa.text(
                "SELECT role_permissions.id FROM role_permissions "
                "JOIN permissions ON permissions.id = role_permissions.permission_id "
                "WHERE permissions.code = :code"
            ).columns(id=sa.Uuid()),
            {"code": code},
        ).scalars()
        if any(grant not in expected for grant in grants):
            raise RuntimeError("Cannot remove fuel report permissions assigned to custom roles.")
    for role, code in GRANTS.items():
        connection.execute(
            sa.text("DELETE FROM role_permissions WHERE id = :id").bindparams(
                sa.bindparam("id", type_=sa.Uuid())
            ),
            {"id": _stable_id("role-permission", f"{role}:{code}")},
        )
    for code in PERMISSIONS:
        connection.execute(
            sa.text("DELETE FROM permissions WHERE id = :id").bindparams(
                sa.bindparam("id", type_=sa.Uuid())
            ),
            {"id": _stable_id("permission", code)},
        )
