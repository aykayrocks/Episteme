"""Check that comparing papers does not save them, and that nothing useless stays behind."""

from pathlib import Path
from typing import Any

import httpx2
from fake_gemini import FakeGemini
from fake_openalex import RECORDED, FakeOpenAlex
from fastapi.testclient import TestClient
from my_library import open_library
from sqlalchemy import Engine
from test_compare import add_paper, written
from test_uploads import make_pdf

from episteme.compare_list import MOST_PAPERS
from episteme.models import Paper, SavedSearch
from episteme.profile import PARTS


def search(client: TestClient) -> list[dict[str, Any]]:
    papers: list[dict[str, Any]] = client.get("/api/search", params={"q": "protein"}).json()[
        "papers"
    ]
    return papers


def forget_searches(engine: Engine) -> None:
    with open_library(engine) as session:
        session.query(SavedSearch).delete()
        session.commit()


def upload(client: TestClient, content: bytes, to: str = "comparison_list") -> httpx2.Response:
    return client.post(
        "/api/uploads",
        params={"name": "draft.pdf", "to": to},
        headers={"Content-Type": "application/pdf"},
        content=content,
    )


def titles(client: TestClient, address: str) -> list[str]:
    return [paper["title"] for paper in client.get(address).json()]


def test_saves_one_paper_and_compares_another(client: TestClient, engine: Engine) -> None:
    saved, listed, neither = search(client)
    client.put(f"/api/papers/{saved['id']}/saved")
    client.put(f"/api/comparison-list/{listed['id']}")
    forget_searches(engine)
    client.delete(f"/api/comparison-list/{neither['id']}")  # This also clears out unused papers.

    assert titles(client, "/api/papers") == [saved["title"]]
    assert titles(client, "/api/comparison-list") == [listed["title"]]
    assert client.get(f"/api/papers/{neither['id']}/profile").status_code == 404

    client.delete(f"/api/comparison-list/{listed['id']}")
    assert client.get(f"/api/papers/{listed['id']}/profile").status_code == 404


def test_the_list_has_a_limit(client: TestClient, engine: Engine) -> None:
    ids = [add_paper(engine, f"Paper {number}", "ANOVA") for number in range(MOST_PAPERS + 1)]
    replies = [client.put(f"/api/comparison-list/{id_}") for id_ in ids]

    assert [reply.status_code for reply in replies] == [200] * MOST_PAPERS + [409]
    assert replies[-1].json()["detail"]["code"] == "list_full"
    assert client.put(f"/api/comparison-list/{ids[0]}").status_code == 200  # It is on it already.
    assert upload(client, make_pdf("One more")).status_code == 409


def test_a_pdf_on_the_list_is_not_saved(
    client: TestClient, website: FakeOpenAlex, tmp_path: Path
) -> None:
    website.answer = lambda: httpx2.Response(404)
    paper = upload(client, make_pdf("Draft")).json()["paper"]
    [file] = tmp_path.rglob("*.pdf")

    assert (paper["is_listed"], paper["is_saved"]) == (True, False)
    assert client.get("/api/papers").json() == []

    client.delete("/api/comparison-list")
    assert not file.exists()


def test_a_pdf_stays_as_long_as_a_comparison_needs_it(
    client: TestClient,
    engine: Engine,
    website: FakeOpenAlex,
    google: FakeGemini,
    tmp_path: Path,
) -> None:
    website.answer = lambda: httpx2.Response(404)
    paper = upload(client, make_pdf("Draft")).json()["paper"]
    other = add_paper(engine, "Sleep", "ANOVA")
    with open_library(engine) as session:
        source = session.get_one(Paper, other).profile or {}
        mine = session.get_one(Paper, paper["id"])
        mine.profile = source | {"source": source["source"] | {"file_hash": mine.file_hash}}
        session.commit()
    google.written = written(("ANOVA", [(1, "ANOVA"), (2, "ANOVA")]))
    client.post("/api/comparisons", json={"paper_ids": [paper["id"], other]})

    client.delete("/api/comparison-list")
    [comparison] = client.get("/api/comparisons").json()
    assert [one["has_pdf"] for one in comparison["result"]["papers"]] == [True, False]

    client.delete(f"/api/comparisons/{comparison['id']}")
    assert list(tmp_path.rglob("*.pdf")) == []


def test_leaving_my_papers_does_not_disturb_the_list(
    client: TestClient, website: FakeOpenAlex, tmp_path: Path
) -> None:
    website.answer = lambda: httpx2.Response(404)
    id_ = upload(client, make_pdf("Draft"), to="my_papers").json()["paper"]["id"]
    client.put(f"/api/comparison-list/{id_}")

    client.delete(f"/api/papers/{id_}/saved")

    assert client.get("/api/papers").json() == []
    assert client.get("/api/comparison-list").json()[0]["file_name"] == "draft.pdf"
    assert len(list(tmp_path.rglob("*.pdf"))) == 1


def test_a_profile_for_a_comparison_is_not_saved(client: TestClient, google: FakeGemini) -> None:
    paper = next(one for one in search(client) if one["abstract"])
    client.put(f"/api/comparison-list/{paper['id']}")
    google.written = {name: {"answer": "", "quotes": []} for name in PARTS} | {
        "words": [],
        "suggestions": [],
    }

    client.post(f"/api/papers/{paper['id']}/profile", params={"save": False})

    assert client.get("/api/comparison-list").json()[0]["has_profile"]
    assert client.get("/api/papers").json() == []


def test_a_slow_openalex_does_not_lock_the_database(
    client: TestClient, engine: Engine, website: FakeOpenAlex
) -> None:
    other = add_paper(engine, "Sleep", "ANOVA")

    def answer() -> httpx2.Response:
        client.post(f"/api/papers/{other}/notes", json={"text": "Written meanwhile"})
        return httpx2.Response(404)

    website.answer = answer
    upload(client, make_pdf("Draft", "doi: 10.1000/182"))

    assert website.requests
    [note] = client.get(f"/api/papers/{other}/profile").json()["paper"]["notes"]
    assert note["text"] == "Written meanwhile"


def test_the_same_pdf_twice_at_once_is_one_paper(
    client: TestClient, website: FakeOpenAlex, tmp_path: Path
) -> None:
    work = RECORDED["results"][0]
    pdf = make_pdf(work["title"], f"doi: {work['doi'].removeprefix('https://doi.org/')}")

    def answer() -> httpx2.Response:
        website.answer = lambda: httpx2.Response(200, json=work)
        upload(client, pdf)
        return httpx2.Response(200, json=work)

    website.answer = answer

    assert upload(client, pdf).json()["recognised"] is True
    assert titles(client, "/api/comparison-list") == [work["title"]]
    assert len(list(tmp_path.rglob("*.pdf"))) == 1
