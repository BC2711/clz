import secrets
import uuid
from datetime import UTC, datetime, timedelta

import jwt
from pwdlib import PasswordHash
from pwdlib.exceptions import PwdlibError
from pydantic import SecretStr

from app.core.config import get_settings
from app.modules.identity.models import User

JWT_ISSUER = "clz-stores-api"
JWT_ALGORITHM = "HS256"
_PASSWORD_HASH = PasswordHash.recommended()
_DUMMY_PASSWORD_HASH = _PASSWORD_HASH.hash(secrets.token_urlsafe(32))


def hash_password(password: str) -> str:
    return _PASSWORD_HASH.hash(password)


def verify_and_update_password(password: str, encoded_hash: str) -> tuple[bool, str | None]:
    try:
        return _PASSWORD_HASH.verify_and_update(password, encoded_hash)
    except PwdlibError:
        return False, None


def verify_dummy_password(password: str) -> None:
    _PASSWORD_HASH.verify(password, _DUMMY_PASSWORD_HASH)


def get_jwt_signing_key() -> str:
    key: SecretStr | None = get_settings().jwt_secret_key
    if key is None:
        raise RuntimeError("JWT_SECRET_KEY must be configured before authentication is used.")
    return key.get_secret_value()


def create_access_token(user: User) -> tuple[str, datetime]:
    now = datetime.now(UTC)
    expires_at = now + timedelta(minutes=get_settings().access_token_expire_minutes)
    claims = {
        "sub": str(user.id),
        "ver": user.auth_version,
        "iat": int(now.timestamp()),
        "exp": int(expires_at.timestamp()),
        "jti": str(uuid.uuid4()),
        "iss": JWT_ISSUER,
    }
    token = jwt.encode(claims, get_jwt_signing_key(), algorithm=JWT_ALGORITHM)
    return token, expires_at
