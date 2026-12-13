from datetime import timedelta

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


def create_event(api: Api, headers: dict[str, str], **changes: object) -> int:
    response = api.client.post(
        "/api/events", headers=headers, json=event_payload(**changes)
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


def cancel(api: Api, booking_id: int, token: str) -> Response:
    response: Response = api.client.post(
        f"/api/bookings/{booking_id}/cancel", headers=api.authorization(token)
    )
    return response


def test_owner_cancels_a_booking_and_released_seats_can_be_booked(api: Api) -> None:
    headers = api.authorization(api.admin_token())
    event_id = create_event(api, headers, seats_available=2)
    _, token = api.user_token()
    booking = book(api, event_id, token, 2)
    assert booking.status_code == 201

    cancelled = cancel(api, booking.json()["id"], token)
    replacement = book(api, event_id, token, 2)

    assert cancelled.status_code == 200
    assert cancelled.json()["status"] == "cancelled"
    assert replacement.status_code == 201
    assert (
        api.scalar("SELECT seats_available FROM events WHERE id = :id", id=event_id)
        == 0
    )


def test_cancelling_twice_returns_conflict_and_seats_once(api: Api) -> None:
    headers = api.authorization(api.admin_token())
    event_id = create_event(api, headers, seats_available=3)
    _, token = api.user_token()
    booking = book(api, event_id, token, 2)
    assert booking.status_code == 201

    first = cancel(api, booking.json()["id"], token)
    second = cancel(api, booking.json()["id"], token)

    assert first.status_code == 200
    api.assert_error(second, status_code=409, code="ALREADY_CANCELLED")
    assert (
        api.scalar("SELECT seats_available FROM events WHERE id = :id", id=event_id)
        == 3
    )


def test_cancellation_hides_bookings_owned_by_another_user_even_from_admin(
    api: Api,
) -> None:
    headers = api.authorization(api.admin_token())
    event_id = create_event(api, headers)
    _, owner_token = api.user_token()
    _, other_token = api.user_token("other@example.com")
    booking = book(api, event_id, owner_token, 1)
    assert booking.status_code == 201

    other = cancel(api, booking.json()["id"], other_token)
    admin = cancel(
        api, booking.json()["id"], api.admin_token("other-admin@example.com")
    )

    api.assert_error(other, status_code=404, code="NOT_FOUND")
    api.assert_error(admin, status_code=404, code="NOT_FOUND")


def test_cancellation_rejects_a_started_event_without_changing_state(api: Api) -> None:
    headers = api.authorization(api.admin_token())
    event_id = create_event(api, headers, seats_available=3)
    _, token = api.user_token()
    booking = book(api, event_id, token, 2)
    assert booking.status_code == 201
    api.execute(
        "UPDATE events SET starts_at = :starts_at WHERE id = :id",
        starts_at=FIXED_NOW,
        id=event_id,
    )

    response = cancel(api, booking.json()["id"], token)

    api.assert_error(response, status_code=409, code="EVENT_STARTED")
    assert (
        api.scalar(
            "SELECT status FROM bookings WHERE id = :id", id=booking.json()["id"]
        )
        == "confirmed"
    )
    assert (
        api.scalar("SELECT seats_available FROM events WHERE id = :id", id=event_id)
        == 1
    )


def test_cancellation_uses_the_event_current_start_time(api: Api) -> None:
    headers = api.authorization(api.admin_token())
    event_id = create_event(
        api, headers, starts_at=(FIXED_NOW + timedelta(seconds=1)).isoformat()
    )
    _, token = api.user_token()
    booking = book(api, event_id, token, 1)
    assert booking.status_code == 201
    api.execute(
        "UPDATE events SET starts_at = :starts_at WHERE id = :id",
        starts_at=FIXED_NOW,
        id=event_id,
    )

    response = cancel(api, booking.json()["id"], token)

    api.assert_error(response, status_code=409, code="EVENT_STARTED")


def test_my_bookings_returns_only_own_confirmed_and_cancelled_bookings_newest_first(
    api: Api,
) -> None:
    headers = api.authorization(api.admin_token())
    first_event_id = create_event(api, headers, code="EVT-FIRST")
    second_event_id = create_event(api, headers, code="EVT-SECOND", name="Second show")
    third_event_id = create_event(api, headers, code="EVT-THIRD")
    _, token = api.user_token()
    _, other_token = api.user_token("other@example.com")
    first = book(api, first_event_id, token, 1)
    second = book(api, second_event_id, token, 2)
    other = book(api, third_event_id, other_token, 1)
    assert first.status_code == 201
    assert second.status_code == 201
    assert other.status_code == 201
    assert cancel(api, second.json()["id"], token).status_code == 200

    response = api.client.get("/api/bookings/me", headers=api.authorization(token))

    assert response.status_code == 200
    assert response.json() == {
        "items": [
            {
                "id": second.json()["id"],
                "event": {
                    "id": second_event_id,
                    "name": "Second show",
                    "venue": "Almanac Hall",
                    "starts_at": "2026-06-02T20:00:00+00:00",
                },
                "tickets": 2,
                "total_price": "68.00",
                "booked_at": FIXED_NOW.isoformat(),
                "status": "cancelled",
            },
            {
                "id": first.json()["id"],
                "event": {
                    "id": first_event_id,
                    "name": "Evening performance",
                    "venue": "Almanac Hall",
                    "starts_at": "2026-06-02T20:00:00+00:00",
                },
                "tickets": 1,
                "total_price": "34.00",
                "booked_at": FIXED_NOW.isoformat(),
                "status": "confirmed",
            },
        ]
    }


def test_my_bookings_is_empty_for_new_user_and_requires_login(api: Api) -> None:
    _, token = api.user_token()

    empty = api.client.get("/api/bookings/me", headers=api.authorization(token))
    anonymous = api.client.get("/api/bookings/me")

    assert empty.status_code == 200
    assert empty.json() == {"items": []}
    api.assert_error(anonymous, status_code=401, code="UNAUTHENTICATED")
