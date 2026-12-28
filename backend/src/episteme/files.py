"""Where a person's PDFs are: in a folder on their own computer, or in their own Google Drive.

The rest of Episteme only knows the fingerprint of a file (SHA-256), and asks the shelf for it.
"""

import logging
from contextlib import suppress
from dataclasses import dataclass
from pathlib import Path
from typing import TYPE_CHECKING, Protocol

from sqlalchemy import select
from sqlalchemy.orm import Session

from episteme.errors import SourceError
from episteme.models import DriveFile

if TYPE_CHECKING:
    from episteme.people import Person

log = logging.getLogger(__name__)


class Shelf(Protocol):
    def send(self, content: bytes, name: str, file_hash: str) -> str | None:
        """Do the slow part of keeping a file, before the database is open.

        Returns its number in Google Drive, if that is where it went.
        """

    def keep(self, session: Session, file_hash: str, content: bytes, drive_id: str | None) -> bool:
        """Keep a file under its fingerprint. False if there is no place for it."""

    def read(self, file_hash: str | None) -> bytes | None:
        """Get a file. None if it was never kept. Raises SourceError if Google Drive fails."""

    def forget(self, file_hash: str | None) -> None:
        """Nothing in the library needs this file any more."""


def is_pdf(content: bytes) -> bool:
    """Every PDF has this mark near its start, whatever the file is called.

    Some papers have no PDF, but a text file from PubMed Central. See manuscript.py.
    """
    return b"%PDF-" in content[:1024]


@dataclass(frozen=True)
class FolderShelf:
    """On someone's own computer."""

    folder: Path

    def send(self, content: bytes, name: str, file_hash: str) -> None:
        return None

    def keep(self, session: Session, file_hash: str, content: bytes, drive_id: str | None) -> bool:
        path = self.pdf_path(file_hash) if is_pdf(content) else self._text_path(file_hash)
        if path.is_file():
            return True
        self.folder.mkdir(parents=True, exist_ok=True)
        # Write under another name first, so a crash halfway never leaves a broken file behind.
        unfinished = path.with_suffix(".part")
        unfinished.write_bytes(content)
        unfinished.replace(path)
        return True

    def read(self, file_hash: str | None) -> bytes | None:
        if file_hash:
            for path in (self.pdf_path(file_hash), self._text_path(file_hash)):
                if path.is_file():
                    return path.read_bytes()
        return None

    def forget(self, file_hash: str | None) -> None:
        if file_hash:
            for path in (self.pdf_path(file_hash), self._text_path(file_hash)):
                # Windows refuses to delete a file that is open. An extra file does no harm.
                with suppress(OSError):
                    path.unlink()

    def pdf_path(self, file_hash: str) -> Path:
        return self.folder / f"{file_hash}.pdf"

    def _text_path(self, file_hash: str) -> Path:
        return self.folder / f"{file_hash}.xml"


@dataclass(frozen=True)
class DriveShelf:
    """On the website. Only the numbers of the files are in our database."""

    person: "Person"

    def send(self, content: bytes, name: str, file_hash: str) -> str | None:
        kind = "application/pdf" if is_pdf(content) else "application/xml"
        try:
            return self.person.open_drive().add(content, name, kind, file_hash)
        except SourceError as error:
            # Without Drive, or with a full one, Episteme can still read a free copy.
            log.info("A free copy did not go to Drive: %s", type(error).__name__)
            return None

    def keep(self, session: Session, file_hash: str, content: bytes, drive_id: str | None) -> bool:
        if drive_id is None:
            return False
        row = session.scalar(select(DriveFile).where(DriveFile.file_hash == file_hash))
        if row:
            row.drive_id = drive_id
        else:
            session.add(DriveFile(file_hash=file_hash, drive_id=drive_id))
        return True

    def read(self, file_hash: str | None) -> bytes | None:
        drive_id = self.find(file_hash)
        return self.person.open_drive().read(drive_id) if drive_id else None

    def forget(self, file_hash: str | None) -> None:
        """The file belongs to the person, and may be of use to them elsewhere. So it stays."""

    def find(self, file_hash: str | None) -> str | None:
        with self.person.session() as session:
            return session.scalar(
                select(DriveFile.drive_id).where(DriveFile.file_hash == file_hash)
            )
