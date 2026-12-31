"""Check how papers and collections are stored together."""

import pytest
from alembic import command
from my_library import open_library
from sqlalchemy import Engine, func, select
from sqlalchemy.exc import IntegrityError

from episteme.database import migration_config, upgrade_database
from episteme.models import Collection, CollectionPaper, Paper


def make_paper(title: str) -> Paper:
    return Paper(title=title, authors=["Ada Lovelace"])


def test_a_paper_can_be_in_two_collections(engine: Engine) -> None:
    with open_library(engine) as session:
        paper = make_paper("Clean air")
        session.add_all(
            [Collection(name="Thesis", papers=[paper]), Collection(name="Air", papers=[paper])]
        )
        session.commit()

    with open_library(engine) as session:
        saved = session.scalars(select(Paper)).one()
        assert [collection.name for collection in saved.collections] == ["Air", "Thesis"]


def test_deleting_a_collection_keeps_its_papers(engine: Engine) -> None:
    with open_library(engine) as session:
        session.add(Collection(name="Thesis", papers=[make_paper("Clean air")]))
        session.commit()
        session.delete(session.scalars(select(Collection)).one())
        session.commit()

        assert session.scalar(select(func.count()).select_from(Paper)) == 1
        assert session.scalar(select(func.count()).select_from(CollectionPaper)) == 0


def test_two_collections_cannot_share_a_name(engine: Engine) -> None:
    with open_library(engine) as session:
        session.add_all([Collection(name="Thesis"), Collection(name="THESIS")])
        with pytest.raises(IntegrityError):
            session.commit()


def test_a_collection_cannot_hold_a_paper_that_does_not_exist(engine: Engine) -> None:
    with open_library(engine) as session:
        collection = Collection(name="Thesis")
        session.add(collection)
        session.flush()
        session.add(CollectionPaper(collection_id=collection.id, paper_id=999))
        with pytest.raises(IntegrityError):
            session.commit()


@pytest.mark.usefixtures("on_a_laptop")
def test_updating_an_older_database_keeps_saved_data(engine: Engine) -> None:
    command.downgrade(migration_config(engine), "0001")
    with engine.begin() as connection:
        connection.exec_driver_sql("INSERT INTO settings VALUES ('theme', 'dark')")

    upgrade_database(engine)

    with engine.connect() as connection:
        saved: str = connection.exec_driver_sql("SELECT value FROM settings").scalar_one()
    assert saved == "dark"
