"""Bookmark every paper that has a PDF or is in a collection, so one mark says "kept"."""

from alembic import op

revision: str = "0004"
down_revision: str | None = "0003"
branch_labels: str | None = None
depends_on: str | None = None


def upgrade() -> None:
    op.execute(
        "UPDATE papers SET bookmarked_at = added_at WHERE bookmarked_at IS NULL AND "
        "(file_hash IS NOT NULL OR id IN (SELECT paper_id FROM collection_papers))"
    )


def downgrade() -> None:
    """Nothing to undo: the older version also understands bookmarks."""
