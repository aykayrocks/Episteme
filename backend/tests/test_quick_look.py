"""Check Quick look, which finds the aim and the future work of a paper without AI."""

from collections.abc import Callable

import httpx2
import pytest
from fake_gemini import FakeGemini
from fake_openalex import FakeOpenAlex
from fastapi.testclient import TestClient
from test_uploads import make_pdf, send

from episteme.quick_look import find_aim, find_future_work
from episteme.sentences import Sentence

AIM = "This study aimed to find out how students sleep before an exam."
NEXT = "Future research should follow the same students for a whole year."


def in_paper(*texts: str) -> list[Sentence]:
    return [Sentence(text, page, "other") for page, text in enumerate(texts, start=1)]


def test_works_without_a_key_and_asks_no_ai(
    make_client: Callable[[str | None], TestClient], website: FakeOpenAlex, google: FakeGemini
) -> None:
    client = make_client(None)
    website.answer = lambda: httpx2.Response(404)
    pdf = make_pdf("Sleep and exams", "Introduction", AIM, "Discussion", NEXT, title="Sleep")
    paper = send(client, pdf).json()["paper"]

    reply = client.post(f"/api/papers/{paper['id']}/quick-look").json()

    assert [(one["text"], one["page"]) for one in reply["aim"]] == [(AIM, 1)]
    assert [one["text"] for one in reply["future_work"]] == [NEXT]
    assert reply["source"]["kind"] == "pdf"
    assert google.requests == []


def test_reads_the_abstract_and_does_not_save_the_paper(client: TestClient) -> None:
    paper = client.get("/api/search", params={"q": "protein"}).json()["papers"][1]

    reply = client.post(f"/api/papers/{paper['id']}/quick-look").json()

    assert reply["source"]["kind"] == "abstract"
    assert client.get("/api/papers").json() == []


def test_a_paper_that_does_not_exist(client: TestClient) -> None:
    assert client.post("/api/papers/99/quick-look").status_code == 404


def test_shows_the_first_aims_and_the_last_plans_in_the_order_of_the_paper() -> None:
    aims = [f"The aim of this study is to count to {number}." for number in range(5)]
    plans = [f"Further research could count to {number}." for number in range(5)]
    paper = in_paper(aims[0], *aims, *plans)

    assert [one.text for one in find_aim(paper)] == aims[:3]
    assert [one.text for one in find_future_work(paper)] == plans[2:]


@pytest.mark.parametrize(
    "text",
    [
        "How to cite this article: in this paper, we aim to sleep.",
        "Anna Smith1,2*, Ben Jones1,* and Eva Brown3* In this study, we aimed to sleep.",
        "In this paper, we answer the following questions:",
        "The students slept well before the exam.",
    ],
)
def test_leaves_out_junk_and_other_sentences(text: str) -> None:
    assert find_aim(in_paper(text)) == []
