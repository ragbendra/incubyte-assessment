import os
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, text

TEST_DATABASE_URL = "postgresql+psycopg://almanac:test-password@localhost:5432/almanac_test"

os.environ["DATABASE_URL"] = TEST_DATABASE_URL
os.environ.setdefault("JWT_SECRET", "stage-one-test-secret-that-is-at-least-32-bytes")


@pytest.fixture(scope="session", autouse=True)
def migrate_database() -> None:
    backend_directory = Path(__file__).parents[1]
    config = Config(str(backend_directory / "alembic.ini"))
    config.set_main_option("sqlalchemy.url", TEST_DATABASE_URL)
    config.set_main_option("script_location", str(backend_directory / "alembic"))
    command.upgrade(config, "head")


@pytest.fixture(autouse=True)
def clean_tables() -> None:
    engine = create_engine(TEST_DATABASE_URL)
    with engine.begin() as connection:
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
    engine.dispose()