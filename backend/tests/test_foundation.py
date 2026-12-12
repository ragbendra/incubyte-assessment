import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from httpx import Response


def create_production_app() -> FastAPI:
    from app.main import create_app

    return create_app()


def create_error_handler_test_app() -> FastAPI:
    from app.errors import install_error_handlers

    app = FastAPI()
    install_error_handlers(app)

    @app.get("/test-only/validation/{value}")
    def validate(value: int) -> dict[str, int]:
        return {"value": value}

    @app.get("/test-only/error")
    def raise_unexpected_error() -> None:
        raise RuntimeError("test-only failure")

    return app


def assert_error(
    response: Response,
    *,
    status_code: int,
    code: str,
    has_fields: bool,
) -> None:
    assert response.status_code == status_code

    body = response.json()
    assert body["code"] == code
    assert isinstance(body["message"], str)
    assert body["message"]
    assert ("fields" in body) is has_fields
    if has_fields:
        assert isinstance(body["fields"], list)


def test_unknown_route_uses_the_error_format() -> None:
    response = TestClient(create_production_app()).get("/api/unknown")

    assert_error(response, status_code=404, code="NOT_FOUND", has_fields=False)


def test_validation_error_uses_the_error_format() -> None:
    response = TestClient(create_error_handler_test_app()).get(
        "/test-only/validation/not-an-integer"
    )

    assert_error(response, status_code=422, code="VALIDATION", has_fields=True)


def test_unexpected_error_uses_a_generic_error_format() -> None:
    response = TestClient(
        create_error_handler_test_app(), raise_server_exceptions=False
    ).get("/test-only/error")

    assert_error(response, status_code=500, code="INTERNAL", has_fields=False)
    assert "test-only failure" not in response.json()["message"]


@pytest.mark.parametrize("path", ["/docs", "/redoc", "/openapi.json"])
def test_api_documentation_routes_are_not_served(path: str) -> None:
    response = TestClient(create_production_app()).get(path)

    assert_error(response, status_code=404, code="NOT_FOUND", has_fields=False)


def test_unexpected_error_is_logged_without_reaching_the_response(
    caplog: pytest.LogCaptureFixture,
) -> None:
    response = TestClient(
        create_error_handler_test_app(), raise_server_exceptions=False
    ).get("/test-only/error")

    assert response.status_code == 500
    assert any(
        record.exc_info is not None and "test-only failure" in str(record.exc_info[1])
        for record in caplog.records
    )


def test_validation_error_fields_contain_only_location_and_message() -> None:
    response = TestClient(create_error_handler_test_app()).get(
        "/test-only/validation/not-an-integer"
    )

    fields = response.json()["fields"]
    assert fields
    assert all(set(field) == {"loc", "msg"} for field in fields)


def test_health_returns_service_unavailable_when_database_cannot_be_reached(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv(
        "DATABASE_URL",
        "postgresql+psycopg://almanac:test-password@localhost:1/almanac",
    )

    response = TestClient(create_production_app()).get("/api/health")

    assert_error(
        response, status_code=503, code="SERVICE_UNAVAILABLE", has_fields=False
    )


@pytest.mark.parametrize(
    ("name", "value", "expected_message"),
    [
        ("DATABASE_URL", None, "DATABASE_URL"),
        ("JWT_SECRET", None, "JWT_SECRET"),
        ("JWT_SECRET", "short", "JWT_SECRET"),
        ("JWT_EXPIRES_MINUTES", "0", "JWT_EXPIRES_MINUTES"),
        ("JWT_EXPIRES_MINUTES", "-5", "JWT_EXPIRES_MINUTES"),
        ("JWT_EXPIRES_MINUTES", "soon", "JWT_EXPIRES_MINUTES"),
        (
            "JWT_SECRET",
            "replace-with-a-secret-of-at-least-32-bytes",
            "JWT_SECRET",
        ),
    ],
)
def test_startup_rejects_invalid_required_configuration(
    monkeypatch: pytest.MonkeyPatch,
    name: str,
    value: str | None,
    expected_message: str,
) -> None:
    if value is None:
        monkeypatch.delenv(name, raising=False)
    else:
        monkeypatch.setenv(name, value)

    with pytest.raises(ValueError, match=expected_message):
        create_production_app()
