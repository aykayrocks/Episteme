"""Give papers tags, reading progress and the publication details that a citation needs."""

import sqlalchemy as sa
from alembic import op

revision: str = "0010"
down_revision: str | None = "0009"
branch_labels: str | None = None
depends_on: str | None = None


def upgrade() -> None:
    op.add_column("papers", sa.Column("tags", sa.JSON(), nullable=False, server_default="[]"))
    op.add_column("papers", sa.Column("reading_status", sa.String(20)))
    op.add_column("papers", sa.Column("reading_page", sa.Integer()))
    op.add_column("papers", sa.Column("reading_since", sa.DateTime(timezone=True)))
    # Empty for papers stored before this. citations.py asks OpenAlex when it needs the details.
    op.add_column("papers", sa.Column("publication", sa.JSON()))


def downgrade() -> None:
    for name in ("publication", "reading_since", "reading_page", "reading_status", "tags"):
        op.drop_column("papers", name)
