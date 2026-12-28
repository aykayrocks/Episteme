"""Check citations in all three formats."""

import httpx2
import pytest
from fake_openalex import RECORDED, FakeOpenAlex
from fastapi.testclient import TestClient
from my_library import open_library
from sqlalchemy import Engine, update
from test_uploads import make_pdf, send

from episteme.citations import split_name, write_apa, write_bibtex, write_ris
from episteme.models import Paper


def make_paper(**changes: object) -> Paper:
    details = {
        "id": 1,
        "title": "Sleep & memory in DNA repair",
        "authors": ["Jean-Paul van Dam", "Ada B. Lovelace"],
        "year": 2020,
        "venue": "Journal of Sleep",
        "doi": "10.1000/sleep_1",
        "is_retracted": False,
        "publication": {
            "type": "article",
            "volume": "12",
            "issue": "3",
            "first_page": "10",
            "last_page": "19",
        },
    }
    return Paper(**(details | changes))


def test_writes_apa() -> None:
    assert write_apa([make_paper()]) == (
        "van Dam, J.-P., & Lovelace, A. B. (2020). Sleep & memory in DNA repair. "
        "Journal of Sleep, 12(3), 10–19. https://doi.org/10.1000/sleep_1"
    )


def test_apa_copes_with_missing_details() -> None:
    bare = make_paper(authors=[], year=None, venue=None, doi=None, publication=None, title="Why?")
    assert write_apa([bare]) == "Why? (n.d.)."


def test_apa_shortens_a_long_list_of_authors() -> None:
    text = write_apa([make_paper(authors=[f"Ann Author{number}" for number in range(1, 26)])])
    assert "Author19, A., … Author25, A. (2020)" in text
    assert "Author20" not in text


def test_apa_is_alphabetical_and_knows_chapters_and_theses() -> None:
    chapter = make_paper(authors=["Zoe Zed"], publication={"type": "book-chapter"})
    thesis = make_paper(authors=["Amy Abe"], publication={"type": "dissertation"}, venue="MIT")
    first, second = write_apa([chapter, thesis]).split("\n\n")
    assert first.startswith("Abe, A.") and "[Dissertation, MIT]." in first
    assert second.startswith("Zed, Z.") and "In Journal of Sleep." in second


def test_writes_bibtex() -> None:
    text = write_bibtex([make_paper(), make_paper()])
    assert text.startswith("@article{vandam2020sleep,\n")
    assert "  author = {van Dam, Jean-Paul and Lovelace, Ada B.},\n" in text
    assert r"  title = {{Sleep \& memory in DNA repair}}," in text
    assert "  pages = {10--19},\n" in text
    # A DOI may not be changed, not even its underscore.
    assert "  doi = {10.1000/sleep_1},\n" in text
    assert "@article{vandam2020sleep-2,\n" in text


def test_a_bibtex_key_never_is_empty() -> None:
    paper = make_paper(authors=["王伟"], title="睡眠")
    assert write_bibtex([paper]).startswith("@article{paper1,")


def test_writes_ris() -> None:
    lines = write_ris([make_paper(is_retracted=True)]).split("\r\n")
    assert lines[:3] == ["TY  - JOUR", "AU  - van Dam, Jean-Paul", "AU  - Lovelace, Ada B."]
    assert {"VL  - 12", "SP  - 10", "EP  - 19", "N1  - Retracted"} < set(lines)
    assert lines[-2:] == ["ER  - ", ""]


@pytest.mark.parametrize(
    ("name", "parts"),
    [
        ("Marie Curie", ("Curie", "Marie")),
        ("Plato", ("Plato", "")),
        ("John Smith Jr.", ("Smith Jr.", "John")),
        ("Curie, Marie", ("Curie", "Marie")),
        ("Wernher von Braun", ("von Braun", "Wernher")),
        ("Oreste De Rosa", ("De Rosa", "Oreste")),
        ("Qunoot M. HASAN", ("Hasan", "Qunoot M.")),
        ("JRR Tolkien", ("Tolkien", "JRR")),
        ("", ("", "")),
    ],
)
def test_splits_names(name: str, parts: tuple[str, str]) -> None:
    assert split_name(name) == parts


def test_asks_for_missing_details_once(
    client: TestClient, engine: Engine, website: FakeOpenAlex
) -> None:
    [first, *_] = client.get("/api/search", params={"q": "protein"}).json()["papers"]
    with open_library(engine) as session:
        session.execute(update(Paper).values(publication=None))
        session.commit()
    work = RECORDED["results"][0] | {"type": "article", "biblio": {"volume": "383", "issue": None}}
    website.answer = lambda: httpx2.Response(200, json={"results": [work]})
    website.requests.clear()

    for _ in range(2):
        form = {"paper_ids": [first["id"]], "format": "ris"}
        reply = client.post("/api/citations", json=form).json()

    assert "VL  - 383" in reply["text"]
    assert (reply["incomplete"], reply["problem"]) == ([], None)
    assert len(website.requests) == 1


def test_still_cites_when_openalex_is_down(
    client: TestClient, engine: Engine, website: FakeOpenAlex
) -> None:
    [first, *_] = client.get("/api/search", params={"q": "protein"}).json()["papers"]
    with open_library(engine) as session:
        session.execute(update(Paper).values(publication=None))
        session.commit()
    website.answer = lambda: httpx2.Response(500)

    form = {"paper_ids": [first["id"]], "format": "apa"}
    reply = client.post("/api/citations", json=form).json()

    assert "Protein Structure Prediction Using Rosetta" in reply["text"]
    assert "OpenAlex" in reply["problem"]


def test_names_papers_without_authors(client: TestClient) -> None:
    paper = send(client, make_pdf("Draft"), "draft.pdf").json()["paper"]
    form = {"paper_ids": [paper["id"], 999], "format": "bibtex"}
    reply = client.post("/api/citations", json=form).json()
    assert reply["incomplete"] == [paper["title"]]
    assert reply["text"].startswith("@misc{")
