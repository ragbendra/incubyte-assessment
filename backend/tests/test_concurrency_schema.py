from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Barrier
from typing import cast

import pytest
from alembic.config import Config
from conftest import FIXED_NOW, Api
from fastapi.testclient import TestClient
from sqlalchemy import inspect, text
from sqlalchemy.engine import Engine
from sqlalchemy.exc import IntegrityError

from alembic import command
from app.clock import FixedClock
from app.main import create_app
from app.models import Base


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
    return cast(int, response.json()["id"])


def parallel_statuses(count: int, request: Callable[[TestClient], int]) -> list[int]:
    barrier = Barrier(count)

    def send() -> int:
        with TestClient(create_app(clock=FixedClock(FIXED_NOW))) as client:
            barrier.wait()
            return request(client)

    with ThreadPoolExecutor(max_workers=count) as executor:
        return list(executor.map(lambda _: send(), range(count)))


def test_parallel_bookings_sell_only_available_seats(api: Api) -> None:
    headers = api.authorization(api.admin_token())
    event_id = create_event(api, headers, seats_available=10)
    _, token = api.user_token()

    statuses = parallel_statuses(
        20,
        lambda client: (
            client.post(
                f"/api/events/{event_id}/book",
                headers=api.authorization(token),
                json={"tickets": 1},
            ).status_code
        ),
    )

    assert statuses.count(201) == 10
    assert statuses.count(409) == 10
    assert (
        api.scalar("SELECT seats_available FROM events WHERE id = :id", id=event_id)
        == 0
    )
    assert (
        api.scalar("SELECT count(*) FROM bookings WHERE event_id = :id", id=event_id)
        == 10
    )


def test_simultaneous_cancellations_return_seats_only_once(api: Api) -> None:
    headers = api.authorization(api.admin_token())
    event_id = create_event(api, headers, seats_available=3)
    _, token = api.user_token()
    booking = api.client.post(
        f"/api/events/{event_id}/book",
        headers=api.authorization(token),
        json={"tickets": 2},
    )
    assert booking.status_code == 201

    statuses = parallel_statuses(
        2,
        lambda client: (
            client.post(
                f"/api/bookings/{booking.json()['id']}/cancel",
                headers=api.authorization(token),
            ).status_code
        ),
    )

    assert sorted(statuses) == [200, 409]
    assert (
        api.scalar("SELECT seats_available FROM events WHERE id = :id", id=event_id)
        == 3
    )
    assert (
        api.scalar(
            "SELECT status FROM bookings WHERE id = :id", id=booking.json()["id"]
        )
        == "cancelled"
    )


def test_parallel_creates_with_one_code_return_conflicts_not_server_errors(
    api: Api,
) -> None:
    token = api.admin_token()

    statuses = parallel_statuses(
        20,
        lambda client: (
            client.post(
                "/api/events",
                headers=api.authorization(token),
                json=event_payload(code="EVT-RACE"),
            ).status_code
        ),
    )

    assert statuses.count(201) == 1
    assert statuses.count(409) == 19
    assert 500 not in statuses


def test_parallel_add_seats_adds_every_request(api: Api) -> None:
    headers = api.authorization(api.admin_token())
    event_id = create_event(api, headers, seats_available=0)

    statuses = parallel_statuses(
        20,
        lambda client: (
            client.post(
                f"/api/events/{event_id}/add-seats", headers=headers, json={"seats": 1}
            ).status_code
        ),
    )

    assert statuses == [200] * 20
    assert (
        api.scalar("SELECT seats_available FROM events WHERE id = :id", id=event_id)
        == 20
    )


def test_database_rejects_invalid_direct_writes(api: Api, test_engine: Engine) -> None:
    headers = api.authorization(api.admin_token())
    event_id = create_event(api, headers, code="EVT-VALID")
    user_id, _ = api.user_token()

    statements = [
        (
            "UPDATE events SET seats_available = -1 WHERE id = :event_id",
            {"event_id": event_id},
        ),
        (
            (
                "INSERT INTO bookings (user_id, event_id, tickets, total_price, status) "
                "VALUES (:user_id, :event_id, 0, 0, 'confirmed')"
            ),
            {"user_id": user_id, "event_id": event_id},
        ),
        (
            (
                "INSERT INTO bookings (user_id, event_id, tickets, total_price, status) "
                "VALUES (:user_id, :event_id, 1, 0, 'invalid')"
            ),
            {"user_id": user_id, "event_id": event_id},
        ),
        ("UPDATE users SET role = 'bad' WHERE id = :user_id", {"user_id": user_id}),
        (
            "UPDATE events SET category = 'invalid' WHERE id = :event_id",
            {"event_id": event_id},
        ),
        (
            (
                "INSERT INTO events (code, name, venue, category, starts_at, price, seats_available) "
                "VALUES ('EVT-VALID', 'Another event', 'Another hall', 'concert', "
                "'2026-06-02T20:00:00+00:00', 0, 0)"
            ),
            {},
        ),
        (
            (
                "INSERT INTO bookings (user_id, event_id, tickets, total_price, status) "
                "VALUES (999999, :event_id, 1, 0, 'confirmed')"
            ),
            {"event_id": event_id},
        ),
    ]

    for statement, parameters in statements:
        with pytest.raises(IntegrityError), test_engine.begin() as connection:
            connection.execute(text(statement), parameters)


def test_migrations_rebuild_an_empty_database_without_model_drift(
    test_engine: Engine,
) -> None:
    backend_directory = Path(__file__).parents[1]
    config = Config(str(backend_directory / "alembic.ini"))
    config.set_main_option("script_location", str(backend_directory / "alembic"))

    command.downgrade(config, "base")
    command.upgrade(config, "head")
    command.check(config)

    assert set(inspect(test_engine).get_table_names()) == {
        "alembic_version",
        *Base.metadata.tables,
    }
