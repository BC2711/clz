from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from app.core.errors import ErrorResponse
from app.db.session import get_db
from app.modules.identity.dependencies import AuthenticatedUser, get_current_user
from app.modules.identity.schemas import (
    ActionResponse,
    ChangePasswordRequest,
    LoginRequest,
    TokenResponse,
    UserResponse,
)
from app.modules.identity.security import create_access_token, get_jwt_signing_key
from app.modules.identity.service import (
    InvalidCredentialsError,
    InvalidCurrentPasswordError,
    authenticate_user,
    change_password,
)

router = APIRouter(prefix="/auth")
DatabaseSession = Annotated[Session, Depends(get_db)]
CurrentUser = Annotated[AuthenticatedUser, Depends(get_current_user)]


def _remote_address(request: Request) -> str | None:
    return request.client.host if request.client is not None else None


@router.post(
    "/login",
    response_model=TokenResponse,
    responses={401: {"model": ErrorResponse, "description": "Invalid credentials."}},
    name="login",
)
def login(
    payload: LoginRequest,
    request: Request,
    session: DatabaseSession,
) -> TokenResponse:
    get_jwt_signing_key()
    try:
        user = authenticate_user(
            session,
            username=payload.username,
            password=payload.password.get_secret_value(),
            remote_address=_remote_address(request),
        )
    except InvalidCredentialsError:
        raise HTTPException(
            status_code=401,
            detail={"code": "INVALID_CREDENTIALS", "message": "Username or password is invalid."},
            headers={"WWW-Authenticate": "Bearer"},
        ) from None

    token, expires_at = create_access_token(user)
    return TokenResponse(access_token=token, expires_at=expires_at)


@router.get(
    "/me",
    response_model=UserResponse,
    responses={401: {"model": ErrorResponse, "description": "Authentication is required."}},
    name="current-user",
)
def current_user(
    authenticated: CurrentUser,
) -> UserResponse:
    user = authenticated.user
    return UserResponse(
        id=user.id,
        username=user.username,
        email=user.email,
        display_name=user.display_name,
        is_active=user.is_active,
        role_codes=sorted(authenticated.role_codes),
        permissions=sorted(authenticated.permissions),
        department_ids=sorted(authenticated.department_ids),
    )


@router.post(
    "/change-password",
    response_model=ActionResponse,
    responses={
        400: {"model": ErrorResponse, "description": "Current password is incorrect."},
        401: {"model": ErrorResponse, "description": "Authentication is required."},
    },
    name="change-password",
)
def change_current_password(
    payload: ChangePasswordRequest,
    request: Request,
    authenticated: CurrentUser,
    session: DatabaseSession,
) -> ActionResponse:
    try:
        change_password(
            session,
            user_id=authenticated.id,
            current_password=payload.current_password.get_secret_value(),
            new_password=payload.new_password.get_secret_value(),
            remote_address=_remote_address(request),
        )
    except InvalidCurrentPasswordError:
        raise HTTPException(
            status_code=400,
            detail={
                "code": "CURRENT_PASSWORD_INVALID",
                "message": "The current password is incorrect.",
            },
        ) from None
    return ActionResponse(status="password_changed")
