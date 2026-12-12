from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.auth import require_admin
from app.db import get_session
from app.events import create_event
from app.schemas import EventCreateRequest, EventResponse

router = APIRouter(prefix="/api/events", tags=["events"])


@router.post("", response_model=EventResponse, status_code=status.HTTP_201_CREATED)
def create(
    payload: EventCreateRequest,
    session: Session = Depends(get_session),
    _: object = Depends(require_admin),
) -> EventResponse:
    return EventResponse.model_validate(create_event(payload, session))
