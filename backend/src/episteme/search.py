"""Search: find papers by topic or by link, and remember the answer for a day."""

import json
import re
import unicodedata
from collections.abc import Callable
from dataclasses import asdict, replace
from datetime import datetime, timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import BaseModel, ConfigDict
from sqlalchemy import delete, or_, select
from sqlalchemy.orm import Session

from episteme.answers import Answer
from episteme.errors import SourceError, explain, refuse
from episteme.europepmc import EuropePMC
from episteme.files import Shelf
from episteme.links import Identifier, UnknownLink, read_input
from episteme.models import Comparison, Paper, SavedSearch, now
from episteme.openalex import (
    MOST_IDS,
    PAGE_SIZE,
    By,
    Kind,
    MeaningRequest,
    OpenAlex,
    PaperRecord,
    SearchRequest,
    SearchResult,
    Sort,
    Source,
    standard_words,
)
from episteme.people import person_of

KEEP_SEARCHES_FOR = timedelta(days=1)
# OpenAlex does not go further than its first 10,000 results.
LAST_PAGE = 10_000 // PAGE_SIZE
MOST_SIMILAR = 10

ReadingStatus = Literal["to_read", "reading", "finished"]

router = APIRouter()


class Note(BaseModel):
    id: int
    text: str
    # Explained in models.py.
    written_at: datetime | None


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
    abstract_from: str | None
    url: str | None
    pdf_url: str | None
    free_url: str | None
    cited_by_count: int | None
    is_retracted: bool
    field_ids: list[int] | None
    indexed_in: list[str] | None
    # The name of the PDF, if we have one. A text from PubMed Central has none.
    file_name: str | None
    is_saved: bool
    is_listed: bool  # On the comparison list.
    collection_ids: list[int]
    has_profile: bool
    # Explained in models.py.
    full_text: Literal["yours", "found", "online", "refused", "none"]
    notes: list[Note]
    saved_method: Answer | None
    tags: list[str]
    reading_status: ReadingStatus | None
    reading_since: datetime | None


class SearchReply(BaseModel):
    # "link" means that the user gave a link or an ID, so there is one exact answer.
    found_by: Literal["words", "link"]
    total: int
    has_more: bool
    # Few titles had all the words, so we looked in the abstracts too.
    in_abstracts: bool
    papers: list[PaperReply]


@router.get("/api/search")
def search(
    request: Request,
    q: Annotated[str, Query(max_length=2000)],
    year_from: Annotated[int | None, Query(ge=1000, le=2999)] = None,
    year_to: Annotated[int | None, Query(ge=1000, le=2999)] = None,
    author: Annotated[str | None, Query(max_length=100)] = None,
    page: Annotated[int, Query(ge=1, le=LAST_PAGE)] = 1,
    by: By = "words",
    sort: Sort = "best",
    kind: Kind | None = None,
    field: Annotated[int | None, Query(ge=11, le=36)] = None,
    source: Annotated[list[Source] | None, Query()] = None,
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
    europepmc: EuropePMC = request.app.state.europepmc
    shelf = person_of(request).shelf
    # In a fixed order, so that the same choice is the same search.
    sources = tuple(sorted(set(source or [])))
    with person_of(request).session() as session:
        if isinstance(wanted, Identifier):
            total, papers = _remember(
                session,
                shelf,
                europepmc,
                f"{wanted.kind}:{wanted.value}",
                lambda: _look_up(openalex, wanted),
            )
            has_more = in_abstracts = False
        elif by == "meaning":
            meaning = MeaningRequest(
                text=wanted.text,
                year_from=year_from,
                year_to=year_to,
                kind=kind,
                is_free=has_pdf,
                has_abstract=has_abstract,
            )
            _, closest = _search_meaning(session, shelf, europepmc, openalex, meaning)
            fitting = _choose(
                closest, sort, author=author, field=field, has_pdf=has_pdf, sources=sources
            )
            total = len(fitting)
            papers = fitting[(page - 1) * PAGE_SIZE : page * PAGE_SIZE]
            has_more = page * PAGE_SIZE < total
            in_abstracts = False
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
                sources=sources,
                has_pdf=has_pdf,
                has_abstract=has_abstract,
            )
            if sort != "best":
                # These orders look in titles only, because an abstract often names the words in
                # passing. If that finds less than one page, the abstracts are worth it.
                in_titles, _ = _search_words(
                    session, shelf, europepmc, openalex, replace(details, page=1)
                )
                if in_titles < PAGE_SIZE:
                    details = replace(details, in_abstracts=True)
            in_abstracts = details.in_abstracts
            total, papers = _search_words(session, shelf, europepmc, openalex, details)
            has_more = page < LAST_PAGE and page * PAGE_SIZE < total
        return SearchReply(
            found_by="link" if isinstance(wanted, Identifier) else "words",
            total=total,
            has_more=has_more,
            in_abstracts=in_abstracts,
            papers=[PaperReply.model_validate(paper) for paper in papers],
        )


