"""The possible gaps that the user saved for later.

The page finds them by counting in a finished comparison. We keep a copy with its quotes, so a saved
gap still makes sense when the comparison or a paper is deleted.
"""

from typing import Annotated, Literal

from fastapi import APIRouter, Request
from pydantic import BaseModel, Field, StringConstraints
from sqlalchemy import select
from sqlalchemy.orm import Session

from episteme.answers import Quote
from episteme.compare_list import MOST_PAPERS
from episteme.models import SavedGap

Text = Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)]

router = APIRouter(prefix="/api/gaps")


class Proof(BaseModel):
    """What one paper says about the gap."""

    paper_id: int
    title: Annotated[str, StringConstraints(max_length=2000)]
    quotes: Annotated[list[Quote], Field(max_length=20)]


class Gap(BaseModel):
    title: Annotated[Text, StringConstraints(min_length=1)]
    why: Text
    question: Text
    comparison_id: int
    # "authors" is what the authors of one paper say, "papers" is what no compared paper did.
    kind: Literal["papers", "authors"] = "papers"
    proof: Annotated[list[Proof], Field(max_length=2 * MOST_PAPERS)]


class GapReply(Gap):
    id: int


@router.get("")
def list_gaps(request: Request) -> list[GapReply]:
    """List the saved gaps, newest first."""
    with Session(request.app.state.engine) as session:
        return [
            _reply(gap) for gap in session.scalars(select(SavedGap).order_by(SavedGap.id.desc()))
        ]


@router.post("", status_code=201)
def save_gap(new: Gap, request: Request) -> GapReply:
    """Save a gap. Saving the same gap of the same comparison again changes nothing."""
    with Session(request.app.state.engine) as session:
        for old in map(_reply, session.scalars(select(SavedGap))):
            if (old.title, old.comparison_id) == (new.title, new.comparison_id):
                return old
        gap = SavedGap(content=new.model_dump())
        session.add(gap)
        session.commit()
        return _reply(gap)


@router.delete("/{gap_id}", status_code=204)
def forget_gap(gap_id: int, request: Request) -> None:
    with Session(request.app.state.engine) as session:
        if gap := session.get(SavedGap, gap_id):
            session.delete(gap)
            session.commit()


def _reply(gap: SavedGap) -> GapReply:
    return GapReply.model_validate({**gap.content, "id": gap.id})
