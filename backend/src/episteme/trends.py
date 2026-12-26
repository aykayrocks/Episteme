"""Research trends: how a topic changes over the years, and where a gap may be.

OpenAlex counts all papers about the topic for us. For everything else we read the abstracts of a
sample: the best matches of each of five periods, the same number for each if there are enough. So a
share in an early period can be compared with a share in a late one. This uses no AI allowance.
"""

import math
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, date, datetime, timedelta
from itertools import combinations
from typing import Annotated, Literal

from fastapi import APIRouter, Request
from pydantic import AfterValidator, BaseModel, ConfigDict, Field, StringConstraints
from sqlalchemy import select
from sqlalchemy.orm import Session, defer

from episteme.errors import SourceError, explain, refuse
from episteme.links import Identifier, UnknownLink, read_input
from episteme.models import TrendReport, now
from episteme.openalex import OpenAlex, Topic, TopicPaper
from episteme.trends_check import Check, Checker
from episteme.trends_count import Found, PlaceFinder, Reader, Thing, find_names, simplify
from episteme.trends_ideas import (
    Idea,
    Kind,
    find_asked,
    find_combinations,
    find_new_methods,
    find_open_questions,
    find_places,
)

PERIODS = 5
FEWEST_PAPERS = 30  # With fewer, a share says nothing.
KEEP_FOR = timedelta(days=1)
MOST_ROWS = 15
MOST_RARE = 20
MOST_SHOWN = 8  # Papers behind each number.
GRID_SIZE = 8
MOST_QUESTIONS = 20

router = APIRouter(prefix="/api/trends")


class Evidence(BaseModel):
    paper: int  # Its place in the list of papers.
    quotes: list[str]


class Row(BaseModel):
    """One method, dataset, theme or country."""

    name: str
    count: int
    periods: list[int]  # How many papers of each period mention it.
    change: Literal["up", "down"] | None = None
    evidence: list[Evidence]


class Cell(BaseModel):
    """How many papers mention two methods together."""

    first: str
    second: str
    count: int
    evidence: list[Evidence]


class IdeaReply(BaseModel):
    kind: Kind
    names: list[str]
    counts: tuple[int, int]  # Explained in trends_ideas.py.
    similar: list[str] = []
    # Explained in trends_check.py. Reports from before we checked ideas do not have them all.
    in_openalex: int | None = None
    expected: int | None = None
    earlier: int | None = None
    evidence: list[Evidence]


class ReportPaper(BaseModel):
    openalex_id: str
    title: str
    year: int
    cited_by_count: int


class Period(BaseModel):
    year_from: int
    year_to: int
    papers: int  # How many of them we read.


class YearCount(BaseModel):
    year: int
    papers: int
    # Of every 100,000 papers that OpenAlex has from that year.
    share: float


class Result(BaseModel):
    total: int
    years: list[YearCount]
    author_countries: list[tuple[str, int]]
    periods: list[Period]
    papers: list[ReportPaper]
    methods: list[Row]
    rare_methods: list[Row]
    datasets: list[Row]
    themes: list[Row]
    places: list[Row]
    papers_with_place: int
    grid: list[Cell]
    ideas: list[IdeaReply]
    # How many ideas did not hold in all of OpenAlex, and how many we could not check. We show
    # neither. None means that the report is from before we checked them.
    ideas_dropped: int | None = None
    ideas_unchecked: int = 0
    questions: list[Evidence]


