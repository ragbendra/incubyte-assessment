from datetime import timedelta

import pytest
from conftest import FIXED_NOW, Api
from httpx import Response


def event_payload(**changes: object) -> dict[str, object]:
    payload: dict[str, object] = {
        "code": "EVT-001",
        "name": "Evening performance",
        "venue": "Almanac Hall",
        "category": "concert",
        "starts_at": "2026-06-02T20:00:00+00:00",
        "price": "34.00",
        "seats_available": 10,
    }
    payload.update(changes)
    return payload


def create_event(
    api: Api, headers: dict[str, str] | None = None, **changes: object
) -> int:
    response = api.client.post(
        "/api/events",
        headers=headers or api.authorization(api.admin_token()),
        json=event_payload(**changes),
    )
    assert response.status_code == 201
    event_id: int = response.json()["id"]
    return event_id


def book(api: Api, event_id: int, token: str, tickets: int) -> Response:
    response: Response = api.client.post(
        f"/api/events/{event_id}/book",
        headers=api.authorization(token),
        json={"tickets": tickets},
    )
    return response


def test_user_books_tickets_and_seats_drop(api: Api) -> None:
    event_id = create_event(api)
    _, token = api.user_token()

    response = book(api, event_id, token, 2)

    assert response.status_code == 201
    assert response.json() == {
        "id": 1,
        "event": {
            "id": event_id,
            "name": "Evening performance",
            "venue": "Almanac Hall",
            "starts_at": "2026-06-02T20:00:00+00:00",
        },
        "tickets": 2,
        "total_price": "68.00",
        "booked_at": FIXED_NOW.isoformat(),
        "status": "confirmed",
    }
    assert (
        api.scalar("SELECT seats_available FROM events WHERE id = :id", id=event_id)
        == 8
    )


def test_booking_uses_the_price_at_booking_time_with_exact_decimals(api: Api) -> None:
    event_id = create_event(api, price="0.10", seats_available=3)
    _, token = api.user_token()

    response = book(api, event_id, token, 3)

    assert response.status_code == 201
    assert response.json()["total_price"] == "0.30"
    assert (
        api.scalar("SELECT seats_available FROM events WHERE id = :id", id=event_id)
        == 0
    )


def test_booking_one_ticket_or_exactly_all_remaining_tickets_succeeds(api: Api) -> None:
    event_id = create_event(api, seats_available=3)
    _, token = api.user_token()

    first = book(api, event_id, token, 1)
    remaining = book(api, event_id, token, 2)

    assert first.status_code == 201
    assert remaining.status_code == 201
    assert (
        api.scalar("SELECT seats_available FROM events WHERE id = :id", id=event_id)
        == 0
    )


@pytest.mark.parametrize(
    "body",
    [
        {},
        {"tickets": 0},
        {"tickets": -1},
        {"tickets": 2.5},
        {"tickets": "2"},
        {"tickets": True},
        {"tickets": None},
    ],
)
def test_booking_rejects_invalid_tickets_without_changing_state(
    api: Api, body: dict[str, object]
) -> None:
    event_id = create_event(api)
    _, token = api.user_token()

    response = api.client.post(
        f"/api/events/{event_id}/book",
        headers=api.authorization(token),
        json=body,
    )

    api.assert_error(response, status_code=422, code="VALIDATION")
    assert (
        api.scalar("SELECT seats_available FROM events WHERE id = :id", id=event_id)
        == 10
    )
    assert api.scalar("SELECT count(*) FROM bookings") == 0


def test_booking_rejects_insufficient_seats_with_remaining_capacity(api: Api) -> None:
    event_id = create_event(api, seats_available=2)
    _, token = api.user_token()

    response = book(api, event_id, token, 3)

    api.assert_error(response, status_code=409, code="INSUFFICIENT_SEATS")
    assert response.json()["details"] == {"seats_available": 2}
    assert (
        api.scalar("SELECT seats_available FROM events WHERE id = :id", id=event_id)
        == 2
    )
    assert api.scalar("SELECT count(*) FROM bookings") == 0


def test_started_event_takes_priority_over_insufficient_seats(api: Api) -> None:
    event_id = create_event(api, seats_available=0)
    _, token = api.user_token()
    api.execute(
        "UPDATE events SET starts_at = :starts_at WHERE id = :id",
        starts_at=FIXED_NOW,
        id=event_id,
    )

    response = book(api, event_id, token, 1)

    api.assert_error(response, status_code=409, code="EVENT_STARTED")


def test_booking_rejects_at_the_exact_start_but_accepts_one_second_before(
    api: Api,
) -> None:
    headers = api.authorization(api.admin_token())
    exact_event_id = create_event(
        api, headers, starts_at=(FIXED_NOW + timedelta(seconds=1)).isoformat()
    )
    early_event_id = create_event(
        api,
        headers,
        code="EVT-EARLY",
        starts_at=(FIXED_NOW + timedelta(seconds=2)).isoformat(),
    )
    _, token = api.user_token()
    api.execute(
        "UPDATE events SET starts_at = :starts_at WHERE id = :id",
        starts_at=FIXED_NOW,
        id=exact_event_id,
    )

    exact = book(api, exact_event_id, token, 1)
    early = book(api, early_event_id, token, 1)

    api.assert_error(exact, status_code=409, code="EVENT_STARTED")
    assert early.status_code == 201


def test_booking_checks_invalid_tickets_before_an_unknown_event(api: Api) -> None:
    _, token = api.user_token()

    response = book(api, 999, token, 0)

    api.assert_error(response, status_code=422, code="VALIDATION")


def test_booking_unknown_event_anonymous_request_admin_and_repeat_booking(
    api: Api,
) -> None:
    event_id = create_event(api)
    _, token = api.user_token()

    unknown = book(api, 999, token, 1)
    anonymous = api.client.post(f"/api/events/{event_id}/book", json={"tickets": 1})
    admin = book(api, event_id, api.admin_token("booking-admin@example.com"), 1)
    first = book(api, event_id, token, 1)
    second = book(api, event_id, token, 1)

    api.assert_error(unknown, status_code=404, code="NOT_FOUND")
    api.assert_error(anonymous, status_code=401, code="UNAUTHENTICATED")
    assert admin.status_code == 201
    assert first.status_code == 201
    assert second.status_code == 201
    assert (
        api.scalar("SELECT seats_available FROM events WHERE id = :id", id=event_id)
        == 7
    )
