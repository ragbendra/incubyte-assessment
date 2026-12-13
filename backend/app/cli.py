import argparse
import os
import sys
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from getpass import getpass

from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session

from app.auth import password_hasher
from app.db import make_engine, make_session_factory
from app.models import Booking, Event, User
from app.schemas import AuthRequest

ADMIN_EMAIL = "admin@almanac.com"
DEMO_USER_EMAIL = "demo-user@gmail.com"
DEMO_PASSWORD = "DemoPass#2026"


def require_non_production() -> None:
    if os.environ.get("ENVIRONMENT", "").lower() == "production":
        raise ValueError("Commands refuse to run in production")


def database_session() -> tuple[Session, Engine]:
    database_url = os.environ.get("DATABASE_URL")
    if not database_url:
        raise ValueError("DATABASE_URL is required")
    engine = make_engine(database_url)
    return make_session_factory(engine)(), engine


def credentials(email: str, password: str) -> tuple[str, str]:
    validated = AuthRequest(email=email, password=password)
    return str(validated.email), validated.password


def create_admin(email: str, password: str) -> None:
    email, password = credentials(email, password)
    session, engine = database_session()
    try:
        existing = session.scalar(select(User).where(User.email == email))
        if existing is not None:
            if existing.role == "admin":
                return
            raise ValueError("A normal user already has that email")
        session.add(
            User(
                email=email, password_hash=password_hasher.hash(password), role="admin"
            )
        )
        session.commit()
    finally:
        session.close()
        engine.dispose()


def demo_events(now: datetime) -> list[Event]:
    return [
        Event(
            code="DEMO-001",
            name="Morning Raga",
            venue="Almanac Hall",
            category="concert",
            starts_at=now + timedelta(minutes=10),
            price=Decimal("500.00"),
            seats_available=40,
        ),
        Event(
            code="DEMO-002",
            name="The Full House",
            venue="West Theatre",
            category="theatre",
            starts_at=(now + timedelta(days=1)).replace(
                hour=19, minute=30, second=0, microsecond=0
            ),
            price=Decimal("1200.00"),
            seats_available=0,
        ),
        Event(
            code="DEMO-003",
            name="Final Whistle",
            venue="City Arena",
            category="sports",
            starts_at=(now + timedelta(days=2)).replace(
                hour=20, minute=0, second=0, microsecond=0
            ),
            price=Decimal("2500.00"),
            seats_available=1,
        ),
        Event(
            code="DEMO-004",
            name="Ideas in Practice",
            venue="Library Forum",
            category="conference",
            starts_at=(now + timedelta(days=3)).replace(
                hour=10, minute=0, second=0, microsecond=0
            ),
            price=Decimal("0.00"),
            seats_available=90,
        ),
        Event(
            code="DEMO-005",
            name="Strings at Sunset",
            venue="Riverside Stage",
            category="concert",
            starts_at=(now + timedelta(days=4)).replace(
                hour=19, minute=30, second=0, microsecond=0
            ),
            price=Decimal("1500.00"),
            seats_available=70,
        ),
        Event(
            code="DEMO-006",
            name="Product Craft",
            venue="North Campus",
            category="conference",
            starts_at=(now + timedelta(days=5)).replace(
                hour=18, minute=0, second=0, microsecond=0
            ),
            price=Decimal("800.00"),
            seats_available=60,
        ),
        Event(
            code="DEMO-007",
            name="Saturday Derby",
            venue="City Arena",
            category="sports",
            starts_at=(now + timedelta(days=6)).replace(
                hour=15, minute=30, second=0, microsecond=0
            ),
            price=Decimal("1000.00"),
            seats_available=120,
        ),
        Event(
            code="DEMO-008",
            name="Paper Lanterns",
            venue="West Theatre",
            category="theatre",
            starts_at=(now + timedelta(days=7)).replace(
                hour=20, minute=0, second=0, microsecond=0
            ),
            price=Decimal("650.00"),
            seats_available=50,
        ),
    ]


def ensure_demo_user(session: Session, email: str, role: str, name: str) -> User:
    user = session.scalar(select(User).where(User.email == email))
    if user is None:
        user = User(
            email=email,
            password_hash=password_hasher.hash(DEMO_PASSWORD),
            role=role,
            full_name=name,
        )
        session.add(user)
        session.flush()
        return user
    if user.role != role:
        raise ValueError(f"{email} is not an {role}")
    return user


def seed_demo() -> None:
    session, engine = database_session()
    try:
        ensure_demo_user(session, ADMIN_EMAIL, "admin", "Demo Admin")
        user = ensure_demo_user(session, DEMO_USER_EMAIL, "user", "Demo User")
        existing_codes = set(session.scalars(select(Event.code)))
        for event in demo_events(datetime.now(UTC)):
            if event.code not in existing_codes:
                session.add(event)

        past_event = session.scalar(select(Event).where(Event.code == "DEMO-009"))
        if past_event is None:
            past_event = Event(
                code="DEMO-009",
                name="Last Season's Encore",
                venue="Almanac Hall",
                category="concert",
                starts_at=datetime.now(UTC) - timedelta(days=1),
                price=Decimal("500.00"),
                seats_available=49,
            )
            session.add(past_event)
            session.flush()
        if (
            session.scalar(select(Booking).where(Booking.event_id == past_event.id))
            is None
        ):
            session.add(
                Booking(
                    user_id=user.id,
                    event_id=past_event.id,
                    tickets=1,
                    total_price=Decimal("500.00"),
                    booked_at=datetime.now(UTC) - timedelta(days=2),
                    status="confirmed",
                )
            )
        session.commit()
    finally:
        session.close()
        engine.dispose()


def parse_arguments(argv: list[str] | None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(prog="app.cli")
    commands = parser.add_subparsers(dest="command", required=True)
    create = commands.add_parser("create-admin")
    create.add_argument("--email", required=True)
    commands.add_parser("seed-demo")
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    try:
        arguments = parse_arguments(argv)
        require_non_production()
        if arguments.command == "create-admin":
            password = os.environ.get("ADMIN_PASSWORD") or getpass("Admin password: ")
            create_admin(arguments.email, password)
        else:
            seed_demo()
    except (ValidationError, ValueError) as error:
        print(error, file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
