from decimal import Decimal

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.auth import get_clock, require_admin
from app.clock import Clock
from app.db import get_session
from app.events import create_event
from app.schemas import EventCreateRequest, EventResponse

router = APIRouter(prefix="/api/events", tags=["events"])


@router.post(
    "",
    response_model=EventResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_admin)],
)
def create(
    payload: EventCreateRequest,
    session: Session = Depends(get_session),
    clock: Clock = Depends(get_clock),
) -> EventResponse:
    event = create_event(
        session,
        clock,
        code=payload.code,
        name=payload.name,
        venue=payload.venue,
        category=payload.category,
        starts_at=payload.starts_at,
        price=Decimal(payload.price),
        seats_available=payload.seats_available,
    )
    return EventResponse.model_validate(event)
