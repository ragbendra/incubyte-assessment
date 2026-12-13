from dataclasses import dataclass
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

from app.clock import Clock
from app.db import get_session, violated_constraint
from app.errors import (
    EmailTakenError,
    ForbiddenError,
    InvalidCredentialsError,
    UnauthenticatedError,
)
from app.models import User
from app.settings import Settings

password_hasher = PasswordHasher()
bearer_scheme = HTTPBearer(auto_error=False)

# Verified when the email is unknown, so both login failures cost the same time.
_DUMMY_PASSWORD_HASH = password_hasher.hash("dummy-password-for-timing")
_EMAIL_UNIQUE_CONSTRAINT = "users_email_key"


@dataclass(frozen=True)
class Login:
    access_token: str
    expires_in: int
    user: User


def register_user(
    email: str, password: str, session: Session, *, full_name: str = ""
) -> User:
    user = User(
        email=email,
        password_hash=password_hasher.hash(password),
        full_name=full_name,
    )
    session.add(user)
    try:
        session.commit()
    except IntegrityError as error:
        session.rollback()
        if violated_constraint(error) != _EMAIL_UNIQUE_CONSTRAINT:
            raise
        raise EmailTakenError from None
    session.refresh(user)
    return user


def login_user(
    email: str,
    password: str,
    session: Session,
    *,
    secret: str,
    lifetime: timedelta,
) -> Login:
    user = session.scalar(select(User).where(User.email == email))
    password_hash = user.password_hash if user is not None else _DUMMY_PASSWORD_HASH
    password_is_correct: bool
    try:
        password_is_correct = password_hasher.verify(password_hash, password)
    except (InvalidHashError, VerifyMismatchError):
        password_is_correct = False
    if user is None or not password_is_correct:
        raise InvalidCredentialsError

    access_token = jwt.encode(
        {"sub": str(user.id), "exp": datetime.now(UTC) + lifetime},
        secret,
        algorithm="HS256",
    )
    return Login(
        access_token=access_token,
        expires_in=int(lifetime.total_seconds()),
        user=user,
    )


def get_settings(request: Request) -> Settings:
    settings: Settings = request.app.state.settings
    return settings


def get_clock(request: Request) -> Clock:
    clock: Clock = request.app.state.clock
    return clock


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    settings: Settings = Depends(get_settings),
    session: Session = Depends(get_session),
) -> User:
    if credentials is None:
        raise UnauthenticatedError
    try:
        payload = jwt.decode(
            credentials.credentials,
            settings.jwt_secret,
            algorithms=["HS256"],
            options={"require": ["sub", "exp"]},
        )
        user_id = int(payload["sub"])
    except (InvalidTokenError, KeyError, TypeError, ValueError):
        raise UnauthenticatedError from None

    user = session.get(User, user_id)
    if user is None:
        raise UnauthenticatedError
    return user


def require_admin(user: User = Depends(get_current_user)) -> User:
    if user.role != "admin":
        raise ForbiddenError
    return user
