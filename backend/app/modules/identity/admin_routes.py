import uuid
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session
from sqlalchemy.orm.exc import NoResultFound

from app.core.errors import ErrorResponse
from app.db.session import get_db
from app.modules.identity.dependencies import AuthenticatedUser, require_permission
from app.modules.identity.models import Role, User, UserRole
from app.modules.identity.rbac_guard import AccessControlConflictError
from app.modules.identity.schemas import (
    ActionResponse,
    AdminUserResponse,
    CreateUserRequest,
    ReplaceDepartmentsRequest,
    ReplaceRolesRequest,
    ResetPasswordRequest,
    UserActivationRequest,
)
from app.modules.identity.service import (
    DuplicateUserError,
    InvalidUserAssignmentError,
    create_user,
    record_audit_event,
    replace_user_departments,
    replace_user_roles,
    reset_user_password,
    set_user_active,
)

router = APIRouter(prefix="/admin/users")
_manage_users = require_permission("users:manage")
_manage_roles = require_permission("roles:manage")
DatabaseSession = Annotated[Session, Depends(get_db)]
UserAdministrator = Annotated[AuthenticatedUser, Depends(_manage_users)]
RoleAdministrator = Annotated[AuthenticatedUser, Depends(_manage_roles)]


def _remote_address(request: Request) -> str | None:
    return request.client.host if request.client is not None else None


def _admin_user_response(session: Session, user: User) -> AdminUserResponse:
    role_codes = list(
        session.scalars(
            select(Role.code)
            .join(UserRole, UserRole.role_id == Role.id)
            .where(UserRole.user_id == user.id)
            .order_by(Role.code)
        )
    )
    return AdminUserResponse(
        id=user.id,
        username=user.username,
        email=user.email,
        display_name=user.display_name,
        is_active=user.is_active,
        role_codes=role_codes,
    )


@router.get(
    "",
    response_model=list[AdminUserResponse],
    name="list-users",
)
def list_users(
    session: DatabaseSession,
    administrator: UserAdministrator,
    request: Request,
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=100),
) -> list[AdminUserResponse]:
    users = list(session.scalars(select(User).order_by(User.username).offset(offset).limit(limit)))
    role_codes_by_user: dict[UUID, list[str]] = {user.id: [] for user in users}
    if users:
        assignments = session.execute(
            select(UserRole.user_id, Role.code)
            .join(Role, Role.id == UserRole.role_id)
            .where(UserRole.user_id.in_(role_codes_by_user))
            .order_by(Role.code)
        ).all()
        for user_id, role_code in assignments:
            role_codes_by_user[user_id].append(role_code)
    record_audit_event(
        session,
        action="users.listed",
        entity_type="user_collection",
        entity_id=uuid.uuid4(),
        actor_id=administrator.id,
        remote_address=_remote_address(request),
        after_data={"offset": offset, "limit": limit, "result_count": len(users)},
    )
    session.commit()
    return [
        AdminUserResponse(
            id=user.id,
            username=user.username,
            email=user.email,
            display_name=user.display_name,
            is_active=user.is_active,
            role_codes=role_codes_by_user[user.id],
        )
        for user in users
    ]


@router.post(
    "",
    response_model=AdminUserResponse,
    status_code=status.HTTP_201_CREATED,
    responses={
        403: {"model": ErrorResponse, "description": "Permission denied."},
        409: {"model": ErrorResponse, "description": "Username or email is already in use."},
        422: {"model": ErrorResponse, "description": "Role or department assignment is invalid."},
    },
    name="create-user",
)
def create_account(
    payload: CreateUserRequest,
    request: Request,
    session: DatabaseSession,
    administrator: UserAdministrator,
) -> AdminUserResponse:
    try:
        user = create_user(
            session,
            administrator_id=administrator.id,
            username=payload.username,
            email=payload.email,
            display_name=payload.display_name,
            password=payload.password.get_secret_value(),
            role_codes=payload.role_codes,
            department_ids=payload.department_ids,
            remote_address=_remote_address(request),
        )
        return _admin_user_response(session, user)
    except DuplicateUserError as error:
        raise HTTPException(
            status_code=409,
            detail={"code": "USER_ALREADY_EXISTS", "message": str(error)},
        ) from None
    except InvalidUserAssignmentError as error:
        raise HTTPException(
            status_code=422,
            detail={"code": "INVALID_USER_ASSIGNMENT", "message": str(error)},
        ) from None


