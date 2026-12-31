"""Check that the website keeps the text of a PDF, and never the PDF itself."""

import hashlib
from datetime import timedelta
from pathlib import Path

import httpx2
import pytest
from browser import Browser
from fake_gemini import FakeGemini
from fake_google import FakeGoogle
from fake_internet import FakeInternet
from fake_openalex import FakeOpenAlex
from fastapi.testclient import TestClient
from sqlalchemy import Engine, delete, func, select, update
from sqlalchemy.orm import Session
from test_accounts import BEN, NewBrowser, account_google, browser, new_browser, search, sign_in
from test_full_text import JOURNAL, WORK, place
from test_full_text import PDF as FREE_PDF
from test_profile import METHOD, SLEEP_PDF, written
from test_uploads import make_pdf, send

from episteme import files, upload_pieces
from episteme.files import MOST_LETTERS, FileText
from episteme.models import KeptText, Paper, UploadPiece, now
from episteme.people import Person

__all__ = ["account_google", "browser", "new_browser"]  # pytest finds them here.

TICKET = "11111111-1111-4111-8111-111111111111"
OTHER = "22222222-2222-4222-8222-222222222222"


@pytest.fixture
def ann(browser: Browser, account_google: FakeGoogle, google: FakeGemini) -> Browser:
    sign_in(browser, account_google)
    browser.put("/api/keys/gemini", json={"key": "key-of-ann"})
    google.written = written(methodology={"quotes": [METHOD], "answer": "A diary."})
    return browser


@pytest.fixture
def free_paper(ann: Browser, website: FakeOpenAlex, internet: FakeInternet) -> int:
    """A paper with a free copy at a journal."""
    work = WORK | {"best_oa_location": place(JOURNAL), "locations": []}
    website.answer = lambda: httpx2.Response(200, json={"meta": {"count": 1}, "results": [work]})
    [paper] = search(ann)
    website.answer = lambda: httpx2.Response(200, json=work)
    internet.files[JOURNAL] = FREE_PDF
    return paper


def code_of(reply: httpx2.Response) -> str:
    code: str = reply.json()["detail"]["code"]
    return code


def count(engine: Engine, table: type[KeptText] | type[UploadPiece]) -> int:
    with Session(engine) as session:
        return session.scalar(select(func.count()).select_from(table)) or 0


def send_piece(browser: TestClient, content: bytes, number: int, ticket: str = TICKET) -> int:
    address = f"/api/upload-pieces/{ticket}/{number}"
    return browser.put(address, content=content).status_code


def finish(browser: Browser, count: int, ticket: str = TICKET) -> httpx2.Response:
    return browser.post(
        "/api/uploads",
        params={"name": "sleep.pdf", "ticket": ticket, "count": count},
        headers={"Content-Type": "application/pdf"},
    )


def test_keeps_the_text_and_not_the_pdf(ann: Browser, engine: Engine, tmp_path: Path) -> None:
    paper = send(ann, SLEEP_PDF).json()["paper"]

    assert (paper["full_text"], paper["file_name"]) == ("yours", "paper.pdf")
    assert not (tmp_path / "pdfs").exists()
    assert ann.get(f"/api/uploads/{paper['id']}/pdf").status_code == 404
    text = ann.get(f"/api/uploads/{paper['id']}/text").json()
    assert (text["page_count"], text["pages"][0]["number"]) == (1, 1)
    assert METHOD in str(text)
    profile = ann.post(f"/api/papers/{paper['id']}/profile").json()["profile"]
    assert profile["source"]["kind"] == "pdf"
    assert profile["answers"]["methodology"]["quotes"][0]["page"] == 1

    # The same file twice is kept once, and goes when the paper goes.
    assert send(ann, SLEEP_PDF).json()["paper"]["id"] == paper["id"]
    assert count(engine, KeptText) == 1
    ann.delete(f"/api/papers/{paper['id']}/saved")
    assert count(engine, KeptText) == 0


def test_another_pdf_replaces_the_text(ann: Browser, engine: Engine) -> None:
    paper = search(ann)[0]
    for content in (SLEEP_PDF, make_pdf("Something else")):
        reply = ann.put(
            f"/api/papers/{paper}/pdf",
            params={"name": "a.pdf", "is_sure": True},
            content=content,
            headers={"Content-Type": "application/pdf"},
        )
        assert reply.json()["full_text"] == "yours"
    assert count(engine, KeptText) == 1
    assert "Something else" in str(ann.get(f"/api/uploads/{paper}/text").json())


def test_naming_a_pdf_moves_its_text_to_the_paper_that_was_there(
    ann: Browser, engine: Engine, website: FakeOpenAlex, free_paper: int
) -> None:
    """The paper had a free copy already. The student's own PDF takes its place."""
    ann.put(f"/api/papers/{free_paper}/saved")
    ann.post(f"/api/papers/{free_paper}/profile")
    mine = send(ann, make_pdf("My own copy")).json()["paper"]["id"]
    assert count(engine, KeptText) == 2

    found = ann.put(f"/api/uploads/{mine}/paper", json={"text": f"https://doi.org/{WORK['doi']}"})

    assert found.json()["paper"]["id"] == free_paper
    assert count(engine, KeptText) == 1
    assert "My own copy" in str(ann.get(f"/api/uploads/{free_paper}/text").json())


