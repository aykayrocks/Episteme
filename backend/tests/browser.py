"""A stand-in for a student's browser. Like the page, it asks OpenAlex when the website says so."""

import gzip
import json
from typing import Any

import httpx2
from fake_openalex import FakeOpenAlex
from fastapi import FastAPI
from fastapi.testclient import TestClient

from episteme.relay import CONTENT_TYPE

ADDRESS = "https://episteme.example"


class Browser(TestClient):
    def __init__(self, app: FastAPI, openalex: FakeOpenAlex) -> None:
        super().__init__(app, base_url=ADDRESS, follow_redirects=False)
        self._openalex = httpx2.Client(transport=httpx2.MockTransport(openalex))
        self.rounds: list[int] = []  # How many questions the website had each time.

    def request(self, method: str, url: Any, **options: Any) -> httpx2.Response:
        reply = super().request(method, url, **options)
        answers: list[dict[str, Any]] = []
        while questions := _read_questions(reply):
            assert len(answers) + len(questions) < 60, "The website asks forever."
            self.rounds.append(len(questions))
            for address in questions:
                found = self._openalex.get(address)
                answers.append(
                    {"address": address, "status": found.status_code, "text": found.text}
                )
            body = json.dumps(options["json"]) if options.get("json") is not None else None
            packed = {"method": method.upper(), "body": body, "answers": answers}
            reply = super().request(
                "POST",
                url,
                params=options.get("params"),
                content=gzip.compress(json.dumps(packed).encode()),
                headers={
                    **(options.get("headers") or {}),
                    "content-type": CONTENT_TYPE,
                    "content-encoding": "gzip",
                },
            )
        return reply


def _read_questions(reply: httpx2.Response) -> list[str]:
    if reply.status_code != 409:
        return []
    questions: list[str] = reply.json()["detail"].get("questions", [])
    return questions
