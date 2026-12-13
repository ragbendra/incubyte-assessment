import pytest
from fastapi.testclient import TestClient

from app.main import create_app


def test_api_docs_and_schema_are_available_outside_production(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("ENVIRONMENT", "development")

    with TestClient(create_app()) as client:
        docs = client.get("/api/docs")
        schema = client.get("/api/openapi.json")

    assert docs.status_code == 200
    assert schema.status_code == 200


def test_api_docs_and_schema_are_not_available_in_production(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("ENVIRONMENT", "production")

    with TestClient(create_app()) as client:
        docs = client.get("/api/docs")
        schema = client.get("/api/openapi.json")

    assert docs.status_code == 404
    assert schema.status_code == 404
