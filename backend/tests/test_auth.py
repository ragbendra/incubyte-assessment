import base64
import hashlib
import hmac
import json
import os
from uuid import uuid4

import pytest
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient
from httpx import Response
from sqlalchemy import create_engine, text

from app.main import create_app


def client() -> TestClient:
    return TestClient(create_app())


def unique_email() -> str:
    return f"user-{uuid4()}@example.com"


def email_with_length(length: int) -> str:
    if length == 254:
        return f"{uuid4().hex}{'a' * 32}@{'b' * 63}.{'c' * 63}.{'d' * 57}.com"
    if length == 255:
        return f"{uuid4().hex}{'a' * 32}@{'b' * 63}.{'c' * 63}.{'d' * 58}.com"
    raise ValueError("Only the email boundary lengths used by these tests are supported")


def assert_error(response: Response, *, status_code: int, code: str) -> None:
    assert response.status_code == status_code
    assert response.json()["code"] == code


def register(client: TestClient, *, email: str, password: str = "correct-password") -> Response:
    return client.post("/api/auth/register", json={"email": email, "password": password})


def decode_jwt_part(token: str, index: int) -> dict[str, object]:
    encoded_part = token.split(".")[index]
    padding = "=" * (-len(encoded_part) % 4)
    return json.loads(base64.urlsafe_b64decode(encoded_part + padding))


def encode_jwt(payload: dict[str, object], *, algorithm: str = "HS256") -> str:
    def encode_part(value: dict[str, object]) -> str:
        return base64.urlsafe_b64encode(
            json.dumps(value, separators=(",", ":")).encode()
        ).decode().rstrip("=")

    header = encode_part({"alg": algorithm, "typ": "JWT"})
    encoded_payload = encode_part(payload)
    signing_input = f"{header}.{encoded_payload}".encode()
    if algorithm == "none":
        return f"{header}.{encoded_payload}."
    signature = hmac.new(
        os.environ["JWT_SECRET"].encode(),
        signing_input,
        hashlib.sha256,
    ).digest()
    return f"{header}.{encoded_payload}.{base64.urlsafe_b64encode(signature).decode().rstrip('=')}"


def create_protected_test_app() -> FastAPI:
    from app.auth import get_current_user, require_admin

    app = create_app()

    @app.get("/test-only/auth/current-user", dependencies=[Depends(get_current_user)])
    def current_user_route() -> dict[str, bool]:
        return {"ok": True}

    @app.get("/test-only/auth/admin", dependencies=[Depends(require_admin)])
    def admin_route() -> dict[str, bool]:
        return {"ok": True}

    return app


def test_register_creates_a_user_without_returning_a_password_hash() -> None:
    response = register(client(), email=unique_email())

    assert response.status_code == 201
    assert response.json() == {
        "id": response.json()["id"],
        "email": response.json()["email"],
        "role": "user",
    }
    assert isinstance(response.json()["id"], int)


def test_register_rejects_a_role_in_the_request_body() -> None:
    response = client().post(
        "/api/auth/register",
        json={
            "email": unique_email(),
            "password": "correct-password",
            "role": "admin",
        },
    )

    assert_error(response, status_code=422, code="VALIDATION")


@pytest.mark.parametrize(
    ("email", "password"),
    [
        ("not-an-email", "correct-password"),
        ("nul\x00@example.com", "correct-password"),
        (email_with_length(255), "correct-password"),
        (unique_email(), "abcdefg"),
        (unique_email(), "a" * 129),
        (unique_email(), "contains\x00nul"),
    ],
)
def test_register_rejects_invalid_email_or_password(
    email: str,
    password: str,
) -> None:
    response = register(client(), email=email, password=password)

    assert_error(response, status_code=422, code="VALIDATION")


def test_register_accepts_an_email_at_the_maximum_length() -> None:
    response = register(client(), email=email_with_length(254))

    assert response.status_code == 201


def test_register_treats_trimmed_case_insensitive_email_as_taken() -> None:
    email = unique_email()
    register_response = register(client(), email=email.upper())

    assert register_response.status_code == 201

    response = register(client(), email=f"  {email}  ")

    assert_error(response, status_code=409, code="EMAIL_TAKEN")


def test_register_stores_the_password_with_argon2id() -> None:
    email = unique_email()
    response = register(client(), email=email)

    assert response.status_code == 201
    engine = create_engine(os.environ["DATABASE_URL"])
    try:
        with engine.connect() as connection:
            password_hash = connection.execute(
                text("SELECT password_hash FROM users WHERE email = :email"),
                {"email": email},
            ).scalar_one()
    finally:
        engine.dispose()

    assert password_hash.startswith("$argon2id$")


