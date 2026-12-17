import hashlib
import logging
import uuid
from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.modules.identity.models import (
    Department,
    Permission,
    Role,
    RolePermission,
    User,
    UserDepartment,
    UserRole,
)
from app.modules.identity.rbac_guard import (
    AccessControlConflictError,
    ensure_administrators_remain,
    lock_administrator_permissions,
)
from app.modules.identity.security import (
    hash_password,
    verify_and_update_password,
    verify_dummy_password,
)
from app.modules.platform.models import AuditLog
from app.modules.platform.notification_service import notify_for_audit_event

logger = logging.getLogger(__name__)


class InvalidCredentialsError(Exception):
    pass


class InvalidCurrentPasswordError(Exception):
    pass


class DuplicateUserError(Exception):
    pass


class InvalidUserAssignmentError(Exception):
    pass


def record_audit_event(
    session: Session,
    *,
    action: str,
    entity_type: str,
    entity_id: UUID,
    actor_id: UUID | None,
    remote_address: str | None,
    before_data: dict[str, object] | None = None,
    after_data: dict[str, object] | None = None,
    module: str | None = None,
    request_metadata: dict[str, object] | None = None,
) -> None:
    session.add(
        AuditLog(
            actor_id=actor_id,
            created_by_id=actor_id,
            action=action,
            module=module or action.partition(".")[0],
            entity_type=entity_type,
            entity_id=entity_id,
            remote_address=remote_address,
            before_data=before_data,
            after_data=after_data,
            request_metadata=(
                request_metadata
                if request_metadata is not None
                else session.info.get("audit_request_metadata")
            ),
        )
    )
    notify_for_audit_event(
        session,
        action=action,
        entity_type=entity_type,
        entity_id=entity_id,
        after_data=after_data,
    )


def _record_failed_login(
    session: Session,
    *,
    username: str,
    user: User | None,
    remote_address: str | None,
) -> None:
    username_digest = hashlib.sha256(username.strip().casefold().encode("utf-8")).hexdigest()
    record_audit_event(
        session,
        action="authentication.login_failed",
        entity_type="user" if user is not None else "authentication_attempt",
        entity_id=user.id if user is not None else uuid.uuid4(),
        actor_id=None,
        remote_address=remote_address,
        after_data={"outcome": "failure", "username_digest": username_digest},
    )


def authenticate_user(
    session: Session,
    *,
    username: str,
    password: str,
    remote_address: str | None,
) -> User:
    normalized_username = username.strip()
    normalized_identifier = normalized_username.lower()
    user = session.execute(
        select(User)
        .where(
            or_(
                func.lower(User.username) == normalized_identifier,
                func.lower(User.email) == normalized_identifier,
            )
        )
        .with_for_update()
    ).scalar_one_or_none()

    if user is None:
        verify_dummy_password(password)
        _record_failed_login(
            session,
            username=normalized_username,
            user=None,
            remote_address=remote_address,
        )
        session.commit()
        raise InvalidCredentialsError

    valid_password, updated_hash = verify_and_update_password(password, user.password_hash)
    if not valid_password or not user.is_active:
        if not valid_password:
            logger.warning("Password verification failed for user id %s.", user.id)
        _record_failed_login(
            session,
            username=normalized_username,
            user=user,
            remote_address=remote_address,
        )
        session.commit()
        raise InvalidCredentialsError

    if updated_hash is not None:
        user.password_hash = updated_hash
    now = datetime.now(UTC)
    user.last_login_at = now
    record_audit_event(
        session,
        action="authentication.login_succeeded",
        entity_type="user",
        entity_id=user.id,
        actor_id=user.id,
        remote_address=remote_address,
        after_data={"outcome": "success"},
    )
    session.commit()
    return user


def change_password(
    session: Session,
    *,
    user_id: UUID,
    current_password: str,
    new_password: str,
    remote_address: str | None,
) -> None:
    user = session.execute(select(User).where(User.id == user_id).with_for_update()).scalar_one()
    valid_password, _ = verify_and_update_password(current_password, user.password_hash)
    if not valid_password:
        record_audit_event(
            session,
            action="authentication.password_change_failed",
            entity_type="user",
            entity_id=user.id,
            actor_id=user.id,
            remote_address=remote_address,
            after_data={"outcome": "failure"},
        )
        session.commit()
        raise InvalidCurrentPasswordError

    previous_version = user.auth_version
    user.password_hash = hash_password(new_password)
    user.auth_version += 1
    user.updated_by_id = user.id
    record_audit_event(
        session,
        action="authentication.password_changed",
        entity_type="user",
        entity_id=user.id,
        actor_id=user.id,
        remote_address=remote_address,
        before_data={"auth_version": previous_version},
        after_data={"auth_version": user.auth_version},
    )
    session.commit()


