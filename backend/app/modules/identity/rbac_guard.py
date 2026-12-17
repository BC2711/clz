from sqlalchemy import select
from sqlalchemy.orm import Session

from app.modules.identity.models import Permission, Role, RolePermission, User, UserRole

ADMIN_ACCESS_CODES = ("roles:manage", "permissions:manage")


class AccessControlConflictError(Exception):
    pass


def lock_administrator_permissions(session: Session) -> None:
    list(
        session.scalars(
            select(Permission.id)
            .where(Permission.code.in_(ADMIN_ACCESS_CODES))
            .with_for_update()
        )
    )


def ensure_administrators_remain(session: Session) -> None:
    session.flush()
    for permission_code in ADMIN_ACCESS_CODES:
        active_administrator = session.scalar(
            select(User.id)
            .join(UserRole, UserRole.user_id == User.id)
            .join(Role, Role.id == UserRole.role_id)
            .join(RolePermission, RolePermission.role_id == Role.id)
            .join(Permission, Permission.id == RolePermission.permission_id)
            .where(
                User.is_active.is_(True),
                Role.is_active.is_(True),
                Permission.code == permission_code,
            )
            .limit(1)
        )
        if active_administrator is None:
            raise AccessControlConflictError(
                f"The change would leave no active user with {permission_code}."
            )
