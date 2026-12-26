"""Keep where a paper is listed, such as arXiv, and where its abstract comes from."""

import sqlalchemy as sa
from alembic import op

revision: str = "0012"
down_revision: str | None = "0011"
branch_labels: str | None = None
depends_on: str | None = None


def upgrade() -> None:
    op.add_column("papers", sa.Column("indexed_in", sa.JSON(), nullable=True))
    op.add_column("papers", sa.Column("abstract_from", sa.String(50), nullable=True))
    # Answers from before this change do not say it. The next search asks OpenAlex again.
    op.execute("DELETE FROM saved_searches")


def downgrade() -> None:
    op.drop_column("papers", "abstract_from")
    op.drop_column("papers", "indexed_in")
