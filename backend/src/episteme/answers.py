"""Checking what the AI says about a paper against the paper itself.

An AI can invent things. So it must give a quote with every answer, and we look the quote up. The
page then shows the paper's own sentence, never the AI's copy of it.
"""

import re
from typing import Literal

from pydantic import BaseModel

from episteme.pdf import letters
from episteme.sentences import Sentence

# Shorter quotes, such as "the results", appear in every paper and prove nothing.
SHORTEST_QUOTE = 15
# A quote may go over the end of a sentence, but not over a whole page.
MOST_SENTENCES = 4


NUMBER_WORDS = ("two", "three", "four", "five", "six", "seven", "eight", "nine", "ten")


class Quote(BaseModel):
    text: str
    page: int | None
    section: str


class Answer(BaseModel):
    # "unconfirmed" means that the AI gave an answer, but it failed our check.
    state: Literal["found", "not_stated", "unconfirmed"]
    text: str = ""
    quotes: list[Quote] = []


class Draft(BaseModel):
    """An answer as the AI wrote it, before we check it."""

    quotes: list[str]
    answer: str


class QuoteFinder:
    """Finds where a quote is in one paper, ignoring spaces, signs and capital letters."""

    def __init__(self, sentences: list[Sentence]) -> None:
        self._sentences = sentences
        # All sentences in a row without spaces, and the place where each one starts.
        self._row = ""
        self._starts = []
        for sentence in sentences:
            self._starts.append(len(self._row))
            self._row += letters(sentence.text)
        text = " ".join(one.text for one in sentences)
        # The AI may write "three" as 3, and 1234 as 1,234 or the other way round.
        self._numbers = set(re.findall(r"\d+", text) + re.findall(r"\d+", _join_thousands(text)))
        words = set(re.findall(r"[a-z]+", text.lower()))
        self._numbers |= {str(n) for n, word in enumerate(NUMBER_WORDS, start=2) if word in words}

    def find(self, quote: str) -> Quote | None:
        """Return the whole sentences that hold this quote, or None if the paper does not."""
        wanted = letters(quote)
        if len(wanted) < SHORTEST_QUOTE:
            return None
        start = self._row.find(wanted)
        if start < 0:
            return None
        end = start + len(wanted)
        ends = [*self._starts[1:], len(self._row)]
        held_by = [
            sentence
            for sentence, first, last in zip(self._sentences, self._starts, ends, strict=True)
            if first < end and last > start
        ]
        if len(held_by) > MOST_SENTENCES:
            return None
        text = " ".join(sentence.text for sentence in held_by)
        return Quote(text=text, page=held_by[0].page, section=held_by[0].section)

    def check(self, draft: Draft) -> Answer:
        text = draft.answer.strip()
        if not text:
            return Answer(state="not_stated")
        found = [quote for one in draft.quotes if (quote := self.find(one))]
        quotes = [quote for place, quote in enumerate(found) if quote not in found[:place]]
        # A number that is nowhere in the paper must be the AI's own. We look at how the paper's
        # numbers begin, because "0.9523" can be 0.95 with a reference to source 23 stuck to it.
        has_strange_number = any(
            not any(known.startswith(number) for known in self._numbers)
            for number in re.findall(r"\d+", _join_thousands(text))
        )
        if not quotes or has_strange_number:
            return Answer(state="unconfirmed")
        return Answer(state="found", text=text, quotes=quotes)


def _join_thousands(text: str) -> str:
    """Write 1,234 as 1234."""
    return re.sub(r"(?<=\d),(?=\d{3}(?!\d))", "", text)
