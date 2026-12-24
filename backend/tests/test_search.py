"""Check topic search with a recorded OpenAlex reply, so tests are repeatable and cost nothing."""

import json
from collections.abc import Callable, Iterator
from datetime import timedelta
from pathlib import Path

import httpx2
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, func, select, update
from sqlalchemy.orm import Session

from episteme.app import create_app
from episteme.models import Collection, Paper, SavedSearch, now
from episteme.openalex import OpenAlex, read_work

RECORDED = json.loads((Path(__file__).parent / "data" / "openalex_search.json").read_text("utf-8"))


class FakeOpenAlex:
    """Stands in for the OpenAlex website and remembers what it was asked."""

    def __init__(self) -> None:
        self.requests: list[httpx2.Request] = []
        self.answer: Callable[[], httpx2.Response] = lambda: httpx2.Response(200, json=RECORDED)

    def __call__(self, request: httpx2.Request) -> httpx2.Response:
        self.requests.append(request)
        return self.answer()


@pytest.fixture
def website() -> FakeOpenAlex:
    return FakeOpenAlex()


@pytest.fixture
def client(engine: Engine, website: FakeOpenAlex) -> Iterator[TestClient]:
    openalex = OpenAlex(lambda: "my-key", transport=httpx2.MockTransport(website))
    with TestClient(create_app(engine, openalex), base_url="http://127.0.0.1") as client:
        yield client


def test_finds_papers_and_keeps_them(client: TestClient, engine: Engine) -> None:
    reply = client.get("/api/search", params={"q": "protein structure prediction"}).json()

    assert reply["total"] == RECORDED["meta"]["count"]
    assert reply["has_more"] is True
    assert [paper["title"] for paper in reply["papers"]] == [
        work["title"] for work in RECORDED["results"]
    ]
    with Session(engine) as session:
        assert session.scalar(select(func.count()).select_from(Paper)) == 3


def test_repeating_a_search_does_not_ask_openalex_again(
    client: TestClient, website: FakeOpenAlex
) -> None:
    first = client.get("/api/search", params={"q": "Protein  structure"}).json()
    second = client.get("/api/search", params={"q": " protein structure "}).json()

    assert first == second
    assert len(website.requests) == 1


def test_an_old_answer_is_fetched_again_without_storing_papers_twice(
    client: TestClient, engine: Engine, website: FakeOpenAlex
) -> None:
    client.get("/api/search", params={"q": "protein"})
    with Session(engine) as session:
        session.execute(update(SavedSearch).values(fetched_at=now() - timedelta(days=2)))
        session.commit()

    client.get("/api/search", params={"q": "protein"})

    assert len(website.requests) == 2
    with Session(engine) as session:
        assert session.scalar(select(func.count()).select_from(Paper)) == 3


def test_removes_old_papers_that_nobody_kept(
    client: TestClient, engine: Engine, website: FakeOpenAlex
) -> None:
    client.get("/api/search", params={"q": "protein"})
    with Session(engine) as session:
        bookmarked, collected, _unused = session.scalars(select(Paper).order_by(Paper.id))
        bookmarked.bookmarked_at = now()
        session.add(Collection(name="Thesis", papers=[collected]))
        kept = {bookmarked.id, collected.id}
        session.execute(update(SavedSearch).values(fetched_at=now() - timedelta(days=2)))
        session.commit()

    website.answer = lambda: httpx2.Response(200, json={"meta": {"count": 0}, "results": []})
    client.get("/api/search", params={"q": "something else"})

    with Session(engine) as session:
        assert set(session.scalars(select(Paper.id))) == kept


def test_a_link_finds_one_paper(client: TestClient, website: FakeOpenAlex) -> None:
    work = RECORDED["results"][0]
    website.answer = lambda: httpx2.Response(200, json=work)

    first = client.get("/api/search", params={"q": work["doi"]}).json()
    again = client.get("/api/search", params={"q": work["doi"].removeprefix("https://doi.org/")})

    assert first["found_by"] == "link"
    assert first["has_more"] is False
    assert [paper["title"] for paper in first["papers"]] == [work["title"]]
    assert again.json() == first
    [request] = website.requests
    assert request.url.path == "/works/doi:10.1016/s0076-6879(04)83004-0"


def test_a_paper_that_openalex_does_not_have(client: TestClient, website: FakeOpenAlex) -> None:
    website.answer = lambda: httpx2.Response(404, json={})

    response = client.get("/api/search", params={"q": "https://doi.org/10.1234/nothing"})

    assert response.status_code == 404
    assert response.json()["detail"]["code"] == "not_found"


def test_a_link_without_an_id_is_never_sent(client: TestClient, website: FakeOpenAlex) -> None:
    response = client.get("/api/search", params={"q": "https://ieeexplore.ieee.org/document/12"})

    assert response.status_code == 422
    assert response.json()["detail"]["code"] == "unknown_link"
    assert website.requests == []


def test_sends_the_filters_and_hides_the_key(client: TestClient, website: FakeOpenAlex) -> None:
    filters: dict[str, str | int] = {
        "q": "air",
        "year_from": 2019,
        "year_to": 2021,
        "author": "Li, Wei|type:x",
    }
    client.get("/api/search", params=filters)

    [request] = website.requests
    assert request.url.params["filter"] == (
        "type:!dataset,type:!paratext,publication_year:>2018,publication_year:<2022,"
        "raw_author_name.search:Li Wei type x"
    )
    assert request.headers["Authorization"] == "Bearer my-key"
    assert "my-key" not in str(request.url)


@pytest.mark.parametrize(
    ("status", "reply_status", "code"),
    [(401, 400, "key_refused"), (429, 429, "limit_reached"), (500, 502, "source_problem")],
)
def test_explains_problems(
    client: TestClient, website: FakeOpenAlex, status: int, reply_status: int, code: str
) -> None:
    website.answer = lambda: httpx2.Response(status, json={})

    response = client.get("/api/search", params={"q": "protein"})

    assert response.status_code == reply_status
    assert response.json()["detail"]["code"] == code


def test_explains_a_missing_connection(client: TestClient, website: FakeOpenAlex) -> None:
    def fail() -> httpx2.Response:
        raise httpx2.ConnectError("no route")

    website.answer = fail

    response = client.get("/api/search", params={"q": "protein"})

    assert response.status_code == 502
    assert "internet connection" in response.json()["detail"]["message"]


def test_refuses_an_empty_search(client: TestClient, website: FakeOpenAlex) -> None:
    assert client.get("/api/search", params={"q": "   "}).status_code == 422
    assert website.requests == []


def test_reads_an_incomplete_paper() -> None:
    record = read_work(
        {
            "id": "https://openalex.org/W1",
            "title": "H<sub>2</sub>O &amp; <i>E. coli</i> at p < 0.05",
            "primary_location": {"landing_page_url": "javascript:alert(1)"},
            "abstract_inverted_index": {"come": [1], "Words": [0], "back": [2]},
        }
    )

    assert record.title == "H2O & E. coli at p < 0.05"
    assert record.abstract == "Words come back"
    assert record.url is None
    assert record.authors == []
