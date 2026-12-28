"""Give every paper, list, comparison, report, gap and setting an owner.

All that is there already belongs to user 1, the user of this computer.
"""

import sqlalchemy as sa
from alembic import op

revision: str = "0015"
down_revision: str | None = "0014"
branch_labels: str | None = None
depends_on: str | None = None

OWNED = ("papers", "collections", "comparisons", "trend_reports", "saved_gaps")
# What nobody could have twice, and now nobody can have twice in their own library.
UNIQUE = {"papers": ("openalex_id", "file_hash"), "collections": ("name",)}
# The database chose these names itself. SQLite gives none, so Alembic needs this rule.
NAMES = {"uq": "%(table_name)s_%(column_0_name)s_key"}
NOCASE = sa.String(100).with_variant(sa.String(100, collation="NOCASE"), "sqlite")


def upgrade() -> None:
    op.create_table(
        "users",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("joined_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.execute("INSERT INTO users (id, joined_at) VALUES (1, CURRENT_TIMESTAMP)")
    if op.get_bind().dialect.name == "postgresql":
        # Its counter does not notice an ID that we choose ourselves.
        op.execute("SELECT setval(pg_get_serial_sequence('users', 'id'), 1)")

    for table in OWNED:
        with op.batch_alter_table(table, naming_convention=NAMES) as batch:
            batch.add_column(
                sa.Column("owner_id", sa.Integer(), nullable=False, server_default="1")
            )
            for column in UNIQUE.get(table, ()):
                batch.drop_constraint(f"{table}_{column}_key", type_="unique")
        with op.batch_alter_table(table) as batch:
            batch.alter_column("owner_id", server_default=None)
            batch.create_foreign_key(
                f"fk_{table}_owner_id", "users", ["owner_id"], ["id"], ondelete="CASCADE"
            )
            batch.create_index(f"ix_{table}_owner_id", ["owner_id"])
            if table == "papers":
                for column in UNIQUE[table]:
                    batch.create_unique_constraint(f"uq_papers_{column}", ["owner_id", column])
    op.create_index(
        "uq_collections_name", "collections", ["owner_id", sa.text("lower(name)")], unique=True
    )

    _rebuild_settings(with_owner=True)
    # These are only answers from the last day.
    op.drop_table("saved_searches")
    _create_saved_searches(_owner())


def downgrade() -> None:
    # The older version knows only one person.
    for table in (*OWNED, "settings"):
        op.execute(f"DELETE FROM {table} WHERE owner_id != 1")
    op.execute("DELETE FROM collection_papers WHERE paper_id NOT IN (SELECT id FROM papers)")

    op.drop_table("saved_searches")
    _create_saved_searches()
    _rebuild_settings(with_owner=False)

    op.drop_index("uq_collections_name", "collections")
    for table in OWNED:
        with op.batch_alter_table(table) as batch:
            for column in UNIQUE[table] if table == "papers" else ():
                batch.drop_constraint(f"uq_papers_{column}", type_="unique")
            batch.drop_index(f"ix_{table}_owner_id")
            batch.drop_constraint(f"fk_{table}_owner_id", type_="foreignkey")
            batch.drop_column("owner_id")
            if table == "collections":
                batch.alter_column("name", type_=NOCASE)
        with op.batch_alter_table(table) as batch:
            for column in UNIQUE.get(table, ()):
                batch.create_unique_constraint(f"{table}_{column}_key", [column])
    op.drop_table("users")


def _owner() -> sa.Column[int]:
    link = sa.ForeignKey("users.id", ondelete="CASCADE")
    return sa.Column("owner_id", sa.Integer(), link, primary_key=True)


def _create_saved_searches(*owner: sa.Column[int]) -> None:
    op.create_table(
        "saved_searches",
        *owner,
        sa.Column("request", sa.Text(), primary_key=True),
        sa.Column("total", sa.Integer(), nullable=False),
        sa.Column("paper_ids", sa.JSON(), nullable=False),
        sa.Column("fetched_at", sa.DateTime(timezone=True), nullable=False),
    )


def _rebuild_settings(*, with_owner: bool) -> None:
    rows = op.get_bind().execute(sa.text("SELECT key, value FROM settings")).mappings().all()
    op.drop_table("settings")
    settings = op.create_table(
        "settings",
        *([_owner()] if with_owner else []),
        sa.Column("key", sa.String(length=100), primary_key=True),
        sa.Column("value", sa.Text(), nullable=False),
    )
    owner = {"owner_id": 1} if with_owner else {}
    op.bulk_insert(settings, [{**owner, **row} for row in rows])
