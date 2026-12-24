"""Remember recent searches, and let a collection have a description."""

import sqlalchemy as sa
from alembic import op

revision: str = "0003"
down_revision: str | None = "0002"
branch_labels: str | None = None
depends_on: str | None = None


def upgrade() -> None:
    op.add_column("collections", sa.Column("description", sa.Text()))
    op.create_table(
        "saved_searches",
        sa.Column("request", sa.Text(), primary_key=True),
        sa.Column("total", sa.Integer(), nullable=False),
        sa.Column("paper_ids", sa.JSON(), nullable=False),
        sa.Column("fetched_at", sa.DateTime(timezone=True), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("saved_searches")
    op.drop_column("collections", "description")
