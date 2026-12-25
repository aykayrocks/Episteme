"""Search: find papers by topic or by link, and remember the answer for a day."""

import json
from collections.abc import Callable
from dataclasses import asdict
from datetime import timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import BaseModel, ConfigDict
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from episteme.answers import Answer
from episteme.errors import SourceError, explain, refuse
from episteme.links import Identifier, UnknownLink, read_input
from episteme.models import Paper, SavedSearch, now
from episteme.openalex import (
    MOST_IDS,
    PAGE_SIZE,
    Kind,
    OpenAlex,
    PaperRecord,
    SearchRequest,
    SearchResult,
    Sort,
)

KEEP_SEARCHES_FOR = timedelta(days=1)
# OpenAlex does not go further than its first 10,000 results.
LAST_PAGE = 10_000 // PAGE_SIZE

router = APIRouter()


class PaperReply(BaseModel):
    """What the page learns about one paper."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    doi: str | None
    title: str
    authors: list[str]
    year: int | None
    venue: str | None
    abstract: str | None
    url: str | None
    pdf_url: str | None
    cited_by_count: int | None
    is_retracted: bool
    field_ids: list[int] | None
    # The name of the PDF the user uploaded, if there is one.
    file_name: str | None
    is_saved: bool
    collection_ids: list[int]
    has_profile: bool
    note: str | None
    saved_method: Answer | None


class SearchReply(BaseModel):
    # "link" means that the user gave a link or an ID, so there is one exact answer.
    found_by: Literal["words", "link"]
    total: int
    has_more: bool
    papers: list[PaperReply]


@router.get("/api/search")
def search(
    request: Request,
    q: Annotated[str, Query(max_length=2000)],
    year_from: Annotated[int | None, Query(ge=1000, le=2999)] = None,
    year_to: Annotated[int | None, Query(ge=1000, le=2999)] = None,
    author: Annotated[str | None, Query(max_length=100)] = None,
    page: Annotated[int, Query(ge=1, le=LAST_PAGE)] = 1,
    sort: Sort = "best",
    kind: Kind | None = None,
    field: Annotated[int | None, Query(ge=11, le=36)] = None,
    has_pdf: bool = False,
    has_abstract: bool = False,
) -> SearchReply:
    if not q.strip():
        raise HTTPException(422, {"code": "empty", "message": "Type a topic or paste a link."})
    try:
        wanted = read_input(q)
    except UnknownLink as error:
        raise HTTPException(422, {"code": "unknown_link", "message": str(error)}) from error

    openalex: OpenAlex = request.app.state.openalex
    with Session(request.app.state.engine) as session:
        if isinstance(wanted, Identifier):
            total, papers = _remember(
                session, f"{wanted.kind}:{wanted.value}", lambda: _look_up(openalex, wanted)
            )
            has_more = False
        else:
            author_name = " ".join((author or "").split())
            details = SearchRequest(
                words=wanted.text,
                year_from=year_from,
                year_to=year_to,
                author=author_name,
                page=page,
                sort=sort,
                kind=kind,
                field=field,
                has_pdf=has_pdf,
                has_abstract=has_abstract,
            )
            name = json.dumps(asdict(details) | {"words": wanted.text.lower()}, sort_keys=True)
            total, papers = _remember(session, name, lambda: openalex.search(details))
            has_more = page < LAST_PAGE and page * PAGE_SIZE < total
        return SearchReply(
            found_by="link" if isinstance(wanted, Identifier) else "words",
            total=total,
            has_more=has_more,
            papers=[PaperReply.model_validate(paper) for paper in papers],
        )


@router.get("/api/papers/{paper_id}/references")
def list_references(paper_id: int, request: Request) -> list[PaperReply]:
    """List the papers that this paper cites, as far as OpenAlex knows them."""
    openalex: OpenAlex = request.app.state.openalex
    with Session(request.app.state.engine) as session:
        paper = session.get(Paper, paper_id)
        if paper is None:
            raise refuse(404, "not_found", "This paper no longer exists. Reload the page.")
        id_ = paper.openalex_id
        if id_ is None:
            return []
        name = f"references:{id_}"
        _, papers = _remember(session, name, lambda: openalex.find_references(id_))
        return [PaperReply.model_validate(one) for one in papers]


@router.post("/api/papers/fields", status_code=204)
def find_missing_fields(request: Request) -> None:
    """Ask OpenAlex for the fields of papers that were saved before Episteme kept them."""
    openalex: OpenAlex = request.app.state.openalex
    with Session(request.app.state.engine) as session:
        missing = session.scalars(
            select(Paper)
            .where(Paper.bookmarked_at.is_not(None), Paper.openalex_id.is_not(None))
            .where(Paper.field_ids.is_(None))
        ).all()
        for start in range(0, len(missing), MOST_IDS):
            papers = missing[start : start + MOST_IDS]
            try:
                records = openalex.find_all([one.openalex_id for one in papers if one.openalex_id])
            except SourceError as error:
                raise explain(error) from error
            found = {record.openalex_id: record.field_ids for record in records}
            for paper in papers:
                paper.field_ids = found.get(paper.openalex_id or "", [])
            session.commit()


def _look_up(openalex: OpenAlex, identifier: Identifier) -> SearchResult:
    record = openalex.find(identifier)
    if record is None:
        message = "OpenAlex does not have a paper with this link. Try pasting its title instead."
        raise HTTPException(404, {"code": "not_found", "message": message})
    return SearchResult(total=1, records=[record])


def _remember(
    session: Session, name: str, ask: Callable[[], SearchResult]
) -> tuple[int, list[Paper]]:
    """Return the saved answer from the last day, or ask OpenAlex and save what it says."""
    session.execute(delete(SavedSearch).where(SavedSearch.fetched_at < now() - KEEP_SEARCHES_FOR))

    saved = session.get(SavedSearch, name)
    if saved:
        found = session.scalars(select(Paper).where(Paper.id.in_(saved.paper_ids)))
        by_id = {paper.id: paper for paper in found}
        return saved.total, [by_id[id_] for id_ in saved.paper_ids if id_ in by_id]

    try:
        result = ask()
    except SourceError as error:
        raise explain(error) from error
    papers = save_papers(session, result.records)
    session.add(
        SavedSearch(request=name, total=result.total, paper_ids=[paper.id for paper in papers])
    )
    remove_unused_papers(session)
    session.commit()
    return result.total, papers


def remove_unused_papers(session: Session) -> None:
    """Delete papers that only appeared in old searches, so the database does not fill up.

    A paper stays if a recent search found it or the user kept it. Everything the user can do with
    a paper, such as adding it to a collection, must also call Paper.keep().
    """
    session.flush()
    in_recent_searches = {
        id_ for ids in session.scalars(select(SavedSearch.paper_ids)) for id_ in ids
    }
    not_kept = session.scalars(select(Paper.id).where(Paper.bookmarked_at.is_(None)))
    unused = [id_ for id_ in not_kept if id_ not in in_recent_searches]
    for start in range(0, len(unused), 500):
        session.execute(delete(Paper).where(Paper.id.in_(unused[start : start + 500])))


def save_papers(session: Session, records: list[PaperRecord]) -> list[Paper]:
    """Add new papers and refresh the ones we already have. Each paper is stored only once."""
    ids = [record.openalex_id for record in records]
    known = {
        paper.openalex_id: paper
        for paper in session.scalars(select(Paper).where(Paper.openalex_id.in_(ids)))
    }
    for record in records:
        paper = known.get(record.openalex_id)
        if paper is None:
            paper = known[record.openalex_id] = Paper()
            session.add(paper)
        for field, value in asdict(record).items():
            setattr(paper, field, value)
    session.flush()  # Gives new papers their IDs.
    return [known[id_] for id_ in dict.fromkeys(ids)]
