"""Alembic runs this file each time it applies or undoes a migration."""

from alembic import context

from episteme.config import get_database_path
from episteme.database import create_database_engine
from episteme.models import Base

# The app passes its own engine in. The `alembic` command does not, so we open the usual file.
engine = context.config.attributes.get("engine")
if engine is None:
    database_path = get_database_path()
    database_path.parent.mkdir(parents=True, exist_ok=True)
    engine = create_database_engine(database_path)

with engine.connect() as connection:
    # A migration may rebuild a table by dropping the old one. With links switched on, that would
    # also delete the rows that point to it, so we switch them off for this connection only.
    connection.exec_driver_sql("PRAGMA foreign_keys = OFF")
    connection.commit()
    context.configure(
        connection=connection,
        target_metadata=Base.metadata,
        # SQLite cannot change most columns in place. Batch mode rebuilds the table instead.
        render_as_batch=True,
    )
    with context.begin_transaction():
        context.run_migrations()
