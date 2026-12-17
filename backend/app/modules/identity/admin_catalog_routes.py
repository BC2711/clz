import uuid
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session
from sqlalchemy.orm.exc import NoResultFound

from app.core.errors import ErrorResponse
from app.db.session import get_db
from app.modules.identity.access_control_service import (
    BUILTIN_PERMISSION_CODES,
    InvalidAccessControlInputError,
    create_permission,
    create_role,
    delete_permission,
    replace_role_permissions,
    update_permission,
    update_role,
)
from app.modules.identity.dependencies import (
    AuthenticatedUser,
    require_any_permission,
    require_permission,
)
from app.modules.identity.models import Permission, Role, RolePermission
from app.modules.identity.rbac_guard import AccessControlConflictError
from app.modules.identity.schemas import (
    ActionResponse,
    AdminPermissionCreate,
    AdminPermissionResponse,
    AdminPermissionUpdate,
    AdminRoleCreate,
    AdminRoleResponse,
    AdminRoleUpdate,
    ReplaceRolePermissionsRequest,
)
from app.modules.identity.service import record_audit_event

router = APIRouter(prefix="/admin")
DatabaseSession = Annotated[Session, Depends(get_db)]
RoleAdministrator = Annotated[
    AuthenticatedUser, Depends(require_permission("roles:manage"))
]
RoleCatalogReader = Annotated[
    AuthenticatedUser,
    Depends(require_any_permission("roles:manage", "users:manage")),
]
PermissionAdministrator = Annotated[
    AuthenticatedUser, Depends(require_permission("permissions:manage"))
]


def _remote_address(request: Request) -> str | None:
    return request.client.host if request.client is not None else None


@router.get("/roles", response_model=list[AdminRoleResponse], name="list-admin-roles")
def list_roles(
    session: DatabaseSession,
    administrator: RoleCatalogReader,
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
            is_builtin=permission.code in BUILTIN_PERMISSION_CODES,
        )
        for permission in permissions
    ]


@router.post(
    "/roles",
    response_model=AdminRoleResponse,
    status_code=status.HTTP_201_CREATED,
    responses={403: {"model": ErrorResponse}, 409: {"model": ErrorResponse}},
    name="create-admin-role",
)
def create_admin_role(
    payload: AdminRoleCreate,
    session: DatabaseSession,
    administrator: RoleAdministrator,
    request: Request,
) -> AdminRoleResponse:
    try:
        role = create_role(
            session,
            administrator_id=administrator.id,
            code=payload.code,
            name=payload.name,
            description=payload.description,
            remote_address=_remote_address(request),
        )
    except AccessControlConflictError as error:
        raise HTTPException(
            status_code=409,
            detail={"code": "ROLE_ALREADY_EXISTS", "message": str(error)},
        ) from None
    return AdminRoleResponse(
        id=role.id,
        code=role.code,
        name=role.name,
        description=role.description,
        is_active=role.is_active,
        permission_codes=[],
    )


@router.patch(
    "/roles/{role_id}",
    response_model=ActionResponse,
    responses={
        403: {"model": ErrorResponse},
        404: {"model": ErrorResponse},
        409: {"model": ErrorResponse},
    },
    name="update-admin-role",
)
def update_admin_role(
    role_id: UUID,
    payload: AdminRoleUpdate,
    session: DatabaseSession,
    administrator: RoleAdministrator,
    request: Request,
) -> ActionResponse:
    changes = payload.model_dump(exclude_unset=True)
    if not changes:
        raise HTTPException(
            status_code=422,
            detail={"code": "EMPTY_ROLE_UPDATE", "message": "Provide at least one role field."},
        )
    try:
        update_role(
            session,
            administrator_id=administrator.id,
            role_id=role_id,
            changes=changes,
            remote_address=_remote_address(request),
        )
    except NoResultFound:
        raise HTTPException(
            status_code=404,
            detail={"code": "ROLE_NOT_FOUND", "message": "The role was not found."},
        ) from None
    except InvalidAccessControlInputError as error:
        raise HTTPException(
            status_code=422,
            detail={"code": "INVALID_ROLE_UPDATE", "message": str(error)},
        ) from None
    except AccessControlConflictError as error:
        raise HTTPException(
            status_code=409,
            detail={"code": "LAST_ACCESS_ADMIN_PROTECTED", "message": str(error)},
        ) from None
    return ActionResponse(status="role_updated")


