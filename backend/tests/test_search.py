"""Check topic search with a recorded OpenAlex reply, so tests are repeatable and cost nothing."""

import sqlite3
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from pathlib import Path
from threading import Barrier

import httpx2
import pytest
from fake_openalex import RECORDED, FakeOpenAlex
from fastapi.testclient import TestClient
from my_library import open_library
from sqlalchemy import Engine, func, select, update

from episteme.errors import LimitReached
from episteme.models import Paper, SavedSearch, now
from episteme.openalex import OpenAlex, SearchRequest, read_work


def test_finds_papers_and_keeps_them(client: TestClient, engine: Engine) -> None:
    reply = client.get("/api/search", params={"q": "protein structure prediction"}).json()

    assert reply["total"] == RECORDED["meta"]["count"]
    assert reply["has_more"] is True
    assert [paper["title"] for paper in reply["papers"]] == [
        work["title"] for work in RECORDED["results"]
    ]
    with open_library(engine) as session:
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
    with open_library(engine) as session:
        session.execute(update(SavedSearch).values(fetched_at=now() - timedelta(days=2)))
        session.commit()

    client.get("/api/search", params={"q": "protein"})

    assert len(website.requests) == 2
    with open_library(engine) as session:
        assert session.scalar(select(func.count()).select_from(Paper)) == 3


def test_removes_old_papers_that_nobody_kept(
    client: TestClient, engine: Engine, website: FakeOpenAlex
) -> None:
    client.get("/api/search", params={"q": "protein"})
    with open_library(engine) as session:
        kept, *_unused = session.scalars(select(Paper).order_by(Paper.id))
        kept.keep()
        kept_id = kept.id
        session.execute(update(SavedSearch).values(fetched_at=now() - timedelta(days=2)))
        session.commit()

    website.answer = lambda: httpx2.Response(200, json={"meta": {"count": 0}, "results": []})
    client.get("/api/search", params={"q": "something else"})

    with open_library(engine) as session:
        assert session.scalars(select(Paper.id)).all() == [kept_id]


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
        "type:!dataset,type:!paratext,type:!peer-review,type:!supplementary-materials,"
        "type:!software,type:!study-registration,type:!erratum,type:!retraction,"
        "publication_year:>2018,publication_year:<2022,"
        "raw_author_name.search:Li Wei type x"
    )
    assert request.headers["Authorization"] == "Bearer my-key"
    assert "my-key" not in str(request.url)


def test_filters_the_whole_search(client: TestClient, website: FakeOpenAlex) -> None:
    filters: dict[str, str | int] = {"q": "air", "kind": "book", "field": 27}
    client.get("/api/search", params=filters | {"has_pdf": True, "has_abstract": True})

    [request] = website.requests
    assert request.url.params["search"] == "air"
    assert "sort" not in request.url.params
    assert request.url.params["filter"].endswith(
        "type:book|book-chapter,topics.field.id:27,has_pdf_url:true,"
        "open_access.is_oa:true,has_abstract:true"
    )


def test_shows_papers_from_the_chosen_sources(client: TestClient, website: FakeOpenAlex) -> None:
    work = RECORDED["results"][0] | {"indexed_in": ["crossref", "pubmed"]}
    _answer_with(website, [work])

    [paper] = client.get("/api/search", params={"q": "air", "source": ["pubmed", "arxiv"]}).json()[
        "papers"
    ]
    # The same choice in another order is the same search.
    client.get("/api/search", params={"q": "air", "source": ["arxiv", "pubmed"]})

    [request] = website.requests
    assert request.url.params["filter"].endswith("indexed_in:arxiv|pubmed")
    assert paper["indexed_in"] == ["crossref", "pubmed"]
    assert client.get("/api/search", params={"q": "air", "source": "scopus"}).status_code == 422


def test_another_order_looks_for_the_words_in_the_title(
    client: TestClient, website: FakeOpenAlex
) -> None:
    client.get("/api/search", params={"q": "sleep, memory", "sort": "cited"})
    client.get("/api/search", params={"q": "sleep, memory", "sort": "newest"})

    cited, newest = (request.url.params for request in website.requests)
    assert cited["sort"] == "cited_by_count:desc"
    assert "search" not in cited
    assert "title.search:sleep memory" in cited["filter"]
    assert newest["sort"] == "publication_date:desc"
    assert "to_publication_date:" in newest["filter"]


