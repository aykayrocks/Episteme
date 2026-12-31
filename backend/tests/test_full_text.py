"""Check that Episteme finds the free full text of a paper itself, and copes when it cannot."""

import json
from collections.abc import Callable
from pathlib import Path
from typing import Any

import httpx2
import pytest
from fake_gemini import FakeGemini
from fake_internet import FakeInternet
from fake_openalex import RECORDED, FakeOpenAlex
from fastapi.testclient import TestClient
from my_library import open_library
from sqlalchemy import Engine
from test_profile import METHOD, written
from test_uploads import make_pdf, send

from episteme.models import Paper

WORK = RECORDED["results"][1]
PDF = make_pdf(WORK["title"], "Methods", METHOD)
JOURNAL = "https://journal.org/paper.pdf"
ARCHIVE = "https://archive.org/copy.pdf"


def place(link: str | None, page: str = "", is_free: bool = True) -> dict[str, Any]:
    return {"is_oa": is_free, "pdf_url": link, "landing_page_url": page}


@pytest.fixture
def paper_id(client: TestClient, website: FakeOpenAlex, google: FakeGemini) -> int:
    """A paper from a search, not saved, with a free copy at a journal."""
    work = WORK | {"best_oa_location": place(JOURNAL), "locations": [place(ARCHIVE)]}
    found = RECORDED | {"results": [work]}
    website.answer = lambda: httpx2.Response(200, json=found)
    google.written = written(methodology={"quotes": [METHOD], "answer": "A diary."})
    [paper] = client.get("/api/search", params={"q": "protein"}).json()["papers"]
    assert paper["full_text"] == "online"
    website.answer = lambda: httpx2.Response(200, json=work)
    id_: int = paper["id"]
    return id_


def make_profile(client: TestClient, paper_id: int) -> Any:
    return client.post(f"/api/papers/{paper_id}/profile", params={"save": False}).json()


def test_reads_the_free_copy_of_a_paper_that_is_not_saved(
    client: TestClient, internet: FakeInternet, paper_id: int
) -> None:
    internet.files[JOURNAL] = PDF

    reply = make_profile(client, paper_id)

    assert reply["profile"]["source"]["kind"] == "pdf"
    assert reply["profile"]["answers"]["methodology"]["quotes"][0]["page"] == 1
    assert reply["paper"]["full_text"] == "found"
    assert reply["paper"]["has_profile"] is True
    assert reply["paper"]["is_saved"] is False
    assert client.get(f"/api/uploads/{paper_id}/pdf").content == PDF
    # Making the profile again uses the copy we have.
    make_profile(client, paper_id)
    assert internet.asked == [JOURNAL]


def test_tries_the_next_copy(client: TestClient, internet: FakeInternet, paper_id: int) -> None:
    internet.files[JOURNAL] = b"<html>Are you a person?</html>" * 100
    internet.files[ARCHIVE] = PDF

    assert make_profile(client, paper_id)["paper"]["full_text"] == "found"
    assert internet.asked == [JOURNAL, ARCHIVE]


def test_uses_the_abstract_and_says_so_when_no_website_helps(
    client: TestClient, internet: FakeInternet, paper_id: int
) -> None:
    reply = make_profile(client, paper_id)

    assert reply["profile"]["source"]["kind"] == "abstract"
    assert reply["paper"]["full_text"] == "refused"
    # Otherwise every comparison would make the profile again.
    assert reply["paper"]["has_profile"] is True
    assert reply["is_outdated"] is False


def test_never_takes_the_pdf_of_another_paper(
    client: TestClient, internet: FakeInternet, paper_id: int
) -> None:
    internet.files[JOURNAL] = make_pdf("Another paper", METHOD)

    assert make_profile(client, paper_id)["paper"]["full_text"] == "refused"


