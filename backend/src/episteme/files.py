"""What Episteme keeps of a person's PDFs.

On someone's own computer, that is the file itself, in a folder. The website keeps only the text of
each page, in the database, and lets go of the file as soon as it has read it.

The rest of Episteme only knows the fingerprint of a file (SHA-256), and asks the shelf for what is
in it.
"""

from contextlib import suppress
from dataclasses import dataclass
from pathlib import Path
from typing import TYPE_CHECKING, Protocol

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from episteme.models import KeptText
from episteme.pdf import read_pdf

if TYPE_CHECKING:
    from episteme.people import Person

LARGEST_PDF = 50 * 1024 * 1024
# Longer than nearly every paper. A whole book would keep the backend busy for minutes.
MOST_PAGES = 200
# What the website keeps of one PDF. 200 full pages have fewer letters than this.
MOST_LETTERS = 1_000_000


@dataclass(frozen=True)
class FileText:
    """What a file says, before any cleaning."""

    # Some papers have no PDF, but a text file from PubMed Central. See manuscript.py.
    is_pdf: bool
    # The raw text of each page. A text file has no pages, so all of it is in the first one.
    pages: list[str]
    # The number of pages in the file. We read at most MOST_PAGES of them.
    page_count: int
    # True if one or more pages are missing, because they are damaged or the file is too long.
    is_partial: bool


class Shelf(Protocol):
    def prepare(self, content: bytes) -> FileText | None:
        """Do the slow part of keeping a file, before the database is open."""

    def keep(self, session: Session, file_hash: str, content: bytes, text: FileText | None) -> None:
        """Keep a file under its fingerprint. The caller commits."""

    def read(self, file_hash: str) -> FileText | None:
        """Get the text of a file. None if we do not have it."""

    def forget(self, session: Session, file_hash: str | None) -> None:
        """Nothing in the library needs this file any more. The caller commits."""


def is_pdf(content: bytes) -> bool:
    """Every PDF has this mark near its start, whatever the file is called."""
    return b"%PDF-" in content[:1024]


def read_file(content: bytes) -> FileText:
    if not is_pdf(content):
        return FileText(False, [content.decode("utf-8", errors="replace")], 1, is_partial=False)
    file = read_pdf(content, MOST_PAGES)
    return FileText(True, file.pages, file.page_count, file.is_partial)


@dataclass(frozen=True)
class FolderShelf:
    """On someone's own computer."""

    folder: Path

    def prepare(self, content: bytes) -> None:
        return None

    def keep(self, session: Session, file_hash: str, content: bytes, text: FileText | None) -> None:
        path = self.pdf_path(file_hash) if is_pdf(content) else self._text_path(file_hash)
        if path.is_file():
            return
        self.folder.mkdir(parents=True, exist_ok=True)
        # Write under another name first, so a crash halfway never leaves a broken file behind.
        unfinished = path.with_suffix(".part")
        unfinished.write_bytes(content)
        unfinished.replace(path)

    def read(self, file_hash: str) -> FileText | None:
        for path in (self.pdf_path(file_hash), self._text_path(file_hash)):
            if path.is_file():
                return read_file(path.read_bytes())
        return None

    def forget(self, session: Session, file_hash: str | None) -> None:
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
class TextShelf:
    """On the website. It never keeps the file."""

    person: "Person"

    def prepare(self, content: bytes) -> FileText:
        return read_file(content)

    def keep(self, session: Session, file_hash: str, content: bytes, text: FileText | None) -> None:
        text = text or read_file(content)
        pages = _shorten(text.pages) if text.is_pdf else text.pages
        row = session.scalar(select(KeptText).where(KeptText.file_hash == file_hash))
        if row is None:
            row = KeptText(file_hash=file_hash)
            session.add(row)
        row.is_pdf = text.is_pdf
        row.pages = pages
        row.page_count = text.page_count
        row.is_partial = text.is_partial or pages != text.pages

    def read(self, file_hash: str) -> FileText | None:
        with self.person.session() as session:
            row = session.scalar(select(KeptText).where(KeptText.file_hash == file_hash))
            if row is None:
                return None
            return FileText(row.is_pdf, row.pages, row.page_count, row.is_partial)

    def forget(self, session: Session, file_hash: str | None) -> None:
        if file_hash:
            session.execute(delete(KeptText).where(KeptText.file_hash == file_hash))


def _shorten(pages: list[str]) -> list[str]:
    """A strange PDF can hold far more text than any paper, and the database is small."""
    room = MOST_LETTERS
    kept = []
    for page in pages:
        if len(page) > room:
            break
        room -= len(page)
        kept.append(page)
    return kept
