from decimal import Decimal
from typing import Annotated

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.auth import get_clock, get_current_user, require_admin
from app.clock import Clock
from app.db import get_session
from app.events import create_event, search_events
from app.schemas import (
    EventCreateRequest,
    EventListResponse,
    EventResponse,
    EventSearchQuery,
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
