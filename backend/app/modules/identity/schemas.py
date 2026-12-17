import re
from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, SecretStr, field_validator


class LoginRequest(BaseModel):
    username: str = Field(min_length=1, max_length=320)
    password: SecretStr = Field(min_length=1, max_length=256)

    @field_validator("username")
    @classmethod
    def reject_blank_username(cls, value: str) -> str:
        normalized = value.strip()
        if not normalized:
            raise ValueError("Enter a username or email address.")
        return normalized


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_at: datetime


class ChangePasswordRequest(BaseModel):
    current_password: SecretStr = Field(max_length=256)
    new_password: SecretStr = Field(min_length=12, max_length=128)


class ResetPasswordRequest(BaseModel):
    new_password: SecretStr = Field(min_length=12, max_length=128)


class UserActivationRequest(BaseModel):
    is_active: bool


class ReplaceRolesRequest(BaseModel):
    role_codes: list[str] = Field(max_length=20)


class ReplaceDepartmentsRequest(BaseModel):
    department_ids: list[UUID] = Field(max_length=100)


class CreateUserRequest(BaseModel):
    username: str = Field(min_length=1, max_length=100)
    email: str | None = Field(default=None, max_length=320)
    display_name: str = Field(min_length=1, max_length=200)
    password: SecretStr = Field(min_length=12, max_length=128)
    role_codes: list[str] = Field(default_factory=list, max_length=20)
    department_ids: list[UUID] = Field(default_factory=list, max_length=100)

    @field_validator("username", "display_name")
    @classmethod
    def reject_blank_values(cls, value: str) -> str:
        normalized = value.strip()
        if not normalized:
            raise ValueError("This value must not be blank.")
        return normalized

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str | None) -> str | None:
        normalized = value.strip() if value else None
        return normalized or None


class UserResponse(BaseModel):
    id: UUID
    username: str
    email: str | None
    display_name: str
    is_active: bool
    role_codes: list[str]
    permissions: list[str]
    department_ids: list[UUID]


class AdminUserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    username: str
    email: str | None
    display_name: str
    is_active: bool
    role_codes: list[str] = Field(default_factory=list)


class DepartmentResponse(BaseModel):
    id: UUID
    code: str
    name: str


class AdminRoleResponse(BaseModel):
    id: UUID
    code: str
    name: str
    description: str | None
    is_active: bool
    permission_codes: list[str]


class AdminPermissionResponse(BaseModel):
    code: str
    description: str | None
    role_codes: list[str]
    is_builtin: bool


class AdminRoleCreate(BaseModel):
    code: str = Field(min_length=1, max_length=100)
    name: str = Field(min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=2000)

    @field_validator("code")
    @classmethod
    def validate_role_code(cls, value: str) -> str:
        normalized = value.strip().lower()
        if not re.fullmatch(r"[a-z][a-z0-9_]*", normalized):
            raise ValueError("Role codes must use lowercase letters, digits, and underscores.")
        return normalized

    @field_validator("name")
    @classmethod
    def normalize_role_name(cls, value: str) -> str:
        normalized = value.strip()
        if not normalized:
            raise ValueError("Role name must not be blank.")
        return normalized


class AdminRoleUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=2000)
    is_active: bool | None = None

    @field_validator("name")
    @classmethod
    def normalize_role_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        normalized = value.strip()
        if not normalized:
            raise ValueError("Role name must not be blank.")
        return normalized


class ReplaceRolePermissionsRequest(BaseModel):
    permission_codes: list[str] = Field(max_length=150)


class AdminPermissionCreate(BaseModel):
    code: str = Field(min_length=1, max_length=150)
    description: str | None = Field(default=None, max_length=2000)

    @field_validator("code")
    @classmethod
    def validate_permission_code(cls, value: str) -> str:
        normalized = value.strip().lower()
        if not re.fullmatch(r"[a-z][a-z0-9_]*(?::[a-z][a-z0-9_]*)?", normalized):
            raise ValueError(
                "Permission codes must use lowercase namespace:action format."
            )
        return normalized


class AdminPermissionUpdate(BaseModel):
    description: str | None = Field(default=None, max_length=2000)


class ActionResponse(BaseModel):
    status: str
