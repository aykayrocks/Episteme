"""Check saving papers and grouping them, the way the page does it."""

from pathlib import Path

import pytest
from alembic import command
from fastapi.testclient import TestClient
from sqlalchemy import Engine, select, text
from sqlalchemy.orm import Session
from test_uploads import make_pdf, send

from episteme.database import migration_config, upgrade_database
from episteme.models import Collection, CollectionPaper, Paper


@pytest.fixture
def papers(client: TestClient) -> list[int]:
    found = client.get("/api/search", params={"q": "protein"}).json()["papers"]
    return [paper["id"] for paper in found]


def listed(client: TestClient, collection: int | None = None) -> list[int]:
    papers = client.get("/api/papers").json()
    return [
        paper["id"]
        for paper in papers
        if collection is None or collection in paper["collection_ids"]
    ]


def make_collection(client: TestClient, name: str) -> int:
    id_: int = client.post("/api/collections", json={"name": name}).json()["id"]
    return id_


def test_saves_and_removes_a_paper(client: TestClient, papers: list[int]) -> None:
    first, second, _ = papers
    client.put(f"/api/papers/{first}/saved")
    assert client.put(f"/api/papers/{second}/saved").json()["is_saved"] is True
    assert listed(client) == [second, first]

    assert client.delete(f"/api/papers/{second}/saved").json()["is_saved"] is False
    assert listed(client) == [first]


def test_a_paper_can_be_in_two_collections(client: TestClient, papers: list[int]) -> None:
    thesis, later = make_collection(client, "Thesis"), make_collection(client, "Read later")

    for collection in (thesis, later, later):
        reply = client.put(f"/api/collections/{collection}/papers/{papers[0]}").json()

    assert reply["is_saved"] is True
    assert sorted(reply["collection_ids"]) == [thesis, later]
    names = [collection["name"] for collection in client.get("/api/collections").json()]
    assert names == ["Read later", "Thesis"]

    client.delete(f"/api/collections/{later}/papers/{papers[0]}")
    assert listed(client, later) == []
    assert listed(client, thesis) == listed(client) == [papers[0]]


def test_deleting_a_collection_keeps_the_papers(client: TestClient, papers: list[int]) -> None:
    thesis = make_collection(client, "Thesis")
    client.put(f"/api/collections/{thesis}/papers/{papers[0]}")

    assert client.delete(f"/api/collections/{thesis}").status_code == 204

    assert listed(client) == [papers[0]]
    assert client.get("/api/collections").json() == []


def test_renames_a_collection_and_refuses_a_name_twice(client: TestClient) -> None:
    thesis = make_collection(client, "Thesis")
    make_collection(client, "Air")

    new = {"name": " My thesis ", "description": "Chapter 2"}
    reply = client.put(f"/api/collections/{thesis}", json=new).json()
    assert (reply["name"], reply["description"]) == ("My thesis", "Chapter 2")

    assert client.put(f"/api/collections/{thesis}", json={"name": "AIR"}).status_code == 409
    taken = client.post("/api/collections", json={"name": "air"})
    assert taken.json()["detail"]["code"] == "name_taken"
    assert client.post("/api/collections", json={"name": "  "}).status_code == 422


def test_an_uploaded_pdf_is_listed_and_can_be_removed(client: TestClient, tmp_path: Path) -> None:
    paper = send(client, make_pdf("Draft"), "draft.pdf").json()["paper"]
    assert listed(client) == [paper["id"]]

    client.delete(f"/api/papers/{paper['id']}/saved")

    assert listed(client) == []
    assert list((tmp_path / "pdfs").iterdir()) == []


def test_the_update_bookmarks_papers_kept_before(engine: Engine) -> None:
    command.downgrade(migration_config(engine), "0003")
    with Session(engine) as session:
        session.add(Collection(id=1, name="Air"))
        session.flush()
        # Plain SQL, because the Paper class already has the columns of later versions.
        for id_, title, file_hash in [
            (1, "PDF", "a" * 64),
            (2, "Collected", None),
            (3, "Only searched", None),
        ]:
            session.execute(
                text(
                    "INSERT INTO papers (id, title, authors, is_retracted, file_hash, added_at) "
                    "VALUES (:id, :title, '[]', 0, :file_hash, '2026-01-01')"
                ),
                {"id": id_, "title": title, "file_hash": file_hash},
            )
        session.add(CollectionPaper(collection_id=1, paper_id=2))
        session.commit()

    upgrade_database(engine)

    with Session(engine) as session:
        kept = session.scalars(select(Paper.title).where(Paper.bookmarked_at.is_not(None)))
        assert set(kept) == {"PDF", "Collected"}


def test_tags_have_one_spelling(client: TestClient, papers: list[int]) -> None:
    first, second, _ = papers
    reply = client.put(f"/api/papers/{first}/tags", json={"tags": ["NLP", " deep  learning "]})
    assert reply.json()["tags"] == ["deep learning", "NLP"]
    assert reply.json()["is_saved"] is True

    reply = client.put(f"/api/papers/{second}/tags", json={"tags": ["nlp", "Nlp", "Sleep"]})
    assert reply.json()["tags"] == ["NLP", "Sleep"]

    assert client.put(f"/api/papers/{first}/tags", json={"tags": [" "]}).status_code == 422
    assert client.put(f"/api/papers/{first}/tags", json={"tags": []}).json()["tags"] == []


def test_remembers_reading_progress(client: TestClient, papers: list[int]) -> None:
    address = f"/api/papers/{papers[0]}/reading"
    planned = client.put(address, json={"status": "to_read"}).json()
    assert (planned["reading_status"], planned["is_saved"]) == ("to_read", True)

    started = client.put(address, json={"status": "reading", "page": 4}).json()
    assert started["reading_page"] == 4
    assert started["reading_since"] > planned["reading_since"]
    # Another page is not another status, so the paper keeps its place in the list.
    later = client.put(address, json={"status": "reading", "page": 9}).json()
    assert later["reading_since"] == started["reading_since"]

    stopped = client.put(address, json={"status": None, "page": 9}).json()
    assert (stopped["reading_status"], stopped["reading_page"]) == (None, None)
    assert client.put(address, json={"status": "burnt"}).status_code == 422
    assert client.put(address, json={"status": "reading", "page": 0}).status_code == 422


def test_removing_a_paper_forgets_tags_and_progress(client: TestClient, papers: list[int]) -> None:
    client.put(f"/api/papers/{papers[0]}/tags", json={"tags": ["Sleep"]})
    client.put(f"/api/papers/{papers[0]}/reading", json={"status": "reading", "page": 2})
    client.delete(f"/api/papers/{papers[0]}/saved")

    again = client.put(f"/api/papers/{papers[0]}/saved").json()

    assert (again["tags"], again["reading_status"], again["reading_page"]) == ([], None, None)


def test_joining_two_records_keeps_tags_and_progress() -> None:
    kept = Paper(title="A", authors=[], tags=["Sleep"])
    other = Paper(title="A", authors=[], tags=["Sleep", "Memory"])
    other.reading_status, other.reading_page = "reading", 5
    kept.take_over(other)
    assert (kept.tags, kept.reading_status, kept.reading_page) == (
        ["Sleep", "Memory"],
        "reading",
        5,
    )
    assert not other.tags
