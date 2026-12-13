import os
import subprocess
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from conftest import Api

BACKEND_DIRECTORY = Path(__file__).parents[1]
ADMIN_EMAIL = "admin@almanac.com"
DEMO_USER_EMAIL = "demo-user@gmail.com"
DEMO_PASSWORD = "DemoPass#2026"


def run_cli(
    *arguments: str, environment: dict[str, str] | None = None
) -> subprocess.CompletedProcess[str]:
    command_environment = os.environ.copy()
    command_environment.update(environment or {})
    return subprocess.run(
        ["uv", "run", "python", "-m", "app.cli", *arguments],
        cwd=BACKEND_DIRECTORY,
        env=command_environment,
        capture_output=True,
        text=True,
        check=False,
    )


def test_create_admin_creates_an_admin_from_the_environment_password(api: Api) -> None:
    result = run_cli(
        "create-admin",
        "--email",
        ADMIN_EMAIL,
        environment={"ADMIN_PASSWORD": DEMO_PASSWORD},
    )

    assert result.returncode == 0
    assert (
        api.scalar("SELECT role FROM users WHERE email = :email", email=ADMIN_EMAIL)
        == "admin"
    )
    login = api.login(ADMIN_EMAIL, DEMO_PASSWORD)
    assert login.status_code == 200
    assert login.json()["user"] == {
        "id": 1,
        "email": ADMIN_EMAIL,
        "full_name": "",
        "role": "admin",
    }


def test_create_admin_is_a_no_op_for_an_existing_admin_and_refuses_a_user(
    api: Api,
) -> None:
    first = run_cli(
        "create-admin",
        "--email",
        ADMIN_EMAIL,
        environment={"ADMIN_PASSWORD": DEMO_PASSWORD},
    )
    assert first.returncode == 0
    password_hash = api.scalar(
        "SELECT password_hash FROM users WHERE email = :email", email=ADMIN_EMAIL
    )

    repeated = run_cli(
        "create-admin",
        "--email",
        ADMIN_EMAIL,
        environment={"ADMIN_PASSWORD": "different-password"},
    )

    assert repeated.returncode == 0
    assert (
        api.scalar(
            "SELECT password_hash FROM users WHERE email = :email", email=ADMIN_EMAIL
        )
        == password_hash
    )

    api.user_token("normal-user@example.com")
    conflict = run_cli(
        "create-admin",
        "--email",
        "normal-user@example.com",
        environment={"ADMIN_PASSWORD": DEMO_PASSWORD},
    )

    assert conflict.returncode != 0
    assert "normal user" in conflict.stderr.lower()
    assert (
        api.scalar(
            "SELECT role FROM users WHERE email = :email",
            email="normal-user@example.com",
        )
        == "user"
    )


def test_seed_demo_is_idempotent_and_creates_the_required_records(api: Api) -> None:
    before = datetime.now(UTC)

    first = run_cli("seed-demo")
    assert first.returncode == 0
    first_counts = {
        "events": api.scalar("SELECT count(*) FROM events"),
        "users": api.scalar("SELECT count(*) FROM users"),
        "bookings": api.scalar("SELECT count(*) FROM bookings"),
    }
    second = run_cli("seed-demo")

    assert second.returncode == 0
    assert {
        "events": api.scalar("SELECT count(*) FROM events"),
        "users": api.scalar("SELECT count(*) FROM users"),
        "bookings": api.scalar("SELECT count(*) FROM bookings"),
    } == first_counts
    assert (
        8
        <= api.scalar("SELECT count(*) FROM events WHERE starts_at > :now", now=before)
        <= 10
    )
    assert set(
        api.scalar(
            "SELECT array_agg(DISTINCT category) FROM events WHERE starts_at > :now",
            now=before,
        )
    ) == {
        "concert",
        "conference",
        "sports",
        "theatre",
    }
    assert (
        api.scalar(
            "SELECT count(*) FROM events WHERE starts_at > :now AND seats_available = 0",
            now=before,
        )
        >= 1
    )
    assert (
        api.scalar(
            "SELECT count(*) FROM events WHERE starts_at > :now AND seats_available = 1",
            now=before,
        )
        >= 1
    )
    assert (
        api.scalar(
            "SELECT count(*) FROM events WHERE starts_at BETWEEN :early AND :late",
            early=before + timedelta(minutes=9),
            late=before + timedelta(minutes=11),
        )
        >= 1
    )
    assert (
        api.scalar(
            "SELECT count(DISTINCT to_char(starts_at AT TIME ZONE 'UTC', 'HH24:MI')) "
            "FROM events WHERE starts_at > :now",
            now=before,
        )
        >= 4
    )
    assert (
        api.scalar(
            "SELECT count(*) FROM events WHERE starts_at > :now "
            "AND price IN (500.00, 1200.00, 2500.00)",
            now=before,
        )
        == 3
    )
    assert (
        api.scalar(
            "SELECT count(*) FROM bookings b JOIN events e ON e.id = b.event_id "
            "WHERE e.starts_at < :now AND b.status = 'confirmed'",
            now=before,
        )
        == 1
    )
    assert api.login(ADMIN_EMAIL, DEMO_PASSWORD).status_code == 200
    assert api.login(DEMO_USER_EMAIL, DEMO_PASSWORD).status_code == 200


@pytest.mark.parametrize(
    ("arguments", "environment"),
    [
        (
            ("create-admin", "--email", ADMIN_EMAIL),
            {"ADMIN_PASSWORD": DEMO_PASSWORD, "ENVIRONMENT": "production"},
        ),
        (("seed-demo",), {"ENVIRONMENT": "production"}),
    ],
)
def test_cli_refuses_to_change_a_production_database(
    api: Api, arguments: tuple[str, ...], environment: dict[str, str]
) -> None:
    result = run_cli(*arguments, environment=environment)

    assert result.returncode != 0
    assert "production" in result.stderr.lower()
    assert api.scalar("SELECT count(*) FROM users") == 0
    assert api.scalar("SELECT count(*) FROM events") == 0
