"""Taking a large PDF in pieces, because the website's host refuses large requests.

The page cuts the file, sends the pieces, and then asks for the PDF to be added. Only then do we put
the pieces together. They stay in the database for a moment, and never for long.
"""

from datetime import timedelta
from typing import Annotated

from fastapi import APIRouter, Path, Request
from fastapi.concurrency import run_in_threadpool
from sqlalchemy import delete, select

from episteme.errors import refuse
from episteme.files import LARGEST_PDF
from episteme.models import UploadPiece, now
from episteme.people import Person, person_of

# Vercel accepts 4.5 MB. frontend/src/api.ts has the same number.
LARGEST_PIECE = 4 * 1024 * 1024
MOST_PIECES = -(-LARGEST_PDF // LARGEST_PIECE)
KEEP_FOR = timedelta(hours=1)

router = APIRouter()


@router.put("/api/upload-pieces/{ticket}/{number}", status_code=204)
async def take_piece(
    ticket: Annotated[str, Path(pattern=r"^[\w-]{20,64}$")],
    number: Annotated[int, Path(ge=0, lt=MOST_PIECES)],
    request: Request,
) -> None:
    """Keep one piece. The page makes up the ticket, one for each file."""
    content = bytearray()
    async for part in request.stream():
        content += part
        if len(content) > LARGEST_PIECE:
            raise refuse(413, "too_large", "This piece of the PDF is too large.")
    await run_in_threadpool(_keep, person_of(request), ticket, number, bytes(content))


def _keep(person: Person, ticket: str, number: int, content: bytes) -> None:
    with person.engine.begin() as connection:
        # Somebody may have closed the page halfway, and never come back.
        connection.execute(delete(UploadPiece).where(UploadPiece.sent_at < now() - KEEP_FOR))
    with person.session() as session:
        # One file at a time, so that nobody can fill the database with pieces.
        session.execute(delete(UploadPiece).where(UploadPiece.ticket != ticket))
        same = (UploadPiece.ticket == ticket, UploadPiece.number == number)
        session.execute(delete(UploadPiece).where(*same))
        session.add(UploadPiece(ticket=ticket, number=number, content=content))
        session.commit()


def put_together(person: Person, ticket: str, count: int) -> bytes:
    """Return the whole file, and forget the pieces."""
    with person.session() as session:
        mine = UploadPiece.ticket == ticket
        found = select(UploadPiece.number, UploadPiece.content).where(mine)
        pieces = session.execute(found.order_by(UploadPiece.number)).all()
        session.execute(delete(UploadPiece).where(mine))
        session.commit()
    if [one.number for one in pieces] != list(range(count)):
        raise refuse(409, "incomplete", "A part of the PDF did not arrive. Add it again.")
    return b"".join(one.content for one in pieces)