@router.get("/api/papers/{paper_id}/references")
def list_references(paper_id: int, request: Request) -> list[PaperReply]:
    """List the papers that this paper cites, as far as OpenAlex knows them."""
    openalex: OpenAlex = request.app.state.openalex
    europepmc: EuropePMC = request.app.state.europepmc
    shelf = person_of(request).shelf
    with person_of(request).session() as session:
        paper = session.get(Paper, paper_id)
        if paper is None:
            raise refuse(404, "not_found", "This paper no longer exists. Reload the page.")
        id_ = paper.openalex_id
        if id_ is None:
            return []
        name = f"references:{id_}"
        _, papers = _remember(
            session, shelf, europepmc, name, lambda: openalex.find_references(id_)
        )
        return [PaperReply.model_validate(one) for one in papers]


@router.get("/api/papers/{paper_id}/similar")
def list_similar(paper_id: int, request: Request) -> list[PaperReply]:
    """List papers about the same thing that have a free PDF, the closest ones first."""
    openalex: OpenAlex = request.app.state.openalex
    europepmc: EuropePMC = request.app.state.europepmc
    shelf = person_of(request).shelf
    with person_of(request).session() as session:
        paper = session.get(Paper, paper_id)
        if paper is None:
            raise refuse(404, "not_found", "This paper no longer exists. Reload the page.")
        if paper.openalex_id is None:
            # Only the user's own PDF says what this paper is about, and that stays here.
            return []
        meaning = MeaningRequest(text=f"{paper.title}. {paper.abstract or ''}", is_free=True)
        _, closest = _search_meaning(session, shelf, europepmc, openalex, meaning)
        fitting = [
            one for one in closest if one.id != paper_id and one.pdf_url and not one.is_retracted
        ]
        return [PaperReply.model_validate(one) for one in fitting[:MOST_SIMILAR]]