def test_an_old_profile_from_the_abstract_is_made_again(
    client: TestClient, engine: Engine, internet: FakeInternet, paper_id: int
) -> None:
    make_profile(client, paper_id)
    with open_library(engine) as session:
        paper = session.get_one(Paper, paper_id)
        paper.has_looked_online = False  # Older versions of Episteme never looked.
        session.commit()

    old = client.get(f"/api/papers/{paper_id}/profile").json()

    assert old["is_outdated"] is True
    assert old["paper"]["has_profile"] is False
    internet.files[JOURNAL] = PDF
    assert make_profile(client, paper_id)["paper"]["has_profile"] is True


def test_finds_the_pdf_in_pubmed_central(
    client: TestClient, website: FakeOpenAlex, internet: FakeInternet, paper_id: int
) -> None:
    page = "https://www.ncbi.nlm.nih.gov/pmc/articles/PMC123"
    work = WORK | {"best_oa_location": place(JOURNAL), "locations": [place(None, page)]}
    website.answer = lambda: httpx2.Response(200, json=work)
    store = "https://pmc-oa-opendata.s3.amazonaws.com"
    about = {"title": WORK["title"], "pdf_url": "s3://pmc-oa-opendata/PMC123.1/PMC123.1.pdf"}
    internet.files[f"{store}/metadata/PMC123.1.json"] = json.dumps(about).encode()
    # In some PDFs the title comes late in the text.
    internet.files[f"{store}/PMC123.1/PMC123.1.pdf"] = make_pdf("Methods", METHOD)

    assert make_profile(client, paper_id)["paper"]["full_text"] == "found"
    assert JOURNAL not in internet.asked


def test_reads_the_text_when_pubmed_central_has_no_pdf(
    client: TestClient,
    website: FakeOpenAlex,
    internet: FakeInternet,
    google: FakeGemini,
    tmp_path: Path,
    paper_id: int,
) -> None:
    page = "https://www.ncbi.nlm.nih.gov/pmc/articles/PMC123"
    work = WORK | {"best_oa_location": place(None, page), "locations": []}
    website.answer = lambda: httpx2.Response(200, json=work)
    store = "https://pmc-oa-opendata.s3.amazonaws.com"
    about = {
        "title": WORK["title"] + ": a subtitle",
        "xml_url": "s3://pmc-oa-opendata/PMC123.1/PMC123.1.xml",
    }
    internet.files[f"{store}/metadata/PMC123.1.json"] = json.dumps(about).encode()
    internet.files[f"{store}/PMC123.1/PMC123.1.xml"] = (
        "<article><front><abstract><p>This is what we did in short here.</p></abstract></front>"
        "<body><sec><title>1. Methods</title><sec><title>People</title>"
        f"<p>{METHOD[:-1]}<sup><xref ref-type='bibr'>4</xref></sup>.</p></sec></sec>"
        "<sec><title>Funding</title><p>Somebody rich paid for all of this.</p></sec></body>"
        "</article>"
    ).encode()

    reply = make_profile(client, paper_id)

    assert reply["profile"]["source"]["kind"] == "text"
    assert reply["paper"]["full_text"] == "found"
    assert reply["paper"]["file_name"] is None
    [quote] = reply["profile"]["answers"]["methodology"]["quotes"]
    assert quote == {"text": METHOD, "page": None, "section": "methods"}
    assert "in short" in google.last_text()
    assert "Somebody rich" not in google.last_text()
    # There is no PDF to open, and removing the paper removes its text.
    assert client.get(f"/api/uploads/{paper_id}/pdf").status_code == 404
    client.put(f"/api/papers/{paper_id}/saved")
    client.delete(f"/api/papers/{paper_id}/saved")
    assert list((tmp_path / "pdfs").iterdir()) == []


@pytest.mark.parametrize(
    "address",
    [
        "http://127.0.0.1/a.pdf",
        "http://localhost/a.pdf",
        "http://[::1]/a.pdf",
        "http://nas.local/a",
    ],
)
def test_never_follows_a_link_into_the_users_own_network(
    client: TestClient, internet: FakeInternet, paper_id: int, address: str
) -> None:
    internet.redirects[JOURNAL] = address
    internet.files[address] = PDF

    assert make_profile(client, paper_id)["paper"]["full_text"] == "refused"
    assert address not in internet.asked


