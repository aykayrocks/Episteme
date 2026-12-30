"""Remember the web page that has a free copy of a paper, for papers without a known PDF."""

import sqlalchemy as sa
from alembic import op

revision: str = "0023"
down_revision: str | None = "0022"
branch_labels: str | None = None
depends_on: str | None = None


def upgrade() -> None:
    # Empty for papers stored before this, until a search finds them again.
    op.add_column("papers", sa.Column("free_url", sa.Text()))


def downgrade() -> None:
    op.drop_column("papers", "free_url")
