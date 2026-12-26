"""Keeping the user's own PDFs and finding which paper each one is.

The PDF stays on this computer. OpenAlex only sees a DOI we found in it, or what the user typed.
"""

import copy
import hashlib
from pathlib import Path
from typing import Annotated, Literal

from fastapi import APIRouter, Query, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse
from pydantic import BaseModel, StringConstraints
from sqlalchemy import Engine, select
from sqlalchemy.orm import Session

from episteme.compare_list import check_room, put_on_list
from episteme.errors import SourceError, explain, refuse
from episteme.links import Identifier, UnknownLink, read_input
from episteme.models import Comparison, Paper
from episteme.openalex import OpenAlex, PaperRecord, SearchRequest
from episteme.paper_text import clean
from episteme.pdf import (
    PdfClues,
    delete_pdf,
    is_about,
    is_title_near_start,
    letters,
    pdf_path,
    read_clues,
    read_pdf,
    text_path,
)
from episteme.search import PaperReply, save_papers

LARGEST_PDF = 50 * 1024 * 1024
# Longer than nearly every paper. A whole book would keep the backend busy for minutes.
MOST_PAGES = 200

router = APIRouter()

# Where a new PDF goes.
Place = Literal["my_papers", "comparison_list"]


class UploadReply(BaseModel):
    paper: PaperReply
    # False means that we do not know which paper this is, so the page asks the user.
    recognised: bool
    # Set when OpenAlex could not be asked. The PDF is kept all the same.
    problem: str | None = None


class PageText(BaseModel):
    number: int
    before: str
    paragraphs: list[str]


class TextReply(BaseModel):
    title: str
    # The number of pages in the file. We read at most MOST_PAGES of them.
    page_count: int
    pages: list[PageText]


class Correction(BaseModel):
    # A title, a link or a DOI.
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]


@router.post("/api/uploads")
async def upload(
    request: Request, name: Annotated[str, Query(max_length=300)], to: Place = "my_papers"
) -> UploadReply:
    content = await _receive(request)
    # Reading a PDF takes a moment. A separate thread keeps the backend free to answer others.
    state = request.app.state
    return await run_in_threadpool(
        _keep, state.engine, state.pdf_folder, state.openalex, content, name, to
    )


@router.put("/api/papers/{paper_id}/pdf")
async def add_to_paper(
    paper_id: int,
    request: Request,
    name: Annotated[str, Query(max_length=300)],
    is_sure: bool = False,
) -> PaperReply:
    """Give a paper the user's own PDF of it. Nothing goes online, because we know the paper.

    is_sure means that the user has seen the warning that this looks like another paper.
    """
    content = await _receive(request)
    state = request.app.state
    return await run_in_threadpool(
        _attach, state.engine, state.pdf_folder, paper_id, content, name, is_sure
    )


@router.put("/api/uploads/{paper_id}/paper")
def correct(paper_id: int, correction: Correction, request: Request) -> UploadReply:
    """Let the user say which paper their PDF is, with its title or a link to it."""
    state = request.app.state
    record = _find(state.openalex, correction.text)
    with Session(state.engine) as session:
        paper = _get_paper(session, paper_id)
        if paper.openalex_id and not (record and record.openalex_id == paper.openalex_id):
            paper = _take_out(session, paper)
        if record:
            paper = _join(session, state.pdf_folder, paper, record)
        else:
            paper.title = correction.text
        session.commit()
        return _reply(paper)


@router.get("/api/uploads/{paper_id}/pdf")
def open_pdf(paper_id: int, request: Request) -> FileResponse:
    with Session(request.app.state.engine) as session:
        paper = _get_paper(session, paper_id)
        return FileResponse(
            _find_file(request, paper),
            media_type="application/pdf",
            filename=paper.file_name,
            content_disposition_type="inline",
            headers={
                "X-Content-Type-Options": "nosniff",
                # Otherwise the browser could keep a copy of a PDF that the user has removed.
                "Cache-Control": "no-store",
            },
        )


@router.get("/api/uploads/{paper_id}/text")
def read_text(paper_id: int, request: Request) -> TextReply:
    """Give the text of a PDF page by page, before and after cleaning."""
    with Session(request.app.state.engine) as session:
        paper = _get_paper(session, paper_id)
        title, path = paper.title, _find_file(request, paper)
    file = read_pdf(path.read_bytes(), MOST_PAGES)
    paragraphs = clean(file.pages)
    return TextReply(
        title=title,
        page_count=file.page_count,
        pages=[
            PageText(
                number=number,
                before=raw,
                paragraphs=[one.text for one in paragraphs if one.page == number],
            )
            for number, raw in enumerate(file.pages, start=1)
        ],
    )


