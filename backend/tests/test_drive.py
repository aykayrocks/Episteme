"""Check that PDFs on the website stay in each student's own Google Drive."""

import hashlib
import logging
from typing import Any

import httpx2
import pytest
from fake_drive import FakeDrive
from fake_gemini import FakeGemini
from fake_google import FakeGoogle
from fake_internet import FakeInternet
from fake_openalex import FakeOpenAlex
from fastapi.testclient import TestClient
from test_accounts import (
    BEN,
    NewBrowser,
    account_google,
    add_from_drive,
    browser,
    drive,
    new_browser,
    search,
    sign_in,
)
from test_full_text import JOURNAL, WORK, place
from test_full_text import PDF as FREE_PDF
from test_profile import METHOD, SLEEP_PDF, written
from test_uploads import make_pdf, send

__all__ = ["account_google", "browser", "drive", "new_browser"]  # pytest finds them here.


@pytest.fixture
def ann(browser: TestClient, account_google: FakeGoogle, google: FakeGemini) -> TestClient:
    sign_in(browser, account_google)
    browser.put("/api/keys/gemini", json={"key": "key-of-ann"})
    google.written = written(methodology={"quotes": [METHOD], "answer": "A diary."})
    return browser


@pytest.fixture
def free_paper(ann: TestClient, website: FakeOpenAlex, internet: FakeInternet) -> int:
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


def put_there(browser: TestClient, drive: FakeDrive, content: bytes) -> dict[str, Any]:
    """What the page does with a PDF from the computer."""
    file_hash = hashlib.sha256(content).hexdigest()
    room = browser.post("/api/drive/room", json={"file_hash": file_hash}).json()
    if room["drive_id"]:
        return {"drive_id": room["drive_id"], "is_new": False}
    owner = room["token"].removeprefix("pass-of-")
    return {"drive_id": drive.add(owner, content, sha256=file_hash), "is_new": True}


def test_a_picked_pdf_is_read_and_stays_where_it_is(ann: TestClient, drive: FakeDrive) -> None:
    reply = add_from_drive(ann, drive, SLEEP_PDF)

    paper = reply.json()["paper"]
    assert paper["file_name"] == "draft.pdf"
    assert paper["full_text"] == "yours"
    assert len(drive.files) == 1  # No copy, and no folder.
    found = ann.get(f"/api/drive/papers/{paper['id']}/pdf").json()
    assert found == {"title": paper["title"], "drive_id": "file-1"}
    assert METHOD in str(ann.get(f"/api/uploads/{paper['id']}/text").json())
    profile = ann.post(f"/api/papers/{paper['id']}/profile").json()["profile"]
    assert profile["answers"]["methodology"]["quotes"][0]["page"] == 1

    ann.delete(f"/api/papers/{paper['id']}/saved")
    assert [one.name for one in drive.pdfs("g-ann")] == ["draft.pdf"]


def test_the_same_pdf_is_not_put_into_drive_twice(ann: TestClient, drive: FakeDrive) -> None:
    first = ann.post("/api/drive/uploads", json=put_there(ann, drive, SLEEP_PDF)).json()
    second = put_there(ann, drive, SLEEP_PDF)
    assert second["is_new"] is False
    assert ann.post("/api/drive/uploads", json=second).json()["paper"] == first["paper"]
    assert len(drive.pdfs("g-ann")) == 1
    folders = [one.name for one in drive.files.values() if "folder" in one.kind]
    assert folders == ["Episteme"]


def test_adds_a_pdf_to_a_paper_and_asks_if_it_looks_wrong(
    ann: TestClient, drive: FakeDrive
) -> None:
    paper = search(ann)[0]
    address = f"/api/drive/papers/{paper}/pdf"
    new = put_there(ann, drive, SLEEP_PDF)

    assert code_of(ann.put(address, json=new)) == "unsure"
    # The page put it there for nothing, so it goes to the bin.
    assert drive.pdfs("g-ann") == []

    new = put_there(ann, drive, SLEEP_PDF)
    assert ann.put(address, json=new | {"is_sure": True}).json()["full_text"] == "yours"
    assert len(drive.pdfs("g-ann")) == 1


def test_never_bins_a_file_that_the_person_had(ann: TestClient, drive: FakeDrive) -> None:
    for content in (b"not a pdf", b"%PDF-" + b"x" * 50 * 1024 * 1024):
        file = drive.add("g-ann", content)
        # Even if the page is wrong about who put it there.
        reply = ann.post("/api/drive/uploads", json={"drive_id": file, "is_new": True})
        assert code_of(reply) in {"not_a_pdf", "too_large"}
        assert not drive.files[file].is_binned
    assert ann.get("/api/papers").json() == []


def test_nobody_opens_the_drive_of_another(
    ann: TestClient, new_browser: NewBrowser, account_google: FakeGoogle, drive: FakeDrive
) -> None:
    paper = add_from_drive(ann, drive, SLEEP_PDF).json()["paper"]["id"]
    ben = new_browser()
    assert ben.post("/api/drive/pass").status_code == 401
    sign_in(ben, account_google, BEN)

    assert ben.post("/api/drive/pass").json() == {
        "token": "pass-of-g-ben",
        "picker_key": "picker-key",
        "project": "our",
    }
    assert ben.get(f"/api/drive/papers/{paper}/pdf").status_code == 404
    assert ben.get(f"/api/uploads/{paper}/text").status_code == 404
    assert code_of(ben.post("/api/drive/uploads", json={"drive_id": "file-1"})) == "file_gone"
    odd = ben.post("/api/drive/uploads", json={"drive_id": "../../about"})
    assert odd.status_code == 422


