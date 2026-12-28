"""Check that Europe PMC fills in missing abstracts, and that a search never depends on it."""

from datetime import timedelta

import httpx2
from fake_europepmc import FakeEuropePMC
from fake_openalex import RECORDED, FakeOpenAlex
from fastapi.testclient import TestClient
from my_library import open_library
from sqlalchemy import Engine, update

from episteme.europepmc import EuropePMC
from episteme.models import SavedSearch, now
from episteme.openalex import read_work

# The first of the recorded papers has no abstract in OpenAlex, and the other two have one.
DOI = "10.1016/S0076-6879(04)83004-0"


def _search(client: TestClient) -> list[tuple[str | None, str | None]]:
    papers = client.get("/api/search", params={"q": "protein"}).json()["papers"]
    return [(paper["abstract"], paper["abstract_from"]) for paper in papers]


def _forget_searches(engine: Engine) -> None:
    with open_library(engine) as session:
        session.execute(update(SavedSearch).values(fetched_at=now() - timedelta(days=2)))
        session.commit()


def test_fills_in_a_missing_abstract(client: TestClient, europepmc: FakeEuropePMC) -> None:
    europepmc.abstracts[DOI] = "<h4>Aim</h4>We <i>fold</i>, p < 0.001.<h4>Results:</h4>It works."

    first, *others = _search(client)

    assert first == ("Aim: We fold, p < 0.001. Results: It works.", "Europe PMC")
    assert all(text and source is None for text, source in others)
    # It asks only about the paper without an abstract, and a repeated search asks nobody.
    assert europepmc.asked == [f'DOI:"{DOI.lower()}"']
    _search(client)
    assert len(europepmc.asked) == 1


def test_a_search_works_when_europe_pmc_is_down(
    client: TestClient, europepmc: FakeEuropePMC
) -> None:
    europepmc.is_down = True

    first, *others = _search(client)

    assert first == (None, None)
    assert len(others) == 2


def test_a_strange_answer_does_not_break_a_search() -> None:
    record = read_work(RECORDED["results"][0])
    for reply in (
        httpx2.Response(503),
        httpx2.Response(200, text="<html>"),
        httpx2.Response(200, json=[]),
        httpx2.Response(200, json={"resultList": None}),
    ):
        source = EuropePMC(transport=httpx2.MockTransport(lambda _, reply=reply: reply))
        assert source.fill_in([record]) == [record]


def test_keeps_the_abstract_when_europe_pmc_is_down_later(
    client: TestClient, engine: Engine, europepmc: FakeEuropePMC
) -> None:
    europepmc.abstracts[DOI] = "We fold."
    before = _search(client)
    europepmc.is_down = True
    _forget_searches(engine)

    assert _search(client) == before


def test_prefers_openalex_once_it_has_the_abstract(
    client: TestClient, engine: Engine, europepmc: FakeEuropePMC, website: FakeOpenAlex
) -> None:
    europepmc.abstracts[DOI] = "We fold."
    _search(client)
    _forget_searches(engine)
    work = RECORDED["results"][0] | {"abstract_inverted_index": {"Proteins": [0], "fold.": [1]}}
    website.answer = lambda: httpx2.Response(200, json={"meta": {"count": 1}, "results": [work]})

    assert _search(client) == [("Proteins fold.", None)]
