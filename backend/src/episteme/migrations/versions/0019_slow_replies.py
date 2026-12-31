"""Keep the replies to slow requests for a while, in case they get lost on the way."""

import sqlalchemy as sa
from alembic import op

revision: str = "0019"
down_revision: str | None = "0018"
branch_labels: str | None = None
depends_on: str | None = None


def upgrade() -> None:
    op.create_table(
        "slow_replies",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("ticket", sa.String(64), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("status", sa.Integer(), nullable=True),
        sa.Column("body", sa.Text(), nullable=True),
        sa.Column(
            "owner_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.UniqueConstraint("owner_id", "ticket", name="uq_slow_replies_ticket"),
    )
    op.create_index("ix_slow_replies_owner_id", "slow_replies", ["owner_id"])


def downgrade() -> None:
    op.drop_table("slow_replies")
