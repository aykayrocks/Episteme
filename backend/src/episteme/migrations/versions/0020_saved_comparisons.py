"""Let the user save a comparison under a name of their own."""

import sqlalchemy as sa
from alembic import op

revision: str = "0020"
down_revision: str | None = "0019"
branch_labels: str | None = None
depends_on: str | None = None


def upgrade() -> None:
    op.add_column("comparisons", sa.Column("saved_name", sa.String(100), nullable=True))
    op.add_column("comparisons", sa.Column("saved_at", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    op.drop_column("comparisons", "saved_at")
    op.drop_column("comparisons", "saved_name")
