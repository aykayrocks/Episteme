"""Remember which PDFs Episteme downloaded itself, and which ones the user uploaded."""

import sqlalchemy as sa
from alembic import op

revision: str = "0009"
down_revision: str | None = "0008"
branch_labels: str | None = None
depends_on: str | None = None


def upgrade() -> None:
    # Until now, every PDF came from the user.
    for name in ("is_file_found", "has_looked_online"):
        op.add_column(
            "papers", sa.Column(name, sa.Boolean(), nullable=False, server_default=sa.false())
        )


def downgrade() -> None:
    op.drop_column("papers", "has_looked_online")
    op.drop_column("papers", "is_file_found")