async def _receive(request: Request) -> bytes:
    """Read the PDF that the page sends, and refuse anything else."""
    # A web page elsewhere cannot send this content type here without the browser asking us first.
    if request.headers.get("content-type") != "application/pdf":
        raise refuse(415, "not_a_pdf", "Choose a PDF file.")
    content = bytearray()
    async for piece in request.stream():
        content += piece
        if len(content) > LARGEST_PDF:
            raise refuse(413, "too_large", "This PDF is larger than 50 MB, which is the limit.")
    # Every PDF has this mark near its start, whatever the file is called.
    if b"%PDF-" not in content[:1024]:
        raise refuse(415, "not_a_pdf", "This file is not a PDF, or it is damaged.")
    return bytes(content)


def _get_paper(session: Session, paper_id: int) -> Paper:
    paper = session.get(Paper, paper_id)
    if paper is None or paper.file_hash is None:
        raise refuse(404, "not_found", "Episteme does not have this PDF.")
    return paper


def _find_file(request: Request, paper: Paper) -> Path:
    path = pdf_path(request.app.state.pdf_folder, paper.file_hash)
    if path is None or not path.is_file():
        raise refuse(404, "not_found", "Episteme does not have this PDF.")
    return path


def _keep(
    engine: Engine, folder: Path, openalex: OpenAlex, content: bytes, name: str, to: Place
) -> UploadReply:
    # The same file always has the same fingerprint, so uploading it twice stores it once.
    file_hash = hashlib.sha256(content).hexdigest()
    has_this_file = select(Paper).where(Paper.file_hash == file_hash)
    with Session(engine) as session:
        paper = session.scalar(has_this_file)
        if to == "comparison_list" and not (paper and paper.is_listed):
            check_room(session)
        is_known = paper is not None and paper.openalex_id is not None

    # OpenAlex can take many seconds. An open change to the database would lock out everything else
    # that the user does in the meantime, so nothing may change before it has answered.
    clues = record = problem = None
    if not is_known:
        clues = read_clues(content, name)
        try:
            record = _recognise(openalex, clues)
        except SourceError as error:
            problem = str(error)

    with Session(engine) as session:
        # The same file may have been uploaded or removed while we waited.
        paper = session.scalar(has_this_file)
        if paper is None:
            title = (clues or read_clues(content, name)).title
            paper = Paper(title=title, authors=[], file_hash=file_hash, file_name=name)
            session.add(paper)
        elif paper.is_file_found:
            # Episteme had downloaded this very file. Now it is the user's own.
            paper.is_file_found = False
            paper.file_name = name
        _put(session, paper, to)
        save_file(folder, file_hash, content)
        if record and paper.openalex_id is None:
            paper = _join(session, folder, paper, record)
        session.commit()
        return _reply(paper, problem)


def _attach(
    engine: Engine, folder: Path, paper_id: int, content: bytes, name: str, is_sure: bool
) -> PaperReply:
    file_hash = hashlib.sha256(content).hexdigest()
    clues = read_clues(content, name)
    with Session(engine) as session:
        paper = session.get(Paper, paper_id)
        if paper is None:
            raise refuse(404, "not_found", "This paper no longer exists. Search for it again.")
        twin = session.scalar(
            select(Paper).where(Paper.file_hash == file_hash, Paper.id != paper_id)
        )
        if twin and twin.openalex_id:
            message = f"Episteme already has this PDF, for another paper: “{twin.title}”."
            raise refuse(409, "pdf_taken", message)
        if not is_sure and paper.file_hash != file_hash and not is_about(paper.title, clues):
            raise refuse(409, "unsure", _explain_doubt(clues))

        old_hash = paper.file_hash
        if twin:
            # The user uploaded this file before, and Episteme could not tell which paper it was.
            _merge(session, folder, twin, paper)
        else:
            paper.file_hash, paper.file_name = file_hash, name
            paper.is_file_found = False
        paper.keep()
        save_file(folder, file_hash, content)
        session.commit()
        if old_hash != file_hash:
            delete_pdf(folder, old_hash)
        return PaperReply.model_validate(paper)


def _explain_doubt(clues: PdfClues) -> str:
    if not clues.text.strip():
        return (
            "Episteme found no text at the start of this PDF. It may be a scan, which is a "
            "picture of each page. Then Episteme can keep it, but cannot read it."
        )
    return (
        "This PDF may be another paper, because the title of this one is not at its start. "
        "Open the file to check."
    )