def test_login_returns_a_bearer_token_and_the_registered_user() -> None:
    app_client = client()
    email = unique_email()
    register_response = register(app_client, email=email)

    assert register_response.status_code == 201

    response = app_client.post(
        "/api/auth/login",
        json={"email": email.upper(), "password": "correct-password"},
    )

    assert response.status_code == 200
    assert response.json() == {
        "access_token": response.json()["access_token"],
        "token_type": "bearer",
        "expires_in": 3600,
        "user": register_response.json(),
    }
    assert isinstance(response.json()["access_token"], str)
    assert response.json()["access_token"]
    assert decode_jwt_part(response.json()["access_token"], 0) == {"alg": "HS256", "typ": "JWT"}
    payload = decode_jwt_part(response.json()["access_token"], 1)
    assert payload["sub"] == str(register_response.json()["id"])
    assert isinstance(payload["exp"], int)


def test_login_hides_whether_the_email_or_password_was_wrong() -> None:
    app_client = client()
    email = unique_email()
    register_response = register(app_client, email=email)

    assert register_response.status_code == 201

    wrong_password = app_client.post(
        "/api/auth/login",
        json={"email": email, "password": "wrong-password"},
    )
    unknown_email = app_client.post(
        "/api/auth/login",
        json={"email": unique_email(), "password": "wrong-password"},
    )

    assert_error(wrong_password, status_code=401, code="INVALID_CREDENTIALS")
    assert unknown_email.json() == wrong_password.json()


def registered_token(app_client: TestClient) -> tuple[int, str]:
    email = unique_email()
    registration = register(app_client, email=email)

    assert registration.status_code == 201
    login = app_client.post(
        "/api/auth/login",
        json={"email": email, "password": "correct-password"},
    )
    assert login.status_code == 200
    return registration.json()["id"], login.json()["access_token"]


def authorization(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


@pytest.mark.parametrize(
    "token_factory",
    [
        lambda user_id, token: f"{token[:-1]}{'a' if token[-1] != 'a' else 'b'}",
        lambda user_id, token: encode_jwt({"sub": str(user_id), "exp": 0}),
        lambda user_id, token: encode_jwt(
            {"sub": str(user_id), "exp": 4_102_444_800}, algorithm="none"
        ),
        lambda user_id, token: encode_jwt({"exp": 4_102_444_800}),
    ],
    ids=["bad-signature", "expired", "none-algorithm", "missing-subject"],
)
def test_protected_routes_reject_invalid_tokens(token_factory: object) -> None:
    app_client = client()
    user_id, token = registered_token(app_client)
    invalid_token = token_factory(user_id, token)  # type: ignore[operator]

    response = TestClient(create_protected_test_app()).get(
        "/test-only/auth/current-user",
        headers=authorization(invalid_token),
    )

    assert_error(response, status_code=401, code="UNAUTHENTICATED")


def test_protected_routes_reject_a_token_for_a_deleted_user() -> None:
    app_client = client()
    user_id, token = registered_token(app_client)
    engine = create_engine(os.environ["DATABASE_URL"])
    try:
        with engine.begin() as connection:
            connection.execute(text("DELETE FROM users WHERE id = :id"), {"id": user_id})
    finally:
        engine.dispose()

    response = TestClient(create_protected_test_app()).get(
        "/test-only/auth/current-user",
        headers=authorization(token),
    )

    assert_error(response, status_code=401, code="UNAUTHENTICATED")


def test_admin_guard_rejects_anonymous_and_regular_users_but_allows_admins() -> None:
    app_client = client()
    user_id, token = registered_token(app_client)
    engine = create_engine(os.environ["DATABASE_URL"])
    try:
        with engine.begin() as connection:
            connection.execute(
                text("UPDATE users SET role = 'admin' WHERE id = :id"), {"id": user_id}
            )
    finally:
        engine.dispose()

    protected_client = TestClient(create_protected_test_app())
    anonymous = protected_client.get("/test-only/auth/admin")
    regular_user = protected_client.get(
        "/test-only/auth/admin",
        headers=authorization(registered_token(app_client)[1]),
    )
    admin = protected_client.get("/test-only/auth/admin", headers=authorization(token))

    assert_error(anonymous, status_code=401, code="UNAUTHENTICATED")
    assert_error(regular_user, status_code=403, code="FORBIDDEN")
    assert admin.status_code == 200
