"""The papers the user keeps, and the collections they are grouped in.

The page calls a collection a list.
"""

from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, Request
from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from episteme.errors import refuse
from episteme.models import Collection, Paper, now
from episteme.pdf import delete_pdf
from episteme.search import PaperReply, ReadingStatus

router = APIRouter()


class CollectionReply(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    description: str | None


class CollectionForm(BaseModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
    description: Annotated[str, StringConstraints(strip_whitespace=True, max_length=1000)] = ""


class NoteForm(BaseModel):
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=20_000)]


Tag = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=50)]


class Tags(BaseModel):
    tags: Annotated[list[Tag], Field(max_length=30)]


class Reading(BaseModel):
    # None takes the paper off the reading list.
    status: ReadingStatus | None


@router.get("/api/papers")
def list_papers(request: Request) -> list[PaperReply]:
    """List every paper the user keeps, newest first. Each one names its collections."""
    with Session(request.app.state.engine) as session:
        papers = session.scalars(
            select(Paper)
            .where(Paper.bookmarked_at.is_not(None))
            .order_by(Paper.bookmarked_at.desc(), Paper.id.desc())
            .options(selectinload(Paper.collections))
        )
        return [PaperReply.model_validate(paper) for paper in papers]


@router.put("/api/papers/{paper_id}/saved")
def save_paper(paper_id: int, request: Request) -> PaperReply:
    with Session(request.app.state.engine) as session:
        paper = _get(session, Paper, paper_id)
        paper.keep()
        session.commit()
        return PaperReply.model_validate(paper)


@router.delete("/api/papers/{paper_id}/saved")
def remove_paper(paper_id: int, request: Request) -> PaperReply:
    """Take a paper out of My papers, with its collections and all the user made with it.

    If it is on the comparison list, that list still needs its PDF and its profile.
    """
    folder: Path = request.app.state.pdf_folder
    with Session(request.app.state.engine) as session:
        paper = _get(session, Paper, paper_id)
        file_hash = None if paper.is_listed else paper.file_hash
        paper.bookmarked_at = None
        paper.collections.clear()
        paper.notes = []
        paper.saved_method = None
        paper.forget_organising()
        if not paper.is_listed:
            paper.file_hash = paper.file_name = paper.profile = None
        paper.questions = []
        session.commit()
        delete_pdf(folder, file_hash)
        return PaperReply.model_validate(paper)


@router.post("/api/papers/{paper_id}/notes", status_code=201)
def add_note(paper_id: int, form: NoteForm, request: Request) -> PaperReply:
    """Add a note of the user's own. It never replaces another one."""
    with Session(request.app.state.engine) as session:
        paper = _get(session, Paper, paper_id)
        number = max((note["id"] for note in paper.notes), default=0) + 1
        note = {"id": number, "text": form.text, "written_at": now().isoformat()}
        paper.notes = [note, *paper.notes]
        paper.keep()
        session.commit()
        return PaperReply.model_validate(paper)


@router.put("/api/papers/{paper_id}/notes/{note_id}")
def change_note(paper_id: int, note_id: int, form: NoteForm, request: Request) -> PaperReply:
    """Change the words of one note. It keeps its date and its place."""
    with Session(request.app.state.engine) as session:
        paper = _get(session, Paper, paper_id)
        if all(note["id"] != note_id for note in paper.notes):
            raise refuse(404, "not_found", "This note no longer exists. Reload the page.")
        paper.notes = [
            {**note, "text": form.text} if note["id"] == note_id else note for note in paper.notes
        ]
        session.commit()
        return PaperReply.model_validate(paper)


@router.delete("/api/papers/{paper_id}/notes/{note_id}")
def delete_note(paper_id: int, note_id: int, request: Request) -> PaperReply:
    with Session(request.app.state.engine) as session:
        paper = _get(session, Paper, paper_id)
        paper.notes = [note for note in paper.notes if note["id"] != note_id]
        session.commit()
        return PaperReply.model_validate(paper)


@router.put("/api/papers/{paper_id}/tags")
def set_tags(paper_id: int, form: Tags, request: Request) -> PaperReply:
    """Replace the tags of a paper. A tag exists as long as a paper has it."""
    with Session(request.app.state.engine) as session:
        paper = _get(session, Paper, paper_id)
        # "NLP" and "nlp" are one tag. The spelling that the user chose first stays.
        spellings: dict[str, str] = {}
        others = select(Paper.tags).where(Paper.bookmarked_at.is_not(None), Paper.id != paper_id)
        for tags in session.scalars(others.order_by(Paper.id)):
            for tag in tags:
                spellings.setdefault(tag.casefold(), tag)
        wanted = [" ".join(tag.split()) for tag in form.tags]
        chosen = [spellings.setdefault(tag.casefold(), tag) for tag in wanted]
        paper.tags = sorted(set(chosen), key=str.casefold)
        paper.keep()
        session.commit()
        return PaperReply.model_validate(paper)


