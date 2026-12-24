"""Topic search: ask OpenAlex, keep the papers, and remember the answer for a day."""

import json
from dataclasses import asdict
from datetime import timedelta
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import BaseModel, ConfigDict
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from episteme.models import Paper, SavedSearch, now
from episteme.openalex import (
    PAGE_SIZE,
    KeyRefused,
    LimitReached,
    OpenAlex,
    PaperRecord,
    SearchRequest,
    SourceError,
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


class SearchReply(BaseModel):
    total: int
    has_more: bool
    papers: list[PaperReply]


@router.get("/api/search")
def search(
    request: Request,
    q: Annotated[str, Query(max_length=500)],
    year_from: Annotated[int | None, Query(ge=1000, le=2999)] = None,
    year_to: Annotated[int | None, Query(ge=1000, le=2999)] = None,
    author: Annotated[str | None, Query(max_length=100)] = None,
    page: Annotated[int, Query(ge=1, le=LAST_PAGE)] = 1,
) -> SearchReply:
    words = " ".join(q.split())
    if not words:
        raise HTTPException(422, {"code": "empty", "message": "Type a topic to search for."})
    wanted = SearchRequest(words, year_from, year_to, " ".join((author or "").split()), page)

    with Session(request.app.state.engine) as session:
        total, papers = _find_papers(session, request.app.state.openalex, wanted)
        return SearchReply(
            total=total,
            has_more=page < LAST_PAGE and page * PAGE_SIZE < total,
            papers=[PaperReply.model_validate(paper) for paper in papers],
        )


def _find_papers(
    session: Session, openalex: OpenAlex, wanted: SearchRequest
) -> tuple[int, list[Paper]]:
    session.execute(delete(SavedSearch).where(SavedSearch.fetched_at < now() - KEEP_SEARCHES_FOR))
    name = json.dumps(asdict(wanted) | {"words": wanted.words.lower()}, sort_keys=True)

    saved = session.get(SavedSearch, name)
    if saved:
        found = session.scalars(select(Paper).where(Paper.id.in_(saved.paper_ids)))
        by_id = {paper.id: paper for paper in found}
        return saved.total, [by_id[id_] for id_ in saved.paper_ids if id_ in by_id]

    try:
        result = openalex.search(wanted)
    except SourceError as error:
        raise explain(error) from error
    papers = save_papers(session, result.records)
    session.add(
        SavedSearch(request=name, total=result.total, paper_ids=[paper.id for paper in papers])
    )
    session.commit()
    return result.total, papers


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


def explain(error: SourceError) -> HTTPException:
    """Turn a problem with OpenAlex into a reply that the page can show."""
    if isinstance(error, KeyRefused):
        return HTTPException(400, {"code": "key_refused", "message": str(error)})
    if isinstance(error, LimitReached):
        return HTTPException(429, {"code": "limit_reached", "message": str(error)})
    return HTTPException(502, {"code": "source_problem", "message": str(error)})
