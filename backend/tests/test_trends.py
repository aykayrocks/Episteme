"""Check the trends report with a small made-up topic, where we know the right counts."""

from datetime import date
from typing import Any
from urllib.parse import parse_qs

import httpx2
import pytest
from fake_openalex import FakeOpenAlex
from fastapi.testclient import TestClient

from episteme.openalex import TopicPaper
from episteme.trends import Sample, find_change
from episteme.trends_count import PlaceFinder, Reader, find_names, make_thing, simplify
from episteme.trends_ideas import find_open_questions

THIS_YEAR = date.today().year


def paper(number: int, abstract: str, year: int = 2020, keywords: tuple[str, ...] = ()) -> Any:
    return TopicPaper(f"W{number}", f"Paper {number}", year, abstract, list(keywords), number)


def count(papers: list[TopicPaper], topic: str = "clean air") -> dict[str, dict[str, int]]:
    reader = Reader(papers)
    names = zip(("methods", "datasets", "themes"), find_names(reader, topic), strict=True)
    return {
        kind: {one.thing.name: len(one.papers) for one in reader.look_for(things)}
        for kind, things in names
    }


def test_different_names_for_one_method_count_as_one() -> None:
    papers = [
        paper(1, "We trained a long short-term memory network on the data."),
        paper(2, "An LSTM gave the best results of all in this work."),
        paper(3, "The analyses used ANOVA and two random forests here."),
    ]

    methods = count(papers)["methods"]

    assert methods["LSTM"] == 2
    assert methods["analysis of variance"] == methods["random forest"] == 1


def test_ordinary_words_are_not_datasets() -> None:
    papers = [
        paper(1, "These models mimic the way that people behave in cities."),
        paper(2, "We used MIMIC to study the patients of one hospital."),
    ]

    assert count(papers)["datasets"] == {"MIMIC": 1}


def test_learns_names_from_the_papers_themselves() -> None:
    text = "We tested on the BreatheWell dataset with obstructive sleep apnea (OSA) patients."
    keywords = ("obstructive sleep apnea", "Smith breathing questionnaire", "clean air")
    papers = [
        *(paper(number, text, keywords=keywords) for number in range(3)),
        paper(4, "Patients with OSA filled in the Smith breathing questionnaire each day."),
    ]

    found = count(papers)

    assert found["datasets"] == {"BreatheWell": 3}
    assert found["themes"] == {"obstructive sleep apnea": 4}  # Paper 4 has only the short name.
    # Three papers have this keyword, but only one has the words.
    assert found["methods"]["Smith breathing questionnaire"] == 1


def test_the_topic_itself_is_not_counted() -> None:
    papers = [
        paper(n, "Clean air is good for all people.", keywords=("clean air",)) for n in (1, 2, 3)
    ]

    assert count(papers)["themes"] == {}


def test_a_phrase_does_not_run_over_the_end_of_a_sentence() -> None:
    reader = Reader([paper(1, "We walked through a random. Forest fires were seen on the way.")])

    assert reader.look_for([make_thing(["random forest"])]) == []


@pytest.mark.parametrize(
    ("text", "countries"),
    [
        ("Air in Beijing and in South Korea was measured.", ["China", "South Korea"]),
        ("We roast a turkey, and it cost US$5.", []),
        ("Students in the UK and the U.S. took part.", ["United Kingdom", "United States"]),
        ("Indiana is not a country.", []),
    ],
)
def test_finds_countries(text: str, countries: list[str]) -> None:
    assert [one.name for one in PlaceFinder().find(text)] == countries


def test_simplify_joins_spellings() -> None:
    assert simplify("Analyses of Behaviours") == simplify("analysis of behavior")
    assert simplify("Randomised studies") == simplify("randomized study")


