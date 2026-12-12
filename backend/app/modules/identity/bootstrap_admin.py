import argparse
from getpass import getpass

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db.session import get_engine
from app.modules.identity.models import Role, User, UserRole
from app.modules.identity.policies import RoleCode
from app.modules.identity.security import hash_password
from app.modules.identity.service import record_audit_event


def main() -> None:
    parser = argparse.ArgumentParser(description="Provision the first CLZ system administrator.")
    parser.add_argument("--username", required=True)
    parser.add_argument("--email")
    parser.add_argument("--display-name", required=True)
    arguments = parser.parse_args()

    password = getpass("Administrator password (minimum 12 characters): ")
    confirmation = getpass("Confirm administrator password: ")
    if password != confirmation:
        parser.error("The entered passwords do not match.")
    if len(password) < 12:
        parser.error("The password must contain at least 12 characters.")
    if len(password) > 128:
        parser.error("The password must contain no more than 128 characters.")

    with Session(get_engine()) as session:
        administrator_role = session.execute(
            select(Role).where(
                Role.code == RoleCode.SYSTEM_ADMINISTRATOR.value,
                Role.is_active.is_(True),
            )
        ).scalar_one_or_none()
        if administrator_role is None:
            parser.error("System Administrator role is missing; apply Alembic migrations first.")

        existing_administrator = session.scalar(
            select(User.id)
            .join(UserRole, UserRole.user_id == User.id)
            .where(
                UserRole.role_id == administrator_role.id,
                User.is_active.is_(True),
            )
        )
        if existing_administrator is not None:
            parser.error("An active System Administrator already exists.")

        username = arguments.username.strip()
        display_name = arguments.display_name.strip()
        email = arguments.email.strip() if arguments.email else None
        if not username or not display_name:
            parser.error("Username and display name must not be blank.")
        duplicate_user = session.scalar(
            select(User.id).where(func.lower(User.username) == username.lower())
        )
        duplicate_email = (
            session.scalar(select(User.id).where(func.lower(User.email) == email.lower()))
            if email
            else None
        )
        if duplicate_user or duplicate_email:
            parser.error("The username or email address is already in use.")

        user = User(
            username=username,
            email=email,
            display_name=display_name,
            password_hash=hash_password(password),
            is_active=True,
        )
        session.add(user)
        session.flush()
        session.add(UserRole(user_id=user.id, role_id=administrator_role.id))
        record_audit_event(
            session,
            action="users.bootstrap_administrator_created",
            entity_type="user",
            entity_id=user.id,
            actor_id=None,
            remote_address=None,
            after_data={"username": user.username},
        )
        session.commit()

    print(f"System Administrator account {username!r} created.")


if __name__ == "__main__":
    main()
