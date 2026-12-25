"""Give each paper a profile, questions, a saved methodology and a note."""

import sqlalchemy as sa
from alembic import op

revision: str = "0005"
down_revision: str | None = "0004"
branch_labels: str | None = None
depends_on: str | None = None


def upgrade() -> None:
    op.add_column("papers", sa.Column("profile", sa.JSON(), nullable=True))
    op.add_column("papers", sa.Column("questions", sa.JSON(), nullable=False, server_default="[]"))
    op.add_column("papers", sa.Column("saved_method", sa.JSON(), nullable=True))
    op.add_column("papers", sa.Column("note", sa.Text(), nullable=True))


def downgrade() -> None:
    for name in ("note", "saved_method", "questions", "profile"):
        op.drop_column("papers", name)
