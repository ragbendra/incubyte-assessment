from datetime import UTC, datetime, timedelta

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerifyMismatchError
from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jwt.exceptions import InvalidTokenError
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db import get_session
from app.errors import ApiError
from app.models import User
from app.schemas import AuthRequest, LoginResponse, UserResponse

password_hasher = PasswordHasher()
bearer_scheme = HTTPBearer(auto_error=False)
token_lifetime = timedelta(minutes=60)


def register_user(payload: AuthRequest, session: Session) -> User:
    user = User(email=payload.email, password_hash=password_hasher.hash(payload.password))
    session.add(user)
    try:
        session.commit()
    except IntegrityError:
        session.rollback()
        raise ApiError(409, "EMAIL_TAKEN", "Email is already registered") from None
    session.refresh(user)
    return user


def login_user(payload: AuthRequest, session: Session, secret: str) -> LoginResponse:
    user = session.scalar(select(User).where(User.email == payload.email))
    if user is None or not password_matches(payload.password, user.password_hash):
        raise ApiError(401, "INVALID_CREDENTIALS", "Invalid email or password")

    expires_at = datetime.now(UTC) + token_lifetime
    access_token = jwt.encode(
        {"sub": str(user.id), "exp": expires_at}, secret, algorithm="HS256"
    )
    return LoginResponse(
        access_token=access_token,
        expires_in=int(token_lifetime.total_seconds()),
        user=UserResponse.model_validate(user),
    )


def password_matches(password: str, password_hash: str) -> bool:
    try:
        return password_hasher.verify(password_hash, password)
    except (InvalidHashError, VerifyMismatchError):
        return False


def get_current_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    session: Session = Depends(get_session),
) -> User:
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise unauthenticated()
    try:
        payload = jwt.decode(
            credentials.credentials,
            request.app.state.settings.jwt_secret,
            algorithms=["HS256"],
            options={"require": ["sub", "exp"]},
        )
        user_id = int(payload["sub"])
    except (InvalidTokenError, KeyError, TypeError, ValueError):
        raise unauthenticated() from None

    user = session.get(User, user_id)
    if user is None:
        raise unauthenticated()
    return user


def require_admin(user: User = Depends(get_current_user)) -> User:
    if user.role != "admin":
        raise ApiError(403, "FORBIDDEN", "Admin access is required")
    return user


def unauthenticated() -> ApiError:
    return ApiError(401, "UNAUTHENTICATED", "Authentication is required")
