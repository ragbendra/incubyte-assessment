import os
from collections.abc import Iterator
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest
from alembic.config import Config
from argon2 import PasswordHasher
from fastapi.testclient import TestClient
from httpx import Response
from sqlalchemy import create_engine, text
from sqlalchemy.engine import URL, Engine, make_url

from alembic import command
from app import auth
from app.clock import FixedClock

DEFAULT_DATABASE_URL = (
    "postgresql+psycopg://almanac:test-password@127.0.0.1:5432/almanac"
)
FIXED_NOW = datetime(2026, 6, 1, 12, 0, tzinfo=UTC)
USER_EMAIL = "user@example.com"
ADMIN_EMAIL = "admin@example.com"
PASSWORD = "correct-password"


def build_test_database_url() -> URL:
    """Derive the test database from DATABASE_URL, always with a _test suffix.

    The suffix is the guard that stops the tests from truncating a real database.
    """
    url = make_url(os.environ.get("DATABASE_URL", DEFAULT_DATABASE_URL))
    name = url.database or "almanac"
    return url.set(database=name if name.endswith("_test") else f"{name}_test")


TEST_DATABASE_URL = build_test_database_url()
TEST_DATABASE_NAME = TEST_DATABASE_URL.database or "almanac_test"

os.environ["DATABASE_URL"] = TEST_DATABASE_URL.render_as_string(hide_password=False)
os.environ.setdefault("JWT_SECRET", "stage-one-test-secret-that-is-at-least-32-bytes")
auth.password_hasher = PasswordHasher(time_cost=1, memory_cost=1_024, parallelism=1)


def ensure_test_database() -> None:
    maintenance = create_engine(
        TEST_DATABASE_URL.set(database="postgres"), isolation_level="AUTOCOMMIT"
    )
    try:
        with maintenance.connect() as connection:
            exists = connection.execute(
                text("SELECT 1 FROM pg_database WHERE datname = :name"),
                {"name": TEST_DATABASE_NAME},
            ).scalar()
            if not exists:
                quoted = TEST_DATABASE_NAME.replace('"', '""')
                connection.execute(text(f'CREATE DATABASE "{quoted}"'))
    finally:
        maintenance.dispose()


@pytest.fixture(scope="session", autouse=True)
def migrate_database() -> None:
    ensure_test_database()
    backend_directory = Path(__file__).parents[1]
    config = Config(str(backend_directory / "alembic.ini"))
    config.set_main_option("script_location", str(backend_directory / "alembic"))
    command.upgrade(config, "head")


@pytest.fixture(scope="session")
def test_engine() -> Iterator[Engine]:
    engine = create_engine(TEST_DATABASE_URL)
    yield engine
    engine.dispose()


@pytest.fixture(autouse=True)
def clean_tables(test_engine: Engine) -> None:
    with test_engine.begin() as connection:
        names = (
            connection.execute(
                text(
                    "SELECT tablename FROM pg_tables "
                    "WHERE schemaname = 'public' AND tablename <> 'alembic_version'"
                )
            )
            .scalars()
            .all()
        )
        if names:
            quoted = ", ".join(f'"{name}"' for name in names)
            connection.execute(text(f"TRUNCATE {quoted} RESTART IDENTITY CASCADE"))


class Api:
    """Small helpers shared by the HTTP tests."""

    def __init__(self, client: TestClient) -> None:
        self.client = client

    def register(self, email: str = USER_EMAIL, password: str = PASSWORD) -> Response:
        response: Response = self.client.post(
            "/api/auth/register", json={"email": email, "password": password}
        )
        return response

    def login(self, email: str = USER_EMAIL, password: str = PASSWORD) -> Response:
        response: Response = self.client.post(
            "/api/auth/login", json={"email": email, "password": password}
        )
        return response

    def user_token(self, email: str = USER_EMAIL) -> tuple[int, str]:
        registration = self.register(email)
        assert registration.status_code == 201
        login = self.login(email)
        assert login.status_code == 200
        user_id: int = registration.json()["id"]
        token: str = login.json()["access_token"]
        return user_id, token

    def admin_token(self, email: str = ADMIN_EMAIL) -> str:
        user_id, token = self.user_token(email)
        self.execute("UPDATE users SET role = 'admin' WHERE id = :id", id=user_id)
        return token

    def execute(self, statement: str, **parameters: object) -> None:
        engine = create_engine(os.environ["DATABASE_URL"])
        try:
            with engine.begin() as connection:
                connection.execute(text(statement), parameters)
        finally:
            engine.dispose()

    def scalar(self, statement: str, **parameters: object) -> Any:
        engine = create_engine(os.environ["DATABASE_URL"])
        try:
            with engine.connect() as connection:
                return connection.execute(text(statement), parameters).scalar_one()
        finally:
            engine.dispose()

    @staticmethod
    def authorization(token: str) -> dict[str, str]:
        return {"Authorization": f"Bearer {token}"}

    @staticmethod
    def assert_error(response: Response, *, status_code: int, code: str) -> None:
        assert response.status_code == status_code
        assert response.json()["code"] == code


@pytest.fixture
def app_client() -> Iterator[TestClient]:
    from app.main import create_app

    with TestClient(create_app(clock=FixedClock(FIXED_NOW))) as client:
        yield client


@pytest.fixture
def api(app_client: TestClient) -> Api:
    return Api(app_client)
