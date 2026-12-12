from datetime import timedelta

import pytest
from conftest import FIXED_NOW, Api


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


def update_payload(**changes: object) -> dict[str, object]:
    payload = event_payload()
    del payload["seats_available"]
    payload.update(changes)
    return payload


def create_event(
    api: Api, headers: dict[str, str] | None = None, **changes: object
) -> tuple[dict[str, str], int]:
    headers = headers or api.authorization(api.admin_token())
    response = api.client.post(
        "/api/events", headers=headers, json=event_payload(**changes)
    )
    assert response.status_code == 201
    return headers, response.json()["id"]


def test_admin_updates_an_event_as_a_full_replacement(api: Api) -> None:
    headers, event_id = create_event(api)

    response = api.client.put(
        f"/api/events/{event_id}",
        headers=headers,
        json=update_payload(
            code=" own-code ",
            name=" Updated show ",
            venue=" New hall ",
            category="theatre",
            starts_at="2026-06-03T20:00:00+00:00",
            price="12.5",
        ),
    )

    assert response.status_code == 200
    assert response.json() == {
        "id": event_id,
        "code": "OWN-CODE",
        "name": "Updated show",
        "venue": "New hall",
        "category": "theatre",
        "starts_at": "2026-06-03T20:00:00+00:00",
        "price": "12.50",
        "seats_available": 10,
    }


def test_update_rejects_another_events_code_but_allows_its_own(api: Api) -> None:
    headers, first_id = create_event(api, code="EVT-FIRST")
    _, second_id = create_event(api, headers, code="EVT-SECOND")

    own_code = api.client.put(
        f"/api/events/{first_id}",
        headers=headers,
        json=update_payload(code="evt-first"),
    )
    duplicate = api.client.put(
        f"/api/events/{second_id}",
        headers=headers,
        json=update_payload(code="EVT-FIRST"),
    )

    assert own_code.status_code == 200
    api.assert_error(duplicate, status_code=409, code="EVENT_CODE_TAKEN")


@pytest.mark.parametrize(
    "changes",
    [
        {"seats_available": 99},
        {"unknown": "field"},
        {"code": "AB"},
        {"name": ""},
        {"starts_at": "2026-06-02T20:00:00"},
        {"price": "1.234"},
    ],
)
def test_update_rejects_unknown_seat_and_invalid_fields(
    api: Api, changes: dict[str, object]
) -> None:
    headers, event_id = create_event(api)

    response = api.client.put(
        f"/api/events/{event_id}", headers=headers, json=update_payload(**changes)
    )

    api.assert_error(response, status_code=422, code="VALIDATION")


def test_update_rejects_started_event_and_a_past_replacement_start(api: Api) -> None:
    headers, event_id = create_event(
        api, starts_at=(FIXED_NOW + timedelta(seconds=1)).isoformat()
    )
    api.execute(
        "UPDATE events SET starts_at = :starts_at WHERE id = :id",
        starts_at=FIXED_NOW,
        id=event_id,
    )

    started = api.client.put(
        f"/api/events/{event_id}", headers=headers, json=update_payload()
    )
    api.assert_error(started, status_code=409, code="EVENT_STARTED")

    _, future_event_id = create_event(api, headers, code="EVT-FUTURE")
    past = api.client.put(
        f"/api/events/{future_event_id}",
        headers=headers,
        json=update_payload(code="EVT-FUTURE", starts_at=FIXED_NOW.isoformat()),
    )
    api.assert_error(past, status_code=422, code="VALIDATION")


def test_update_does_not_change_an_existing_booking_total(api: Api) -> None:
    headers, event_id = create_event(api)
    user_id, _ = api.user_token("booker@example.com")
    api.execute(
        "INSERT INTO bookings (user_id, event_id, tickets, total_price, status) "
        "VALUES (:user_id, :event_id, 2, 68.00, 'confirmed')",
        user_id=user_id,
        event_id=event_id,
    )

    response = api.client.put(
        f"/api/events/{event_id}", headers=headers, json=update_payload(price="99.00")
    )

    assert response.status_code == 200
    assert (
        api.scalar("SELECT total_price FROM bookings WHERE event_id = :id", id=event_id)
        == 68
    )


def test_admin_deletes_an_event_without_bookings(api: Api) -> None:
    headers, event_id = create_event(api)

    response = api.client.delete(f"/api/events/{event_id}", headers=headers)

    assert response.status_code == 204
    assert api.scalar("SELECT count(*) FROM events WHERE id = :id", id=event_id) == 0


@pytest.mark.parametrize("status", ["confirmed", "cancelled"])
def test_delete_rejects_an_event_with_any_booking(api: Api, status: str) -> None:
    headers, event_id = create_event(api)
    user_id, _ = api.user_token("booker@example.com")
    api.execute(
        "INSERT INTO bookings (user_id, event_id, tickets, total_price, status) "
        "VALUES (:user_id, :event_id, 1, 34.00, :status)",
        user_id=user_id,
        event_id=event_id,
        status=status,
    )

    response = api.client.delete(f"/api/events/{event_id}", headers=headers)

    api.assert_error(response, status_code=409, code="HAS_BOOKINGS")


def test_add_seats_increments_a_sold_out_event(api: Api) -> None:
    headers, event_id = create_event(api, seats_available=0)

    response = api.client.post(
        f"/api/events/{event_id}/add-seats", headers=headers, json={"seats": 25}
    )

    assert response.status_code == 200
    assert response.json()["seats_available"] == 25


@pytest.mark.parametrize("seats", [0, -1, 100_001, 1.5, "2", True, None])
def test_add_seats_rejects_invalid_amounts(api: Api, seats: object) -> None:
    headers, event_id = create_event(api)

    response = api.client.post(
        f"/api/events/{event_id}/add-seats", headers=headers, json={"seats": seats}
    )

    api.assert_error(response, status_code=422, code="VALIDATION")
    assert (
        api.scalar("SELECT seats_available FROM events WHERE id = :id", id=event_id)
        == 10
    )


def test_add_seats_rejects_a_started_event(api: Api) -> None:
    headers, event_id = create_event(api)
    api.execute(
        "UPDATE events SET starts_at = :starts_at WHERE id = :id",
        starts_at=FIXED_NOW,
        id=event_id,
    )

    response = api.client.post(
        f"/api/events/{event_id}/add-seats", headers=headers, json={"seats": 1}
    )

    api.assert_error(response, status_code=409, code="EVENT_STARTED")


@pytest.mark.parametrize(
    "path, method, body",
    [
        ("/api/events/999", "put", update_payload()),
        ("/api/events/999", "delete", None),
        ("/api/events/999/add-seats", "post", {"seats": 1}),
    ],
)
def test_manage_endpoints_require_admin_and_report_missing_events(
    api: Api, path: str, method: str, body: dict[str, object] | None
) -> None:
    request = getattr(api.client, method)
    kwargs = {"json": body} if body is not None else {}
    anonymous = request(path, **kwargs)
    _, token = api.user_token()
    regular_user = request(path, headers=api.authorization(token), **kwargs)
    admin_missing = request(
        path, headers=api.authorization(api.admin_token()), **kwargs
    )

    api.assert_error(anonymous, status_code=401, code="UNAUTHENTICATED")
    api.assert_error(regular_user, status_code=403, code="FORBIDDEN")
    api.assert_error(admin_missing, status_code=404, code="NOT_FOUND")
