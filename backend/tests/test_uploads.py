"""Check that a PDF is kept on this computer and matched with the right paper."""

import io
from pathlib import Path

import httpx2
import pytest
from fake_openalex import RECORDED, FakeOpenAlex
from fastapi.testclient import TestClient
from my_library import open_library
from pypdf import PdfWriter
from sqlalchemy import Engine, func, select

from episteme.models import Collection, Paper
from episteme.pdf import read_clues, read_pdf

WORK = RECORDED["results"][0]
DOI = WORK["doi"].removeprefix("https://doi.org/")
NOTHING = {"meta": {"count": 0}, "results": []}


HELVETICA = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"


def make_pdf(*lines: str, title: str = "", font: str = HELVETICA) -> bytes:
    """Write the smallest PDF that shows these lines on one page."""
    shown = " T* ".join(f"({_escape(line)}) Tj" for line in lines)
    drawing = f"BT /F1 12 Tf 14 TL 50 700 Td {shown} ET"
    parts = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Contents 4 0 R "
        "/Resources << /Font << /F1 5 0 R >> >> >>",
        f"<< /Length {len(drawing)} >>\nstream\n{drawing}\nendstream",
        font,
        f"<< /Title ({_escape(title)}) >>",
    ]
    pdf = "%PDF-1.4\n"
    places = []
    for number, part in enumerate(parts, start=1):
        places.append(len(pdf))
        pdf += f"{number} 0 obj\n{part}\nendobj\n"
    table = "".join(f"{place:010} 00000 n \n" for place in places)
    size = len(parts) + 1
    pdf += f"xref\n0 {size}\n0000000000 65535 f \n{table}"
    pdf += f"trailer\n<< /Size {size} /Root 1 0 R /Info 6 0 R >>\nstartxref\n"
    return (pdf + f"{pdf.index('xref')}\n%%EOF\n").encode("latin-1")


def _escape(text: str) -> str:
    return text.replace("\\", r"\\").replace("(", r"\(").replace(")", r"\)")


def send(client: TestClient, content: bytes, name: str = "paper.pdf") -> httpx2.Response:
    return client.post(
        "/api/uploads",
        params={"name": name},
        content=content,
        headers={"Content-Type": "application/pdf"},
    )


@pytest.fixture
def real_paper() -> bytes:
    return make_pdf("Protein Journal", WORK["title"], f"doi: {DOI}")


def test_recognises_a_paper_and_keeps_the_pdf(
    client: TestClient, website: FakeOpenAlex, tmp_path: Path, real_paper: bytes
) -> None:
    website.answer = lambda: httpx2.Response(200, json=WORK)

    reply = send(client, real_paper, "download (3).pdf").json()

    assert reply["recognised"] is True
    assert reply["paper"]["title"] == WORK["title"]
    assert reply["paper"]["file_name"] == "download (3).pdf"
    [stored] = (tmp_path / "pdfs").iterdir()
    assert stored.read_bytes() == real_paper
    opened = client.get(f"/api/uploads/{reply['paper']['id']}/pdf")
    assert opened.content == real_paper
    assert opened.headers["Content-Type"] == "application/pdf"
    assert opened.headers["Cache-Control"] == "no-store"


def test_sends_only_the_doi(client: TestClient, website: FakeOpenAlex, real_paper: bytes) -> None:
    website.answer = lambda: httpx2.Response(200, json=WORK)

    send(client, real_paper)

    [request] = website.requests
    assert request.method == "GET"
    assert request.url.path == f"/works/doi:{DOI}"
    assert set(request.url.params) == {"select"}
    assert request.content == b""


def test_the_same_pdf_is_stored_once(
    client: TestClient, engine: Engine, website: FakeOpenAlex, tmp_path: Path, real_paper: bytes
) -> None:
    website.answer = lambda: httpx2.Response(200, json=WORK)

    first = send(client, real_paper).json()
    second = send(client, real_paper, "copy.pdf").json()

    assert first == second
    assert len(list((tmp_path / "pdfs").iterdir())) == 1
    with open_library(engine) as session:
        assert session.scalar(select(func.count()).select_from(Paper)) == 1


def test_a_paper_from_a_search_gets_the_pdf(
    client: TestClient, engine: Engine, website: FakeOpenAlex, tmp_path: Path, real_paper: bytes
) -> None:
    found = client.get("/api/search", params={"q": "protein"}).json()["papers"][0]
    website.answer = lambda: httpx2.Response(200, json=WORK)

    first = send(client, real_paper).json()["paper"]
    # A newer version of the same paper replaces the older file.
    newer = make_pdf(WORK["title"], DOI, "Version 2")
    second = send(client, newer).json()["paper"]

    assert found["id"] == first["id"] == second["id"]
    [stored] = (tmp_path / "pdfs").iterdir()
    assert stored.read_bytes() == newer
    with open_library(engine) as session:
        assert session.scalar(select(func.count()).select_from(Paper)) == 3


