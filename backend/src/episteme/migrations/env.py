"""Alembic runs this file each time it applies or undoes a migration."""

from pathlib import Path

from alembic import context

from episteme.config import get_database_place
from episteme.database import create_database_engine
from episteme.models import Base

# Of no use any more, and still in the database. 0021_kept_texts.py says why.
LEFT_OVER = {"drive_files", "drive_permission"}

# The app passes its own engine in. The `alembic` command does not, so we open the usual file.
engine = context.config.attributes.get("engine")
if engine is None:
    place = get_database_place()
    if isinstance(place, Path):
        place.parent.mkdir(parents=True, exist_ok=True)
    engine = create_database_engine(place)

with engine.connect() as connection:
    # A migration may rebuild a table by dropping the old one. With links switched on, that would
    # also delete the rows that point to it, so we switch them off for this connection only.
    if engine.dialect.name == "sqlite":
        connection.exec_driver_sql("PRAGMA foreign_keys = OFF")
        connection.commit()
    context.configure(
        connection=connection,
        target_metadata=Base.metadata,
        # SQLite cannot change most columns in place. Batch mode rebuilds the table instead.
        render_as_batch=True,
        include_name=lambda name, *_: name not in LEFT_OVER,
    )
    with context.begin_transaction():
        context.run_migrations()
