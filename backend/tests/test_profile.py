"""Check making a profile, asking questions, and keeping notes and methodologies."""

from typing import Any

import httpx2
import pytest
from fake_gemini import FakeGemini
from fake_openalex import RECORDED, FakeOpenAlex
from fastapi.testclient import TestClient
from test_uploads import make_pdf, send

from episteme.profile import PARTS

WORK = RECORDED["results"][1]  # This one has an abstract.
METHOD = "We asked forty adult students to write a diary of their sleep."
LIMIT = "A limitation is that every student came from the same city."
SLEEP_PDF = make_pdf("Sleep and memory", "Methods", METHOD, "Discussion", LIMIT, title="Sleep")


def written(**answers: dict[str, Any]) -> dict[str, Any]:
    """What Gemini writes. Every part that is not given is empty."""
    empty = {"quotes": [], "answer": ""}
    return {
        **{name: answers.get(name, empty) for name in PARTS},
        "words": [{"word": "diary", "meaning": "A book to write in every day."}],
        "suggestions": ["Why forty students?"],
    }


@pytest.fixture
def paper_id(client: TestClient, website: FakeOpenAlex, google: FakeGemini) -> int:
    """A PDF that OpenAlex does not know, and a profile that Gemini is ready to write."""
    website.answer = lambda: httpx2.Response(404)
    google.written = written(
        methodology={"quotes": [METHOD], "answer": "Students kept a diary."},
        limitations={"quotes": ["The students were tired and bored."], "answer": "Boredom."},
    )
    id_: int = send(client, SLEEP_PDF).json()["paper"]["id"]
    return id_


def test_makes_a_profile_from_the_pdf(
    client: TestClient, google: FakeGemini, paper_id: int
) -> None:
    reply = client.post(f"/api/papers/{paper_id}/profile").json()

    answers = reply["profile"]["answers"]
    assert answers["methodology"]["text"] == "Students kept a diary."
    assert answers["methodology"]["quotes"] == [{"text": METHOD, "page": 1, "section": "methods"}]
    assert answers["limitations"] == {"state": "unconfirmed", "text": "", "quotes": []}
    assert answers["dataset"]["state"] == "not_stated"
    assert reply["profile"]["source"]["kind"] == "pdf"
    assert METHOD in google.last_text()
    # It is still there the next time, without asking Gemini again.
    assert client.get(f"/api/papers/{paper_id}/profile").json() == reply
    assert len(google.requests) == 1


def test_uses_the_abstract_without_a_pdf(client: TestClient, google: FakeGemini) -> None:
    google.written = written()
    paper = client.get("/api/search", params={"q": "protein"}).json()["papers"][1]

    reply = client.post(f"/api/papers/{paper['id']}/profile").json()

    assert reply["profile"]["source"]["kind"] == "abstract"
    assert reply["paper"]["is_saved"] is True


def test_says_so_when_there_is_nothing_to_read(
    client: TestClient, website: FakeOpenAlex, google: FakeGemini
) -> None:
    website.answer = lambda: httpx2.Response(404)
    scan = send(client, make_pdf()).json()["paper"]

    reply = client.post(f"/api/papers/{scan['id']}/profile")

    assert reply.status_code == 409
    assert reply.json()["detail"]["code"] == "no_text"
    assert google.requests == []


def test_a_problem_with_gemini_keeps_the_old_profile(
    client: TestClient, google: FakeGemini, paper_id: int
) -> None:
    client.post(f"/api/papers/{paper_id}/profile")
    google.refusals = [(403, "blocked")]

    reply = client.post(f"/api/papers/{paper_id}/profile")

    assert reply.json()["detail"]["code"] == "key_refused"
    assert client.get(f"/api/papers/{paper_id}/profile").json()["profile"] is not None


def test_an_incomplete_answer_is_not_saved(
    client: TestClient, google: FakeGemini, paper_id: int
) -> None:
    google.written = {"methodology": "nonsense"}

    assert client.post(f"/api/papers/{paper_id}/profile").status_code == 502
    assert client.get(f"/api/papers/{paper_id}/profile").json()["profile"] is None


