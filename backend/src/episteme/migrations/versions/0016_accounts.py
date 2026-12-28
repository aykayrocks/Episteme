"""Remember who signed in with Google.

SQLite would delete everybody's papers if we made the table again, so this only adds columns.
"""

import sqlalchemy as sa
from alembic import op

revision: str = "0016"
down_revision: str | None = "0015"
branch_labels: str | None = None
depends_on: str | None = None

UNIQUE = {"google_id": 255, "code": 64}
TEXTS = ("name", "email", "drive_permission")


def upgrade() -> None:
    for column, length in UNIQUE.items():
        op.add_column("users", sa.Column(column, sa.String(length), nullable=True))
        op.create_index(f"ix_users_{column}", "users", [column], unique=True)
    for column in TEXTS:
        op.add_column("users", sa.Column(column, sa.Text(), nullable=True))


def downgrade() -> None:
    for column in reversed(TEXTS):
        op.drop_column("users", column)
    for column in reversed(UNIQUE):
        op.drop_index(f"ix_users_{column}", "users")
        op.drop_column("users", column)
