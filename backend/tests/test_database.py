"""Integration tests: check our code together with a real SQLite file."""

from alembic import command
from sqlalchemy import Engine, inspect, text
from sqlalchemy.orm import Session

from episteme.database import migration_config, upgrade_database
from episteme.models import Paper, Setting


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


def test_the_one_note_from_before_becomes_the_first_of_several(engine: Engine) -> None:
    command.downgrade(migration_config(engine), "0013")
    with engine.begin() as connection:
        connection.execute(
            text(
                "INSERT INTO papers (id, title, authors, is_retracted, is_file_found,"
                " has_looked_online, questions, tags, note, added_at) VALUES"
                " (1, 'Clean air', '[]', 0, 0, 0, '[]', '[]', 'It’s “good”.', '2026-01-01')"
            )
        )

    upgrade_database(engine)

    with Session(engine) as session:
        paper = session.get(Paper, 1)
        assert paper is not None
        assert paper.notes == [{"id": 1, "text": "It’s “good”.", "written_at": None}]
    command.downgrade(migration_config(engine), "0013")
    with engine.connect() as connection:
        assert connection.scalar(text("SELECT note FROM papers")) == "It’s “good”."
