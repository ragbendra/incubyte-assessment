import os
from pathlib import Path

import pytest
from alembic.config import Config

from alembic import command

os.environ.setdefault(
    "DATABASE_URL",
    "postgresql+psycopg://almanac:test-password@localhost:5432/almanac",
)
os.environ.setdefault("JWT_SECRET", "stage-one-test-secret-that-is-at-least-32-bytes")


@pytest.fixture(scope="session", autouse=True)
def migrate_database() -> None:
    backend_directory = Path(__file__).parents[1]
    config = Config(str(backend_directory / "alembic.ini"))
    config.set_main_option("sqlalchemy.url", os.environ["DATABASE_URL"])
    config.set_main_option("script_location", str(backend_directory / "alembic"))
    command.upgrade(config, "head")
