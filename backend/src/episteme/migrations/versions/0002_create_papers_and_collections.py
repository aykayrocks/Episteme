"""Create the tables for papers and collections."""

import sqlalchemy as sa
from alembic import op

revision: str = "0002"
down_revision: str | None = "0001"
branch_labels: str | None = None
depends_on: str | None = None

# Only SQLite knows this way to ignore capital letters. Update 0015 replaces it.
NAME = sa.String(length=100).with_variant(sa.String(100, collation="NOCASE"), "sqlite")


def upgrade() -> None:
    op.create_table(
        "papers",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("doi", sa.String(length=300)),
        sa.Column("openalex_id", sa.String(length=20), unique=True),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("authors", sa.JSON(), nullable=False),
        sa.Column("year", sa.Integer()),
        sa.Column("venue", sa.Text()),
        sa.Column("abstract", sa.Text()),
        sa.Column("url", sa.Text()),
        sa.Column("pdf_url", sa.Text()),
        sa.Column("cited_by_count", sa.Integer()),
        sa.Column("is_retracted", sa.Boolean(), nullable=False),
        sa.Column("file_hash", sa.String(length=64), unique=True),
        sa.Column("file_name", sa.Text()),
        sa.Column("bookmarked_at", sa.DateTime(timezone=True)),
        sa.Column("added_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_papers_doi", "papers", ["doi"])
    op.create_table(
        "collections",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("name", NAME, nullable=False, unique=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_table(
        "collection_papers",
        sa.Column(
            "collection_id",
            sa.Integer(),
            sa.ForeignKey("collections.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column(
            "paper_id",
            sa.Integer(),
            sa.ForeignKey("papers.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("added_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_collection_papers_paper_id", "collection_papers", ["paper_id"])


def downgrade() -> None:
    op.drop_table("collection_papers")
    op.drop_table("collections")
    op.drop_table("papers")
