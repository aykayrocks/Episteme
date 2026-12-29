"""Delete what was left of Google Drive: where each PDF was, and the permission to open it."""

import sqlalchemy as sa
from alembic import op

revision: str = "0022"
down_revision: str | None = "0021"
branch_labels: str | None = None
depends_on: str | None = None


def upgrade() -> None:
    op.drop_table("drive_files")
    op.drop_column("users", "drive_permission")


def downgrade() -> None:
    op.add_column("users", sa.Column("drive_permission", sa.Text(), nullable=True))
    op.create_table(
        "drive_files",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("file_hash", sa.String(64), nullable=False),
        sa.Column("drive_id", sa.String(200), nullable=False),
        sa.Column(
            "owner_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
            index=True,
        ),
        sa.UniqueConstraint("owner_id", "file_hash", name="uq_drive_files_file_hash"),
    )