@pytest.mark.parametrize(
    ("typed", "best", "title"),
    [
        # OpenAlex refuses a search that ends in "?" when it has few words.
        ("Is AI safe?", "is ai safe", "is ai safe"),
        # In a title that is all in capitals, NOT is not a command.
        ("WHY TRUST IS NOT ENOUGH", "why trust is not enough", "why trust is not enough"),
        ("Cats NOT dogs", "cats NOT dogs", "cats NOT dogs"),
        ("Women’s rights", "women’s rights", "women’s rights"),
        ("वायु प्रदूषण", "वायु प्रदूषण", "वायु प्रदूषण"),
        ("sleep | memory: 5%", "sleep | memory: 5%", "sleep memory 5"),
    ],
)
def test_keeps_the_meaning_of_the_words(
    client: TestClient, website: FakeOpenAlex, typed: str, best: str, title: str
) -> None:
    client.get("/api/search", params={"q": typed})
    client.get("/api/search", params={"q": typed, "sort": "cited"})

    first, second = (request.url.params for request in website.requests)
    assert first["search"] == best
    assert second["filter"].endswith(f",title.search:{title}")


def test_a_command_makes_a_different_search(client: TestClient, website: FakeOpenAlex) -> None:
    client.get("/api/search", params={"q": "cats NOT dogs"})
    client.get("/api/search", params={"q": "cats not dogs"})

    assert len(website.requests) == 2


def _work(number: int, **details: object) -> dict[str, object]:
    return {"id": f"https://openalex.org/W{number}", "title": f"Paper {number}", **details}


def _answer_with(website: FakeOpenAlex, works: list[dict[str, object]]) -> None:
    reply = {"meta": {"count": len(works)}, "results": works}
    website.answer = lambda: httpx2.Response(200, json=reply)


def test_searches_by_meaning(client: TestClient, website: FakeOpenAlex) -> None:
    filters: dict[str, str | int] = {
        "q": "Why do people cheat?",
        "by": "meaning",
        "kind": "book",
        "year_from": 2019,
        "year_to": 2021,
        "has_pdf": True,
        "has_abstract": True,
    }
    client.get("/api/search", params=filters)

    [request] = website.requests
    assert request.url.params["search.semantic"] == "Why do people cheat?"
    # OpenAlex refuses these two together with a search by meaning.
    assert "search" not in request.url.params
    assert "sort" not in request.url.params
    assert request.url.params["filter"].endswith(
        "type:!retraction,type:book|book-chapter,open_access.is_oa:true,has_abstract:true,"
        "publication_year:>2018,publication_year:<2022"
    )


def test_pages_filters_and_orders_by_meaning_cost_one_search(
    client: TestClient, website: FakeOpenAlex
) -> None:
    medicine = [{"field": {"id": "https://openalex.org/fields/27"}}]
    muller = [{"author": {"display_name": "Anna-Lena Müller"}}]
    works = [_work(n, publication_year=2000 + n, cited_by_count=n % 7) for n in range(1, 26)]
    works[4] |= {"topics": medicine}
    works[9] |= {"authorships": muller}
    works[11] |= {"best_oa_location": {"is_oa": True, "pdf_url": "https://a.org/12.pdf"}}
    works[14] |= {"publication_year": 2999}
    works[17] |= {"indexed_in": ["arxiv", "crossref"]}
    _answer_with(website, works)

    def find(**more: str | int) -> tuple[int, bool, list[str]]:
        params: dict[str, str | int] = {"q": "sleep", "by": "meaning", **more}
        reply = client.get("/api/search", params=params).json()
        return reply["total"], reply["has_more"], [paper["title"] for paper in reply["papers"]]

    names = [f"Paper {n}" for n in range(1, 26)]
    assert find() == (25, True, names[:20])
    assert find(page=2) == (25, False, names[20:])
    assert find(field=27) == (1, False, ["Paper 5"])
    assert find(author="muller anna") == (1, False, ["Paper 10"])
    assert find(source="arxiv") == (1, False, ["Paper 18"])
    assert find(author="mull") == (0, False, [])
    # The paper from the year 2999 has a wrong date.
    assert find(sort="newest")[2][:2] == ["Paper 25", "Paper 24"]
    # Papers with as many citations stay in the order of their meaning.
    assert find(sort="cited")[2][:4] == ["Paper 6", "Paper 13", "Paper 20", "Paper 5"]
    assert len(website.requests) == 1

    # OpenAlex can leave out papers that are not free, so this is a new search.
    assert find(has_pdf=1) == (1, False, ["Paper 12"])
    assert len(website.requests) == 2


