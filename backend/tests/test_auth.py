import base64
import hashlib
import hmac
import json
import os
from collections.abc import Callable, Iterator
from datetime import UTC, datetime, timedelta

import pytest
from conftest import Api
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient

from app.auth import get_current_user, require_admin
from app.clock import FixedClock

FAR_FUTURE = 4_102_444_800
TokenFactory = Callable[[int, str], str]


def email_with_length(length: int) -> str:
    if length == 254:
        return f"{'u' * 32}{'a' * 32}@{'b' * 63}.{'c' * 63}.{'d' * 57}.com"
    if length == 255:
        return f"{'u' * 32}{'a' * 32}@{'b' * 63}.{'c' * 63}.{'d' * 58}.com"
    raise ValueError(
        "Only the email boundary lengths used by these tests are supported"
    )


def decode_jwt_part(token: str, index: int) -> dict[str, object]:
    encoded_part = token.split(".")[index]
    padding = "=" * (-len(encoded_part) % 4)
    decoded: dict[str, object] = json.loads(
        base64.urlsafe_b64decode(encoded_part + padding)
    )
    return decoded


def encode_jwt(
    payload: dict[str, object],
    *,
    algorithm: str = "HS256",
    secret: str | None = None,
) -> str:
    def encode_part(value: dict[str, object]) -> str:
        return (
            base64.urlsafe_b64encode(json.dumps(value, separators=(",", ":")).encode())
            .decode()
            .rstrip("=")
        )

    header = encode_part({"alg": algorithm, "typ": "JWT"})
    encoded_payload = encode_part(payload)
    if algorithm == "none":
        return f"{header}.{encoded_payload}."
    signature = hmac.new(
        (secret or os.environ["JWT_SECRET"]).encode(),
        f"{header}.{encoded_payload}".encode(),
        hashlib.sha256,
    ).digest()
    encoded_signature = base64.urlsafe_b64encode(signature).decode().rstrip("=")
    return f"{header}.{encoded_payload}.{encoded_signature}"


@pytest.fixture
def protected_client() -> Iterator[TestClient]:
    from app.main import create_app

    app: FastAPI = create_app(clock=FixedClock(datetime(2026, 6, 1, tzinfo=UTC)))

    @app.get("/test-only/auth/current-user", dependencies=[Depends(get_current_user)])
    def current_user_route() -> dict[str, bool]:
        return {"ok": True}

    @app.get("/test-only/auth/admin", dependencies=[Depends(require_admin)])
    def admin_route() -> dict[str, bool]:
        return {"ok": True}

    with TestClient(app) as client:
        yield client


def test_register_creates_a_user_without_returning_a_password_hash(api: Api) -> None:
    response = api.register()

    assert response.status_code == 201
    assert response.json() == {
        "id": 1,
        "email": "user@example.com",
        "full_name": "",
        "role": "user",
    }


def test_register_normalizes_the_email_by_trimming_and_lowercasing(api: Api) -> None:
    response = api.register("  Mixed.Case@Example.COM  ")

    assert response.status_code == 201
    assert response.json()["email"] == "mixed.case@example.com"
    assert (
        api.scalar("SELECT email FROM users WHERE id = :id", id=response.json()["id"])
        == "mixed.case@example.com"
    )


def test_register_rejects_a_role_in_the_request_body(api: Api) -> None:
    response = api.client.post(
        "/api/auth/register",
        json={
            "email": "user@example.com",
            "password": "correct-password",
            "role": "admin",
        },
    )

    api.assert_error(response, status_code=422, code="VALIDATION")


def test_login_rejects_unknown_fields(api: Api) -> None:
    api.register()

    response = api.client.post(
        "/api/auth/login",
        json={"email": "user@example.com", "password": "correct-password", "extra": 1},
    )

    api.assert_error(response, status_code=422, code="VALIDATION")


@pytest.mark.parametrize(
    ("email", "password"),
    [
        ("not-an-email", "correct-password"),
        ("nul\x00@example.com", "correct-password"),
        (email_with_length(255), "correct-password"),
        ("user@example.com", "abcdefg"),
        ("user@example.com", "a" * 129),
        ("user@example.com", "contains\x00nul"),
    ],
)
def test_register_rejects_invalid_email_or_password(
    api: Api, email: str, password: str
) -> None:
    response = api.register(email, password)

    api.assert_error(response, status_code=422, code="VALIDATION")


def test_validation_errors_never_echo_the_submitted_password(api: Api) -> None:
    response = api.register(password="abcdefg")

    api.assert_error(response, status_code=422, code="VALIDATION")
    assert "abcdefg" not in response.text


@pytest.mark.parametrize(
    ("email", "password"),
    [
        (email_with_length(254), "correct-password"),
        ("user@example.com", "a" * 8),
        ("user@example.com", "a" * 128),
    ],
)
def test_register_accepts_email_and_password_at_their_boundaries(
    api: Api, email: str, password: str
) -> None:
    response = api.register(email, password)

    assert response.status_code == 201


def test_register_treats_trimmed_case_insensitive_email_as_taken(api: Api) -> None:
    first = api.register("USER@EXAMPLE.COM")

    assert first.status_code == 201

    response = api.register("  user@example.com  ")

    api.assert_error(response, status_code=409, code="EMAIL_TAKEN")


