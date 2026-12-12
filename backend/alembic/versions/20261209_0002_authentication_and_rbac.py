"""Add authentication fields and seed the initial roles and permissions.

Revision ID: 20261209_0002
Revises: 20261209_0001
"""

import uuid
from datetime import UTC, datetime

import sqlalchemy as sa

from alembic import op

revision = "20261209_0002"
down_revision = "20261209_0001"
branch_labels = None
depends_on = None

ROLE_CODES = (
    "stores",
    "procurement",
    "finance",
    "department_user",
    "system_administrator",
)

PERMISSION_GRANTS = {
    "stores": (
        "inventory:read",
        "inventory:manage",
        "goods_receiving:manage",
        "requisitions:read_approved",
        "stock_issues:post",
        "stock_returns:manage",
        "stock_transfers:manage",
        "stocktakes:manage",
        "stock_reports:read",
    ),
    "procurement": (
        "requisitions:read",
        "requisitions:review",
        "low_stock:read",
        "purchase_requests:manage",
        "suppliers:read",
        "supplier_quotations:manage",
        "purchase_orders:manage",
        "purchase_orders:read_outstanding",
    ),
    "finance": (
        "expenditure_requests:read",
        "expenditure_requests:review",
        "finance_reports:read",
    ),
    "department_user": (
        "department_catalog:read",
        "inventory:search",
        "requisitions:create",
        "requisitions:read_own",
    ),
    "system_administrator": (
        "department_catalog:read",
        "users:manage",
        "roles:manage",
        "departments:manage",
        "permissions:manage",
        "settings:manage",
        "backups:manage",
        "audit_logs:read",
        "audit_logs:export",
    ),
}

ROLE_NAMES = {
    "stores": "Stores",
    "procurement": "Procurement",
    "finance": "Finance",
    "department_user": "Department User",
    "system_administrator": "System Administrator",
}

PERMISSION_DESCRIPTIONS = {
    "inventory:read": "View inventory records.",
    "inventory:search": "Search stock items.",
    "inventory:manage": "Create and update inventory master records.",
    "goods_receiving:manage": "Manage goods receiving.",
    "requisitions:read": "View departmental requisitions.",
    "requisitions:read_approved": "View approved requisitions for issuing.",
    "requisitions:review": "Approve or reject departmental requisitions.",
    "requisitions:create": "Submit departmental requisitions.",
    "requisitions:read_own": "View requisitions submitted by the current user.",
    "stock_issues:post": "Physically issue stock against approved requisitions.",
    "stock_returns:manage": "Manage stock returns.",
    "stock_transfers:manage": "Manage stock transfers.",
    "stocktakes:manage": "Manage stocktakes.",
    "stock_reports:read": "View stock reports.",
    "low_stock:read": "View low-stock items.",
    "purchase_requests:manage": "Prepare purchase requests.",
    "suppliers:read": "View suppliers.",
    "supplier_quotations:manage": "Manage supplier quotations.",
    "purchase_orders:manage": "Manage purchase orders.",
    "purchase_orders:read_outstanding": "Monitor outstanding purchase orders.",
    "expenditure_requests:read": "View purchasing expenditure requests.",
    "expenditure_requests:review": "Approve or reject purchasing expenditure.",
    "finance_reports:read": "View finance reports.",
    "department_catalog:read": "View permitted department information.",
    "users:manage": "Create and administer user accounts.",
    "roles:manage": "Assign predefined roles to users.",
    "departments:manage": "Manage departments.",
    "permissions:manage": "Manage permissions.",
    "settings:manage": "Manage system settings.",
    "backups:manage": "Manage database backups.",
    "audit_logs:read": "View audit records.",
    "audit_logs:export": "Export audit records.",
}


def _stable_id(kind: str, code: str) -> uuid.UUID:
    return uuid.uuid5(uuid.NAMESPACE_URL, f"clz-stores:{kind}:{code}")


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("auth_version", sa.Integer(), server_default="0", nullable=False),
    )
    op.add_column("users", sa.Column("last_login_at", sa.DateTime(timezone=True), nullable=True))
    op.create_check_constraint(
        "auth_version_nonnegative",
        "users",
        "auth_version >= 0",
    )

    seeded_at = datetime.now(UTC)
    role_ids = {code: _stable_id("role", code) for code in ROLE_CODES}
    permission_codes = sorted({code for grants in PERMISSION_GRANTS.values() for code in grants})
    permission_ids = {code: _stable_id("permission", code) for code in permission_codes}

    roles = sa.table(
        "roles",
        sa.column("id", sa.Uuid()),
        sa.column("code", sa.String()),
        sa.column("name", sa.String()),
        sa.column("description", sa.Text()),
        sa.column("is_active", sa.Boolean()),
        sa.column("created_at", sa.DateTime(timezone=True)),
        sa.column("updated_at", sa.DateTime(timezone=True)),
    )
    op.bulk_insert(
        roles,
        [
            {
                "id": role_ids[code],
                "code": code,
                "name": ROLE_NAMES[code],
                "description": f"Initial CLZ {ROLE_NAMES[code]} role.",
                "is_active": True,
                "created_at": seeded_at,
                "updated_at": seeded_at,
            }
            for code in ROLE_CODES
        ],
    )

    permissions = sa.table(
        "permissions",
        sa.column("id", sa.Uuid()),
        sa.column("code", sa.String()),
        sa.column("description", sa.Text()),
        sa.column("created_at", sa.DateTime(timezone=True)),
        sa.column("updated_at", sa.DateTime(timezone=True)),
    )
    op.bulk_insert(
        permissions,
        [
            {
                "id": permission_ids[code],
                "code": code,
                "description": PERMISSION_DESCRIPTIONS[code],
                "created_at": seeded_at,
                "updated_at": seeded_at,
            }
            for code in permission_codes
        ],
    )

    role_permissions = sa.table(
        "role_permissions",
        sa.column("id", sa.Uuid()),
        sa.column("role_id", sa.Uuid()),
        sa.column("permission_id", sa.Uuid()),
    )
    op.bulk_insert(
        role_permissions,
        [
            {
                "id": _stable_id("role-permission", f"{role_code}:{permission_code}"),
                "role_id": role_ids[role_code],
                "permission_id": permission_ids[permission_code],
            }
            for role_code, grants in PERMISSION_GRANTS.items()
            for permission_code in grants
        ],
    )


def downgrade() -> None:
    role_ids = [_stable_id("role", code) for code in ROLE_CODES]
    permission_codes = sorted({code for grants in PERMISSION_GRANTS.values() for code in grants})
    permission_ids = [_stable_id("permission", code) for code in permission_codes]

    user_roles = sa.table(
        "user_roles",
        sa.column("role_id", sa.Uuid()),
    )
    role_permissions = sa.table(
        "role_permissions",
        sa.column("role_id", sa.Uuid()),
    )
    roles = sa.table(
        "roles",
        sa.column("id", sa.Uuid()),
    )
    permissions = sa.table(
        "permissions",
        sa.column("id", sa.Uuid()),
    )
    op.execute(user_roles.delete().where(user_roles.c.role_id.in_(role_ids)))
    op.execute(role_permissions.delete().where(role_permissions.c.role_id.in_(role_ids)))
    op.execute(permissions.delete().where(permissions.c.id.in_(permission_ids)))
    op.execute(roles.delete().where(roles.c.id.in_(role_ids)))

    op.drop_constraint("auth_version_nonnegative", "users", type_="check")
    op.drop_column("users", "last_login_at")
    op.drop_column("users", "auth_version")