@pytest.mark.parametrize(
    ("sentence", "is_open"),
    [
        ("However, it remains unclear how sleep changes these memories.", True),
        ("Further research is needed to confirm these results in children.", True),
        ("Little is known about its early trade or use.", True),
        ("Our study fills this research gap, which has not been studied before.", False),
        ("The results are clear and show a strong effect of sleep.", False),
    ],
)
def test_recognises_open_questions(sentence: str, is_open: bool) -> None:
    assert bool(find_open_questions(Reader([paper(1, sentence)]), {0})) is is_open


def test_a_change_must_be_too_big_for_chance() -> None:
    sizes = [200] * 5
    assert find_change([10, 10, 20, 40, 40], sizes) == "up"
    assert find_change([40, 40, 20, 10, 10], sizes) == "down"
    assert find_change([10, 12, 11, 13, 14], sizes) is None
    assert find_change([0, 0, 0, 0, 0], sizes) is None
    assert find_change([0, 0, 5, 9, 9], [0, 0, 10, 10, 10]) is None


def test_a_preprint_and_its_article_count_once() -> None:
    first, second = paper(1, "One text."), paper(1, "One text.")

    sample = Sample([[first], [second], [paper(2, "Another text.")]])

    assert len(sample.papers) == 2
    assert sample.periods == [{0}, set(), {1}]


class FakeTopic:
    """OpenAlex with 20 papers in each period. Nobody uses interviews together with an LSTM."""

    def __init__(self, website: FakeOpenAlex) -> None:
        self.website = website
        self.total = 100
        website.answer = self.answer

    def answer(self) -> httpx2.Response:
        # Several requests run at once, so take the filter of the newest one not answered yet.
        request = self.website.requests[-1]
        asked = {name: one[0] for name, one in parse_qs(request.url.query.decode()).items()}
        if asked.get("group_by") == "publication_year":
            each = self.total // 10
            years = [{"key": str(THIS_YEAR - n), "count": each} for n in range(10)]
            return httpx2.Response(200, json={"group_by": years})
        if "group_by" in asked:
            groups = [
                {"key": "countries/KE", "key_display_name": "Kenya", "count": 7},
                {"key": "unknown", "key_display_name": "unknown", "count": 50},
            ]
            return httpx2.Response(200, json={"group_by": groups})
        if asked["select"] == "id":
            return httpx2.Response(200, json={"meta": {"count": 2}, "results": []})
        first_year = int(asked["filter"].split("publication_year:")[1][:4])
        return httpx2.Response(200, json={"results": [_work(first_year, n) for n in range(20)]})


def _work(year: int, number: int) -> dict[str, Any]:
    if number < 10:
        text = f"We trained an LSTM with data from Kenya number {number} here."
    else:
        text = "Ethnography with teachers was used. It remains unclear why teachers leave schools."
    return {
        "id": f"https://openalex.org/W{year}{number:02}",
        "title": f"Work {number} of {year}",
        "publication_year": year,
        "abstract_inverted_index": {
            word: [place for place, one in enumerate(text.split()) if one == word]
            for word in text.split()
        },
        "keywords": [{"display_name": "teachers"}],
        "cited_by_count": number,
    }


@pytest.fixture
def topic(website: FakeOpenAlex, monkeypatch: pytest.MonkeyPatch) -> FakeTopic:
    class OneAtATime:
        """The stand-in website knows only its last request, so requests must not overlap."""

        def __init__(self, max_workers: int) -> None: ...
        def __enter__(self) -> "OneAtATime":
            return self

        def __exit__(self, *_: object) -> None: ...

        def submit(self, work: Any, *arguments: Any) -> Any:
            answer = work(*arguments)
            return type("Done", (), {"result": lambda _: answer})()

        map = staticmethod(map)

    monkeypatch.setattr("episteme.trends.ThreadPoolExecutor", OneAtATime)
    return FakeTopic(website)


