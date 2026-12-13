from datetime import timedelta

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.auth import get_settings, login_user, register_user
from app.db import get_session
from app.schemas import AuthRequest, LoginResponse, RegisterRequest, UserResponse
from app.settings import Settings

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.post(
    "/register",
    response_model=UserResponse,
    status_code=status.HTTP_201_CREATED,
)
def register(
    payload: RegisterRequest, session: Session = Depends(get_session)
) -> UserResponse:
    user = register_user(
        payload.email, payload.password, session, full_name=payload.full_name
    )
    return UserResponse.model_validate(user)


@router.post("/login", response_model=LoginResponse)
def login(
    payload: AuthRequest,
    session: Session = Depends(get_session),
    settings: Settings = Depends(get_settings),
) -> LoginResponse:
    result = login_user(
        payload.email,
        payload.password,
        session,
        secret=settings.jwt_secret,
        lifetime=timedelta(minutes=settings.jwt_expires_minutes),
    )
    return LoginResponse(
        access_token=result.access_token,
        expires_in=result.expires_in,
        user=UserResponse.model_validate(result.user),
    )