def test_register_stores_the_password_with_argon2id(api: Api) -> None:
    assert api.register().status_code == 201

    password_hash = api.scalar(
        "SELECT password_hash FROM users WHERE email = :email", email="user@example.com"
    )

    assert password_hash.startswith("$argon2id$")


def test_login_returns_a_bearer_token_and_the_registered_user(api: Api) -> None:
    registration = api.register()

    assert registration.status_code == 201

    response = api.login("USER@EXAMPLE.COM")

    assert response.status_code == 200
    body = response.json()
    assert body == {
        "access_token": body["access_token"],
        "token_type": "bearer",
        "expires_in": 3600,
        "user": registration.json(),
    }
    assert decode_jwt_part(body["access_token"], 0) == {"alg": "HS256", "typ": "JWT"}
    payload = decode_jwt_part(body["access_token"], 1)
    assert payload["sub"] == str(registration.json()["id"])
    expected_exp = (datetime.now(UTC) + timedelta(minutes=60)).timestamp()
    assert isinstance(payload["exp"], int)
    assert abs(payload["exp"] - expected_exp) < 60


def test_login_uses_the_configured_token_lifetime(
    api: Api, monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.main import create_app

    monkeypatch.setenv("JWT_EXPIRES_MINUTES", "30")
    assert api.register().status_code == 201

    with TestClient(create_app()) as client:
        response = client.post(
            "/api/auth/login",
            json={"email": "user@example.com", "password": "correct-password"},
        )

    assert response.status_code == 200
    assert response.json()["expires_in"] == 1800


def test_login_hides_whether_the_email_or_password_was_wrong(api: Api) -> None:
    assert api.register().status_code == 201

    wrong_password = api.login(password="wrong-password")
    unknown_email = api.login("nobody@example.com", "wrong-password")

    api.assert_error(wrong_password, status_code=401, code="INVALID_CREDENTIALS")
    api.assert_error(unknown_email, status_code=401, code="INVALID_CREDENTIALS")
    assert unknown_email.json() == wrong_password.json()


def test_wrong_method_uses_the_not_found_error_format(api: Api) -> None:
    response = api.client.get("/api/auth/login")

    api.assert_error(response, status_code=404, code="NOT_FOUND")


@pytest.mark.parametrize(
    "token_factory",
    [
        lambda user_id, token: f"{token[:-1]}{'a' if token[-1] != 'a' else 'b'}",
        lambda user_id, token: encode_jwt({"sub": str(user_id), "exp": 0}),
        lambda user_id, token: encode_jwt(
            {"sub": str(user_id), "exp": FAR_FUTURE}, algorithm="none"
        ),
        lambda user_id, token: encode_jwt({"exp": FAR_FUTURE}),
        lambda user_id, token: encode_jwt({"sub": str(user_id)}),
        lambda user_id, token: encode_jwt({"sub": "not-a-number", "exp": FAR_FUTURE}),
        lambda user_id, token: encode_jwt(
            {"sub": str(user_id), "exp": FAR_FUTURE},
            secret="another-secret-" + "x" * 32,
        ),
    ],
    ids=[
        "bad-signature",
        "expired",
        "none-algorithm",
        "missing-subject",
        "missing-expiry",
        "non-integer-subject",
        "signed-with-another-secret",
    ],
)
def test_protected_routes_reject_invalid_tokens(
    api: Api, protected_client: TestClient, token_factory: TokenFactory
) -> None:
    user_id, token = api.user_token()

    response = protected_client.get(
        "/test-only/auth/current-user",
        headers=api.authorization(token_factory(user_id, token)),
    )

    api.assert_error(response, status_code=401, code="UNAUTHENTICATED")


@pytest.mark.parametrize("header", ["Basic dXNlcjpwYXNz", "Bearer", "token-only"])
def test_protected_routes_reject_a_malformed_authorization_header(
    api: Api, protected_client: TestClient, header: str
) -> None:
    response = protected_client.get(
        "/test-only/auth/current-user", headers={"Authorization": header}
    )

    api.assert_error(response, status_code=401, code="UNAUTHENTICATED")


def test_protected_routes_reject_a_token_for_a_deleted_user(
    api: Api, protected_client: TestClient
) -> None:
    user_id, token = api.user_token()
    api.execute("DELETE FROM users WHERE id = :id", id=user_id)

    response = protected_client.get(
        "/test-only/auth/current-user", headers=api.authorization(token)
    )

    api.assert_error(response, status_code=401, code="UNAUTHENTICATED")


def test_admin_guard_rejects_anonymous_and_regular_users_but_allows_admins(
    api: Api, protected_client: TestClient
) -> None:
    _, regular_token = api.user_token()
    admin_token = api.admin_token()

    anonymous = protected_client.get("/test-only/auth/admin")
    regular_user = protected_client.get(
        "/test-only/auth/admin", headers=api.authorization(regular_token)
    )
    admin = protected_client.get(
        "/test-only/auth/admin", headers=api.authorization(admin_token)
    )

    api.assert_error(anonymous, status_code=401, code="UNAUTHENTICATED")
    api.assert_error(regular_user, status_code=403, code="FORBIDDEN")
    assert admin.status_code == 200
