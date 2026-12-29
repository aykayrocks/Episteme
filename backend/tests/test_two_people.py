"""Check that nobody can see, change or delete what belongs to another person."""

import ast
from collections.abc import Callable, Iterator
from pathlib import Path
from typing import Any

import pytest
from fake_openalex import FakeOpenAlex
from fastapi.testclient import TestClient
from sqlalchemy import Engine, delete, func, select, update
from sqlalchemy.orm import Session
from test_uploads import make_pdf, send

from episteme import app as app_module
from episteme.models import (
    Base,
    CollectionPaper,
    Comparison,
    KeptText,
    Owned,
    Paper,
    SlowReply,
    TrendReport,
    UploadPiece,
    User,
    now,
)
from episteme.people import Person

ANN, BEN = 2, 3
GAP = {"title": "No field study", "why": "", "question": "", "comparison_id": 1, "proof": []}


@pytest.fixture
def people(
    make_client: Callable[[str | None], TestClient], engine: Engine
) -> Iterator[tuple[TestClient, TestClient]]:
    """Ann and Ben use the same website, each in a browser of their own."""
    with Session(engine) as session:
        session.add_all([User(id=ANN), User(id=BEN)])
        session.commit()
    with make_client("my-gemini-key") as ann:
        app: Any = ann.app
        app.state.who = lambda request: int(request.headers["x-person"])
        ann.headers["x-person"] = str(ANN)
        ben = TestClient(app, base_url="http://127.0.0.1", headers={"x-person": str(BEN)})
        yield ann, ben


def fill(client: TestClient, engine: Engine, owner: int) -> dict[str, int]:
    """Give someone a bit of everything."""
    paper = client.get("/api/search", params={"q": "protein"}).json()["papers"][0]["id"]
    collection = client.post("/api/collections", json={"name": "Thesis"}).json()["id"]
    client.put(f"/api/collections/{collection}/papers/{paper}")
    client.put(f"/api/comparison-list/{paper}")
    client.post(f"/api/papers/{paper}/notes", json={"text": "My secret idea"})
    client.put(f"/api/papers/{paper}/tags", json={"tags": ["Private"]})
    client.put("/api/settings/groq", json={"on": True})
    gap = client.post("/api/gaps", json=GAP).json()["id"]
    pdf = send(client, make_pdf("Draft"), "draft.pdf").json()["paper"]["id"]
    with Person(owner, engine, Path("unused")).session() as session:
        report = TrendReport(words="sleep", field=None, years=10, result={})
        comparison = Comparison(
            result={"papers": [], "topics": {}, "model": "x"},
            saved_name="My secret comparison",
            saved_at=now(),
        )
        text = KeptText(
            file_hash="abc", is_pdf=True, pages=["secret"], page_count=1, is_partial=False
        )
        piece = UploadPiece(ticket="abc", number=0, content=b"secret")
        session.add_all([report, comparison, text, piece])
        session.add(SlowReply(ticket="abc", status=200, body="My secret reply"))
        session.commit()
        ids = {"report": report.id, "comparison": comparison.id}
    return {"paper": paper, "collection": collection, "gap": gap, "pdf": pdf, **ids}


def contents(engine: Engine, owner: int) -> dict[str, list[Any]]:
    """Read all rows of one person, straight from the database."""
    found = {}
    with engine.connect() as connection:
        for table in Base.metadata.sorted_tables:
            if "owner_id" in table.c:
                rows = connection.execute(select(table).where(table.c.owner_id == owner))
                found[table.name] = sorted(map(repr, rows))
    return found


def test_every_list_shows_only_your_own(
    people: tuple[TestClient, TestClient], engine: Engine
) -> None:
    ann, ben = people
    fill(ann, engine, ANN)
    # A new route with a list of its own has to be added here.
    for address in (
        "/api/papers",
        "/api/collections",
        "/api/comparison-list",
        "/api/comparisons",
        "/api/comparisons/saved",
        "/api/gaps",
        "/api/trends",
    ):
        if address != "/api/trends":
            assert ann.get(address).json(), address
        assert ben.get(address).json() == [], address
    assert ben.get("/api/settings/groq").json() == {"on": False}


def test_no_address_reaches_what_belongs_to_another(
    people: tuple[TestClient, TestClient], engine: Engine
) -> None:
    """Ben tries every route of Episteme with the numbers of what Ann has."""
    ann, ben = people
    ids = fill(ann, engine, ANN)
    before = contents(engine, ANN)
    bodies = {
        "/api/papers/{paper_id}/notes": {"text": "Ben was here"},
        "/api/papers/{paper_id}/notes/{note_id}": {"text": "Ben was here"},
        "/api/papers/{paper_id}/tags": {"tags": ["Ben"]},
        "/api/papers/{paper_id}/reading": {"status": "reading"},
        "/api/papers/{paper_id}/questions": {"text": "What is it about?"},
        "/api/uploads/{paper_id}/paper": {"text": "Another title"},
        "/api/collections/{collection_id}": {"name": "Ben was here"},
        "/api/comparisons/{comparison_id}/saved": {"name": "Ben was here"},
    }
    tried = 0
    app: Any = ann.app
    for path, methods in app.openapi()["paths"].items():
        if "{" not in path or "{service}" in path:
            continue
        for number in {ids["paper"], ids["pdf"]}:
            address = path.format(
                paper_id=number,
                note_id=1,
                collection_id=ids["collection"],
                comparison_id=ids["comparison"],
                gap_id=ids["gap"],
                report_id=ids["report"],
            )
            for method in methods:
                options: dict[str, Any] = {"json": bodies.get(path)}
                if path.endswith("/pdf") and method == "put":
                    options = {
                        "content": make_pdf("Ben"),
                        "headers": {"content-type": "application/pdf"},
                        "params": {"name": "ben.pdf", "is_sure": True},
                    }
                elif path.endswith("/questions") and method == "delete":
                    options = {"params": {"text": "What?"}}
                reply = ben.request(method, address, **options)
                # Deleting what is not there is no error, and says nothing about it.
                assert reply.status_code in {404, 204}, (method, path, reply.text)
                assert "secret" not in reply.text
                tried += 1
    assert tried > 30
    assert contents(engine, ANN) == before


