"""Suggesting where a research gap may be.

An idea is a hint, never a promise: we have read only a sample of abstracts. So each one comes from
something we can show, with the papers behind it:
- asked: several papers say themselves that something is unknown or needs more research
- combination: a method and a theme that are both common, but that no paper in the sample joins
- new_method: a method that is still rare, and that only recent papers mention
- place: a continent that few papers name
"""

import re
from dataclasses import dataclass, field
from itertools import combinations
from typing import Literal

from episteme.trends_count import Country, Found, Reader, Thing, simplify

Kind = Literal["asked", "combination", "new_method", "place"]

MOST_ASKED = 6
MOST_COMBINATIONS = 5
MOST_NEW_METHODS = 4
# If two things had nothing to do with each other, we would expect this many papers with both.
# Finding none is then unlikely to be only chance (about 1 in 50).
FEWEST_EXPECTED = 4
FEWEST_PLACES = 50  # Papers that name a place. With fewer, a topic is not about places at all.
RARE_PLACE = 0.05
CONTINENTS = ("Africa", "Asia", "Europe", "North America", "South America")

_STUDY = (
    r"(?:research|stud(?:y|ies)|investigations?|work|experiments?|trials?|data|evidence|"
    r"exploration|efforts?|analys[ei]s)"
)
_MORE = r"(?:further|future|more|additional)"
_FEW_WORDS = r"(?:[\w-]+ ){0,3}"
# How authors say that something is still missing.
STILL_OPEN = re.compile(
    rf"\b(?:"
    rf"{_MORE} {_FEW_WORDS}{_STUDY} {_FEW_WORDS}?"
    r"(?:(?:is|are|will be) (?:[\w-]+ )?(?:needed|required|necessary|warranted|essential)"
    r"|should|must|needs? to)"
    rf"|(?:needs?|requires?|warrants?|calls? for|need for) (?:for )?{_MORE} {_FEW_WORDS}{_STUDY}"
    r"|(?:remains?|is still|are still|is|are) (?:[\w-]+ )?"
    r"(?:unclear|unknown|unexplored|under-?explored|under-?studied|poorly understood"
    r"|not (?:well|fully|completely|yet) (?:\w+ )?(?:understood|known|explored|studied))"
    r"|little (?:[\w-]+ ){0,2}(?:is|has been) (?:\w+ )?(?:known|understood|done|studied)"
    r"|(?:few|no|limited) (?:[\w-]+ ){0,2}(?:studies|research) (?:[\w-]+ ){0,2}"
    r"(?:have|has|exists?|on|into)"
    r"|lack of (?:[\w-]+ ){0,2}(?:studies|research|evidence)"
    r"|has(?: not|n't) (?:yet )?been (?:\w+ )?(?:studied|explored|investigated|examined)"
    r")\b",
    re.IGNORECASE,
)
# Here the authors speak of a gap that they have just filled.
FILLED = re.compile(
    r"\b(?:fill(?:s|ed|ing)?|address(?:es|ed|ing)?|clos(?:es|ed|ing)|bridg(?:es|ed|ing)) "
    r"(?:\w+ ){0,3}(?:gaps?|lack|issue)\b|\b(?:therefore|thus|here),? (?:we|this)\b",
    re.IGNORECASE,
)
# Nearly every field has these. Joining them with something is not an idea.
NOT_COMBINED = {
    "systematic review",
    "meta-analysis",
    "bibliometric analysis",
    "case study",
    "questionnaire",
    "correlation analysis",
    "analysis of variance",
    "t-test",
    "interviews",
    "cross-sectional study",
    "mixed methods",
}


@dataclass
class Idea:
    kind: Kind
    names: list[str]
    papers: list[int]  # The best evidence first.
    quotes: dict[int, list[str]] = field(default_factory=dict)
    # For a combination, how many papers have the first and the second. For a place, how many papers
    # name it and how many name any place. Otherwise only the first number is used.
    counts: tuple[int, int] = (0, 0)
    things: tuple[Thing, ...] = ()


def find_open_questions(reader: Reader, papers: set[int]) -> dict[int, list[str]]:
    """Find the sentences in which authors say that something is unknown or needs more work."""
    return {
        place: found
        for place in papers
        if (
            found := [
                text
                for text in reader.sentences[place][1:]
                if STILL_OPEN.search(text) and not FILLED.search(text)
            ]
        )
    }


