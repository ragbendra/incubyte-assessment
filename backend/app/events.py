from datetime import datetime
from decimal import Decimal

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.clock import Clock
from app.db import violated_constraint
from app.errors import EventCodeTakenError, StartTimeNotInFutureError
from app.models import Event

_CODE_UNIQUE_CONSTRAINT = "events_code_key"


def is_upcoming(starts_at: datetime, clock: Clock) -> bool:
    return starts_at > clock.now()


def create_event(
    session: Session,
    clock: Clock,
    *,
    code: str,
    name: str,
    venue: str,
    category: str,
    starts_at: datetime,
    price: Decimal,
    seats_available: int,
) -> Event:
    if not is_upcoming(starts_at, clock):
        raise StartTimeNotInFutureError

    event = Event(
        code=code,
        name=name,
        venue=venue,
        category=category,
        starts_at=starts_at,
        price=price,
        seats_available=seats_available,
    )
    session.add(event)
    try:
        session.commit()
    except IntegrityError as error:
        session.rollback()
        if violated_constraint(error) != _CODE_UNIQUE_CONSTRAINT:
            raise
        raise EventCodeTakenError from None
    session.refresh(event)
    return event