@router.put(
    "/{user_id}/roles",
    response_model=ActionResponse,
    responses={
        403: {"model": ErrorResponse, "description": "Permission denied."},
        422: {"model": ErrorResponse, "description": "Role assignment is invalid."},
    },
    name="replace-user-roles",
)
def update_user_roles(
    user_id: UUID,
    payload: ReplaceRolesRequest,
    request: Request,
    session: DatabaseSession,
    administrator: RoleAdministrator,
) -> ActionResponse:
    try:
        replace_user_roles(
            session,
            administrator_id=administrator.id,
            user_id=user_id,
            role_codes=payload.role_codes,
            remote_address=_remote_address(request),
        )
    except InvalidUserAssignmentError as error:
        raise HTTPException(
            status_code=422,
            detail={"code": "INVALID_ROLE_ASSIGNMENT", "message": str(error)},
        ) from None
    except NoResultFound:
        raise HTTPException(
            status_code=404,
            detail={"code": "USER_NOT_FOUND", "message": "The user was not found."},
        ) from None
    except AccessControlConflictError as error:
        raise HTTPException(
            status_code=409,
            detail={"code": "LAST_ACCESS_ADMIN_PROTECTED", "message": str(error)},
        ) from None
    return ActionResponse(status="roles_updated")


@router.put(
    "/{user_id}/departments",
    response_model=ActionResponse,
    responses={
        403: {"model": ErrorResponse, "description": "Permission denied."},
        422: {"model": ErrorResponse, "description": "Department assignment is invalid."},
    },
    name="replace-user-departments",
)
def update_user_departments(
    user_id: UUID,
    payload: ReplaceDepartmentsRequest,
    request: Request,
    session: DatabaseSession,
    administrator: UserAdministrator,
) -> ActionResponse:
    try:
        replace_user_departments(
            session,
            administrator_id=administrator.id,
            user_id=user_id,
            department_ids=payload.department_ids,
            remote_address=_remote_address(request),
        )
    except InvalidUserAssignmentError as error:
        raise HTTPException(
            status_code=422,
            detail={"code": "INVALID_DEPARTMENT_ASSIGNMENT", "message": str(error)},
        ) from None
    except NoResultFound:
        raise HTTPException(
            status_code=404,
            detail={"code": "USER_NOT_FOUND", "message": "The user was not found."},
        ) from None
    return ActionResponse(status="departments_updated")


@router.post(
    "/{user_id}/password-reset",
    response_model=ActionResponse,
    responses={
        403: {"model": ErrorResponse, "description": "Permission denied or self-reset forbidden."},
        404: {"model": ErrorResponse, "description": "User was not found."},
    },
    name="reset-user-password",
)
def reset_password(
    user_id: UUID,
    payload: ResetPasswordRequest,
    request: Request,
    session: DatabaseSession,
    administrator: UserAdministrator,
) -> ActionResponse:
    if user_id == administrator.id:
        record_audit_event(
            session,
            action="users.password_reset_forbidden",
            entity_type="user",
            entity_id=user_id,
            actor_id=administrator.id,
            remote_address=_remote_address(request),
            after_data={"reason": "self_reset"},
        )
        session.commit()
        raise HTTPException(
            status_code=403,
            detail={
                "code": "SELF_PASSWORD_RESET_FORBIDDEN",
                "message": "Use the password change endpoint to change your own password.",
            },
        )
    try:
        reset_user_password(
            session,
            administrator_id=administrator.id,
            user_id=user_id,
            new_password=payload.new_password.get_secret_value(),
            remote_address=_remote_address(request),
        )
    except NoResultFound:
        raise HTTPException(
            status_code=404,
            detail={"code": "USER_NOT_FOUND", "message": "The user was not found."},
        ) from None
    return ActionResponse(status="password_reset")


@router.patch(
    "/{user_id}/activation",
    response_model=ActionResponse,
    responses={
        403: {"model": ErrorResponse, "description": "Permission denied."},
        404: {"model": ErrorResponse, "description": "User was not found."},
    },
    name="set-user-activation",
)
def update_user_activation(
    user_id: UUID,
    payload: UserActivationRequest,
    request: Request,
    session: DatabaseSession,
    administrator: UserAdministrator,
) -> ActionResponse:
    try:
        set_user_active(
            session,
            administrator_id=administrator.id,
            user_id=user_id,
            is_active=payload.is_active,
            remote_address=_remote_address(request),
        )
    except NoResultFound:
        raise HTTPException(
            status_code=404,
            detail={"code": "USER_NOT_FOUND", "message": "The user was not found."},
        ) from None
    except AccessControlConflictError as error:
        raise HTTPException(
            status_code=409,
            detail={"code": "LAST_ACCESS_ADMIN_PROTECTED", "message": str(error)},
        ) from None
    return ActionResponse(status="activation_updated")