class ReportLine(BaseModel):
    """A report without its content, for the list."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    words: str
    field: int | None
    years: int
    # SQLite forgets that our times are in UTC.
    made_at: Annotated[datetime, AfterValidator(lambda time: time.replace(tzinfo=UTC))]


class ReportReply(ReportLine):
    result: Result


class NewReport(BaseModel):
    words: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
    field: Annotated[int | None, Field(ge=11, le=36)] = None
    years: Literal[10, 20, 30] = 10


@router.get("")
def list_reports(request: Request) -> list[ReportLine]:
    with Session(request.app.state.engine) as session:
        found = session.scalars(
            select(TrendReport)
            .order_by(TrendReport.made_at.desc())
            .options(defer(TrendReport.result))
        )
        return [ReportLine.model_validate(one) for one in found]


@router.get("/{report_id}")
def get_report(report_id: int, request: Request) -> ReportReply:
    with Session(request.app.state.engine) as session:
        report = session.get(TrendReport, report_id)
        if report is None:
            raise refuse(404, "not_found", "This report no longer exists.")
        return ReportReply.model_validate(report)


@router.delete("/{report_id}", status_code=204)
def delete_report(report_id: int, request: Request) -> None:
    with Session(request.app.state.engine) as session:
        if report := session.get(TrendReport, report_id):
            session.delete(report)
            session.commit()


@router.post("", status_code=201)
def make_report(new: NewReport, request: Request) -> ReportReply:
    """Explore a topic. The same topic on the same day gives the report that we already have."""
    try:
        wanted = read_input(new.words)
    except UnknownLink as error:
        raise refuse(422, "not_a_topic", "Type a topic here, not a link.") from error
    if isinstance(wanted, Identifier):
        raise refuse(422, "not_a_topic", "Type a topic here, not a link to a paper.")
    words = wanted.text
    if not simplify(words).strip():
        raise refuse(422, "not_a_topic", "Type a topic in words.")

    engine = request.app.state.engine
    with Session(engine) as session:
        for old in _same_reports(session, words, new):
            is_checked = old.result.get("ideas_dropped") is not None
            if is_checked and old.made_at.replace(tzinfo=UTC) > now() - KEEP_FOR:
                return ReportReply.model_validate(old)

    last = date.today().year
    topic = Topic(words, last - new.years + 1, last, new.field)
    try:
        result = explore(request.app.state.openalex, topic)
    except SourceError as error:
        raise explain(error) from error
    with Session(engine) as session:
        # Replace the old report about this topic, and keep its address.
        report = next(iter(_same_reports(session, words, new)), None)
        if report is None:
            report = TrendReport(words=words, field=new.field, years=new.years)
            session.add(report)
        report.result = result.model_dump(mode="json")
        report.made_at = now()
        session.commit()
        return ReportReply.model_validate(report)


def _same_reports(session: Session, words: str, new: NewReport) -> list[TrendReport]:
    found = session.scalars(
        select(TrendReport).where(
            TrendReport.field.is_(None) if new.field is None else TrendReport.field == new.field,
            TrendReport.years == new.years,
        )
    )
    return [one for one in found if one.words.casefold() == words.casefold()]


def explore(openalex: OpenAlex, topic: Topic) -> Result:
    """Make a report. OpenAlex gets 8 requests, and at most 25 more to check the ideas."""
    length = (topic.year_to - topic.year_from + 1) // PERIODS
    starts = range(topic.year_from, topic.year_to + 1, length)
    parts = [Topic(topic.words, start, start + length - 1, topic.field) for start in starts]
    everything = Topic("", topic.year_from, topic.year_to, topic.field)

    with ThreadPoolExecutor(max_workers=3) as pool:
        # First only one request, so a wrong key or a rare topic does not cost eight.
        by_year = openalex.count_topic(topic, "year")
        total = sum(by_year.values())
        if total < FEWEST_PAPERS:
            raise refuse(
                422,
                "too_few",
                f"OpenAlex has only {total} papers from these years with all of these words in the "
                "title or abstract. Use fewer or more general words, or look at more years.",
            )
        all_by_year = pool.submit(openalex.count_topic, everything, "year")
        by_country = pool.submit(openalex.count_topic, topic, "country")
        samples = list(pool.map(openalex.read_topic, parts))

        sample = Sample(samples)
        papers, periods = sample.papers, sample.periods
        if len(papers) < FEWEST_PAPERS:
            raise refuse(
                422,
                "too_few",
                f"Only {len(papers)} of these papers have an English abstract that Episteme can "
                "read. Use fewer or more general words, or look at more years.",
            )
        reader = sample.reader
        methods, datasets, themes = (
            reader.look_for(one) for one in find_names(reader, topic.words)
        )
        countries, place_quotes = PlaceFinder().look_in(reader)
        recent, before = periods[3] | periods[4], periods[0] | periods[1]

        questions = find_open_questions(reader, recent)
        ideas = [
            *find_asked(reader, [*themes, *methods], questions),
            *find_combinations(reader, methods, themes),
            *(find_new_methods(reader, methods, recent) if before else []),
            *find_places(reader, countries, place_quotes),
        ]
        checker = Checker(openalex, topic, total, len(papers), parts[3].year_from)
        checks = list(pool.map(checker.check, ideas))

    all_years = all_by_year.result()
    common = [one for one in methods if len(one.papers) >= 3]
    rare = [one for one in methods if len(one.papers) < 3]
    return Result(
        total=total,
        years=[
            YearCount(
                year=year,
                papers=by_year.get(str(year), 0),
                share=100_000 * by_year.get(str(year), 0) / max(1, all_years.get(str(year), 0)),
            )
            for year in range(topic.year_from, topic.year_to + 1)
        ],
        author_countries=sorted(by_country.result().items(), key=lambda one: -one[1])[:MOST_ROWS],
        periods=[
            Period(year_from=part.year_from, year_to=part.year_to, papers=len(places))
            for part, places in zip(parts, periods, strict=True)
        ],
        papers=[
            ReportPaper(
                openalex_id=one.openalex_id,
                title=one.title,
                year=one.year,
                cited_by_count=one.cited_by_count,
            )
            for one in papers
        ],
        methods=[sample.make_row(one) for one in common[:MOST_ROWS]],
        rare_methods=[sample.make_row(one) for one in rare[:MOST_RARE]],
        datasets=[sample.make_row(one) for one in datasets if len(one.papers) >= 2][:MOST_ROWS],
        themes=[sample.make_row(one) for one in _different(themes)[:MOST_ROWS]],
        places=[
            sample.write_row(
                one.thing.name,
                one.papers,
                {place: place_quotes[place, one.thing.name] for place in one.papers},
            )
            for one in countries[:MOST_ROWS]
        ],
        papers_with_place=len(set().union(*(one.papers for one in countries))),
        grid=sample.make_grid(common[:GRID_SIZE]),
        ideas=[
            _write_idea(idea, check)
            for idea, check in zip(ideas, checks, strict=True)
            if check.verdict == "holds"
        ],
        ideas_dropped=sum(check.verdict == "dropped" for check in checks),
        ideas_unchecked=sum(check.verdict == "unchecked" for check in checks),
        questions=[
            Evidence(paper=place, quotes=questions[place][:1])
            for place in sample.choose(set(questions), MOST_QUESTIONS)
        ],
    )


class Sample:
    """The papers that we read, in one row. A paper is known by its place in that row."""

    def __init__(self, parts: list[list[TopicPaper]]) -> None:
        self.papers: list[TopicPaper] = []
        self.periods: list[set[int]] = []
        self._rank: list[int] = []  # How well a paper matches the topic, within its period.
        seen: set[str] = set()
        for part in parts:
            start = len(self.papers)
            for paper in part:
                # A preprint and the final article often have the same title. Count them once.
                title = simplify(paper.title)
                if title not in seen:
                    seen.add(title)
                    self._rank.append(len(self.papers) - start)
                    self.papers.append(paper)
            self.periods.append(set(range(start, len(self.papers))))
        self.reader = Reader(self.papers)

    def choose(self, papers: set[int], number: int = MOST_SHOWN) -> list[int]:
        """Choose the papers that match the topic best, and put the newest first."""
        best = sorted(papers, key=lambda place: (self._rank[place], place))[:number]
        return sorted(best, key=lambda place: (-self.papers[place].year, place))

    def make_row(self, one: Found[Thing]) -> Row:
        shown = self.choose(one.papers)
        quotes = {place: self.reader.quote(place, one.thing) for place in shown}
        return self.write_row(one.thing.name, one.papers, quotes)

    def write_row(self, name: str, papers: set[int], quotes: dict[int, str]) -> Row:
        counts = [len(papers & period) for period in self.periods]
        return Row(
            name=name,
            count=len(papers),
            periods=counts,
            change=find_change(counts, [len(period) for period in self.periods]),
            evidence=[Evidence(paper=one, quotes=[quotes[one]]) for one in self.choose(papers)],
        )

    def make_grid(self, methods: list[Found[Thing]]) -> list[Cell]:
        cells = []
        for one, two in combinations(methods, 2):
            both = one.papers & two.papers
            evidence = []
            for place in self.choose(both, 5):
                quotes = [self.reader.quote(place, thing) for thing in (one.thing, two.thing)]
                evidence.append(Evidence(paper=place, quotes=list(dict.fromkeys(quotes))))
            cells.append(
                Cell(
                    first=one.thing.name, second=two.thing.name, count=len(both), evidence=evidence
                )
            )
        return cells


def find_change(counts: list[int], sizes: list[int]) -> Literal["up", "down"] | None:
    """Say whether something became more or less common, but only if chance is a poor explanation.

    This compares the first two periods with the last two. It is a two-proportion z-test: how far
    apart are the two shares, measured in the distance that chance alone would usually give? Above
    2.58, chance gives such a distance in only 1 of 100 cases.
    """
    early, late = sum(counts[:2]), sum(counts[-2:])
    early_size, late_size = sum(sizes[:2]), sum(sizes[-2:])
    if not early_size or not late_size:
        return None
    together = (early + late) / (early_size + late_size)
    usual = math.sqrt(together * (1 - together) * (1 / early_size + 1 / late_size))
    difference = late / late_size - early / early_size
    if usual == 0 or abs(difference) < 2.58 * usual:
        return None
    return "up" if difference > 0 else "down"


def _different(themes: list[Found[Thing]]) -> list[Found[Thing]]:
    """Leave out a theme if a more common one says nearly the same: "PM2.5 level" and "PM2.5"."""
    chosen: list[Found[Thing]] = []
    for one in themes:
        phrase = simplify(one.thing.name)
        others = [simplify(other.thing.name) for other in chosen]
        if not any(phrase in other or other in phrase for other in others):
            chosen.append(one)
    return chosen


def _write_idea(idea: Idea, check: Check) -> IdeaReply:
    return IdeaReply(
        kind=idea.kind,
        names=idea.names,
        counts=idea.counts,
        similar=idea.similar,
        in_openalex=check.in_openalex,
        expected=check.expected,
        earlier=check.earlier,
        evidence=[
            Evidence(paper=place, quotes=idea.quotes[place]) for place in idea.papers[:MOST_SHOWN]
        ],
    )
