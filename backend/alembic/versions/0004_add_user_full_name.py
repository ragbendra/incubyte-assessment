"""add users.full_name

Revision ID: 0004_add_user_full_name
Revises: 0003_create_bookings
Create Date: 2026-12-13
"""

import sqlalchemy as sa

from alembic import op

revision = "0004_add_user_full_name"
down_revision = "0003_create_bookings"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column(
            "full_name", sa.String(length=100), nullable=False, server_default=""
        ),
    )


def downgrade() -> None:
    op.drop_column("users", "full_name")
