from decimal import Decimal
from typing import Annotated, Literal, cast

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.auth import get_clock, get_current_user, require_admin
from app.clock import Clock
from app.db import get_session
from app.events import (
    add_seats,
    book_event,
    create_event,
    delete_event,
    search_events,
    update_event,
)
from app.models import User
from app.schemas import (
    AddSeatsRequest,
    BookingCreateRequest,
    BookingEventResponse,
    BookingResponse,
    EventCreateRequest,
    EventListResponse,
    EventResponse,
    EventSearchQuery,
    EventUpdateRequest,
)

router = APIRouter(prefix="/api/events", tags=["events"])


@router.get(
    "", response_model=EventListResponse, dependencies=[Depends(get_current_user)]
)
def list_upcoming(
    session: Session = Depends(get_session),
    clock: Clock = Depends(get_clock),
) -> EventListResponse:
    events = search_events(session, clock)
    return EventListResponse(
        items=[EventResponse.model_validate(event) for event in events]
    )


@router.get(
    "/search",
    response_model=EventListResponse,
    dependencies=[Depends(get_current_user)],
)
def search(
    filters: Annotated[EventSearchQuery, Query()],
    session: Session = Depends(get_session),
    clock: Clock = Depends(get_clock),
) -> EventListResponse:
    events = search_events(
        session,
        clock,
        q=filters.q,
        name=filters.name,
        venue=filters.venue,
        category=filters.category,
        date_from=filters.date_from,
        date_to=filters.date_to,
        price_min=Decimal(filters.price_min) if filters.price_min is not None else None,
        price_max=Decimal(filters.price_max) if filters.price_max is not None else None,
    )
    return EventListResponse(
        items=[EventResponse.model_validate(event) for event in events]
    )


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


@router.put(
    "/{event_id}",
    response_model=EventResponse,
    dependencies=[Depends(require_admin)],
)
def replace(
    event_id: int,
    payload: EventUpdateRequest,
    session: Session = Depends(get_session),
    clock: Clock = Depends(get_clock),
) -> EventResponse:
    event = update_event(
        session,
        clock,
        event_id,
        code=payload.code,
        name=payload.name,
        venue=payload.venue,
        category=payload.category,
        starts_at=payload.starts_at,
        price=Decimal(payload.price),
    )
    return EventResponse.model_validate(event)


@router.delete(
    "/{event_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_admin)],
)
def delete(event_id: int, session: Session = Depends(get_session)) -> None:
    delete_event(session, event_id)


@router.post(
    "/{event_id}/add-seats",
    response_model=EventResponse,
    dependencies=[Depends(require_admin)],
)
def add_event_seats(
    event_id: int,
    payload: AddSeatsRequest,
    session: Session = Depends(get_session),
    clock: Clock = Depends(get_clock),
) -> EventResponse:
    event = add_seats(session, clock, event_id, payload.seats)
    return EventResponse.model_validate(event)


@router.post(
    "/{event_id}/book",
    response_model=BookingResponse,
    status_code=status.HTTP_201_CREATED,
)
def book(
    event_id: int,
    payload: BookingCreateRequest,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
    clock: Clock = Depends(get_clock),
) -> BookingResponse:
    booking, event = book_event(session, clock, event_id, user.id, payload.tickets)
    return BookingResponse(
        id=booking.id,
        event=BookingEventResponse(
            id=event.id,
            name=event.name,
            venue=event.venue,
            starts_at=event.starts_at,
        ),
        tickets=booking.tickets,
        total_price=booking.total_price,
        booked_at=booking.booked_at,
        status=cast(Literal["confirmed", "cancelled"], booking.status),
    )
