"""A stand-in for the OpenAlex website, so tests are repeatable and cost nothing."""

import json
from collections.abc import Callable
from pathlib import Path

import httpx2

RECORDED = json.loads((Path(__file__).parent / "data" / "openalex_search.json").read_text("utf-8"))


class FakeOpenAlex:
    """Remembers what it was asked. Each test can change the answer."""

    def __init__(self) -> None:
        self.requests: list[httpx2.Request] = []
        self.answer: Callable[[], httpx2.Response] = lambda: httpx2.Response(200, json=RECORDED)

    def __call__(self, request: httpx2.Request) -> httpx2.Response:
        self.requests.append(request)
        return self.answer()
