"""Whose library this is. Every request works for one person, and sees only what is theirs.

The check is here, in one place, and not in each query. A session from Person.session() adds "that
belongs to this person" to everything it reads, changes or deletes, and writes the owner on
everything new. So a forgotten check elsewhere cannot show one student the papers of another.
"""

from dataclasses import dataclass
from pathlib import Path
from typing import Any

from fastapi import Request
from sqlalchemy import Engine, event, func, select
from sqlalchemy.orm import ORMExecuteState, Session, with_loader_criteria

from episteme.drive import Drive, OpenDrive
from episteme.errors import NoDrive
from episteme.files import DriveShelf, FolderShelf, Shelf
from episteme.models import LOCAL_USER, Owned


@dataclass(frozen=True)
class Person:
    id: int
    engine: Engine
    # The folder for everybody's files.
    folder: Path
    # Only on the website, where each person's files are in their own Google Drive.
    drive: Drive | None = None

    @property
    def pdf_folder(self) -> Path:
        """Each person has a folder, so removing a PDF never removes another person's copy.

        The user of this computer keeps the main folder, where their files have always been.
        """
        return self.folder if self.id == LOCAL_USER else self.folder / str(self.id)

    @property
    def shelf(self) -> Shelf:
        return DriveShelf(self) if self.drive else FolderShelf(self.pdf_folder)

    def open_drive(self) -> OpenDrive:
        """Raises SourceError if Google does not let us in."""
        if self.drive is None:
            raise NoDrive
        return self.drive.open(self.engine, self.id)

    def session(self) -> Session:
        session = Session(self.engine)
        event.listen(session, "do_orm_execute", self._only_mine)
        event.listen(session, "before_flush", self._sign)
        return session

    def _only_mine(self, state: ORMExecuteState) -> None:
        if not state.is_select:
            self._wait_for_turn(state.session)
        owner_id = self.id
        state.statement = state.statement.options(
            with_loader_criteria(
                Owned, lambda table: table.owner_id == owner_id, include_aliases=True
            )
        )

    def _sign(self, session: Session, *_: Any) -> None:
        self._wait_for_turn(session)
        for row in session.new:
            if isinstance(row, Owned):
                if row.owner_id not in (None, self.id):
                    raise PermissionError("This belongs to another person.")
                row.owner_id = self.id

    def _wait_for_turn(self, session: Session) -> None:
        """Let one person's changes happen one after the other, as they do in a SQLite file.

        PostgreSQL would run them side by side. Two searches at once could then both add the same
        paper. The lock ends with the transaction, and does not stop other people.
        """
        if self.engine.dialect.name == "postgresql":
            session.connection().execute(select(func.pg_advisory_xact_lock(self.id)))


def person_of(request: Request) -> Person:
    """The person who sent this request. app.py decides who that is."""
    state = request.app.state
    drive = state.website.drive if state.website else None
    return Person(state.who(request), state.engine, state.pdf_folder, drive)