def test_answers_questions_and_forgets_them(
    client: TestClient, google: FakeGemini, paper_id: int
) -> None:
    address = f"/api/papers/{paper_id}/questions"
    google.written = {"quotes": [LIMIT], "answer": "All students lived in one city."}
    client.post(address, json={"text": "Where did they live?"})
    google.written = {"quotes": [], "answer": ""}
    client.post(address, json={"text": "What did it cost?"})

    # Asking the same thing again does not store it twice.
    questions = client.post(address, json={"text": "What did it cost?"}).json()["questions"]

    assert [(one["text"], one["answer"]["state"]) for one in questions] == [
        ("What did it cost?", "not_stated"),
        ("Where did they live?", "found"),
    ]
    left = client.delete(address, params={"text": "What did it cost?"}).json()["questions"]
    assert [one["text"] for one in left] == ["Where did they live?"]


def test_saves_a_methodology_and_keeps_it_unchanged(
    client: TestClient, google: FakeGemini, paper_id: int
) -> None:
    address = f"/api/papers/{paper_id}/saved-method"
    assert client.put(address).json()["detail"]["code"] == "no_method"
    client.post(f"/api/papers/{paper_id}/profile")

    assert client.put(address).json()["saved_method"]["text"] == "Students kept a diary."
    google.written = written()
    client.post(f"/api/papers/{paper_id}/profile")
    [paper] = client.get("/api/papers").json()
    assert paper["saved_method"]["quotes"][0]["text"] == METHOD
    assert client.delete(address).json()["saved_method"] is None


def texts(paper: dict[str, Any]) -> list[str]:
    return [note["text"] for note in paper["notes"]]


def test_a_note_keeps_the_paper(client: TestClient) -> None:
    paper = client.get("/api/search", params={"q": "protein"}).json()["papers"][1]
    address = f"/api/papers/{paper['id']}/notes"

    assert client.post(address, json={"text": " Read this again. "}).json()["is_saved"] is True
    assert client.post(address, json={"text": " "}).status_code == 422
    assert texts(client.get("/api/papers").json()[0]) == ["Read this again."]


def test_a_new_note_never_replaces_another_one(client: TestClient, paper_id: int) -> None:
    address = f"/api/papers/{paper_id}/notes"
    client.post(address, json={"text": "First."})
    second, first = client.post(address, json={"text": "Second."}).json()["notes"]

    changed = client.put(f"{address}/{first['id']}", json={"text": "First, better."}).json()
    assert texts(changed) == ["Second.", "First, better."]
    assert changed["notes"][1]["written_at"] == first["written_at"]

    assert texts(client.delete(f"{address}/{second['id']}").json()) == ["First, better."]
    lost = client.put(f"{address}/{second['id']}", json={"text": "Too late."})
    assert lost.json()["detail"]["message"] == "This note no longer exists. Reload the page."


def test_removing_a_paper_removes_what_was_made_with_it(client: TestClient, paper_id: int) -> None:
    client.post(f"/api/papers/{paper_id}/profile")
    client.post(f"/api/papers/{paper_id}/notes", json={"text": "Good."})

    paper = client.delete(f"/api/papers/{paper_id}/saved").json()

    assert (paper["notes"], paper["has_profile"]) == ([], False)


def test_everything_moves_along_when_the_user_corrects_the_paper(
    client: TestClient, website: FakeOpenAlex, paper_id: int
) -> None:
    website.answer = lambda: httpx2.Response(200, json=RECORDED)
    known = client.get("/api/search", params={"q": "protein"}).json()["papers"][1]
    client.post(f"/api/papers/{known['id']}/notes", json={"text": "First."})
    client.post(f"/api/papers/{paper_id}/profile")
    client.post(f"/api/papers/{paper_id}/notes", json={"text": "Second."})
    website.answer = lambda: httpx2.Response(200, json=WORK)

    paper = client.put(f"/api/uploads/{paper_id}/paper", json={"text": WORK["doi"]}).json()["paper"]

    assert paper["id"] == known["id"]
    assert [(note["id"], note["text"]) for note in paper["notes"]] == [
        (2, "Second."),
        (1, "First."),
    ]
    reply = client.get(f"/api/papers/{known['id']}/profile").json()
    assert reply["profile"] is not None
    assert reply["is_outdated"] is False


def test_a_new_pdf_makes_the_profile_outdated(
    client: TestClient, website: FakeOpenAlex, google: FakeGemini
) -> None:
    google.written = written()
    paper = client.get("/api/search", params={"q": "protein"}).json()["papers"][1]
    client.post(f"/api/papers/{paper['id']}/profile")
    website.answer = lambda: httpx2.Response(200, json=WORK)
    uploaded = send(client, make_pdf(WORK["title"], f"doi: {WORK['doi'][16:]}")).json()["paper"]

    assert uploaded["id"] == paper["id"]
    assert client.get(f"/api/papers/{paper['id']}/profile").json()["is_outdated"] is True