def test_other_requests_with_the_ids_of_another(
    people: tuple[TestClient, TestClient], engine: Engine
) -> None:
    ann, ben = people
    ids = fill(ann, engine, ANN)
    before = contents(engine, ANN)

    cited = ben.post("/api/citations", json={"paper_ids": [ids["paper"]], "format": "bibtex"})
    assert cited.json()["text"].strip() == ""
    compared = ben.post("/api/comparisons", json={"paper_ids": [ids["paper"], ids["pdf"]]})
    assert compared.status_code == 409
    ben.delete("/api/comparison-list")
    ben.post("/api/papers/fields")

    assert contents(engine, ANN) == before


def test_both_can_keep_the_same_paper_list_and_pdf(
    people: tuple[TestClient, TestClient], engine: Engine
) -> None:
    ann, ben = people
    of_ann, of_ben = fill(ann, engine, ANN), fill(ben, engine, BEN)
    assert all(of_ann[thing] != of_ben[thing] for thing in of_ann)
    before = contents(engine, ANN)

    ben.delete(f"/api/papers/{of_ben['pdf']}/saved")
    ben.delete(f"/api/papers/{of_ben['paper']}/saved")
    ben.delete(f"/api/collections/{of_ben['collection']}")

    assert contents(engine, ANN) == before
    assert ben.get(f"/api/uploads/{of_ben['pdf']}/pdf").status_code == 404
    assert ann.get(f"/api/uploads/{of_ann['pdf']}/pdf").content == make_pdf("Draft")


def test_the_session_adds_the_owner_to_every_kind_of_query(engine: Engine) -> None:
    with Session(engine) as session:
        session.add_all([User(id=ANN), User(id=BEN)])
        session.commit()
    ann, ben = (Person(id_, engine, Path("unused")) for id_ in (ANN, BEN))
    with ann.session() as session:
        paper = Paper(title="Ann's", authors=[], tags=[])
        session.add(paper)
        session.commit()
        id_ = paper.id

    with ben.session() as session:
        assert session.get(Paper, id_) is None
        assert session.scalars(select(Paper)).all() == []
        assert session.scalars(select(Paper.title)).all() == []
        assert session.scalar(select(func.count()).select_from(Paper)) == 0
        assert session.scalar(select(func.count(Paper.id))) == 0
        session.execute(update(Paper).values(title="Ben's"))
        session.execute(delete(Paper))
        session.commit()
    with ann.session() as session:
        assert session.scalars(select(Paper.title)).all() == ["Ann's"]

    with ben.session() as session, pytest.raises(PermissionError):
        session.add(Paper(title="Fake", authors=[], owner_id=ANN))
        session.commit()


def test_deleting_a_user_deletes_all_that_they_own(
    people: tuple[TestClient, TestClient], engine: Engine
) -> None:
    ann, ben = people
    fill(ann, engine, ANN)
    fill(ben, engine, BEN)
    before = contents(engine, BEN)
    assert all(contents(engine, ANN).values())

    with Session(engine) as session:
        session.execute(delete(User).where(User.id == ANN))
        session.commit()
        links = session.scalar(select(func.count()).select_from(CollectionPaper))

    assert not any(contents(engine, ANN).values())
    assert contents(engine, BEN) == before
    assert links == 1


def test_every_table_has_an_owner() -> None:
    # A row of collection_papers has no owner. It joins two rows that do have one.
    # A row of free_requests is about one day, and says nothing about anybody.
    others = {"users", "collection_papers", "free_requests"}
    for mapper in Base.registry.mappers:
        name = mapper.class_.__tablename__
        assert issubclass(mapper.class_, Owned) == (name not in others), name


def test_only_people_opens_a_session() -> None:
    """A plain Session would see everybody's things."""
    folder = Path(app_module.__file__).parent
    openers = {
        path.name
        for path in folder.glob("*.py")
        for node in ast.walk(ast.parse(path.read_text(encoding="utf-8")))
        if isinstance(node, ast.Call) and getattr(node.func, "id", "") == "Session"
    }
    assert openers == {"people.py"}


def test_a_search_of_one_person_is_not_reused_for_another(
    people: tuple[TestClient, TestClient], website: FakeOpenAlex
) -> None:
    ann, ben = people
    first = ann.get("/api/search", params={"q": "protein"}).json()["papers"]
    second = ben.get("/api/search", params={"q": "protein"}).json()["papers"]
    assert [one["title"] for one in first] == [one["title"] for one in second]
    assert not {one["id"] for one in first} & {one["id"] for one in second}
