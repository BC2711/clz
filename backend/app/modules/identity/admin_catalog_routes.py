import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.modules.identity.dependencies import AuthenticatedUser, require_permission
from app.modules.identity.models import Permission, Role, RolePermission
from app.modules.identity.schemas import AdminPermissionResponse, AdminRoleResponse
from app.modules.identity.service import record_audit_event

router = APIRouter(prefix="/admin")
DatabaseSession = Annotated[Session, Depends(get_db)]
RoleAdministrator = Annotated[
    AuthenticatedUser, Depends(require_permission("roles:manage"))
]
PermissionAdministrator = Annotated[
    AuthenticatedUser, Depends(require_permission("permissions:manage"))
]


def _remote_address(request: Request) -> str | None:
    return request.client.host if request.client is not None else None


@router.get("/roles", response_model=list[AdminRoleResponse], name="list-admin-roles")
def list_roles(
    session: DatabaseSession,
    administrator: RoleAdministrator,
    request: Request,
) -> list[AdminRoleResponse]:
    roles = list(session.scalars(select(Role).order_by(Role.code)))
    role_ids = [role.id for role in roles]
    grants = session.execute(
        select(RolePermission.role_id, Permission.code)
        .join(Permission, Permission.id == RolePermission.permission_id)
        .where(RolePermission.role_id.in_(role_ids))
        .order_by(Permission.code)
    ).all()
    permissions_by_role: dict[uuid.UUID, list[str]] = {role_id: [] for role_id in role_ids}
    for role_id, permission_code in grants:
        permissions_by_role[role_id].append(permission_code)

    record_audit_event(
        session,
        action="roles.listed",
        entity_type="role_collection",
        entity_id=uuid.uuid4(),
        actor_id=administrator.id,
        remote_address=_remote_address(request),
        after_data={"result_count": len(roles)},
    )
    session.commit()
    return [
        AdminRoleResponse(
            id=role.id,
            code=role.code,
            name=role.name,
            description=role.description,
            is_active=role.is_active,
            permission_codes=permissions_by_role[role.id],
        )
        for role in roles
    ]


@router.get(
    "/permissions",
    response_model=list[AdminPermissionResponse],
    name="list-admin-permissions",
)
def list_permissions(
    session: DatabaseSession,
    administrator: PermissionAdministrator,
    request: Request,
) -> list[AdminPermissionResponse]:
    permissions = list(session.scalars(select(Permission).order_by(Permission.code)))
    permission_codes = [permission.code for permission in permissions]
    grants = session.execute(
        select(Permission.code, Role.code)
        .join(RolePermission, RolePermission.role_id == Role.id)
        .join(Permission, Permission.id == RolePermission.permission_id)
        .where(Permission.code.in_(permission_codes))
        .order_by(Role.code)
    ).all()
    roles_by_permission: dict[str, list[str]] = {
        permission_code: [] for permission_code in permission_codes
    }
    for permission_code, role_code in grants:
        roles_by_permission[permission_code].append(role_code)

    record_audit_event(
        session,
        action="permissions.listed",
        entity_type="permission_collection",
        entity_id=uuid.uuid4(),
        actor_id=administrator.id,
        remote_address=_remote_address(request),
        after_data={"result_count": len(permissions)},
    )
    session.commit()
    return [
        AdminPermissionResponse(
            code=permission.code,
            description=permission.description,
            role_codes=roles_by_permission[permission.code],
        )
        for permission in permissions
    ]
