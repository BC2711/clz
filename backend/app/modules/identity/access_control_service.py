from uuid import UUID

from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.modules.identity.models import Permission, Role, RolePermission
from app.modules.identity.policies import PermissionCode
from app.modules.identity.rbac_guard import (
    AccessControlConflictError,
    ensure_administrators_remain,
    lock_administrator_permissions,
)
from app.modules.identity.service import record_audit_event

BUILTIN_PERMISSION_CODES = frozenset(permission.value for permission in PermissionCode)


class InvalidAccessControlInputError(Exception):
    pass


def create_role(
    session: Session,
    *,
    administrator_id: UUID,
    code: str,
    name: str,
    description: str | None,
    remote_address: str | None,
) -> Role:
    if session.scalar(select(Role.id).where(Role.code == code)) is not None:
        raise AccessControlConflictError("A role with this code already exists.")
    role = Role(code=code, name=name, description=description, is_active=True)
    session.add(role)
    try:
        session.flush()
    except IntegrityError:
        session.rollback()
        raise AccessControlConflictError("A role with this code already exists.") from None
    record_audit_event(
        session,
        action="roles.created",
        entity_type="role",
        entity_id=role.id,
        actor_id=administrator_id,
        remote_address=remote_address,
        after_data={
            "code": role.code,
            "name": role.name,
            "description": role.description,
            "is_active": role.is_active,
        },
    )
    session.commit()
    return role


def update_role(
    session: Session,
    *,
    administrator_id: UUID,
    role_id: UUID,
    changes: dict[str, object],
    remote_address: str | None,
) -> Role:
    lock_administrator_permissions(session)
    role = session.execute(select(Role).where(Role.id == role_id).with_for_update()).scalar_one()
    before_data = {
        "name": role.name,
        "description": role.description,
        "is_active": role.is_active,
    }
    for field, value in changes.items():
        if field == "name" and (not isinstance(value, str) or not value.strip()):
            raise InvalidAccessControlInputError("Role name must not be blank.")
        if field == "is_active" and not isinstance(value, bool):
            raise InvalidAccessControlInputError("Role activation must be a boolean.")
        setattr(role, field, value)
    try:
        ensure_administrators_remain(session)
    except AccessControlConflictError:
        session.rollback()
        raise
    record_audit_event(
        session,
        action="roles.updated",
        entity_type="role",
        entity_id=role.id,
        actor_id=administrator_id,
        remote_address=remote_address,
        before_data=before_data,
        after_data={
            "name": role.name,
            "description": role.description,
            "is_active": role.is_active,
        },
    )
    session.commit()
    return role


def replace_role_permissions(
    session: Session,
    *,
    administrator_id: UUID,
    role_id: UUID,
    permission_codes: list[str],
    remote_address: str | None,
) -> None:
    lock_administrator_permissions(session)
    role = session.execute(select(Role).where(Role.id == role_id).with_for_update()).scalar_one()
    unique_codes = set(permission_codes)
    permissions = list(
        session.scalars(select(Permission).where(Permission.code.in_(unique_codes)))
    ) if unique_codes else []
    if len(permissions) != len(unique_codes):
        raise InvalidAccessControlInputError("One or more permission codes do not exist.")
    before_codes = sorted(
        session.scalars(
            select(Permission.code)
            .join(RolePermission, RolePermission.permission_id == Permission.id)
            .where(RolePermission.role_id == role.id)
        )
    )
    session.execute(delete(RolePermission).where(RolePermission.role_id == role.id))
    session.add_all(
        RolePermission(role_id=role.id, permission_id=permission.id)
        for permission in permissions
    )
    try:
        ensure_administrators_remain(session)
    except AccessControlConflictError:
        session.rollback()
        raise
    record_audit_event(
        session,
        action="roles.permissions_replaced",
        entity_type="role",
        entity_id=role.id,
        actor_id=administrator_id,
        remote_address=remote_address,
        before_data={"permission_codes": before_codes},
        after_data={"permission_codes": sorted(unique_codes)},
    )
    session.commit()


def create_permission(
    session: Session,
    *,
    administrator_id: UUID,
    code: str,
    description: str | None,
    remote_address: str | None,
) -> Permission:
    if session.scalar(select(Permission.id).where(Permission.code == code)) is not None:
        raise AccessControlConflictError("A permission with this code already exists.")
    permission = Permission(code=code, description=description)
    session.add(permission)
    try:
        session.flush()
    except IntegrityError:
        session.rollback()
        raise AccessControlConflictError(
            "A permission with this code already exists."
        ) from None
    record_audit_event(
        session,
        action="permissions.created",
        entity_type="permission",
        entity_id=permission.id,
        actor_id=administrator_id,
        remote_address=remote_address,
        after_data={"code": permission.code, "description": permission.description},
    )
    session.commit()
    return permission


def update_permission(
    session: Session,
    *,
    administrator_id: UUID,
    code: str,
    description: str | None,
    remote_address: str | None,
) -> Permission:
    permission = session.execute(
        select(Permission).where(Permission.code == code).with_for_update()
    ).scalar_one()
    before_data = {"description": permission.description}
    permission.description = description
    record_audit_event(
        session,
        action="permissions.updated",
        entity_type="permission",
        entity_id=permission.id,
        actor_id=administrator_id,
        remote_address=remote_address,
        before_data=before_data,
        after_data={"description": permission.description},
    )
    session.commit()
    return permission


def delete_permission(
    session: Session,
    *,
    administrator_id: UUID,
    code: str,
    remote_address: str | None,
) -> None:
    lock_administrator_permissions(session)
    permission = session.execute(
        select(Permission).where(Permission.code == code).with_for_update()
    ).scalar_one()
    if code in BUILTIN_PERMISSION_CODES:
        raise AccessControlConflictError("Built-in permissions cannot be deleted.")
    assignment_exists = session.scalar(
        select(RolePermission.id).where(RolePermission.permission_id == permission.id).limit(1)
    )
    if assignment_exists is not None:
        raise AccessControlConflictError(
            "Remove this permission from all roles before deleting it."
        )
    before_data = {"code": permission.code, "description": permission.description}
    permission_id = permission.id
    session.delete(permission)
    session.flush()
    record_audit_event(
        session,
        action="permissions.deleted",
        entity_type="permission",
        entity_id=permission_id,
        actor_id=administrator_id,
        remote_address=remote_address,
        before_data=before_data,
    )
    session.commit()
