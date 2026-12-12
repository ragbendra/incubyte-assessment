from typing import Literal, cast

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.auth import get_clock, get_current_user
from app.clock import Clock
from app.db import get_session
from app.events import cancel_booking, list_user_bookings
from app.models import Booking, Event, User
from app.schemas import (
    BookingEventResponse,
    BookingListResponse,
    BookingResponse,
)

router = APIRouter(prefix="/api/bookings", tags=["bookings"])


def booking_response(booking: Booking, event: Event) -> BookingResponse:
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


@router.post("/{booking_id}/cancel", response_model=BookingResponse)
def cancel(
    booking_id: int,
    user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
    clock: Clock = Depends(get_clock),
) -> BookingResponse:
    booking, event = cancel_booking(session, clock, booking_id, user.id)
    return booking_response(booking, event)


@router.get("/me", response_model=BookingListResponse)
def my_bookings(
    user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> BookingListResponse:
    bookings = list_user_bookings(session, user.id)
    return BookingListResponse(
        items=[booking_response(booking, event) for booking, event in bookings]
    )