def _put(session: Session, paper: Paper, to: Place) -> None:
    if to == "comparison_list":
        put_on_list(session, paper)
    else:
        paper.keep()


def _recognise(openalex: OpenAlex, clues: PdfClues) -> PaperRecord | None:
    """Look up each DOI in the PDF, and accept a paper only if the PDF begins with its title."""
    records = [openalex.find(Identifier("doi", doi)) for doi in clues.dois]
    matches = [one for one in records if one and is_title_near_start(one.title, clues.text)]
    # A journal can have a DOI too, and its name is also on the first page. It is usually shorter.
    return max(matches, key=lambda one: len(one.title), default=None)


def _find(openalex: OpenAlex, text: str) -> PaperRecord | None:
    """Find the one paper with this link or exactly this title."""
    try:
        wanted = read_input(text)
        if isinstance(wanted, Identifier):
            record = openalex.find(wanted)
            if record is None:
                raise refuse(404, "not_found", "OpenAlex does not have a paper with this link.")
            return record
        found = openalex.search(SearchRequest(wanted.text)).records
    except UnknownLink as error:
        raise refuse(422, "unknown_link", str(error)) from error
    except SourceError as error:
        raise explain(error) from error
    same_title = [one for one in found if letters(one.title) == letters(wanted.text)]
    # Different papers can share a title. The best known one is the most likely.
    return max(same_title, key=lambda one: one.cited_by_count or 0, default=None)


def _take_out(session: Session, wrong: Paper) -> Paper:
    """Move the PDF away from a paper it does not belong to."""
    paper = Paper(title="", authors=[], file_hash=wrong.file_hash, file_name=wrong.file_name)
    # The user did these things while they had the PDF in front of them.
    paper.take_over(wrong)
    wrong.file_hash = wrong.file_name = None
    if not wrong.collections:
        # It was most likely kept only because of this PDF.
        wrong.bookmarked_at = None
    session.flush()  # Two papers may not hold the same file, not even for a moment.
    session.add(paper)
    return paper


def _join(session: Session, folder: Path, uploaded: Paper, record: PaperRecord) -> Paper:
    """Give the uploaded PDF its real details, without storing the same paper twice."""
    known = session.scalar(select(Paper).where(Paper.openalex_id == record.openalex_id))
    if known is None:
        uploaded.openalex_id = record.openalex_id
    else:
        # The paper is already here, from a search or an earlier upload. It takes the new PDF.
        _merge(session, folder, uploaded, known)
    session.flush()
    [paper] = save_papers(session, [record])
    return paper


def _merge(session: Session, folder: Path, uploaded: Paper, known: Paper) -> None:
    """Move the PDF, and what the user did with it, to the record that we know the paper by."""
    file_hash, file_name = uploaded.file_hash, uploaded.file_name
    known.collections += [one for one in uploaded.collections if one not in known.collections]
    known.take_over(uploaded)
    _move_comparisons(session, uploaded.id, known.id)
    session.delete(uploaded)
    session.flush()  # Two papers may not hold the same file, not even for a moment.
    delete_pdf(folder, known.file_hash)
    known.file_hash, known.file_name = file_hash, file_name
    known.is_file_found = False


def _move_comparisons(session: Session, old_id: int, new_id: int) -> None:
    """Let comparisons that are about one record of a paper point to another record of it."""
    for comparison in session.scalars(select(Comparison)):
        result = copy.deepcopy(comparison.result)
        mentions = [
            one for items in result["topics"].values() for item in items for one in item["mentions"]
        ]
        for paper in result["papers"]:
            if paper["id"] == old_id:
                paper["id"] = new_id
        for mention in mentions:
            if mention["paper_id"] == old_id:
                mention["paper_id"] = new_id
        if result != comparison.result:
            comparison.result = result


def save_file(folder: Path, file_hash: str, content: bytes) -> None:
    find_path = pdf_path if b"%PDF-" in content[:1024] else text_path
    path = find_path(folder, file_hash)
    if path is None or path.is_file():
        return
    folder.mkdir(parents=True, exist_ok=True)
    # Write under another name first, so a crash halfway never leaves a broken file behind.
    unfinished = path.with_suffix(".part")
    unfinished.write_bytes(content)
    unfinished.replace(path)


def _reply(paper: Paper, problem: str | None = None) -> UploadReply:
    return UploadReply(
        paper=PaperReply.model_validate(paper),
        recognised=paper.openalex_id is not None,
        problem=problem,
    )
