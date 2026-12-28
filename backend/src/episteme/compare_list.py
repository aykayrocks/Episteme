"""The comparison list: papers the user wants to compare, like products in a shopping basket.

Being on this list has nothing to do with being saved in My papers.
"""

from pathlib import Path

from fastapi import APIRouter, Request
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from episteme.errors import refuse
from episteme.models import Paper, now
from episteme.people import person_of
from episteme.search import PaperReply, remove_unused_papers

MOST_PAPERS = 15

router = APIRouter()


@router.get("/api/comparison-list")
def list_papers(request: Request) -> list[PaperReply]:
    with person_of(request).session() as session:
        papers = session.scalars(
            select(Paper).where(Paper.listed_at.is_not(None)).order_by(Paper.listed_at, Paper.id)
        )
        return [PaperReply.model_validate(paper) for paper in papers]


@router.put("/api/comparison-list/{paper_id}")
def add_paper(paper_id: int, request: Request) -> PaperReply:
    with person_of(request).session() as session:
        paper = session.get(Paper, paper_id)
        if paper is None:
            raise refuse(404, "not_found", "This paper no longer exists. Search for it again.")
        put_on_list(session, paper)
        session.commit()
        return PaperReply.model_validate(paper)


@router.delete("/api/comparison-list/{paper_id}", status_code=204)
def take_off(paper_id: int, request: Request) -> None:
    folder: Path = person_of(request).pdf_folder
    with person_of(request).session() as session:
        if paper := session.get(Paper, paper_id):
            paper.listed_at = None
            remove_unused_papers(session, folder)


@router.delete("/api/comparison-list", status_code=204)
def empty(request: Request) -> None:
    folder: Path = person_of(request).pdf_folder
    with person_of(request).session() as session:
        for paper in session.scalars(select(Paper).where(Paper.listed_at.is_not(None))):
            paper.listed_at = None
        remove_unused_papers(session, folder)


def put_on_list(session: Session, paper: Paper) -> None:
    if paper.listed_at is None:
        check_room(session)
        paper.listed_at = now()


def check_room(session: Session) -> None:
    query = select(func.count()).select_from(Paper).where(Paper.listed_at.is_not(None))
    if (session.scalar(query) or 0) >= MOST_PAPERS:
        message = f"Your comparison list is full. It holds {MOST_PAPERS} papers."
        raise refuse(409, "list_full", message)