def reset_user_password(
    session: Session,
    *,
    administrator_id: UUID,
    user_id: UUID,
    new_password: str,
    remote_address: str | None,
) -> None:
    user = session.execute(select(User).where(User.id == user_id).with_for_update()).scalar_one()
    previous_version = user.auth_version
    user.password_hash = hash_password(new_password)
    user.auth_version += 1
    user.updated_by_id = administrator_id
    record_audit_event(
        session,
        action="users.password_reset",
        entity_type="user",
        entity_id=user.id,
        actor_id=administrator_id,
        remote_address=remote_address,
        before_data={"auth_version": previous_version},
        after_data={"auth_version": user.auth_version},
    )
    session.commit()


def set_user_active(
    session: Session,
    *,
    administrator_id: UUID,
    user_id: UUID,
    is_active: bool,
    remote_address: str | None,
) -> bool:
    user = session.execute(select(User).where(User.id == user_id).with_for_update()).scalar_one()
    changed = user.is_active != is_active
    if changed:
        if not is_active:
            lock_administrator_permissions(session)
        previous_version = user.auth_version
        user.is_active = is_active
        user.auth_version += 1
        user.updated_by_id = administrator_id
        if not is_active:
            try:
                ensure_administrators_remain(session)
            except AccessControlConflictError:
                session.rollback()
                raise
        record_audit_event(
            session,
            action="users.account_activation_changed",
            entity_type="user",
            entity_id=user.id,
            actor_id=administrator_id,
            remote_address=remote_address,
            before_data={"is_active": not is_active, "auth_version": previous_version},
            after_data={"is_active": is_active, "auth_version": user.auth_version},
        )
        session.commit()
    return changed


def _validated_roles(session: Session, role_codes: list[str]) -> list[Role]:
    unique_codes = set(role_codes)
    roles = (
        list(
            session.scalars(
                select(Role).where(Role.code.in_(unique_codes), Role.is_active.is_(True))
            )
        )
        if unique_codes
        else []
    )
    if len(roles) != len(unique_codes):
        raise InvalidUserAssignmentError("One or more role codes are unknown or inactive.")
    return roles


def _validated_departments(session: Session, department_ids: list[UUID]) -> list[Department]:
    unique_ids = set(department_ids)
    departments = (
        list(
            session.scalars(
                select(Department).where(
                    Department.id.in_(unique_ids),
                    Department.is_active.is_(True),
                )
            )
        )
        if unique_ids
        else []
    )
    if len(departments) != len(unique_ids):
        raise InvalidUserAssignmentError(
            "One or more department identifiers are unknown or inactive."
        )
    return departments


def _permissions_for_roles(session: Session, role_ids: set[UUID]) -> list[str]:
    if not role_ids:
        return []
    return sorted(
        session.scalars(
            select(Permission.code)
            .join(RolePermission, RolePermission.permission_id == Permission.id)
            .where(RolePermission.role_id.in_(role_ids))
        )
    )