def test_shortens_a_long_text(client: TestClient, website: FakeOpenAlex) -> None:
    client.get("/api/search", params={"q": "sleep " * 300, "by": "meaning"})

    [request] = website.requests
    assert len(request.url.params["search.semantic"]) == 1500


def test_asks_again_when_the_search_by_meaning_is_busy(
    client: TestClient, website: FakeOpenAlex
) -> None:
    website.answer = lambda: httpx2.Response(
        503 if len(website.requests) == 1 else 200, json=RECORDED
    )

    response = client.get("/api/search", params={"q": "sleep", "by": "meaning"})

    assert response.status_code == 200
    assert len(website.requests) == 2


def test_a_link_is_still_a_link_when_searching_by_meaning(
    client: TestClient, website: FakeOpenAlex
) -> None:
    work = RECORDED["results"][0]
    website.answer = lambda: httpx2.Response(200, json=work)

    reply = client.get("/api/search", params={"q": work["doi"], "by": "meaning"}).json()

    assert reply["found_by"] == "link"


def test_looks_in_abstracts_when_few_titles_match(
    client: TestClient, website: FakeOpenAlex
) -> None:
    few = {"meta": {"count": 2}, "results": RECORDED["results"][:2]}
    many = {"meta": {"count": 45}, "results": RECORDED["results"]}
    website.answer = lambda: httpx2.Response(200, json=few if len(website.requests) == 1 else many)

    first = client.get("/api/search", params={"q": "tooth whitening", "sort": "cited"}).json()
    second = client.get(
        "/api/search", params={"q": "tooth whitening", "sort": "cited", "page": 2}
    ).json()

    assert (first["total"], first["in_abstracts"], len(first["papers"])) == (45, True, 3)
    assert (second["total"], second["in_abstracts"]) == (45, True)
    # The second page does not ask about the titles again.
    titles, page_1, page_2 = (request.url.params for request in website.requests)
    assert ",title.search:tooth whitening" in titles["filter"]
    assert ",title_and_abstract.search:tooth whitening" in page_1["filter"]
    assert (page_1["page"], page_2["page"]) == ("1", "2")


def test_looks_in_titles_only_when_enough_match(client: TestClient, website: FakeOpenAlex) -> None:
    reply = client.get("/api/search", params={"q": "protein", "sort": "newest"}).json()

    assert reply["in_abstracts"] is False
    assert len(website.requests) == 1


def test_signs_alone_are_not_a_search(client: TestClient, website: FakeOpenAlex) -> None:
    for by in ("words", "meaning"):
        response = client.get("/api/search", params={"q": "???", "by": by})
        assert "no words" in response.json()["detail"]["message"]

    assert website.requests == []


def test_refuses_an_unknown_order(client: TestClient, website: FakeOpenAlex) -> None:
    assert client.get("/api/search", params={"q": "air", "sort": "luck"}).status_code == 422
    assert website.requests == []


def test_finds_a_free_pdf_in_another_place() -> None:
    page = "https://library.edu/1"
    page_only = {"is_oa": True, "pdf_url": None, "landing_page_url": page}
    not_free = {"is_oa": False, "pdf_url": "https://shop.org/a.pdf"}
    free = {"is_oa": True, "pdf_url": "https://archive.org/a.pdf"}
    work = {"id": "W1", "best_oa_location": page_only, "locations": [not_free, free]}

    assert read_work(work).pdf_url == "https://archive.org/a.pdf"
    assert read_work(work).free_url == page


