"""Record the sample papers of the demo website by running the real Episteme.

The demo has no backend. Everything it shows was written down here, once, by the same code that
runs on a user's computer. Nothing in it is made up.

Run it from the backend folder, with your Gemini key saved in Episteme. It uses Gemini requests, so
it keeps every answer in a folder of its own and never asks for the same thing twice:

    uv run python demo/record.py
"""

import json
import re
import sys
import time
from pathlib import Path
from typing import Any

import httpx2
from fastapi.testclient import TestClient

from episteme.app import create_app
from episteme.database import create_database_engine, upgrade_database

HERE = Path(__file__).parent
WORK = HERE / "recording"  # Git ignores it.
RESULT = HERE.parents[1] / "frontend" / "demo"

# Papers with a profile. The first five are compared, the last one shows another field.
COMPARED = ["W3168781061", "W4200457728", "W4306882681", "W4389135534", "W4405236766"]
READ = [*COMPARED, "W2001633314"]
# The example topics of the search page, each with the searches that fill it.
TOPICS = {
    "air pollution prediction": ["air pollution prediction", "PM2.5 forecasting deep learning"],
    "protein folding": ["protein folding"],
    "sleep and memory": ["sleep and memory"],
}
PAPERS_PER_TOPIC = 14
QUESTIONS_PER_PAPER = 2
PAGES_OF_TEXT = 3  # Enough to see how the cleaning works, without a very large file.

# We show whole abstracts and quotes in public, so a paper must have a licence that allows it.
# OpenAlex is sometimes wrong about licences, so PubMed Central has to agree.
FREE_LICENCES = {"CC BY", "CC0"}
PMC = "https://pmc-oa-opendata.s3.amazonaws.com/metadata"
PMC_ID = re.compile(r"(?:ncbi\.nlm\.nih\.gov|europepmc\.org)/.*?(?:PMC|articles/)(\d+)", re.I)

# What the demo keeps of a paper. Whether it is saved, tagged and so on is up to each visitor.
FACTS: tuple[str, ...] = (
    "id",
    "doi",
    "title",
    "authors",
    "year",
    "venue",
    "abstract",
    "url",
    "pdf_url",
)
FACTS += ("cited_by_count", "is_retracted", "field_ids")

web = httpx2.Client(timeout=40, headers={"User-Agent": "Episteme"})