@router.post("/api/papers/fields", status_code=204)
def find_missing_fields(request: Request) -> None:
    """Ask OpenAlex for the fields of papers that were stored before Episteme kept them."""
    openalex: OpenAlex = request.app.state.openalex
    with person_of(request).session() as session:
        missing = session.scalars(
            select(Paper)
            .where(or_(Paper.bookmarked_at.is_not(None), Paper.listed_at.is_not(None)))
            .where(Paper.openalex_id.is_not(None))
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


def _search_words(
    session: Session, shelf: Shelf, europepmc: EuropePMC, openalex: OpenAlex, details: SearchRequest
) -> tuple[int, list[Paper]]:
    name = json.dumps(asdict(details) | {"words": standard_words(details.words)}, sort_keys=True)
    return _remember(session, shelf, europepmc, name, lambda: openalex.search(details))


def _search_meaning(
    session: Session,
    shelf: Shelf,
    europepmc: EuropePMC,
    openalex: OpenAlex,
    meaning: MeaningRequest,
) -> tuple[int, list[Paper]]:
    details = asdict(meaning) | {"text": meaning.text.lower(), "by": "meaning"}
    name = json.dumps(details, sort_keys=True)
    return _remember(session, shelf, europepmc, name, lambda: openalex.search_by_meaning(meaning))


def _choose(
    papers: list[Paper],
    sort: Sort,
    author: str | None,
    field: int | None,
    has_pdf: bool,
    sources: tuple[Source, ...],
) -> list[Paper]:
    """Filter and sort the closest papers here, because OpenAlex cannot do it for this search.

    We keep the whole list for a day, so another order or filter does not cost a new search.
    """
    names = _plain_letters(author or "").split()
    this_year = now().year
    chosen = [
        paper
        for paper in papers
        if (field is None or field in (paper.field_ids or []))
        and (paper.pdf_url or not has_pdf)
        and (not sources or set(sources) & set(paper.indexed_in or []))
        and (not names or any(_has_names(one, names) for one in paper.authors))
        # Some papers have a wrong date, years from now.
        and (sort != "newest" or (paper.year or 0) <= this_year)
    ]
    # Papers that tie stay in the order of their meaning.
    if sort == "newest":
        chosen.sort(key=lambda paper: paper.year or 0, reverse=True)
    elif sort == "cited":
        chosen.sort(key=lambda paper: paper.cited_by_count or 0, reverse=True)
    return chosen


def _has_names(author: str, names: list[str]) -> bool:
    parts = _plain_letters(author).split()
    return all(name in parts for name in names)


def _plain_letters(text: str) -> str:
    """Write a name in small letters without accents or signs, so that Muller also finds Müller."""
    letters = unicodedata.normalize("NFKD", text.casefold())
    without_accents = "".join(one for one in letters if not unicodedata.combining(one))
    return re.sub(r"[^\w\s]", " ", without_accents)


def _look_up(openalex: OpenAlex, identifier: Identifier) -> SearchResult:
    record = openalex.find(identifier)
    if record is None:
        message = "OpenAlex does not have a paper with this link. Try pasting its title instead."
        raise HTTPException(404, {"code": "not_found", "message": message})
    return SearchResult(total=1, records=[record])


def _remember(
    session: Session, shelf: Shelf, europepmc: EuropePMC, name: str, ask: Callable[[], SearchResult]
) -> tuple[int, list[Paper]]:
    """Return the saved answer from the last day, or ask OpenAlex and save what it says.

    Europe PMC adds abstracts that OpenAlex does not have.
    """
    oldest = now() - KEEP_SEARCHES_FOR
    saved = session.scalar(
        select(SavedSearch).where(SavedSearch.request == name, SavedSearch.fetched_at >= oldest)
    )
    if saved:
        found = session.scalars(select(Paper).where(Paper.id.in_(saved.paper_ids)))
        by_id = {paper.id: paper for paper in found}
        return saved.total, [by_id[id_] for id_ in saved.paper_ids if id_ in by_id]

    try:
        result = ask()
    except SourceError as error:
        raise explain(error) from error
    records = europepmc.fill_in(result.records)
    # The first change locks the database for everyone else until the commit. So nothing may change
    # before both websites have answered, which can take many seconds. The same search may have been
    # saved while we waited.
    session.execute(
        delete(SavedSearch).where((SavedSearch.fetched_at < oldest) | (SavedSearch.request == name))
    )
    papers = save_papers(session, records)
    session.add(
        SavedSearch(request=name, total=result.total, paper_ids=[paper.id for paper in papers])
    )
    remove_unused_papers(session, shelf)
    return result.total, papers


def remove_unused_papers(session: Session, shelf: Shelf) -> None:
    """Commit, and delete papers and PDFs that nothing needs, so the disk does not fill up.

    A paper stays if the user saved it, if it is on the comparison list, if a comparison is about it
    or if a recent search found it. Without its row, a new paper could get the same ID, and a
    comparison would show the wrong paper. A recent search does not need the PDF.
    """
    session.flush()
    in_searches = {id_ for ids in session.scalars(select(SavedSearch.paper_ids)) for id_ in ids}
    in_comparisons = {
        paper["id"]
        for comparison in session.scalars(select(Comparison))
        for paper in comparison.result["papers"]
    }
    not_kept = select(Paper).where(Paper.bookmarked_at.is_(None), Paper.listed_at.is_(None))
    unused = [one for one in session.scalars(not_kept) if one.id not in in_comparisons]
    files = [paper.file_hash for paper in unused if paper.file_hash]
    for paper in unused:
        if paper.id not in in_searches:
            session.delete(paper)
        elif paper.file_hash:
            # Its profile is about the PDF, so it goes too.
            paper.file_hash = paper.file_name = paper.profile = None
            paper.questions = []
    session.commit()
    for file_hash in files:
        shelf.forget(session, file_hash)
    session.commit()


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
        details = asdict(record)
        if record.abstract is None and paper.abstract_from:
            # Europe PMC gave us this abstract, and this time it did not answer or was not asked.
            del details["abstract"], details["abstract_from"]
        for field, value in details.items():
            setattr(paper, field, value)
    session.flush()  # Gives new papers their IDs.
    return [known[id_] for id_ in dict.fromkeys(ids)]
