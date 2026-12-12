from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from typing import cast

from sqlalchemy import exists, or_, select, update
from sqlalchemy.engine import CursorResult
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.clock import Clock
from app.db import violated_constraint
from app.errors import (
    AlreadyCancelledError,
    EventCodeTakenError,
    EventStartedError,
    HasBookingsError,
    InsufficientSeatsError,
    NotFoundError,
    StartTimeNotInFutureError,
)
from app.models import Booking, Event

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


def event_or_not_found(session: Session, event_id: int) -> Event:
    event = session.get(Event, event_id)
    if event is None:
        raise NotFoundError
    return event


def update_event(
    session: Session,
    clock: Clock,
    event_id: int,
    *,
    code: str,
    name: str,
    venue: str,
    category: str,
    starts_at: datetime,
    price: Decimal,
) -> Event:
    event = event_or_not_found(session, event_id)
    if not is_upcoming(event.starts_at, clock):
        raise EventStartedError
    if not is_upcoming(starts_at, clock):
        raise StartTimeNotInFutureError
    event.code = code
    event.name = name
    event.venue = venue
    event.category = category
    event.starts_at = starts_at
    event.price = price
    try:
        session.commit()
    except IntegrityError as error:
        session.rollback()
        if violated_constraint(error) != _CODE_UNIQUE_CONSTRAINT:
            raise
        raise EventCodeTakenError from None
    session.refresh(event)
    return event


def delete_event(session: Session, event_id: int) -> None:
    event = event_or_not_found(session, event_id)
    has_bookings = session.scalar(select(exists().where(Booking.event_id == event.id)))
    if has_bookings:
        raise HasBookingsError
    session.delete(event)
    session.commit()


def add_seats(session: Session, clock: Clock, event_id: int, seats: int) -> Event:
    event = event_or_not_found(session, event_id)
    if not is_upcoming(event.starts_at, clock):
        raise EventStartedError
    session.execute(
        update(Event)
        .where(Event.id == event.id)
        .values(seats_available=Event.seats_available + seats)
    )
    session.commit()
    session.refresh(event)
    return event


def book_event(
    session: Session, clock: Clock, event_id: int, user_id: int, tickets: int
) -> tuple[Booking, Event]:
    event = event_or_not_found(session, event_id)
    if not is_upcoming(event.starts_at, clock):
        raise EventStartedError

    seat_update = cast(
        CursorResult[object],
        session.execute(
            update(Event)
            .where(Event.id == event.id, Event.seats_available >= tickets)
            .values(seats_available=Event.seats_available - tickets)
        ),
    )
    if seat_update.rowcount != 1:
        session.rollback()
        current_event = event_or_not_found(session, event_id)
        raise InsufficientSeatsError(current_event.seats_available)

    booking = Booking(
        user_id=user_id,
        event_id=event.id,
        tickets=tickets,
        total_price=event.price * tickets,
        booked_at=clock.now(),
        status="confirmed",
    )
    session.add(booking)
    session.commit()
    session.refresh(booking)
    session.refresh(event)
    return booking, event


def cancel_booking(
    session: Session, clock: Clock, booking_id: int, user_id: int
) -> tuple[Booking, Event]:
    booking = session.scalar(
        select(Booking).where(Booking.id == booking_id, Booking.user_id == user_id)
    )
    if booking is None:
        raise NotFoundError
    event = event_or_not_found(session, booking.event_id)
    if not is_upcoming(event.starts_at, clock):
        raise EventStartedError

    cancellation = cast(
        CursorResult[object],
        session.execute(
            update(Booking)
            .where(Booking.id == booking.id, Booking.status == "confirmed")
            .values(status="cancelled")
        ),
    )
    if cancellation.rowcount != 1:
        session.rollback()
        raise AlreadyCancelledError
    session.execute(
        update(Event)
        .where(Event.id == event.id)
        .values(seats_available=Event.seats_available + booking.tickets)
    )
    session.commit()
    session.refresh(booking)
    session.refresh(event)
    return booking, event


def list_user_bookings(session: Session, user_id: int) -> list[tuple[Booking, Event]]:
    statement = (
        select(Booking, Event)
        .join(Event, Booking.event_id == Event.id)
        .where(Booking.user_id == user_id)
        .order_by(Booking.booked_at.desc(), Booking.id.desc())
    )
    return [(booking, event) for booking, event in session.execute(statement)]
