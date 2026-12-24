"""The papers the user keeps, and the collections they are grouped in."""

from contextlib import suppress
from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, Request
from pydantic import BaseModel, ConfigDict, StringConstraints
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from episteme.errors import refuse
from episteme.models import Collection, Paper
from episteme.search import PaperReply
from episteme.uploads import pdf_path

router = APIRouter()


class CollectionReply(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    description: str | None


class CollectionForm(BaseModel):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
    description: Annotated[str, StringConstraints(strip_whitespace=True, max_length=1000)] = ""


class Note(BaseModel):
    text: Annotated[str, StringConstraints(strip_whitespace=True, max_length=20_000)]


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
    """Stop keeping a paper. It leaves every collection, and everything made with it goes too."""
    folder: Path = request.app.state.pdf_folder
    with Session(request.app.state.engine) as session:
        paper = _get(session, Paper, paper_id)
        file = pdf_path(folder, paper.file_hash)
        paper.bookmarked_at = paper.file_hash = paper.file_name = None
        paper.collections.clear()
        paper.note = paper.saved_method = paper.profile = None
        paper.questions = []
        session.commit()
        if file:
            # Windows refuses to delete a file that is open. An extra file does no harm.
            with suppress(OSError):
                file.unlink()
        return PaperReply.model_validate(paper)


@router.put("/api/papers/{paper_id}/note")
def write_note(paper_id: int, note: Note, request: Request) -> PaperReply:
    """Save the user's own note about a paper. An empty text removes it."""
    with Session(request.app.state.engine) as session:
        paper = _get(session, Paper, paper_id)
        paper.note = note.text or None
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
        message = f"This {table.__name__.lower()} no longer exists. Reload the page."
        raise refuse(404, "not_found", message)
    return row


def _commit_name(session: Session, name: str) -> None:
    try:
        session.commit()
    except IntegrityError as error:
        message = f"You already have a collection called “{name}”."
        raise refuse(409, "name_taken", message) from error