def test_makes_a_report(client: TestClient, topic: FakeTopic) -> None:
    reply = client.post("/api/trends", json={"words": "clean air"})

    assert reply.status_code == 201
    result = reply.json()["result"]
    assert result["total"] == 100
    assert [one["papers"] for one in result["periods"]] == [20] * 5
    assert result["author_countries"] == [["Kenya", 7]]
    methods = {row["name"]: row for row in result["methods"]}
    assert methods["LSTM"]["periods"] == [10] * 5
    assert methods["LSTM"]["change"] is None
    quote = methods["LSTM"]["evidence"][0]
    assert "LSTM" in quote["quotes"][0]
    assert result["papers"][quote["paper"]]["year"] == THIS_YEAR - 1
    assert [cell["count"] for cell in result["grid"]] == [0]


def test_suggests_ideas_with_papers_behind_them(client: TestClient, topic: FakeTopic) -> None:
    result = client.post("/api/trends", json={"words": "clean air"}).json()["result"]

    ideas = {(one["kind"], *one["names"]): one for one in result["ideas"]}
    both = ideas["combination", "ethnography", "LSTM"]
    assert both["counts"] == [50, 50]
    assert both["in_openalex"] == 2
    assert all(one["evidence"] for one in ideas.values() if one["counts"][0])
    assert ideas["place", "Asia"]["counts"] == [0, 50]
    assert "unclear why teachers" in result["questions"][0]["quotes"][0]


def test_the_same_topic_on_the_same_day_costs_nothing(
    client: TestClient, topic: FakeTopic, website: FakeOpenAlex
) -> None:
    first = client.post("/api/trends", json={"words": "clean air"}).json()
    asked = len(website.requests)

    second = client.post("/api/trends", json={"words": " Clean  Air "}).json()

    assert second == first
    assert len(website.requests) == asked


def test_reports_are_listed_and_deleted(client: TestClient, topic: FakeTopic) -> None:
    id_ = client.post("/api/trends", json={"words": "clean air", "years": 20}).json()["id"]

    (line,) = client.get("/api/trends").json()
    assert (line["id"], line["words"], line["years"]) == (id_, "clean air", 20)
    assert "result" not in line
    assert client.get(f"/api/trends/{id_}").json()["words"] == "clean air"

    assert client.delete(f"/api/trends/{id_}").status_code == 204
    assert client.get(f"/api/trends/{id_}").status_code == 404


def test_a_rare_topic_costs_one_request(
    client: TestClient, topic: FakeTopic, website: FakeOpenAlex
) -> None:
    topic.total = 20

    reply = client.post("/api/trends", json={"words": "clean air"})

    assert reply.json()["detail"]["code"] == "too_few"
    assert len(website.requests) == 1


@pytest.mark.parametrize("words", ["https://doi.org/10.1/abc", "https://example.com/x", "?!"])
def test_a_link_is_not_a_topic(client: TestClient, website: FakeOpenAlex, words: str) -> None:
    reply = client.post("/api/trends", json={"words": words})

    assert reply.json()["detail"]["code"] == "not_a_topic"
    assert website.requests == []


def test_tries_again_when_openalex_is_busy(
    client: TestClient, topic: FakeTopic, website: FakeOpenAlex
) -> None:
    answers = [httpx2.Response(503), httpx2.Response(429, text="daily_budget")]
    website.answer = lambda: answers.pop(0)

    reply = client.post("/api/trends", json={"words": "clean air"})

    # It asks again when OpenAlex has a problem, but not when the allowance is used up.
    assert reply.status_code == 429
    assert len(website.requests) == 2


def test_counts_a_paper_in_all_of_its_fields_like_the_search(
    client: TestClient, topic: FakeTopic, website: FakeOpenAlex
) -> None:
    client.post("/api/trends", json={"words": "clean air", "field": 27, "years": 10})

    filters = [request.url.params["filter"] for request in website.requests]
    assert filters
    assert all("topics.field.id:27" in one for one in filters)
    assert not any("primary_topic" in one for one in filters)
