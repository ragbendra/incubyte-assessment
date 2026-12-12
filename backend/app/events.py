from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal

from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.clock import Clock
from app.db import violated_constraint
from app.errors import EventCodeTakenError, StartTimeNotInFutureError
from app.models import Event

_CODE_UNIQUE_CONSTRAINT = "events_code_key"


def is_upcoming(starts_at: datetime, clock: Clock) -> bool:
    return starts_at > clock.now()


def escaped_contains(value: str) -> str:
    return (
        "%" + value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
    )


def search_events(
    session: Session,
    clock: Clock,
    *,
    q: str | None = None,
    name: str | None = None,
    venue: str | None = None,
    category: str | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    price_min: Decimal | None = None,
    price_max: Decimal | None = None,
) -> list[Event]:
    statement = select(Event).where(Event.starts_at > clock.now())
    if q:
        pattern = escaped_contains(q)
        statement = statement.where(
            or_(
                Event.name.ilike(pattern, escape="\\"),
                Event.venue.ilike(pattern, escape="\\"),
            )
        )
    if name:
        statement = statement.where(
            Event.name.ilike(escaped_contains(name), escape="\\")
        )
    if venue:
        statement = statement.where(
            Event.venue.ilike(escaped_contains(venue), escape="\\")
        )
    if category is not None:
        statement = statement.where(Event.category == category)
    if date_from is not None:
        statement = statement.where(
            Event.starts_at >= datetime.combine(date_from, time.min, tzinfo=UTC)
        )
    if date_to is not None:
        statement = statement.where(
            Event.starts_at
            < datetime.combine(date_to + timedelta(days=1), time.min, tzinfo=UTC)
        )
    if price_min is not None:
        statement = statement.where(Event.price >= price_min)
    if price_max is not None:
        statement = statement.where(Event.price <= price_max)
    statement = statement.order_by(Event.starts_at, Event.id)
    return list(session.scalars(statement))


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
