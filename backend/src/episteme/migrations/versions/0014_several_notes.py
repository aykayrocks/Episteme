"""Let a paper have several notes, and stop asking which page the user is on."""

import json

import sqlalchemy as sa
from alembic import op

revision: str = "0014"
down_revision: str | None = "0013"
branch_labels: str | None = None
depends_on: str | None = None


def upgrade() -> None:
    op.add_column("papers", sa.Column("notes", sa.JSON(), nullable=False, server_default="[]"))
    # We never stored when the one note was written, so it has no date.
    papers = op.get_bind().execute(sa.text("SELECT id, note FROM papers WHERE note IS NOT NULL"))
    for paper_id, text in papers.all():
        _set(paper_id, "notes", json.dumps([{"id": 1, "text": text, "written_at": None}]))
    op.drop_column("papers", "note")
    op.drop_column("papers", "reading_page")


def downgrade() -> None:
    op.add_column("papers", sa.Column("reading_page", sa.Integer()))
    op.add_column("papers", sa.Column("note", sa.Text()))
    papers = op.get_bind().execute(sa.text("SELECT id, notes FROM papers WHERE notes != '[]'"))
    for paper_id, notes in papers.all():
        _set(paper_id, "note", "\n\n".join(note["text"] for note in json.loads(notes)))
    op.drop_column("papers", "notes")


def _set(paper_id: int, column: str, value: str) -> None:
    papers = sa.table("papers", sa.column("id"), sa.column(column))
    op.execute(papers.update().where(papers.c.id == paper_id).values({column: value}))
