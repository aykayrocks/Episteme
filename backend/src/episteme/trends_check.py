"""Checking each idea against all of OpenAlex before the user sees it.

The ideas come from a sample of about 1,000 abstracts, so something can look rare only because our
sample missed it. Here OpenAlex counts all papers about the topic. An idea that does not hold there
is dropped, and so is one that we could not check.
"""

from dataclasses import dataclass
from typing import Literal

from episteme.errors import SourceError
from episteme.openalex import OpenAlex, Topic
from episteme.relay import AskInBrowser
from episteme.trends_count import PlaceFinder
from episteme.trends_ideas import RARE_PLACE, Idea

# A theme in more than 1 of 10 papers about the topic is not rarely studied.
MOST_STUDIED = 0.1
# A combination holds if there are at most a quarter of the papers that chance alone would give, and
# if chance would give enough papers to tell.
MOST_OF_EXPECTED = 0.25
FEWEST_EXPECTED = 10
# A new method is in at most 1 of 50 papers, and at most a quarter of them are from earlier years.
RARE_METHOD = 0.02
MOST_EARLIER = 0.25


@dataclass(frozen=True)
class Check:
    verdict: Literal["holds", "dropped", "unchecked"]
    # How many papers in all of OpenAlex, about this topic and from these years, mention it. For a
    # combination, they mention both.
    in_openalex: int | None = None
    # For a combination: how many papers would have both if the two were unrelated.
    expected: int | None = None
    # For a new method: how many of the papers are from before the last two periods.
    earlier: int | None = None


class Checker:
    def __init__(
        self, openalex: OpenAlex, topic: Topic, total: int, sample_size: int, recent_from: int
    ) -> None:
        self._openalex = openalex
        self._topic = topic
        self._total = total  # All papers about the topic.
        self._sample_size = sample_size
        self._recent_from = recent_from
        self._places = PlaceFinder()

    def check(self, idea: Idea) -> Check:
        """Check one idea. This takes one request, or three for a combination."""
        try:
            if idea.kind == "asked":
                return self._check_asked(idea)
            if idea.kind == "combination":
                return self._check_combination(idea)
            if idea.kind == "new_method":
                return self._check_new_method(idea)
            return self._check_place(idea)
        except SourceError:
            # The rest of the report is still good, so do not lose it.
            return Check("unchecked")

    def _check_asked(self, idea: Idea) -> Check:
        found = self._count(idea.things[0].aliases)
        return _judge(found <= MOST_STUDIED * self._total, in_openalex=found)

    def _check_combination(self, idea: Idea) -> Check:
        one, two = (thing.aliases for thing in idea.things)
        both, first, second = self._count_each([(one, two), (one,), (two,)])
        expected = first * second / self._total
        holds = expected >= FEWEST_EXPECTED and both <= MOST_OF_EXPECTED * expected
        return _judge(holds, in_openalex=both, expected=round(expected))

    def _check_new_method(self, idea: Idea) -> Check:
        by_year = self._openalex.count_topic(self._topic, "year", [idea.things[0].aliases])
        found = sum(by_year.values())
        earlier = sum(count for year, count in by_year.items() if int(year) < self._recent_from)
        holds = found <= RARE_METHOD * self._total and earlier <= MOST_EARLIER * found
        return _judge(holds, in_openalex=found, earlier=earlier)

    def _check_place(self, idea: Idea) -> Check:
        found = self._count(self._places.names_in(idea.names[0]))
        # We cannot ask OpenAlex how many papers name any place, so we use the share in our sample.
        with_place = self._total * idea.counts[1] / self._sample_size
        return _judge(found <= RARE_PLACE * with_place, in_openalex=found)

    def _count_each(self, questions: list[tuple[tuple[str, ...], ...]]) -> list[int]:
        """On the website, the browser then hears of all questions at once."""
        counts: list[int] = []
        missing: AskInBrowser | None = None
        for things in questions:
            try:
                counts.append(self._count(*things))
            except AskInBrowser as error:
                missing = error
        if missing:
            raise missing
        return counts

    def _count(self, *things: tuple[str, ...]) -> int:
        return sum(self._openalex.count_topic(self._topic, "year", things).values())


def _judge(
    holds: bool, in_openalex: int, expected: int | None = None, earlier: int | None = None
) -> Check:
    return Check("holds" if holds else "dropped", in_openalex, expected, earlier)