def test_a_page_that_is_not_free_does_not_count() -> None:
    shop = {"is_oa": False, "pdf_url": None, "landing_page_url": "https://shop.org/a"}

    assert read_work({"id": "W1", "locations": [shop]}).free_url is None


def test_lists_similar_papers_with_a_free_pdf(client: TestClient, website: FakeOpenAlex) -> None:
    free = {"best_oa_location": {"is_oa": True, "pdf_url": "https://a.org/1.pdf"}}
    page_only = {"best_oa_location": {"is_oa": True, "pdf_url": None}}
    works = [
        _work(1, **free),
        _work(2, **page_only),
        _work(3, **free, is_retracted=True),
        _work(4, **free),
        _work(5, **free),
    ]
    _answer_with(website, works)
    first = client.get("/api/search", params={"q": "sleep"}).json()["papers"][0]

    address = f"/api/papers/{first['id']}/similar"
    similar = client.get(address).json()

    # Not the paper itself, one without a PDF, or one that was withdrawn.
    assert [paper["title"] for paper in similar] == ["Paper 4", "Paper 5"]
    question = website.requests[-1].url.params
    assert question["search.semantic"].startswith("Paper 1.")
    assert "open_access.is_oa:true" in question["filter"]
    # Asking again within a day is free.
    assert client.get(address).json() == similar
    assert len(website.requests) == 2


def test_nobody_looks_for_papers_like_one_that_is_gone(client: TestClient) -> None:
    assert client.get("/api/papers/999/similar").status_code == 404


@pytest.mark.parametrize(
    ("status", "reply_status", "code"),
    [(401, 400, "key_refused"), (429, 502, "source_problem"), (500, 502, "source_problem")],
)
def test_explains_problems(
    client: TestClient, website: FakeOpenAlex, status: int, reply_status: int, code: str
) -> None:
    website.answer = lambda: httpx2.Response(status, json={})

    response = client.get("/api/search", params={"q": "protein"})

    assert response.status_code == reply_status
    assert response.json()["detail"]["code"] == code


@pytest.mark.parametrize(
    ("key", "reply", "words"),
    [
        ("my-key", {"reason": "daily_budget"}, "midnight UTC"),
        (None, {"reason": "daily_budget"}, "used today's free searches"),
        (None, {"error": "not_enough_credits"}, "used today's free searches"),
        (None, {"message": "Daily credit budget exceeded"}, "used today's free searches"),
        (None, {"message": "Anonymous search is temporarily rate-limited"}, "in a minute"),
        (None, {"message": "Temporarily limited. A key has more credits"}, "in a minute"),
    ],
)
def test_explains_a_used_up_allowance(key: str | None, reply: dict[str, str], words: str) -> None:
    website = httpx2.MockTransport(lambda _request: httpx2.Response(429, json=reply))

    with pytest.raises(LimitReached, match=words):
        OpenAlex(lambda: key, transport=website).search(SearchRequest("protein"))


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


def test_the_user_can_save_a_paper_while_a_search_is_waiting(
    client: TestClient, database_path: Path, website: FakeOpenAlex
) -> None:
    client.get("/api/search", params={"q": "protein"})

    def answer() -> httpx2.Response:
        # Another part of Episteme changes the database before OpenAlex answers.
        with sqlite3.connect(database_path, timeout=0) as other:
            other.execute("UPDATE papers SET tags = '[\"sleep\"]'")
        return httpx2.Response(200, json=RECORDED)

    website.answer = answer

    assert client.get("/api/search", params={"q": "sleep"}).status_code == 200


def test_the_same_search_twice_at_once(client: TestClient, website: FakeOpenAlex) -> None:
    both_are_waiting = Barrier(2, timeout=5)

    def answer() -> httpx2.Response:
        both_are_waiting.wait()
        return httpx2.Response(200, json=RECORDED)

    website.answer = answer
    with ThreadPoolExecutor() as pool:
        replies = list(pool.map(lambda q: client.get(f"/api/search?q={q}"), ["air", "air"]))

    assert [reply.status_code for reply in replies] == [200, 200]
