"""Integration tests: check our code together with a real SQLite file."""

from alembic import command
from sqlalchemy import Engine, inspect
from sqlalchemy.orm import Session

from episteme.database import migration_config, upgrade_database
from episteme.models import Setting


def test_migrations_match_the_models(engine: Engine) -> None:
    # Fails if someone changes a class in models.py and forgets to write the migration.
    command.check(migration_config(engine))


def test_migration_can_be_undone_and_applied_again(engine: Engine) -> None:
    command.downgrade(migration_config(engine), "base")
    assert "settings" not in inspect(engine).get_table_names()

    upgrade_database(engine)
    assert "settings" in inspect(engine).get_table_names()


def test_upgrading_twice_keeps_saved_data(engine: Engine) -> None:
    with Session(engine) as session:
        session.add(Setting(key="theme", value="dark"))
        session.commit()

    upgrade_database(engine)

    with Session(engine) as session:
        saved = session.get(Setting, "theme")
        assert saved is not None
        assert saved.value == "dark"
