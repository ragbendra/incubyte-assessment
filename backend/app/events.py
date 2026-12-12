from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.errors import ApiError
from app.models import Event
from app.schemas import EventCreateRequest


def create_event(payload: EventCreateRequest, session: Session) -> Event:
    event = Event(
        code=payload.code,
        name=payload.name,
        venue=payload.venue,
        category=payload.category,
        starts_at=payload.starts_at,
        price=payload.decimal_price,
        seats_available=payload.seats_available,
    )
    session.add(event)
    try:
        session.commit()
    except IntegrityError:
        session.rollback()
        raise ApiError(409, "EVENT_CODE_TAKEN", "Event code is already in use") from None
    session.refresh(event)
    return event
