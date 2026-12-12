from datetime import UTC, datetime
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from httpx import Response
from sqlalchemy import create_engine, text

from app.main import create_app


def client() -> TestClient:
    return TestClient(create_app())


def unique_email() -> str:
    return f"admin-{uuid4()}@example.com"


def unique_code() -> str:
    return f"EVT-{uuid4().hex[:16]}"


def create_admin_token(app_client: TestClient) -> str:
    email = unique_email()
    registration = app_client.post(
        "/api/auth/register",
        json={"email": email, "password": "correct-password"},
    )
    assert registration.status_code == 201

    engine = create_engine("postgresql+psycopg://almanac:test-password@localhost:5432/almanac_test")
    try:
        with engine.begin() as connection:
            connection.execute(
                text("UPDATE users SET role = 'admin' WHERE id = :id"),
                {"id": registration.json()["id"]},
            )
    finally:
        engine.dispose()

    login = app_client.post(
        "/api/auth/login",
        json={"email": email, "password": "correct-password"},
    )
    assert login.status_code == 200
    return login.json()["access_token"]


def authorization(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def event_payload(**changes: object) -> dict[str, object]:
    payload: dict[str, object] = {
        "code": unique_code(),
        "name": "Evening performance",
        "venue": "Almanac Hall",
        "category": "concert",
        "starts_at": "2030-01-01T20:00:00+00:00",
        "price": "34.00",
        "seats_available": 100,
    }
    payload.update(changes)
    return payload


def assert_error(response: Response, *, status_code: int, code: str) -> None:
    assert response.status_code == status_code
    assert response.json()["code"] == code


def test_admin_creates_an_event_with_trimmed_text_and_normalized_price() -> None:
    app_client = client()
    response = app_client.post(
        "/api/events",
        headers=authorization(create_admin_token(app_client)),
        json=event_payload(code="  abc-123  ", name="  Evening performance  ", venue="  Almanac Hall  ", price="34.1"),
    )

    assert response.status_code == 201
    assert response.json() == {
        "id": response.json()["id"],
        "code": "ABC-123",
        "name": "Evening performance",
        "venue": "Almanac Hall",
        "category": "concert",
        "starts_at": "2030-01-01T20:00:00+00:00",
        "price": "34.10",
        "seats_available": 100,
    }
    assert isinstance(response.json()["id"], int)


def test_create_event_requires_an_authenticated_admin() -> None:
    app_client = client()
    anonymous = app_client.post("/api/events", json=event_payload())

    registration = app_client.post(
        "/api/auth/register",
        json={"email": unique_email(), "password": "correct-password"},
    )
    assert registration.status_code == 201
    login = app_client.post(
        "/api/auth/login",
        json={"email": registration.json()["email"], "password": "correct-password"},
    )
    assert login.status_code == 200
    regular_user = app_client.post(
        "/api/events",
        headers=authorization(login.json()["access_token"]),
        json=event_payload(),
    )

    assert_error(anonymous, status_code=401, code="UNAUTHENTICATED")
    assert_error(regular_user, status_code=403, code="FORBIDDEN")


def test_create_event_rejects_a_duplicate_code_regardless_of_case() -> None:
    app_client = client()
    token = create_admin_token(app_client)
    code = unique_code()
    first = app_client.post(
        "/api/events",
        headers=authorization(token),
        json=event_payload(code=code),
    )

    assert first.status_code == 201

    duplicate = app_client.post(
        "/api/events",
        headers=authorization(token),
        json=event_payload(code=code.lower()),
    )

    assert_error(duplicate, status_code=409, code="EVENT_CODE_TAKEN")


@pytest.mark.parametrize(
    "changes",
    [
        {"code": "AB"},
        {"code": "INVALID CODE"},
        {"name": ""},
        {"name": "contains\x00nul"},
        {"venue": ""},
        {"venue": "contains\x00nul"},
        {"category": "festival"},
        {"starts_at": "2000-01-01T00:00:00+00:00"},
        {"starts_at": "2030-01-01T20:00:00"},
        {"starts_at": datetime.now(UTC).isoformat()},
        {"price": "10000000.00"},
        {"price": "3.456"},
        {"price": "-1.00"},
        {"seats_available": -1},
        {"seats_available": 100_001},
        {"seats_available": 1.5},
        {"seats_available": "100"},
    ],
)
def test_create_event_rejects_invalid_fields(changes: dict[str, object]) -> None:
    app_client = client()
    response = app_client.post(
        "/api/events",
        headers=authorization(create_admin_token(app_client)),
        json=event_payload(**changes),
    )

    assert_error(response, status_code=422, code="VALIDATION")


def test_create_event_accepts_a_free_event() -> None:
    app_client = client()
    response = app_client.post(
        "/api/events",
        headers=authorization(create_admin_token(app_client)),
        json=event_payload(price="0"),
    )

    assert response.status_code == 201
    assert response.json()["price"] == "0.00"
