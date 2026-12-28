"""Opening the database and keeping its structure up to date.

On someone's own computer, the database is a SQLite file. The website uses PostgreSQL, which is made
for many people at once.
"""

from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import URL, Engine, NullPool, create_engine, event, text
from sqlalchemy.engine.interfaces import DBAPIConnection

MIGRATIONS_DIR = Path(__file__).parent / "migrations"


def create_database_engine(place: Path | URL) -> Engine:
    """Create the engine, the object that opens connections to the database."""
    if isinstance(place, URL):
        return _create_postgres_engine(place)
    return _create_file_engine(place)


def _create_postgres_engine(address: URL) -> Engine:
    return create_engine(
        address.set(drivername="postgresql+psycopg"),
        # The database sleeps when nobody visits. Then an old connection is dead, so check it first.
        pool_pre_ping=True,
        # Neon shares its connections between programs, so nothing may be prepared on one of them.
        connect_args={"prepare_threshold": None},
    )


def _create_file_engine(path: Path) -> Engine:
    """Open a SQLite file.

    NullPool closes the file after each use. Opening a local file is fast, and Windows
    does not let a user copy, move or delete a file that a program still holds open.
    """
    engine = create_engine(URL.create("sqlite", database=str(path)), poolclass=NullPool)

    @event.listens_for(engine, "connect")
    def check_links_between_tables(connection: DBAPIConnection, _record: object) -> None:
        # SQLite ignores links to rows that do not exist, unless each connection asks it not to.
        cursor = connection.cursor()
        cursor.execute("PRAGMA foreign_keys = ON")
        cursor.close()

    return engine


def migration_config(engine: Engine) -> Config:
    """Tell Alembic where the migrations are and which database to change."""
    config = Config()
    config.set_main_option("script_location", str(MIGRATIONS_DIR).replace("%", "%%"))
    config.attributes["engine"] = engine
    return config


def upgrade_database(engine: Engine) -> None:
    """Apply every migration this database has not had yet."""
    command.upgrade(migration_config(engine), "head")


def read_schema_version(engine: Engine) -> str:
    """Return the ID of the last migration applied. Raises SQLAlchemyError if it cannot."""
    with engine.connect() as connection:
        query = text("SELECT version_num FROM alembic_version")
        version: str = connection.execute(query).scalar_one()
    return version