def test_nobody_reads_the_text_of_another(
    ann: Browser, new_browser: NewBrowser, account_google: FakeGoogle
) -> None:
    paper = send(ann, SLEEP_PDF).json()["paper"]["id"]
    ben = new_browser()
    assert send(ben, SLEEP_PDF).status_code == 401
    assert send_piece(ben, b"x", 0) == 401
    sign_in(ben, account_google, BEN)
    assert ben.get(f"/api/uploads/{paper}/text").status_code == 404


def test_a_free_copy_is_downloaded_only_once(
    ann: Browser, internet: FakeInternet, free_paper: int
) -> None:
    reply = ann.post(f"/api/papers/{free_paper}/profile").json()
    assert reply["paper"]["full_text"] == "found"
    assert reply["paper"]["file_name"]
    ann.post(f"/api/papers/{free_paper}/profile")
    assert ann.get(f"/api/uploads/{free_paper}/text").status_code == 200
    assert internet.asked == [JOURNAL]


def test_a_paper_from_the_time_of_google_drive_still_opens(
    ann: Browser, engine: Engine, internet: FakeInternet, free_paper: int
) -> None:
    """Such a paper has a fingerprint, and we have no text for it."""
    own = send(ann, SLEEP_PDF).json()["paper"]["id"]
    for paper in (own, free_paper):
        ann.post(f"/api/papers/{paper}/profile")
    with engine.begin() as connection:
        connection.execute(delete(KeptText))
        # Another day, the journal sends a file that differs a little.
        connection.execute(update(Paper).where(Paper.id == free_paper).values(file_hash="a" * 64))
    ann.post(f"/api/papers/{free_paper}/questions", json={"text": "How many?"})

    # The answers and quotes of the student's own PDF are still there.
    kept = ann.get(f"/api/papers/{own}/profile").json()
    assert kept["profile"]["answers"]["methodology"]["quotes"]
    assert kept["is_outdated"] is False
    # Only something new needs the file again, and Episteme says so.
    again = ann.post(f"/api/papers/{own}/profile")
    assert (again.status_code, code_of(again)) == (409, "text_gone")
    assert "add it again" in again.json()["detail"]["message"]
    assert code_of(ann.get(f"/api/uploads/{own}/text")) == "text_gone"
    assert send(ann, SLEEP_PDF).json()["paper"]["id"] == own
    assert ann.post(f"/api/papers/{own}/profile").status_code == 200

    # Episteme can get a free copy again by itself, and now keeps its text.
    for _ in range(2):
        assert ann.get(f"/api/uploads/{free_paper}/text").status_code == 200
    assert internet.asked == [JOURNAL, JOURNAL]


def test_a_large_pdf_comes_in_pieces(ann: Browser, engine: Engine) -> None:
    half = len(SLEEP_PDF) // 2
    # In any order, and one of them twice.
    for number, part in ((1, SLEEP_PDF[half:]), (0, b"wrong"), (0, SLEEP_PDF[:half])):
        assert send_piece(ann, part, number) == 204

    paper = finish(ann, 2).json()["paper"]

    assert METHOD in str(ann.get(f"/api/uploads/{paper['id']}/text").json())
    assert count(engine, UploadPiece) == 0
    with Session(engine) as session:
        whole = hashlib.sha256(SLEEP_PDF).hexdigest()
        assert session.scalar(select(KeptText.file_hash)) == whole


def test_a_missing_piece_is_noticed(ann: Browser, engine: Engine) -> None:
    send_piece(ann, SLEEP_PDF, 0)
    assert code_of(finish(ann, 2)) == "incomplete"
    assert code_of(finish(ann, 0, OTHER)) == "not_a_pdf"
    assert count(engine, UploadPiece) == 0


def test_pieces_cannot_fill_the_database(
    ann: Browser,
    new_browser: NewBrowser,
    account_google: FakeGoogle,
    engine: Engine,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    assert send_piece(ann, b"x", upload_pieces.MOST_PIECES) == 422
    send_piece(ann, b"x", 0)
    # A new file takes the place of one that never became complete.
    send_piece(ann, b"x", 0, OTHER)
    assert count(engine, UploadPiece) == 1
    # What somebody left behind goes when the next person adds a file.
    with engine.begin() as connection:
        connection.execute(update(UploadPiece).values(sent_at=now() - timedelta(hours=2)))
    ben = new_browser()
    sign_in(ben, account_google, BEN)
    send_piece(ben, b"x", 0)
    assert count(engine, UploadPiece) == 1
    monkeypatch.setattr(upload_pieces, "LARGEST_PIECE", 10)
    assert send_piece(ann, b"x" * 11, 0) == 413


def test_keeps_no_more_text_than_a_paper_can_have(
    ann: Browser, engine: Engine, monkeypatch: pytest.MonkeyPatch
) -> None:
    # PostgreSQL does not take a zero character in every kind of text. PDFs can have one.
    pages = ["a\x00b", "x" * MOST_LETTERS, "after"]
    monkeypatch.setattr(files, "read_file", lambda _: FileText(True, pages, 3, is_partial=False))
    paper = send(ann, SLEEP_PDF).json()["paper"]["id"]
    text = ann.get(f"/api/uploads/{paper}/text").json()
    assert text["page_count"] == 3
    assert [one["before"] for one in text["pages"]] == ["a\x00b"]
    with Session(engine) as session:
        owner = session.scalar(select(KeptText.owner_id)) or 0
        [file_hash] = session.scalars(select(KeptText.file_hash))
    kept = Person(owner, engine, Path("unused"), is_online=True).shelf.read(file_hash)
    assert kept is not None
    assert kept.is_partial
