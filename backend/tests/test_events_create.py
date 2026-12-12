from datetime import timedelta

import pytest
from conftest import FIXED_NOW, Api

STARTS_AT = "2026-06-02T20:00:00+00:00"


def event_payload(**changes: object) -> dict[str, object]:
    payload: dict[str, object] = {
        "code": "EVT-001",
        "name": "Evening performance",
        "venue": "Almanac Hall",
        "category": "concert",
        "starts_at": STARTS_AT,
        "price": "34.00",
        "seats_available": 100,
    }
    payload.update(changes)
    return payload


def test_admin_creates_an_event_with_trimmed_text_and_normalized_price(
    api: Api,
) -> None:
    response = api.client.post(
        "/api/events",
        headers=api.authorization(api.admin_token()),
        json=event_payload(
            code="  abc-123  ",
            name="  Evening performance  ",
            venue="  Almanac Hall  ",
            price="34.1",
        ),
    )

    assert response.status_code == 201
    assert response.json() == {
        "id": 1,
        "code": "ABC-123",
        "name": "Evening performance",
        "venue": "Almanac Hall",
        "category": "concert",
        "starts_at": STARTS_AT,
        "price": "34.10",
        "seats_available": 100,
    }


def test_create_event_requires_an_authenticated_admin(api: Api) -> None:
    anonymous = api.client.post("/api/events", json=event_payload())
    _, token = api.user_token()
    regular_user = api.client.post(
        "/api/events", headers=api.authorization(token), json=event_payload()
    )

    api.assert_error(anonymous, status_code=401, code="UNAUTHENTICATED")
    api.assert_error(regular_user, status_code=403, code="FORBIDDEN")


def test_create_event_checks_the_login_and_role_before_the_input(api: Api) -> None:
    invalid = event_payload(category="festival")
    _, token = api.user_token()

    anonymous = api.client.post("/api/events", json=invalid)
    regular_user = api.client.post(
        "/api/events", headers=api.authorization(token), json=invalid
    )

    api.assert_error(anonymous, status_code=401, code="UNAUTHENTICATED")
    api.assert_error(regular_user, status_code=403, code="FORBIDDEN")


def test_create_event_rejects_a_duplicate_code_regardless_of_case(api: Api) -> None:
    headers = api.authorization(api.admin_token())
    first = api.client.post(
        "/api/events", headers=headers, json=event_payload(code="EVT-DUP")
    )

    assert first.status_code == 201

    duplicate = api.client.post(
        "/api/events", headers=headers, json=event_payload(code="evt-dup")
    )

    api.assert_error(duplicate, status_code=409, code="EVENT_CODE_TAKEN")


def test_create_event_rejects_unknown_fields(api: Api) -> None:
    response = api.client.post(
        "/api/events",
        headers=api.authorization(api.admin_token()),
        json=event_payload(id=99),
    )

    api.assert_error(response, status_code=422, code="VALIDATION")


@pytest.mark.parametrize(
    "changes",
    [
        {"code": "AB"},
        {"code": "A" * 21},
        {"code": "INVALID CODE"},
        {"code": "ÄÖÜ"},
        {"code": "٣٣٣"},
        {"name": ""},
        {"name": "x" * 121},
        {"name": "contains\x00nul"},
        {"venue": ""},
        {"venue": "x" * 121},
        {"venue": "contains\x00nul"},
        {"category": "festival"},
        {"starts_at": "2000-01-01T00:00:00+00:00"},
        {"starts_at": "2026-06-02T20:00:00"},
        {"starts_at": FIXED_NOW.isoformat()},
        {"starts_at": 1_893_456_000},
        {"price": "10000000.00"},
        {"price": "3.456"},
        {"price": "-1.00"},
        {"price": "²"},
        {"price": 34},
        {"seats_available": -1},
        {"seats_available": 100_001},
        {"seats_available": 1.5},
        {"seats_available": "100"},
    ],
)
def test_create_event_rejects_invalid_fields(
    api: Api, changes: dict[str, object]
) -> None:
    response = api.client.post(
        "/api/events",
        headers=api.authorization(api.admin_token()),
        json=event_payload(**changes),
    )

    api.assert_error(response, status_code=422, code="VALIDATION")


def test_create_event_accepts_a_start_one_second_after_now(api: Api) -> None:
    starts_at = (FIXED_NOW + timedelta(seconds=1)).isoformat()

    response = api.client.post(
        "/api/events",
        headers=api.authorization(api.admin_token()),
        json=event_payload(starts_at=starts_at),
    )

    assert response.status_code == 201


@pytest.mark.parametrize("category", ["concert", "conference", "sports", "theatre"])
def test_create_event_accepts_every_category(api: Api, category: str) -> None:
    response = api.client.post(
        "/api/events",
        headers=api.authorization(api.admin_token()),
        json=event_payload(category=category),
    )

    assert response.status_code == 201
    assert response.json()["category"] == category


@pytest.mark.parametrize(
    ("changes", "expected"),
    [
        ({"code": "ABC"}, {"code": "ABC"}),
        ({"code": "A" * 20}, {"code": "A" * 20}),
        ({"name": "x" * 120}, {"name": "x" * 120}),
        ({"venue": "x" * 120}, {"venue": "x" * 120}),
        ({"seats_available": 0}, {"seats_available": 0}),
        ({"seats_available": 100_000}, {"seats_available": 100_000}),
        ({"price": "9999999.99"}, {"price": "9999999.99"}),
        ({"price": "0"}, {"price": "0.00"}),
    ],
)
def test_create_event_accepts_values_at_their_boundaries(
    api: Api, changes: dict[str, object], expected: dict[str, object]
) -> None:
    response = api.client.post(
        "/api/events",
        headers=api.authorization(api.admin_token()),
        json=event_payload(**changes),
    )

    assert response.status_code == 201
    for field, value in expected.items():
        assert response.json()[field] == value


def test_create_event_converts_a_non_utc_start_to_utc(api: Api) -> None:
    response = api.client.post(
        "/api/events",
        headers=api.authorization(api.admin_token()),
        json=event_payload(starts_at="2026-06-02T20:00:00+05:30"),
    )

    assert response.status_code == 201
    assert response.json()["starts_at"] == "2026-06-02T14:30:00+00:00"
