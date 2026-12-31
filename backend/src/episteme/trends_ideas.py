"""Suggesting where a research gap may be.

An idea is a hint, never a promise: we have read only a sample of abstracts. So each one comes from
something we can show, with the papers behind it.
trends_check.py then looks in all of OpenAlex, and drops the ideas that do not hold there:
- asked: several papers say themselves that something is unknown or needs more research
- combination: a method and a theme that are both common, but hardly ever in one paper, although
  similar methods are used with that theme
- new_method: a method that is still rare, and that only recent papers mention
- place: a continent that few papers name
"""

import re
from dataclasses import dataclass, field
from typing import Literal

from episteme.trends_count import Country, Found, Reader, Thing, simplify

Kind = Literal["asked", "combination", "new_method", "place"]

MOST_ASKED = 6
MOST_COMBINATIONS = 4
MOST_NEW_METHODS = 3
# If two things had nothing to do with each other, we would expect this many papers with both.
FEWEST_EXPECTED = 3
MOST_OF_EXPECTED = 0.15  # We look for pairs with at most this share of the expected papers.
# How many similar methods must be mentioned with the theme, and in how many papers.
FEWEST_SIMILAR = 2
FEWEST_BRIDGE_PAPERS = 5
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
    # How many papers of the sample. For a combination: with both, and with the second one and a
    # similar method. For a place: that name it, and that name any place. Otherwise only the first.
    counts: tuple[int, int] = (0, 0)
    things: tuple[Thing, ...] = ()  # What to look for in all of OpenAlex.
    similar: list[str] = field(default_factory=list)  # Methods like the first one.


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
            ideas.append(Idea("asked", [one.thing.name], papers, quotes, count, (one.thing,)))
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
    """Find a common method that is hardly ever mentioned with a common theme or other method.

    Many such pairs make no sense, like a telescope and a survey of teachers. So similar methods
    must already be used with that theme. This is the idea behind "people who bought this also
    bought that": if things like A go with B, then A may go with B too.
    """
    methods = [one for one in methods if one.thing.name not in NOT_COMBINED]
    total = len(reader.papers)
    ideas: list[tuple[float, Idea]] = []
    for method in methods:
        similar = [one for one in methods if one is not method and _go_together(one, method, total)]
        for other in [*themes, *methods]:
            expected = len(method.papers) * len(other.papers) / total
            both = len(method.papers & other.papers)
            if other is method or expected < FEWEST_EXPECTED or both > MOST_OF_EXPECTED * expected:
                continue
            bridges = [one for one in similar if one is not other and one.papers & other.papers]
            papers = set().union(*(one.papers & other.papers for one in bridges))
            if len(bridges) < FEWEST_SIMILAR or len(papers) < FEWEST_BRIDGE_PAPERS:
                continue
            bridges.sort(key=lambda one: -len(one.papers & other.papers))
            shown = _best(reader, papers, 5)
            quotes = {}
            for place in shown:
                bridge = next(one for one in bridges if place in one.papers)
                said = [reader.quote(place, one.thing) for one in (bridge, other)]
                quotes[place] = list(dict.fromkeys(said))
            idea = Idea(
                kind="combination",
                names=[method.thing.name, other.thing.name],
                papers=shown,
                quotes=quotes,
                counts=(both, len(papers)),
                things=(method.thing, other.thing),
                similar=[one.thing.name for one in bridges[:3]],
            )
            ideas.append((expected, idea))
    ideas.sort(key=lambda one: -one[0])
    chosen: list[Idea] = []
    for _, idea in ideas:
        used = [name for one in chosen for name in one.names]
        # Show each method at most twice, or one of them would fill the whole list.
        if used.count(idea.names[0]) < 2 and idea.names[1] not in used:
            chosen.append(idea)
    return chosen[:MOST_COMBINATIONS]


def _go_together(one: Found[Thing], two: Found[Thing], total: int) -> bool:
    """Two methods are similar for us if papers mention them together more often than by chance."""
    both = len(one.papers & two.papers)
    return both >= 3 and both * total >= 2 * len(one.papers) * len(two.papers)


def find_new_methods(reader: Reader, methods: list[Found[Thing]], recent: set[int]) -> list[Idea]:
    ideas = []
    for one in methods:
        is_rare = 3 <= len(one.papers) <= max(3, len(reader.papers) * 0.02)
        if is_rare and one.papers <= recent and one.thing.name not in NOT_COMBINED:
            papers = _best(reader, one.papers, 5)
            quotes = {place: [reader.quote(place, one.thing)] for place in papers}
            count = (len(one.papers), 0)
            name = one.thing.name
            ideas.append(Idea("new_method", [name], papers, quotes, count, (one.thing,)))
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