def test_without_drive_only_pdfs_do_not_work(
    ann: TestClient,
    account_google: FakeGoogle,
    drive: FakeDrive,
    internet: FakeInternet,
    google: FakeGemini,
    free_paper: int,
) -> None:
    account_google.forget_drive("g-ann")

    assert code_of(ann.post("/api/drive/pass")) == "no_drive"
    assert ann.get("/api/account").json()["has_drive"] is False
    assert code_of(ann.post("/api/drive/uploads", json={"drive_id": "file-1"})) == "no_drive"

    # Episteme can still read a free copy. It does not keep it, so there is no PDF to open.
    reply = ann.post(f"/api/papers/{free_paper}/profile").json()
    assert reply["profile"]["source"]["kind"] == "pdf"
    assert reply["paper"]["has_profile"] is True
    assert reply["paper"]["file_name"] is None
    assert internet.asked == [JOURNAL]
    assert drive.files == {}
    google.written = {"quotes": [METHOD], "answer": "Forty."}
    asked = ann.post(f"/api/papers/{free_paper}/questions", json={"text": "How many?"}).json()
    assert asked["questions"][0]["source"]["kind"] == "pdf"


def test_a_free_copy_goes_into_the_folder(
    ann: TestClient, drive: FakeDrive, internet: FakeInternet, free_paper: int
) -> None:
    reply = ann.post(f"/api/papers/{free_paper}/profile").json()

    assert reply["paper"]["full_text"] == "found"
    [file] = drive.pdfs("g-ann")
    assert file.content == FREE_PDF
    assert file.name == f"{WORK['title'][:100]}.pdf"
    assert drive.files[file.parents[0]].name == "Episteme"
    found = ann.get(f"/api/drive/papers/{free_paper}/pdf").json()
    assert drive.files[found["drive_id"]] is file

    # If the student deletes it there, Episteme downloads it again when it needs the text.
    file.owner = "nobody"
    assert (
        ann.post(f"/api/papers/{free_paper}/profile").json()["profile"]["source"]["kind"] == "pdf"
    )
    assert internet.asked == [JOURNAL, JOURNAL]


def test_a_full_drive_does_not_stop_the_reading(
    ann: TestClient, drive: FakeDrive, free_paper: int
) -> None:
    drive.is_full = True
    reply = ann.post(f"/api/papers/{free_paper}/profile").json()
    assert reply["profile"]["source"]["kind"] == "pdf"
    assert reply["paper"]["file_name"] is None


def test_says_so_when_the_pdf_is_gone_and_keeps_the_answers(
    ann: TestClient, drive: FakeDrive
) -> None:
    paper = add_from_drive(ann, drive, SLEEP_PDF).json()["paper"]["id"]
    ann.post(f"/api/papers/{paper}/profile")
    drive.files.clear()

    assert code_of(ann.get(f"/api/uploads/{paper}/text")) == "file_gone"
    again = ann.post(f"/api/papers/{paper}/profile")
    assert "add it again" in again.json()["detail"]["message"]
    kept = ann.get(f"/api/papers/{paper}/profile").json()
    assert kept["profile"]["answers"]["methodology"]["quotes"]

    # The same PDF again, from another place in Drive, repairs it.
    assert add_from_drive(ann, drive, SLEEP_PDF).json()["paper"]["id"] == paper
    assert ann.get(f"/api/uploads/{paper}/text").status_code == 200


@pytest.mark.parametrize(
    ("reason", "words"),
    [("cannotDownloadFile", "owner"), ("userRateLimitExceeded", "busy"), ("", "owner")],
)
def test_explains_why_a_file_does_not_open(
    ann: TestClient, drive: FakeDrive, reason: str, words: str
) -> None:
    drive.refusal = reason or "somethingNew"
    reply = add_from_drive(ann, drive, SLEEP_PDF)
    assert reply.status_code == 502
    assert words in reply.json()["detail"]["message"]


def test_google_being_down_does_not_disconnect_drive(
    ann: TestClient, account_google: FakeGoogle, drive: FakeDrive
) -> None:
    drive.is_down = True
    assert ann.post("/api/drive/room", json={"file_hash": "a" * 64}).status_code == 502
    account_google.is_down = True
    assert code_of(ann.post("/api/drive/pass")) == "source_problem"
    assert ann.get("/api/account").json()["has_drive"] is True


def test_no_pass_in_the_log(
    ann: TestClient, drive: FakeDrive, free_paper: int, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.DEBUG)
    ann.post(f"/api/papers/{free_paper}/profile")
    drive.is_full = True
    add_from_drive(ann, drive, make_pdf("Other"))
    said = [one.getMessage() for one in caplog.records if one.name.startswith("episteme")]
    assert said
    assert not [one for one in said if "pass-of" in one or "drive-of" in one]


def test_the_website_does_not_take_pdfs_itself(ann: TestClient) -> None:
    assert send(ann, SLEEP_PDF).status_code in {404, 405}


def test_a_laptop_has_nothing_to_do_with_drive(client: TestClient) -> None:
    assert client.post("/api/drive/pass").status_code == 404


def test_sends_a_file_in_the_two_steps_that_google_wants(
    ann: TestClient, drive: FakeDrive, free_paper: int
) -> None:
    ann.post(f"/api/papers/{free_paper}/profile")
    assert [one for one in drive.asked if "upload" in one] == [
        "POST /upload/drive/v3/files",
        "PUT /upload/drive/v3/files",
    ]