def create_user(
    session: Session,
    *,
    administrator_id: UUID,
    username: str,
    email: str | None,
    display_name: str,
    password: str,
    role_codes: list[str],
    department_ids: list[UUID],
    remote_address: str | None,
) -> User:
    normalized_username = username.strip()
    normalized_email = email.strip() if email else None
    username_exists = session.scalar(
        select(User.id).where(func.lower(User.username) == normalized_username.lower())
    )
    email_exists = (
        session.scalar(select(User.id).where(func.lower(User.email) == normalized_email.lower()))
        if normalized_email
        else None
    )
    if username_exists or email_exists:
        raise DuplicateUserError("The username or email address is already in use.")

    roles = _validated_roles(session, role_codes)
    departments = _validated_departments(session, department_ids)
    user = User(
        username=normalized_username,
        email=normalized_email,
        display_name=display_name.strip(),
        password_hash=hash_password(password),
        is_active=True,
        auth_version=0,
        created_by_id=administrator_id,
        updated_by_id=administrator_id,
    )
    session.add(user)
    try:
        session.flush()
        session.add_all([UserRole(user_id=user.id, role_id=role.id) for role in roles])
        session.add_all(
            [
                UserDepartment(user_id=user.id, department_id=department.id)
                for department in departments
            ]
        )
        record_audit_event(
            session,
            action="users.account_created",
            entity_type="user",
            entity_id=user.id,
            actor_id=administrator_id,
            remote_address=remote_address,
            after_data={
                "username": user.username,
                "role_codes": sorted(role.code for role in roles),
                "permission_codes": _permissions_for_roles(session, {role.id for role in roles}),
                "department_ids": [str(department.id) for department in departments],
            },
        )
        session.commit()
    except IntegrityError:
        session.rollback()
        duplicate_username = session.scalar(
            select(User.id).where(func.lower(User.username) == normalized_username.lower())
        )
        duplicate_email = (
            session.scalar(
                select(User.id).where(func.lower(User.email) == normalized_email.lower())
            )
            if normalized_email
            else None
        )
        if duplicate_username or duplicate_email:
            raise DuplicateUserError("The username or email address is already in use.") from None
        raise
    return user


def replace_user_roles(
    session: Session,
    *,
    administrator_id: UUID,
    user_id: UUID,
    role_codes: list[str],
    remote_address: str | None,
) -> None:
    user = session.execute(select(User).where(User.id == user_id).with_for_update()).scalar_one()
    lock_administrator_permissions(session)
    roles = _validated_roles(session, role_codes)
    role_ids = {role.id for role in roles}
    existing = list(session.scalars(select(UserRole).where(UserRole.user_id == user_id)))
    before_codes = sorted(
        session.scalars(
            select(Role.code)
            .join(UserRole, UserRole.role_id == Role.id)
            .where(UserRole.user_id == user_id)
        )
    )
    existing_role_ids = {association.role_id for association in existing}
    before_permissions = _permissions_for_roles(session, existing_role_ids)
    after_permissions = _permissions_for_roles(session, role_ids)
    for association in existing:
        if association.role_id not in role_ids:
            session.delete(association)
    session.add_all(
        [
            UserRole(user_id=user_id, role_id=role.id)
            for role in roles
            if role.id not in existing_role_ids
        ]
    )
    user.auth_version += 1
    user.updated_by_id = administrator_id
    try:
        ensure_administrators_remain(session)
    except AccessControlConflictError:
        session.rollback()
        raise
    record_audit_event(
        session,
        action="users.roles_changed",
        entity_type="user",
        entity_id=user_id,
        actor_id=administrator_id,
        remote_address=remote_address,
        before_data={
            "role_codes": before_codes,
            "permission_codes": before_permissions,
        },
        after_data={
            "role_codes": sorted(role.code for role in roles),
            "permission_codes": after_permissions,
        },
    )
    session.commit()


def replace_user_departments(
    session: Session,
    *,
    administrator_id: UUID,
    user_id: UUID,
    department_ids: list[UUID],
    remote_address: str | None,
) -> None:
    user = session.execute(select(User).where(User.id == user_id).with_for_update()).scalar_one()
    departments = _validated_departments(session, department_ids)
    department_id_set = {department.id for department in departments}
    existing = list(
        session.scalars(select(UserDepartment).where(UserDepartment.user_id == user_id))
    )
    before_ids = sorted(str(association.department_id) for association in existing)
    for association in existing:
        if association.department_id not in department_id_set:
            session.delete(association)
    existing_ids = {association.department_id for association in existing}
    session.add_all(
        [
            UserDepartment(user_id=user_id, department_id=department.id)
            for department in departments
            if department.id not in existing_ids
        ]
    )
    user.auth_version += 1
    user.updated_by_id = administrator_id
    record_audit_event(
        session,
        action="users.departments_changed",
        entity_type="user",
        entity_id=user_id,
        actor_id=administrator_id,
        remote_address=remote_address,
        before_data={"department_ids": before_ids},
        after_data={"department_ids": sorted(str(value) for value in department_id_set)},
    )
    session.commit()
