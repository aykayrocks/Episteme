"""Opening the database file and keeping its structure up to date."""

from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import URL, Engine, NullPool, create_engine, text

MIGRATIONS_DIR = Path(__file__).parent / "migrations"


def create_database_engine(path: Path) -> Engine:
    """Create the engine, the object that opens connections to the database file.

    NullPool closes the file after each use. Opening a local file is fast, and Windows
    does not let a user copy, move or delete a file that a program still holds open.
    """
    return create_engine(URL.create("sqlite", database=str(path)), poolclass=NullPool)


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