def find_asked(
    reader: Reader, things: list[Found[Thing]], open_questions: dict[int, list[str]]
) -> list[Idea]:
    """Group the open questions by the theme or method that they name."""
    ideas = []
    for one in things:
        # A theme of nearly every paper does not narrow anything down.
        if len(one.papers) > len(reader.papers) / 4:
            continue
        quotes = {
            place: said[:1]
            for place in one.papers & open_questions.keys()
            if (
                said := [
                    text for text in open_questions[place] if one.thing.is_in(text, simplify(text))
                ]
            )
        }
        if len(quotes) >= 2:
            papers = sorted(quotes, key=lambda place: -reader.papers[place].year)
            count = (len(papers), 0)
            ideas.append(Idea("asked", [one.thing.name], papers, quotes, count))
    ideas.sort(key=lambda idea: -len(idea.papers))
    # The same sentences should not come back under another name.
    chosen: list[Idea] = []
    seen: set[int] = set()
    for idea in ideas:
        if len(seen.intersection(idea.papers)) * 2 < len(idea.papers):
            chosen.append(idea)
            seen.update(idea.papers)
    return chosen[:MOST_ASKED]


def find_combinations(
    reader: Reader, methods: list[Found[Thing]], themes: list[Found[Thing]]
) -> list[Idea]:
    """Find a common method and another common method or theme that no paper mentions together."""
    methods = [one for one in methods if one.thing.name not in NOT_COMBINED]
    pairs = [*combinations(methods, 2), *((one, two) for one in methods for two in themes)]
    total = len(reader.papers)
    missing = [
        (len(one.papers) * len(two.papers) / total, one, two)
        for one, two in pairs
        if len(one.papers) * len(two.papers) >= FEWEST_EXPECTED * total
        and not one.papers & two.papers
    ]
    missing.sort(key=lambda found: -found[0])
    ideas: list[Idea] = []
    used: list[str] = []
    for _, one, two in missing:
        names = [one.thing.name, two.thing.name]
        # Show each method at most twice, or one of them would fill the whole list.
        if any(used.count(name) >= (2 if name == names[0] else 1) for name in names):
            continue
        used += names
        # Three papers with the one, and three with the other.
        papers = [*_best(reader, one.papers, 3), *_best(reader, two.papers, 3)]
        quotes = {
            place: [reader.quote(place, one.thing if place in one.papers else two.thing)]
            for place in papers
        }
        counts = (len(one.papers), len(two.papers))
        ideas.append(Idea("combination", names, papers, quotes, counts, (one.thing, two.thing)))
    return ideas[:MOST_COMBINATIONS]


def find_new_methods(reader: Reader, methods: list[Found[Thing]], recent: set[int]) -> list[Idea]:
    ideas = []
    for one in methods:
        is_rare = 3 <= len(one.papers) <= max(3, len(reader.papers) * 0.02)
        if is_rare and one.papers <= recent and one.thing.name not in NOT_COMBINED:
            papers = _best(reader, one.papers, 5)
            quotes = {place: [reader.quote(place, one.thing)] for place in papers}
            count = (len(one.papers), 0)
            ideas.append(Idea("new_method", [one.thing.name], papers, quotes, count))
    return ideas[:MOST_NEW_METHODS]


def find_places(
    reader: Reader, countries: list[Found[Country]], quotes: dict[tuple[int, str], str]
) -> list[Idea]:
    """Find continents that few papers name. Oceania is left out, because few people live there."""
    named = set().union(*(one.papers for one in countries))
    if len(named) < FEWEST_PLACES:
        return []
    ideas = []
    for continent in CONTINENTS:
        inside = [one for one in countries if one.thing.continent == continent]
        papers = set().union(*(one.papers for one in inside))
        if len(papers) <= RARE_PLACE * len(named):
            shown = _best(reader, papers, 5)
            said = {
                place: [quotes[place, one.thing.name] for one in inside if place in one.papers][:1]
                for place in shown
            }
            counts = (len(papers), len(named))
            ideas.append(Idea("place", [continent], shown, said, counts))
    return ideas


def _best(reader: Reader, papers: set[int], number: int) -> list[int]:
    """The most cited papers."""
    return sorted(papers, key=lambda place: (-reader.papers[place].cited_by_count, place))[:number]
