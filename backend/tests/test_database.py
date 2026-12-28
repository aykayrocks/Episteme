"""Integration tests: check our code together with a real SQLite file."""

import pytest
from alembic import command
from my_library import open_library
from sqlalchemy import Engine, inspect, select, text
from sqlalchemy.orm import Session

from episteme.database import migration_config, upgrade_database
from episteme.models import LOCAL_USER, Paper, Setting, User


def test_migrations_match_the_models(engine: Engine) -> None:
    # Fails if someone changes a class in models.py and forgets to write the migration.
    command.check(migration_config(engine))


@pytest.mark.usefixtures("on_a_laptop")
def test_migration_can_be_undone_and_applied_again(engine: Engine) -> None:
    command.downgrade(migration_config(engine), "base")
    assert "settings" not in inspect(engine).get_table_names()

    upgrade_database(engine)
    assert "settings" in inspect(engine).get_table_names()


def test_upgrading_twice_keeps_saved_data(engine: Engine) -> None:
    with open_library(engine) as session:
        session.add(Setting(key="theme", value="dark"))
        session.commit()

    upgrade_database(engine)

    with open_library(engine) as session:
        saved = session.get(Setting, (LOCAL_USER, "theme"))
        assert saved is not None
        assert saved.value == "dark"


@pytest.mark.usefixtures("on_a_laptop")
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

    with open_library(engine) as session:
        paper = session.get(Paper, 1)
        assert paper is not None
        assert paper.notes == [{"id": 1, "text": "It’s “good”.", "written_at": None}]
    command.downgrade(migration_config(engine), "0013")
    with engine.connect() as connection:
        assert connection.scalar(text("SELECT note FROM papers")) == "It’s “good”."


def test_what_was_there_before_owners_belongs_to_the_user_of_this_computer(engine: Engine) -> None:
    command.downgrade(migration_config(engine), "0014")
    with engine.begin() as connection:
        for table, columns, values in (
            ("settings", "key, value", "'use_groq', 'yes'"),
            ("collections", "name, created_at", "'Thesis', '2026-01-01'"),
            (
                "papers",
                "title, authors, is_retracted, questions, added_at",
                "'Clean air', '[]', false, '[]', '2026-01-01'",
            ),
            ("collection_papers", "collection_id, paper_id, added_at", "1, 1, '2026-01-01'"),
        ):
            connection.execute(text(f"INSERT INTO {table} ({columns}) VALUES ({values})"))

    # Up, down and up again: nothing may get lost on the way.
    upgrade_database(engine)
    command.downgrade(migration_config(engine), "0014")
    upgrade_database(engine)

    with open_library(engine) as session:
        paper = session.scalars(select(Paper)).one()
        assert (paper.owner_id, paper.title) == (LOCAL_USER, "Clean air")
        assert [one.name for one in paper.collections] == ["Thesis"]
        assert session.scalars(select(Setting.value)).all() == ["yes"]
    with Session(engine) as session:
        # A new user must not get the number that is taken.
        session.add(user := User())
        session.commit()
        assert user.id != LOCAL_USER
