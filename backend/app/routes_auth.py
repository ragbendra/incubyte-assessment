from fastapi import APIRouter, Depends, Request, status
from sqlalchemy.orm import Session

from app.auth import login_user, register_user
from app.db import get_session
from app.schemas import AuthRequest, LoginResponse, UserResponse

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.post("/register", response_model=UserResponse, status_code=status.HTTP_201_CREATED)
def register(payload: AuthRequest, session: Session = Depends(get_session)) -> UserResponse:
    return UserResponse.model_validate(register_user(payload, session))


@router.post("/login", response_model=LoginResponse)
def login(
    payload: AuthRequest,
    request: Request,
    session: Session = Depends(get_session),
) -> LoginResponse:
    return login_user(payload, session, request.app.state.settings.jwt_secret)
