"""Keep the fields of a paper, such as medicine, so we can warn when they do not match."""

import sqlalchemy as sa
from alembic import op

revision: str = "0007"
down_revision: str | None = "0006"
branch_labels: str | None = None
depends_on: str | None = None


def upgrade() -> None:
    op.add_column("papers", sa.Column("field_ids", sa.JSON(), nullable=True))
    # Answers from before this change have no fields. The next search asks OpenAlex again.
    op.execute("DELETE FROM saved_searches")


def downgrade() -> None:
    op.drop_column("papers", "field_ids")
