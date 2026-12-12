"""create events

Revision ID: 0002_create_events
Revises: 0001_create_users
Create Date: 2026-12-12
"""

from alembic import op
import sqlalchemy as sa


revision = "0002_create_events"
down_revision = "0001_create_users"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "events",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("code", sa.String(length=20), nullable=False, unique=True),
        sa.Column("name", sa.String(length=120), nullable=False),
        sa.Column("venue", sa.String(length=120), nullable=False),
        sa.Column("category", sa.String(length=10), nullable=False),
        sa.Column("starts_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("price", sa.Numeric(precision=9, scale=2), nullable=False),
        sa.Column("seats_available", sa.Integer(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
        sa.CheckConstraint(
            "category IN ('concert', 'conference', 'sports', 'theatre')",
            name="events_category_valid",
        ),
        sa.CheckConstraint("price >= 0", name="events_price_not_negative"),
        sa.CheckConstraint("seats_available >= 0", name="events_seats_not_negative"),
    )


def downgrade() -> None:
    op.drop_table("events")