@router.put("/api/papers/{paper_id}/reading")
def set_reading(paper_id: int, reading: Reading, request: Request) -> PaperReply:
    """Put a paper on the reading list, or say that the user is reading or has finished it."""
    with Session(request.app.state.engine) as session:
        paper = _get(session, Paper, paper_id)
        if reading.status != paper.reading_status:
            paper.reading_since = now() if reading.status else None
        paper.reading_status = reading.status
        paper.keep()
        session.commit()
        return PaperReply.model_validate(paper)


@router.put("/api/papers/{paper_id}/saved-method")
def save_method(paper_id: int, request: Request) -> PaperReply:
    """Keep a copy of the methodology. It stays as it is, even if the profile is made again."""
    with Session(request.app.state.engine) as session:
        paper = _get(session, Paper, paper_id)
        method = (paper.profile or {}).get("answers", {}).get("methodology")
        if method is None or method["state"] != "found":
            raise refuse(409, "no_method", "This paper has no methodology to save yet.")
        paper.saved_method = method
        paper.keep()
        session.commit()
        return PaperReply.model_validate(paper)


@router.delete("/api/papers/{paper_id}/saved-method")
def forget_method(paper_id: int, request: Request) -> PaperReply:
    with Session(request.app.state.engine) as session:
        paper = _get(session, Paper, paper_id)
        paper.saved_method = None
        session.commit()
        return PaperReply.model_validate(paper)


@router.get("/api/collections")
def list_collections(request: Request) -> list[CollectionReply]:
    with Session(request.app.state.engine) as session:
        collections = session.scalars(select(Collection).order_by(Collection.name))
        return [CollectionReply.model_validate(collection) for collection in collections]


@router.post("/api/collections", status_code=201)
def create_collection(form: CollectionForm, request: Request) -> CollectionReply:
    with Session(request.app.state.engine) as session:
        collection = Collection(name=form.name, description=form.description or None)
        session.add(collection)
        _commit_name(session, form.name)
        return CollectionReply.model_validate(collection)


@router.put("/api/collections/{collection_id}")
def change_collection(
    collection_id: int, form: CollectionForm, request: Request
) -> CollectionReply:
    with Session(request.app.state.engine) as session:
        collection = _get(session, Collection, collection_id)
        collection.name = form.name
        collection.description = form.description or None
        _commit_name(session, form.name)
        return CollectionReply.model_validate(collection)


@router.delete("/api/collections/{collection_id}", status_code=204)
def delete_collection(collection_id: int, request: Request) -> None:
    """Delete the collection. Its papers stay in the user's list."""
    with Session(request.app.state.engine) as session:
        session.delete(_get(session, Collection, collection_id))
        session.commit()


@router.put("/api/collections/{collection_id}/papers/{paper_id}")
def add_to_collection(collection_id: int, paper_id: int, request: Request) -> PaperReply:
    with Session(request.app.state.engine) as session:
        paper = _get(session, Paper, paper_id)
        collection = _get(session, Collection, collection_id)
        if collection not in paper.collections:
            paper.collections.append(collection)
        paper.keep()
        session.commit()
        return PaperReply.model_validate(paper)


@router.delete("/api/collections/{collection_id}/papers/{paper_id}")
def take_from_collection(collection_id: int, paper_id: int, request: Request) -> PaperReply:
    """Take the paper out of one collection. The user still keeps it."""
    with Session(request.app.state.engine) as session:
        paper = _get(session, Paper, paper_id)
        paper.collections = [one for one in paper.collections if one.id != collection_id]
        session.commit()
        return PaperReply.model_validate(paper)


def _get[Row: (Paper, Collection)](session: Session, table: type[Row], id_: int) -> Row:
    row = session.get(table, id_)
    if row is None:
        name = "list" if table is Collection else "paper"
        message = f"This {name} no longer exists. Reload the page."
        raise refuse(404, "not_found", message)
    return row


def _commit_name(session: Session, name: str) -> None:
    try:
        session.commit()
    except IntegrityError as error:
        message = f"You already have a list called “{name}”."
        raise refuse(409, "name_taken", message) from error
