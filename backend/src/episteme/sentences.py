"""Splitting a paper into sentences, each with its page and section."""

import re
from collections import Counter
from dataclasses import dataclass

from episteme.paper_text import Paragraph, join_lines
from episteme.sections import BACK

FEWEST_WORDS = 5
CAPTION = re.compile(r"(?:fig(?:ure|\.)|table|scheme) ?\d+", re.IGNORECASE)
# A full stop, perhaps with a bracket or reference numbers after it, then a new beginning.
# The number in "1.8 GHz" is not a reference: there is a digit before the full stop.
SENTENCE_END = re.compile(
    r"[.?!][\])”\"’']*(?:(?<!\d\.)\d{1,3}(?:[ ,–-]\d{1,3})*)?\s+(?=[A-Z0-9“\"(\[•⇒])"
)
# A full stop after these does not end a sentence. Single letters are initials, as in "J. Smith".
SHORT_FORM = re.compile(
    r"(?:\b(?:al|fig|figs|eq|eqs|ref|refs|sec|no|vs|cf|ca|approx|e\.g|i\.e|dr|prof|mr|mrs|st|inc|"
    r"ltd|co|sp|spp|subsp|var|resp|etc|vol|pp|tab|suppl|incl)|\b[a-z])\.$",
    re.IGNORECASE,
)


@dataclass(frozen=True)
class Sentence:
    text: str
    # None for a sentence from the abstract that OpenAlex gave us.
    page: int | None
    section: str


@dataclass
class _WholeParagraph:
    """A paragraph that can run over several pages."""

    text: str
    section: str
    # Where in the text each page begins.
    pages: list[tuple[int, int]]

    def add(self, rest: Paragraph) -> None:
        self.text = join_lines(self.text, rest.text, Counter())
        self.pages.append((len(self.text) - len(rest.text), rest.page))

    def find_page(self, place: int) -> int:
        return next(page for start, page in reversed(self.pages) if start <= place)


def split_paper(paragraphs: list[Paragraph]) -> list[Sentence]:
    """Return the sentences of the paper itself, without headings, references and so on."""
    body = [one for one in paragraphs if not one.is_heading and one.section != BACK]
    return [
        Sentence(text, whole.find_page(start), whole.section)
        for whole in _join_broken_paragraphs(body)
        for start, text in _find_sentences(whole.text)
    ]


def split_text(text: str) -> list[str]:
    return [sentence for _, sentence in _find_sentences(text)]


def _find_sentences(text: str) -> list[tuple[int, str]]:
    """Return each sentence with the place in the text where it starts."""
    sentences = []
    start = 0
    for match in SENTENCE_END.finditer(text):
        dot = match.start() + 1
        if text[dot - 1] == "." and SHORT_FORM.search(text[start:dot]):
            continue
        sentences.append((start, text[start : match.end()].strip()))
        start = match.end()
    sentences.append((start, text[start:].strip()))
    return [(start, sentence) for start, sentence in sentences if _is_prose(sentence)]


def _is_prose(text: str) -> bool:
    """Tell a sentence from the loose words and numbers of a table or a figure."""
    words = re.findall(r"[^\W\d_]{2,}", text)
    letters = sum(letter.isalpha() for letter in text)
    return len(words) >= FEWEST_WORDS and letters > 0.6 * len(text.replace(" ", ""))


def _join_broken_paragraphs(paragraphs: list[Paragraph]) -> list[_WholeParagraph]:
    """Put a paragraph back together when a new page or a figure cut it in two."""
    joined: list[_WholeParagraph] = []
    unfinished: _WholeParagraph | None = None  # The last paragraph that stops mid-sentence.
    for paragraph in paragraphs:
        text = paragraph.text
        if unfinished is not None and text[0].islower():
            unfinished.add(paragraph)
        else:
            joined.append(_WholeParagraph(text, paragraph.section, [(0, paragraph.page)]))
            if CAPTION.match(text):
                continue
            unfinished = joined[-1]
        if unfinished.text[-1] in ".?!:":
            unfinished = None
    return joined