def test_does_not_mistake_a_mentioned_paper_for_this_one(
    client: TestClient, website: FakeOpenAlex
) -> None:
    website.answer = lambda: httpx2.Response(200, json=WORK)

    reply = send(client, make_pdf("My own essay", f"See doi: {DOI}"), "my_essay.pdf").json()

    assert reply["recognised"] is False
    assert reply["paper"]["title"] == "my essay"


def test_finds_the_paper_by_the_title_the_user_gives(
    client: TestClient, engine: Engine, website: FakeOpenAlex, real_paper: bytes
) -> None:
    client.get("/api/search", params={"q": "protein"})
    uploaded = send(client, make_pdf("No DOI here"), "scan.pdf").json()["paper"]
    with open_library(engine) as session:
        paper = session.get_one(Paper, uploaded["id"])
        session.add(Collection(name="Thesis", papers=[paper]))
        session.commit()

    address = f"/api/uploads/{uploaded['id']}/paper"
    reply = client.put(address, json={"text": f" {WORK['title'].upper()} "}).json()

    assert reply["recognised"] is True
    assert reply["paper"]["title"] == WORK["title"]
    assert reply["paper"]["file_name"] == "scan.pdf"
    with open_library(engine) as session:
        assert session.scalar(select(func.count()).select_from(Paper)) == 3
        paper = session.get_one(Paper, reply["paper"]["id"])
        assert [collection.name for collection in paper.collections] == ["Thesis"]
    assert client.put(address, json={"text": WORK["title"]}).status_code == 404


def test_the_user_can_correct_a_wrong_match(
    client: TestClient, website: FakeOpenAlex, tmp_path: Path, real_paper: bytes
) -> None:
    right = RECORDED["results"][1]
    website.answer = lambda: httpx2.Response(200, json=WORK)
    wrong = send(client, real_paper).json()["paper"]
    website.answer = lambda: httpx2.Response(200, json=right)

    reply = client.put(f"/api/uploads/{wrong['id']}/paper", json={"text": right["doi"]}).json()

    assert reply["paper"]["title"] == right["title"]
    assert reply["paper"]["file_name"] == "paper.pdf"
    assert client.get(f"/api/uploads/{reply['paper']['id']}/pdf").content == real_paper
    assert client.get(f"/api/uploads/{wrong['id']}/pdf").status_code == 404


def test_prefers_the_best_known_paper_with_the_same_title(
    client: TestClient, website: FakeOpenAlex
) -> None:
    uploaded = send(client, make_pdf("Scan"), "scan.pdf").json()["paper"]
    twins = [{**WORK, "id": f"https://openalex.org/W{n}", "cited_by_count": n} for n in (5, 90, 7)]
    website.answer = lambda: httpx2.Response(200, json={"meta": {"count": 3}, "results": twins})

    address = f"/api/uploads/{uploaded['id']}/paper"
    reply = client.put(address, json={"text": WORK["title"]}).json()

    assert reply["paper"]["cited_by_count"] == 90


def test_a_wrong_link_changes_nothing(client: TestClient, website: FakeOpenAlex) -> None:
    uploaded = send(client, make_pdf("Scan"), "scan.pdf").json()["paper"]
    website.answer = lambda: httpx2.Response(404, json={})
    address = f"/api/uploads/{uploaded['id']}/paper"

    assert client.put(address, json={"text": "10.1234/nothing"}).status_code == 404
    assert client.put(address, json={"text": "https://example.org/a"}).status_code == 422
    assert client.get(f"/api/uploads/{uploaded['id']}/pdf").status_code == 200


def test_keeps_the_users_title_when_nothing_matches(
    client: TestClient, website: FakeOpenAlex
) -> None:
    uploaded = send(client, make_pdf("Draft"), "draft.pdf").json()["paper"]
    website.answer = lambda: httpx2.Response(200, json=NOTHING)

    reply = client.put(f"/api/uploads/{uploaded['id']}/paper", json={"text": "My thesis"}).json()

    assert reply["recognised"] is False
    assert reply["paper"]["title"] == "My thesis"


def test_keeps_the_pdf_when_openalex_is_down_and_tries_again_later(
    client: TestClient, website: FakeOpenAlex, real_paper: bytes
) -> None:
    website.answer = lambda: httpx2.Response(500)
    first = send(client, real_paper).json()
    website.answer = lambda: httpx2.Response(200, json=WORK)
    second = send(client, real_paper).json()

    assert first["recognised"] is False
    assert "OpenAlex" in first["problem"]
    assert second["recognised"] is True
    assert second["paper"]["id"] == first["paper"]["id"]


def test_keeps_a_damaged_pdf(client: TestClient, website: FakeOpenAlex) -> None:
    reply = send(client, b"%PDF-1.7 and then nonsense", "broken.pdf").json()

    assert reply["recognised"] is False
    assert reply["paper"]["title"] == "broken"
    assert website.requests == []


