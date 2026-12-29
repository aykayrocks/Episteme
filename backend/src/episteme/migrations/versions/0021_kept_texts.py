"""Keep the text of PDFs on the website, and the pieces of a large one while it arrives.

The table drive_files and the column users.drive_permission are of no use any more. A later version
has to delete them, because the old website still reads them while this one is being built.
"""

import sqlalchemy as sa
from alembic import op

revision: str = "0021"
down_revision: str | None = "0020"
branch_labels: str | None = None
depends_on: str | None = None


def _owner() -> sa.Column[int]:
    key = sa.ForeignKey("users.id", ondelete="CASCADE")
    return sa.Column("owner_id", sa.Integer(), key, nullable=False, index=True)


def upgrade() -> None:
    op.create_table(
        "kept_texts",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("file_hash", sa.String(64), nullable=False),
        sa.Column("is_pdf", sa.Boolean(), nullable=False),
        sa.Column("pages", sa.JSON(), nullable=False),
        sa.Column("page_count", sa.Integer(), nullable=False),
        sa.Column("is_partial", sa.Boolean(), nullable=False),
        _owner(),
        sa.UniqueConstraint("owner_id", "file_hash", name="uq_kept_texts_file_hash"),
    )
    op.create_table(
        "upload_pieces",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("ticket", sa.String(64), nullable=False),
        sa.Column("number", sa.Integer(), nullable=False),
        sa.Column("content", sa.LargeBinary(), nullable=False),
        sa.Column("sent_at", sa.DateTime(timezone=True), nullable=False),
        _owner(),
        sa.UniqueConstraint("owner_id", "ticket", "number", name="uq_upload_pieces_number"),
    )


def downgrade() -> None:
    op.drop_table("upload_pieces")
    op.drop_table("kept_texts")