def test_the_users_own_pdf_takes_the_place_of_a_download(
    client: TestClient, internet: FakeInternet, paper_id: int
) -> None:
    internet.files[JOURNAL] = PDF
    make_profile(client, paper_id)

    paper = send(client, PDF, "mine.pdf").json()["paper"]

    assert paper["id"] == paper_id
    assert (paper["full_text"], paper["file_name"]) == ("yours", "mine.pdf")


def test_gets_the_copy_that_openalex_keeps_when_websites_refuse(
    client: TestClient, website: FakeOpenAlex, internet: FakeInternet, paper_id: int
) -> None:
    work = WORK | {"best_oa_location": place(JOURNAL), "has_content": {"pdf": True}}
    website.answer = lambda: httpx2.Response(200, json=work)
    kept = f"https://content.openalex.org/works/{WORK['id'].rsplit('/', 1)[-1]}.pdf?api_key=my-key"
    internet.files[kept] = PDF

    assert make_profile(client, paper_id)["paper"]["full_text"] == "found"
    # It takes from the user's allowance, so the free website goes first.
    assert internet.asked == [JOURNAL, kept]


def test_looks_again_when_the_user_adds_an_openalex_key(
    client: TestClient, monkeypatch: pytest.MonkeyPatch, paper_id: int
) -> None:
    monkeypatch.setattr("episteme.keys.save_key", lambda service, key: None)
    assert make_profile(client, paper_id)["paper"]["full_text"] == "refused"

    assert client.put("/api/keys/openalex", json={"key": "new-key"}).json() == {"saved": True}

    paper = client.get(f"/api/papers/{paper_id}/profile").json()["paper"]
    assert (paper["full_text"], paper["has_profile"]) == ("online", False)


def test_asks_for_the_key_before_downloading(
    make_client: Callable[[str | None], TestClient], internet: FakeInternet
) -> None:
    client = make_client(None)
    [paper, *_] = client.get("/api/search", params={"q": "protein"}).json()["papers"]

    reply = client.post(f"/api/papers/{paper['id']}/profile")

    assert reply.json()["detail"]["code"] == "key_missing"
    assert internet.asked == []


def find_address(client: TestClient, paper_id: int) -> Any:
    return client.get(f"/api/papers/{paper_id}/free-pdf").json()["address"]


def test_opens_the_known_address_when_its_website_works(
    client: TestClient, internet: FakeInternet, paper_id: int
) -> None:
    internet.files[JOURNAL] = PDF

    assert find_address(client, paper_id) == JOURNAL
    assert internet.asked == [JOURNAL]


def test_a_website_that_refuses_programs_may_still_let_the_user_in(
    client: TestClient, paper_id: int
) -> None:
    assert find_address(client, paper_id) == JOURNAL


def test_opens_another_copy_when_a_website_is_down(
    client: TestClient, internet: FakeInternet, paper_id: int
) -> None:
    internet.broken = {"journal.org"}
    internet.files[ARCHIVE] = PDF

    assert find_address(client, paper_id) == ARCHIVE


def test_opens_the_page_in_pubmed_central_when_a_website_is_down(
    client: TestClient, website: FakeOpenAlex, internet: FakeInternet, paper_id: int
) -> None:
    page = "https://pmc.ncbi.nlm.nih.gov/articles/PMC123/"
    work = WORK | {"best_oa_location": place(JOURNAL), "locations": [place(None, page)]}
    website.answer = lambda: httpx2.Response(200, json=work)
    internet.broken = {"journal.org"}

    assert find_address(client, paper_id) == page


def test_says_so_when_every_website_is_down(
    client: TestClient, internet: FakeInternet, paper_id: int
) -> None:
    internet.broken = {"journal.org", "archive.org"}

    reply = client.get(f"/api/papers/{paper_id}/free-pdf").json()

    assert reply == {"title": WORK["title"], "known": JOURNAL, "address": None}


def test_a_paper_without_a_free_copy_has_no_address(client: TestClient) -> None:
    assert client.get("/api/papers/99/free-pdf").status_code == 404
