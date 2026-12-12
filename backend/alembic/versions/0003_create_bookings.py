"""create bookings

Revision ID: 0003_create_bookings
Revises: 0002_create_events
Create Date: 2026-12-12
"""

import sqlalchemy as sa

from alembic import op

revision = "0003_create_bookings"
down_revision = "0002_create_events"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "bookings",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("event_id", sa.Integer(), sa.ForeignKey("events.id"), nullable=False),
        sa.Column("tickets", sa.Integer(), nullable=False),
        sa.Column("total_price", sa.Numeric(precision=9, scale=2), nullable=False),
        sa.Column(
            "booked_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
        sa.Column(
            "status", sa.String(length=9), nullable=False, server_default="confirmed"
        ),
        sa.CheckConstraint("tickets >= 1", name="bookings_tickets_positive"),
        sa.CheckConstraint(
            "status IN ('confirmed', 'cancelled')", name="bookings_status_valid"
        ),
    )


def downgrade() -> None:
    op.drop_table("bookings")
