"""Quick look: the sentences that probably say what a paper wants to do, and what should come next.

It needs no AI and no key. It looks for wording that authors use for these two things, so it is a
guess. We tried it on 50 papers against our own trained model, and it did better. Decision 6 has
the numbers.
"""

import re
from collections.abc import Iterable

from fastapi import APIRouter, Request
from pydantic import BaseModel

from episteme.answers import Quote
from episteme.full_text import FullText
from episteme.pdf import letters
from episteme.profile import Source, read_all
from episteme.sentences import Sentence

MOST_SENTENCES = 3
MOST_WORDS = 90  # A longer "sentence" is several pieces of a page that stuck together.
MOST_NAMES = 2

STUDY = r"(?:study|paper|article|work|research)"
AIM = re.compile(
    r"\b(?:"
    # "This study aimed to", "the present work investigates"
    r"(?:this|the present|the current|our|present|current) "
    r"(?:study|paper|article|work|research|analysis|contribution)\b.{0,25}"
    r"\b(?:aim|aims|aimed|seeks?|sought|intends?|intended|examine[sd]?|investigate[sd]?|"
    r"evaluate[sd]?|assess(?:es|ed)?)"
    # "the purpose of this paper"
    rf"|(?:aims?|purposes?|goals?|objectives?) of (?:this|the|the present|the current|our) {STUDY}"
    r"|in this (?:paper|study|article|work),? we"
    r"|we (?:aim|aimed) to"
    r")\b",
    re.IGNORECASE,
)
FUTURE_WORK = re.compile(
    r"\b(?:future|further|more) (?:\w+ )?"
    r"(?:research|studies|study|work|investigations?|evaluations?|plans)\b",
    re.IGNORECASE,
)
# Lines around the paper itself, such as the licence and the addresses of the authors.
JUNK = re.compile(
    r"@|©|\bhow to cite\b|^\W*(?:cite this|citation:|funding\b|copyright|keywords?\b)"
    r"|contributed equally|open[- ]access article|creative commons|was submitted to"
    r"|conflicts? of interest|:$",
    re.IGNORECASE,
)
# A name with the number of an address, such as "Smith1,2*".
NAME = re.compile(r"[a-z]\d(?:,\d)*[,*]")

router = APIRouter(prefix="/api/papers/{paper_id}")


class QuickLook(BaseModel):
    aim: list[Quote]
    future_work: list[Quote]
    source: Source


# A download and a new file are changes, so this is not a GET.
@router.post("/quick-look")
def take_quick_look(paper_id: int, request: Request) -> QuickLook:
    state = request.app.state
    full_text: FullText = state.full_text
    full_text.fetch(state.engine, state.pdf_folder, paper_id)
    sentences, source = read_all(request, paper_id)
    return QuickLook(
        aim=find_aim(sentences), future_work=find_future_work(sentences), source=source
    )


def find_aim(sentences: list[Sentence]) -> list[Quote]:
    """Authors say what they want to do near the start, so the first sentences count."""
    return _choose(one for one in sentences if AIM.search(one.text))


def find_future_work(sentences: list[Sentence]) -> list[Quote]:
    """Authors look ahead near the end, so the last sentences count."""
    chosen = _choose(one for one in reversed(sentences) if FUTURE_WORK.search(one.text))
    return chosen[::-1]


def _choose(sentences: Iterable[Sentence]) -> list[Quote]:
    chosen: dict[str, Quote] = {}
    for one in sentences:
        # The same sentence is often in the abstract and in the text.
        name = letters(one.text)
        if name not in chosen and not _is_junk(one.text):
            chosen[name] = Quote(text=one.text, page=one.page, section=one.section)
        if len(chosen) == MOST_SENTENCES:
            break
    return list(chosen.values())


def _is_junk(text: str) -> bool:
    is_too_long = len(text.split()) > MOST_WORDS
    return is_too_long or bool(JUNK.search(text)) or len(NAME.findall(text)) > MOST_NAMES