@router.put(
    "/roles/{role_id}/permissions",
    response_model=ActionResponse,
    responses={
        403: {"model": ErrorResponse},
        404: {"model": ErrorResponse},
        409: {"model": ErrorResponse},
        422: {"model": ErrorResponse},
    },
    name="replace-admin-role-permissions",
)
def update_admin_role_permissions(
    role_id: UUID,
    payload: ReplaceRolePermissionsRequest,
    session: DatabaseSession,
    administrator: PermissionAdministrator,
    request: Request,
) -> ActionResponse:
    try:
        replace_role_permissions(
            session,
            administrator_id=administrator.id,
            role_id=role_id,
            permission_codes=payload.permission_codes,
            remote_address=_remote_address(request),
        )
    except NoResultFound:
        raise HTTPException(
            status_code=404,
            detail={"code": "ROLE_NOT_FOUND", "message": "The role was not found."},
        ) from None
    except InvalidAccessControlInputError as error:
        raise HTTPException(
            status_code=422,
            detail={"code": "INVALID_PERMISSION_ASSIGNMENT", "message": str(error)},
        ) from None
    except AccessControlConflictError as error:
        raise HTTPException(
            status_code=409,
            detail={"code": "LAST_ACCESS_ADMIN_PROTECTED", "message": str(error)},
        ) from None
    return ActionResponse(status="role_permissions_updated")


@router.post(
    "/permissions",
    response_model=AdminPermissionResponse,
    status_code=status.HTTP_201_CREATED,
    responses={403: {"model": ErrorResponse}, 409: {"model": ErrorResponse}},
    name="create-admin-permission",
)
def create_admin_permission(
    payload: AdminPermissionCreate,
    session: DatabaseSession,
    administrator: PermissionAdministrator,
    request: Request,
) -> AdminPermissionResponse:
    try:
        permission = create_permission(
            session,
            administrator_id=administrator.id,
            code=payload.code,
            description=payload.description,
            remote_address=_remote_address(request),
        )
    except AccessControlConflictError as error:
        raise HTTPException(
            status_code=409,
            detail={"code": "PERMISSION_ALREADY_EXISTS", "message": str(error)},
        ) from None
    return AdminPermissionResponse(
        code=permission.code,
        description=permission.description,
        role_codes=[],
        is_builtin=False,
    )


@router.patch(
    "/permissions/{permission_code}",
    response_model=ActionResponse,
    responses={403: {"model": ErrorResponse}, 404: {"model": ErrorResponse}},
    name="update-admin-permission",
)
def update_admin_permission(
    permission_code: str,
    payload: AdminPermissionUpdate,
    session: DatabaseSession,
    administrator: PermissionAdministrator,
    request: Request,
) -> ActionResponse:
    if "description" not in payload.model_fields_set:
        raise HTTPException(
            status_code=422,
            detail={
                "code": "EMPTY_PERMISSION_UPDATE",
                "message": "Provide a permission description field.",
            },
        )
    try:
        update_permission(
            session,
            administrator_id=administrator.id,
            code=permission_code,
            description=payload.description,
            remote_address=_remote_address(request),
        )
    except NoResultFound:
        raise HTTPException(
            status_code=404,
            detail={"code": "PERMISSION_NOT_FOUND", "message": "The permission was not found."},
        ) from None
    return ActionResponse(status="permission_updated")


@router.delete(
    "/permissions/{permission_code}",
    response_model=ActionResponse,
    responses={
        403: {"model": ErrorResponse},
        404: {"model": ErrorResponse},
        409: {"model": ErrorResponse},
    },
    name="delete-admin-permission",
)
def delete_admin_permission(
    permission_code: str,
    session: DatabaseSession,
    administrator: PermissionAdministrator,
    request: Request,
) -> ActionResponse:
    try:
        delete_permission(
            session,
            administrator_id=administrator.id,
            code=permission_code,
            remote_address=_remote_address(request),
        )
    except NoResultFound:
        raise HTTPException(
            status_code=404,
            detail={"code": "PERMISSION_NOT_FOUND", "message": "The permission was not found."},
        ) from None
    except AccessControlConflictError as error:
        raise HTTPException(
            status_code=409,
            detail={"code": "PERMISSION_IN_USE", "message": str(error)},
        ) from None
    return ActionResponse(status="permission_deleted")