def main() -> None:
    WORK.mkdir(exist_ok=True)
    engine = create_database_engine(WORK / "episteme.db")
    upgrade_database(engine)
    # The app refuses requests under any other name than this computer's own.
    episteme = TestClient(create_app(engine, WORK / "pdfs"), base_url="http://127.0.0.1")

    papers: dict[int, dict[str, Any]] = {}
    ids: dict[str, int] = {}

    def add(openalex_id: str) -> int:
        """Let Episteme look up one paper, as if the user had pasted its link."""
        if openalex_id not in ids:
            link = f"https://openalex.org/{openalex_id}"
            paper = ask(episteme, "GET", "/api/search", params={"q": link})["papers"][0]
            time.sleep(0.3)
            ids[openalex_id] = paper["id"]
            facts = {name: paper[name] for name in FACTS}
            papers[paper["id"]] = {**facts, "licence": licences[openalex_id]}
        return ids[openalex_id]

    licences = find_licences(READ)
    if missing := set(READ) - set(licences):
        sys.exit(f"No free licence: {missing}")

    profiles: dict[int, Any] = {}
    texts: dict[int, Any] = {}
    for openalex_id in READ:
        id_ = add(openalex_id)
        print("Reading", papers[id_]["title"], flush=True)
        reply = ask(episteme, "GET", f"/api/papers/{id_}/profile")
        if reply["profile"] is None:
            reply = ask(episteme, "POST", f"/api/papers/{id_}/profile")
        text = ask(episteme, "GET", f"/api/uploads/{id_}/text")
        texts[id_] = {**text, "pages": text["pages"][:PAGES_OF_TEXT]}
        profiles[id_] = reply

    comparisons = ask(episteme, "GET", "/api/comparisons")
    if not comparisons:
        print("Comparing", flush=True)
        body = {"paper_ids": [ids[one] for one in COMPARED]}
        comparisons = [ask(episteme, "POST", "/api/comparisons", json=body)]

    for number in range(QUESTIONS_PER_PAPER):
        for id_, reply in profiles.items():
            text = reply["profile"]["suggestions"][number]
            if all(one["text"] != text for one in reply["questions"]):
                print("Asking", text, flush=True)
                profiles[id_] = ask(
                    episteme, "POST", f"/api/papers/{id_}/questions", json={"text": text}
                )

    topics = {}
    for words, searches in TOPICS.items():
        found: dict[str, str] = {}
        for one in searches:
            found |= find_free_papers(one)
        licences |= found
        # The papers with a profile come first, so that a visitor finds one at once.
        read = COMPARED if words == "air pollution prediction" else []
        order = list(dict.fromkeys([*read, *sorted(found, key=lambda one: one not in READ)]))
        topics[words] = [add(one) for one in order[:PAPERS_PER_TOPIC]]

    references = {}
    for openalex_id in READ:
        found = find_licences(cited_by(openalex_id))
        licences |= found
        references[ids[openalex_id]] = [add(one) for one in found]

    for id_, paper in papers.items():
        paper["citations"] = {
            style: ask(
                episteme, "POST", "/api/citations", json={"paper_ids": [id_], "format": style}
            )["text"]
            for style in ("apa", "ris", "bibtex")
        }
    write(
        "samples.json",
        {
            "papers": list(papers.values()),
            "profiles": {
                id_: {
                    "file_name": one["paper"]["file_name"],
                    "profile": one["profile"],
                    "questions": one["questions"],
                }
                for id_, one in profiles.items()
            },
            "comparison": comparisons[-1],
            "topics": topics,
            "references": references,
        },
    )
    write("texts.json", texts)
    print(f"{len(papers)} papers")


def write(name: str, content: Any) -> None:
    text = json.dumps(content, ensure_ascii=False, indent=1) + "\n"
    (RESULT / name).write_text(text, encoding="utf-8")


def ask(episteme: TestClient, method: str, address: str, **more: Any) -> Any:
    reply = episteme.request(method, address, **more)
    if not reply.is_success:
        sys.exit(f"{method} {address}: {reply.status_code} {reply.text}")
    return reply.json()


def find_free_papers(words: str) -> dict[str, str]:
    """Search OpenAlex like Episteme does, but only for papers with a free licence."""
    free = "type:article,best_oa_location.license:cc-by,has_abstract:true,is_retracted:false"
    return _licences_of({"search": words, "filter": free, "per-page": 60})


def find_licences(openalex_ids: list[str]) -> dict[str, str]:
    if not openalex_ids:
        return {}
    wanted = f"openalex:{'|'.join(openalex_ids[:100])},has_abstract:true"
    return _licences_of({"filter": wanted, "per-page": 100, "sort": "cited_by_count:desc"})


def cited_by(openalex_id: str) -> list[str]:
    work = _openalex(f"/{openalex_id}", {"select": "referenced_works"})
    return [link.rsplit("/", 1)[-1] for link in work["referenced_works"]]


def _licences_of(query: dict[str, Any]) -> dict[str, str]:
    found = {}
    for work in _openalex("", {**query, "select": "id,locations"})["results"]:
        links = (str(one.get("landing_page_url")) for one in work["locations"])
        number = next((match[1] for link in links if (match := PMC_ID.search(link))), None)
        if number is None:
            continue
        reply = web.get(f"{PMC}/PMC{number}.1.json")
        code = reply.json().get("license_code") if reply.status_code == 200 else None
        if code in FREE_LICENCES:
            found[work["id"].rsplit("/", 1)[-1]] = code
    return found


def _openalex(path: str, query: dict[str, Any]) -> Any:
    """Ask OpenAlex, and wait when it is busy, as it often is without a key."""
    for wait in (5, 15, 45, 90, 0):
        reply = web.get(f"https://api.openalex.org/works{path}", params=query)
        if reply.status_code != 429 or not wait:
            break
        time.sleep(wait)
    reply.raise_for_status()
    return reply.json()


if __name__ == "__main__":
    main()
