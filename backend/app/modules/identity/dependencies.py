from collections.abc import Callable
from dataclasses import dataclass
from typing import Annotated
from uuid import UUID

import jwt
from fastapi import Depends, HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.modules.identity.models import (
    Department,
    Permission,
    Role,
    RolePermission,
    User,
    UserDepartment,
    UserRole,
)
from app.modules.identity.security import JWT_ALGORITHM, JWT_ISSUER, get_jwt_signing_key
from app.modules.identity.service import record_audit_event

_bearer_auth = HTTPBearer(auto_error=False)


@dataclass(frozen=True)
class AuthenticatedUser:
    user: User
    role_codes: frozenset[str]
    permissions: frozenset[str]
    department_ids: frozenset[UUID]

    @property
    def id(self) -> UUID:
        return self.user.id

    def has_permission(self, permission_code: str) -> bool:
        return permission_code in self.permissions


def _unauthorized() -> HTTPException:
    return HTTPException(
        status_code=401,
        detail={"code": "AUTHENTICATION_REQUIRED", "message": "Valid authentication is required."},
        headers={"WWW-Authenticate": "Bearer"},
    )


def get_current_user(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer_auth)],
    session: Annotated[Session, Depends(get_db)],
) -> AuthenticatedUser:
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise _unauthorized()

    try:
        claims = jwt.decode(
            credentials.credentials,
            get_jwt_signing_key(),
            algorithms=[JWT_ALGORITHM],
            issuer=JWT_ISSUER,
            options={"require": ["exp", "iat", "sub", "jti", "ver"]},
        )
        user_id = UUID(claims["sub"])
        token_version = claims["ver"]
        if not isinstance(token_version, int) or isinstance(token_version, bool):
            raise ValueError("Invalid token version.")
    except (jwt.InvalidTokenError, KeyError, TypeError, ValueError):
        raise _unauthorized() from None

    user = session.execute(select(User).where(User.id == user_id)).scalar_one_or_none()
    if user is None or not user.is_active or user.auth_version != token_version:
        raise _unauthorized()

    role_codes = frozenset(
        session.scalars(
            select(Role.code)
            .join(UserRole, UserRole.role_id == Role.id)
            .where(UserRole.user_id == user_id, Role.is_active.is_(True))
        )
    )
    permissions = frozenset(
        session.scalars(
            select(Permission.code)
            .join(RolePermission, RolePermission.permission_id == Permission.id)
            .join(Role, Role.id == RolePermission.role_id)
            .join(UserRole, UserRole.role_id == Role.id)
            .where(UserRole.user_id == user_id, Role.is_active.is_(True))
        )
    )
    department_ids = frozenset(
        session.scalars(
            select(UserDepartment.department_id)
            .join(Department, Department.id == UserDepartment.department_id)
            .where(UserDepartment.user_id == user_id, Department.is_active.is_(True))
        )
    )
    return AuthenticatedUser(
        user=user,
        role_codes=role_codes,
        permissions=permissions,
        department_ids=department_ids,
    )


CurrentUserDependency = Annotated[AuthenticatedUser, Depends(get_current_user)]


def require_permission(permission_code: str) -> Callable[..., AuthenticatedUser]:
    def dependency(
        current_user: CurrentUserDependency,
        session: Annotated[Session, Depends(get_db)],
        request: Request,
    ) -> AuthenticatedUser:
        if not current_user.has_permission(permission_code):
            record_audit_event(
                session,
                action="authorization.permission_denied",
                entity_type="user",
                entity_id=current_user.id,
                actor_id=current_user.id,
                remote_address=request.client.host if request.client else None,
                after_data={"permission": permission_code},
            )
            session.commit()
            raise HTTPException(
                status_code=403,
                detail={
                    "code": "PERMISSION_DENIED",
                    "message": "You do not have permission to perform this action.",
                },
            )
        return current_user

    return dependency


def require_any_permission(*permission_codes: str) -> Callable[..., AuthenticatedUser]:
    def dependency(
        current_user: CurrentUserDependency,
        session: Annotated[Session, Depends(get_db)],
        request: Request,
    ) -> AuthenticatedUser:
        if not any(current_user.has_permission(code) for code in permission_codes):
            record_audit_event(
                session,
                action="authorization.permission_denied",
                entity_type="user",
                entity_id=current_user.id,
                actor_id=current_user.id,
                remote_address=request.client.host if request.client else None,
                after_data={"permissions": list(permission_codes)},
            )
            session.commit()
            raise HTTPException(
                status_code=403,
                detail={
                    "code": "PERMISSION_DENIED",
                    "message": "You do not have permission to perform this action.",
                },
            )
        return current_user

    return dependency


def require_department_membership(
    department_id: UUID,
    current_user: CurrentUserDependency,
    session: Annotated[Session, Depends(get_db)],
    request: Request,
) -> AuthenticatedUser:
    if (
        not current_user.has_permission("departments:manage")
        and department_id not in current_user.department_ids
    ):
        record_audit_event(
            session,
            action="authorization.department_access_denied",
            entity_type="department",
            entity_id=department_id,
            actor_id=current_user.id,
            remote_address=request.client.host if request.client else None,
            after_data={"user_id": str(current_user.id)},
        )
        session.commit()
        raise HTTPException(
            status_code=403,
            detail={
                "code": "DEPARTMENT_ACCESS_DENIED",
                "message": "You are not assigned to this department.",
            },
        )
    return current_user


def require_department_catalog_access(
    department_id: UUID,
    current_user: CurrentUserDependency,
    session: Annotated[Session, Depends(get_db)],
    request: Request,
) -> AuthenticatedUser:
    if not current_user.has_permission("department_catalog:read"):
        record_audit_event(
            session,
            action="authorization.permission_denied",
            entity_type="department",
            entity_id=department_id,
            actor_id=current_user.id,
            remote_address=request.client.host if request.client else None,
            after_data={"permission": "department_catalog:read"},
        )
        session.commit()
        raise HTTPException(
            status_code=403,
            detail={
                "code": "PERMISSION_DENIED",
                "message": "You do not have permission to perform this action.",
            },
        )
    if (
        not current_user.has_permission("departments:manage")
        and department_id not in current_user.department_ids
    ):
        record_audit_event(
            session,
            action="authorization.department_access_denied",
            entity_type="department",
            entity_id=department_id,
            actor_id=current_user.id,
            remote_address=request.client.host if request.client else None,
            after_data={"user_id": str(current_user.id)},
        )
        session.commit()
        raise HTTPException(
            status_code=403,
            detail={
                "code": "DEPARTMENT_ACCESS_DENIED",
                "message": "You are not assigned to this department.",
            },
        )
    return current_user


def ensure_requisition_read_access(
    current_user: AuthenticatedUser,
    *,
    requester_id: UUID,
    department_id: UUID,
    approved: bool,
) -> None:
    if current_user.has_permission("requisitions:read"):
        return
    if current_user.has_permission("requisitions:read_approved") and approved:
        return
    if (
        current_user.has_permission("requisitions:read_own")
        and requester_id == current_user.id
        and department_id in current_user.department_ids
    ):
        return
    raise HTTPException(
        status_code=403,
        detail={
            "code": "REQUISITION_ACCESS_DENIED",
            "message": "You are not allowed to view this requisition.",
        },
    )


def ensure_not_requester(
    current_user: AuthenticatedUser,
    *,
    requester_id: UUID,
) -> None:
    if requester_id == current_user.id:
        raise HTTPException(
            status_code=403,
            detail={
                "code": "SELF_APPROVAL_FORBIDDEN",
                "message": "A user cannot approve their own requisition.",
            },
        )
