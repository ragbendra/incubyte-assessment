from datetime import timedelta

import pytest
from conftest import FIXED_NOW, Api


def event_payload(index: int, **changes: object) -> dict[str, object]:
    payload: dict[str, object] = {
        "code": f"EVT-{index:03}",
        "name": f"Event {index}",
        "venue": "Almanac Hall",
        "category": "concert",
        "starts_at": (FIXED_NOW + timedelta(days=index)).isoformat(),
        "price": "34.00",
        "seats_available": 100,
    }
    payload.update(changes)
    return payload


def create_event(api: Api, index: int, **changes: object) -> dict[str, object]:
    token = getattr(api, "_admin_token", None)
    if token is None:
        token = api.admin_token()
        api._admin_token = token  # type: ignore[attr-defined]
    response = api.client.post(
        "/api/events",
        headers=api.authorization(token),
        json=event_payload(index, **changes),
    )
    assert response.status_code == 201
    result: dict[str, object] = response.json()
    return result


def list_events(
    api: Api, path: str = "/api/events", token: str | None = None
) -> list[dict[str, object]]:
    if token is None:
        _, token = api.user_token()
    response = api.client.get(path, headers=api.authorization(token))
    assert response.status_code == 200
    items: list[dict[str, object]] = response.json()["items"]
    return items


def test_list_requires_authentication_before_returning_events(api: Api) -> None:
    response = api.client.get("/api/events")

    api.assert_error(response, status_code=401, code="UNAUTHENTICATED")


def test_list_returns_only_upcoming_events_ordered_by_start_then_id_and_keeps_sold_out(
    api: Api,
) -> None:
    api.execute(
        "INSERT INTO events (code, name, venue, category, starts_at, price, seats_available) "
        "VALUES (:code, :name, :venue, :category, :starts_at, :price, :seats_available)",
        **event_payload(1, starts_at=(FIXED_NOW - timedelta(seconds=1)).isoformat()),
    )
    api.execute(
        "INSERT INTO events (code, name, venue, category, starts_at, price, seats_available) "
        "VALUES (:code, :name, :venue, :category, :starts_at, :price, :seats_available)",
        **event_payload(2, starts_at=FIXED_NOW.isoformat()),
    )
    first = create_event(
        api,
        3,
        starts_at=(FIXED_NOW + timedelta(seconds=1)).isoformat(),
        seats_available=0,
    )
    second = create_event(api, 4, starts_at=(FIXED_NOW + timedelta(days=1)).isoformat())
    third = create_event(api, 5, starts_at=(FIXED_NOW + timedelta(days=1)).isoformat())

    items = list_events(api)

    assert [item["id"] for item in items] == [first["id"], second["id"], third["id"]]
    assert items[0]["seats_available"] == 0


@pytest.mark.parametrize(
    ("query", "expected_code"),
    [
        ("q=evening", "EVT-001"),
        ("q=theatre", "EVT-002"),
        ("name=evening", "EVT-001"),
        ("venue=theatre", "EVT-002"),
        ("q=%25", "EVT-003"),
        ("q=_", "EVT-004"),
        ("q=%5C", "EVT-005"),
    ],
)
def test_search_matches_q_name_and_venue_case_insensitively_with_literal_wildcards(
    api: Api, query: str, expected_code: str
) -> None:
    create_event(api, 1, name="Evening Performance", venue="Almanac Hall")
    create_event(api, 2, name="Matinee", venue="Theatre Square")
    create_event(api, 3, name="One Hundred % Fun")
    create_event(api, 4, venue="Under_score Arena")
    create_event(api, 5, venue="Back\\slash Club")

    items = list_events(api, f"/api/events/search?{query}")

    assert [item["code"] for item in items] == [expected_code]


@pytest.mark.parametrize("parameter", ["q", "name", "venue"])
def test_search_treats_a_blank_text_filter_as_no_filter(
    api: Api, parameter: str
) -> None:
    create_event(api, 1)
    create_event(api, 2)

    items = list_events(api, f"/api/events/search?{parameter}=")

    assert [item["code"] for item in items] == ["EVT-001", "EVT-002"]


@pytest.mark.parametrize("parameter", ["q", "name", "venue"])
def test_search_rejects_text_filters_longer_than_100_characters(
    api: Api, parameter: str
) -> None:
    _, token = api.user_token()
    response = api.client.get(
        f"/api/events/search?{parameter}={'x' * 101}",
        headers=api.authorization(token),
    )

    api.assert_error(response, status_code=422, code="VALIDATION")


def test_search_filters_by_category_inclusive_date_and_price_ranges_and_combines_them(
    api: Api,
) -> None:
    matching = create_event(
        api,
        1,
        category="conference",
        starts_at="2026-06-03T12:00:00+00:00",
        price="20.00",
    )
    create_event(
        api,
        2,
        category="conference",
        starts_at="2026-06-04T12:00:00+00:00",
        price="20.00",
    )
    create_event(
        api,
        3,
        category="concert",
        starts_at="2026-06-03T12:00:00+00:00",
        price="20.00",
    )
    create_event(
        api,
        4,
        category="conference",
        starts_at="2026-06-03T12:00:00+00:00",
        price="20.01",
    )

    items = list_events(
        api,
        "/api/events/search?category=conference&date_from=2026-06-03&date_to=2026-06-03"
        "&price_min=20.00&price_max=20.00",
    )

    assert [item["id"] for item in items] == [matching["id"]]


@pytest.mark.parametrize(
    "query",
    [
        "category=festival",
        "date_from=not-a-date",
        "date_to=2026-06-31",
        "date_from=2026-06-04&date_to=2026-06-03",
        "price_min=-0.01",
        "price_max=3.456",
        "price_min=20.00&price_max=19.99",
    ],
)
def test_search_rejects_invalid_filters(api: Api, query: str) -> None:
    _, token = api.user_token()
    response = api.client.get(
        f"/api/events/search?{query}", headers=api.authorization(token)
    )

    api.assert_error(response, status_code=422, code="VALIDATION")


def test_search_returns_an_empty_list_when_nothing_matches(api: Api) -> None:
    create_event(api, 1)

    items = list_events(api, "/api/events/search?q=absent")

    assert items == []


def test_list_and_an_unfiltered_search_return_the_same_events(api: Api) -> None:
    create_event(api, 1)
    create_event(api, 2)

    _, token = api.user_token()
    assert list_events(api, token=token) == list_events(
        api, "/api/events/search", token=token
    )
