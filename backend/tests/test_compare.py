"""Check that a comparison counts only what the papers really say."""

from typing import Any

import httpx2
from fake_gemini import FakeGemini
from fake_openalex import RECORDED, FakeOpenAlex
from fastapi.testclient import TestClient
from sqlalchemy import Engine
from sqlalchemy.orm import Session
from sqlalchemy.orm.attributes import flag_modified

from episteme.answers import Answer, Quote
from episteme.compare import TOPICS
from episteme.models import Paper
from episteme.profile import PARTS, Profile, Source


def add_paper(engine: Engine, title: str, techniques: str) -> int:
    """Store a paper with a profile that only has techniques."""
    quote = Quote(text=f"We used {techniques}.", page=2, section="methods")
    answers = {name: Answer(state="not_stated") for name in PARTS}
    answers["techniques"] = Answer(state="found", text=techniques, quotes=[quote])
    source = Source(kind="pdf", file_hash=None, is_partial=False)
    profile = Profile(
        answers=answers, words=[], suggestions=[], source=source, model="x", made_at="today"
    )
    with Session(engine) as session:
        paper = Paper(title=title, authors=[], profile=profile.model_dump())
        paper.keep()
        session.add(paper)
        session.commit()
        return paper.id


def written(*techniques: tuple[str, list[tuple[int, str]]]) -> dict[str, Any]:
    items = [
        {"name": name, "mentions": [{"paper": paper, "words": words} for paper, words in mentions]}
        for name, mentions in techniques
    ]
    return {topic: [] for topic in TOPICS} | {"techniques": items}


def test_counts_papers_and_shows_the_quotes(
    client: TestClient, engine: Engine, google: FakeGemini
) -> None:
    first = add_paper(engine, "Sleep", "ANOVA and a t-test")
    second = add_paper(engine, "Memory", "analysis of variance")
    google.written = written(
        ("t-test", [(1, "t-test"), (2, "t-test")]),  # The second paper has no t-test.
        ("ANOVA", [(1, "ANOVA"), (2, "analysis of variance"), (2, "analysis of variance")]),
        ("Survey", [(1, "a survey")]),  # Nobody did a survey.
        ("Var", [(1, "NOVA")]),  # Only a piece of a longer word.
        ("Magic", [(9, "ANOVA")]),  # There is no paper 9.
    )

    reply = client.post("/api/comparisons", json={"paper_ids": [first, second]}).json()

    anova, t_test = reply["result"]["topics"]["techniques"]
    assert (anova["name"], [one["paper_id"] for one in anova["mentions"]]) == (
        "ANOVA",
        [first, second],
    )
    assert anova["mentions"][1]["quotes"][0]["text"] == "We used analysis of variance."
    assert (t_test["name"], [one["paper_id"] for one in t_test["mentions"]]) == ("t-test", [first])
    # It is kept, so opening it again asks Gemini nothing.
    assert client.get("/api/comparisons").json() == [reply]
    assert len(google.requests) == 1
    client.delete(f"/api/comparisons/{reply['id']}")
    assert client.get("/api/comparisons").json() == []


def test_needs_profiles_and_two_papers(
    client: TestClient, engine: Engine, google: FakeGemini
) -> None:
    ready = add_paper(engine, "Sleep", "ANOVA")
    found = client.get("/api/search", params={"q": "protein"}).json()["papers"][0]["id"]

    no_profile = client.post("/api/comparisons", json={"paper_ids": [ready, found]})
    twice = client.post("/api/comparisons", json={"paper_ids": [ready, ready]})

    assert no_profile.json()["detail"]["code"] == "no_profile"
    assert twice.json()["detail"]["code"] == "too_few"
    assert google.requests == []


def test_looks_in_the_paper_for_words_that_only_the_ai_wrote(
    client: TestClient, engine: Engine, google: FakeGemini
) -> None:
    ids = [add_paper(engine, title, "statistics") for title in ("Sleep", "Memory")]
    with Session(engine) as session:
        for id_ in ids:
            paper = session.get_one(Paper, id_)
            # The AI's answer has the words, and its quotes do not.
            answers = paper.profile["answers"] if paper.profile else {}
            answers["techniques"]["text"] = "They used analysis of variance."
            paper.profile = {**(paper.profile or {}), "answers": answers}
            flag_modified(paper, "profile")
        session.get_one(Paper, ids[0]).abstract = "We slept. We ran an analysis of variance."
        session.commit()
    google.written = written(("ANOVA", [(1, "analysis of variance"), (2, "analysis of variance")]))

    reply = client.post("/api/comparisons", json={"paper_ids": ids}).json()

    first, second = reply["result"]["topics"]["techniques"][0]["mentions"]
    assert (first["is_exact"], first["quotes"][0]["text"]) == (
        True,
        "We ran an analysis of variance.",
    )
    assert (second["is_exact"], second["quotes"][0]["text"]) == (False, "We used statistics.")


def test_wants_a_new_profile_after_a_new_pdf(
    client: TestClient, engine: Engine, google: FakeGemini
) -> None:
    ids = [add_paper(engine, title, "ANOVA") for title in ("Sleep", "Memory")]
    with Session(engine) as session:
        session.get_one(Paper, ids[0]).file_hash = "another file"
        session.commit()

    reply = client.post("/api/comparisons", json={"paper_ids": ids})

    assert reply.json()["detail"]["code"] == "no_profile"
    assert [one["has_profile"] for one in client.get("/api/papers").json()] == [True, False]


def test_lists_the_references_of_a_paper(client: TestClient, website: FakeOpenAlex) -> None:
    paper = client.get("/api/search", params={"q": "protein"}).json()["papers"][0]
    answers = [{"referenced_works": ["https://openalex.org/W1", "https://openalex.org/W2"]}]
    answers.append(RECORDED)
    website.answer = lambda: httpx2.Response(200, json=answers.pop(0))

    references = client.get(f"/api/papers/{paper['id']}/references").json()

    assert len(references) == len(RECORDED["results"])
    assert website.requests[-1].url.params["filter"] == "openalex:W1|W2"


def test_finds_the_fields_of_papers_saved_earlier(
    client: TestClient, engine: Engine, website: FakeOpenAlex
) -> None:
    paper = client.get("/api/search", params={"q": "protein"}).json()["papers"][0]
    client.put(f"/api/papers/{paper['id']}/saved")
    with Session(engine) as session:
        saved = session.get_one(Paper, paper["id"])
        saved.field_ids = None
        openalex_id = saved.openalex_id
        session.commit()
    topics = [{"field": {"id": f"https://openalex.org/fields/{number}"}} for number in (27, 28, 27)]
    work = {"id": f"https://openalex.org/{openalex_id}", "title": "Protein", "topics": topics}
    website.answer = lambda: httpx2.Response(200, json={"results": [work]})

    assert client.post("/api/papers/fields").status_code == 204
    asked = len(website.requests)
    client.post("/api/papers/fields")

    assert client.get("/api/papers").json()[0]["field_ids"] == [27, 28]
    assert len(website.requests) == asked  # Nothing is missing, so there is nothing to ask.
