"""Count the free tries of each person, and the requests of each day.

SQLite would delete everybody's papers if we made the table "users" again, so this only adds to it.
"""

import sqlalchemy as sa
from alembic import op

revision: str = "0018"
down_revision: str | None = "0017"
branch_labels: str | None = None
depends_on: str | None = None


def upgrade() -> None:
    op.add_column(
        "users", sa.Column("tries_used", sa.Integer(), nullable=False, server_default="0")
    )
    op.add_column(
        "users",
        sa.Column("knows_try_rules", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.create_table(
        "free_requests",
        sa.Column("day", sa.Date(), primary_key=True),
        sa.Column("count", sa.Integer(), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("free_requests")
    op.drop_column("users", "knows_try_rules")
    op.drop_column("users", "tries_used")