def test_refuses_files_that_are_not_pdfs(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    assert send(client, b"hello").json()["detail"]["code"] == "not_a_pdf"
    plain = client.post("/api/uploads", params={"name": "a.pdf"}, content=make_pdf("Hi"))
    assert plain.status_code == 415

    monkeypatch.setattr("episteme.uploads.LARGEST_PDF", 100)
    assert send(client, make_pdf("Hi")).status_code == 413


def add(
    client: TestClient, paper_id: int, content: bytes, is_sure: bool = False
) -> httpx2.Response:
    return client.put(
        f"/api/papers/{paper_id}/pdf",
        params={"name": "mine.pdf", "is_sure": is_sure},
        content=content,
        headers={"Content-Type": "application/pdf"},
    )


def test_adds_a_pdf_to_a_paper_without_asking_anyone(
    client: TestClient, website: FakeOpenAlex, tmp_path: Path
) -> None:
    found = client.get("/api/search", params={"q": "protein"}).json()["papers"][0]
    website.requests.clear()

    paper = add(client, found["id"], make_pdf(WORK["title"])).json()
    newer = make_pdf(WORK["title"], "Version 2")
    again = add(client, found["id"], newer).json()

    assert website.requests == []
    assert paper["id"] == again["id"] == found["id"]
    assert (paper["full_text"], paper["file_name"]) == ("yours", "mine.pdf")
    assert paper["is_saved"] is True
    [stored] = (tmp_path / "pdfs").iterdir()
    assert stored.read_bytes() == newer
    assert add(client, 999, newer).status_code == 404
    assert add(client, found["id"], b"hello").json()["detail"]["code"] == "not_a_pdf"


def test_asks_before_it_adds_a_pdf_that_looks_like_another_paper(client: TestClient) -> None:
    found = client.get("/api/search", params={"q": "protein"}).json()["papers"][0]
    other = make_pdf("My own essay")

    refusal = add(client, found["id"], other).json()["detail"]
    scan = add(client, found["id"], make_pdf("")).json()["detail"]

    assert refusal["code"] == scan["code"] == "unsure"
    assert "another paper" in refusal["message"]
    assert "scan" in scan["message"]
    assert client.get(f"/api/uploads/{found['id']}/pdf").status_code == 404
    assert add(client, found["id"], other, is_sure=True).json()["full_text"] == "yours"
    # The same file again needs no second warning.
    assert add(client, found["id"], other).status_code == 200


def test_adding_a_pdf_that_episteme_did_not_recognise_before_joins_the_two(
    client: TestClient, engine: Engine, tmp_path: Path
) -> None:
    found = client.get("/api/search", params={"q": "protein"}).json()["papers"][0]
    content = make_pdf(WORK["title"])
    unknown = send(client, content).json()["paper"]
    client.post(f"/api/papers/{unknown['id']}/notes", json={"text": "Read again."})

    paper = add(client, found["id"], content).json()

    assert (paper["id"], paper["notes"][0]["text"]) == (found["id"], "Read again.")
    [stored] = (tmp_path / "pdfs").iterdir()
    assert stored.read_bytes() == content
    with open_library(engine) as session:
        assert session.get(Paper, unknown["id"]) is None


def test_does_not_take_a_pdf_away_from_another_paper(
    client: TestClient, website: FakeOpenAlex, real_paper: bytes
) -> None:
    papers = client.get("/api/search", params={"q": "protein"}).json()["papers"]
    website.answer = lambda: httpx2.Response(200, json=WORK)
    owner = send(client, real_paper).json()["paper"]
    other = next(one for one in papers if one["id"] != owner["id"])

    refusal = add(client, other["id"], real_paper, is_sure=True).json()["detail"]

    assert refusal["code"] == "pdf_taken"
    assert owner["title"] in refusal["message"]
    assert client.get(f"/api/uploads/{owner['id']}/pdf").content == real_paper


def test_reads_the_arxiv_number_and_a_useful_title() -> None:
    clues = read_clues(make_pdf("arXiv:1706.03762v7 [cs.CL] 2 Aug 2023"), "1706.03762v7.pdf")
    assert clues.dois == ["10.48550/arxiv.1706.03762"]

    named = read_clues(make_pdf("x", title="Sleep &amp; memory"), "a.pdf")
    from_word = read_clues(make_pdf("x", title="Microsoft Word - final2.docx"), "sleep_study.pdf")
    assert (named.title, from_word.title) == ("Sleep & memory", "sleep study")


def test_a_damaged_page_does_not_hide_the_pages_after_it(monkeypatch: pytest.MonkeyPatch) -> None:
    file = PdfWriter()
    for _ in range(3):
        file.add_blank_page(100, 100)
    content = io.BytesIO()
    file.write(content)
    answers = iter(["First", "damaged", "Third"])

    def read_page(_page: object) -> str:
        answer = next(answers)
        if answer == "damaged":
            raise ValueError
        return answer

    monkeypatch.setattr("episteme.pdf._read_page", read_page)
    pdf = read_pdf(content.getvalue(), 200)

    assert pdf.pages == ["First", "", "Third"]
    assert pdf.is_partial is True
