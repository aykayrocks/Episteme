"""A stand-in for Google's Gemini, so tests are repeatable and use no allowance."""

import json
from typing import Any

import httpx2


class FakeGemini:
    """Remembers what it was asked. Each test sets what Gemini writes, or a refusal."""

    def __init__(self) -> None:
        self.requests: list[httpx2.Request] = []
        self.written: Any = {}
        # Refusals to give before (or instead of) the answer: a status and a text for each.
        self.refusals: list[tuple[int, str]] = []

    def __call__(self, request: httpx2.Request) -> httpx2.Response:
        self.requests.append(request)
        if self.refusals:
            status, text = self.refusals.pop(0)
            return httpx2.Response(status, text=text)
        parts = [{"text": "Let me think.", "thought": True}, {"text": json.dumps(self.written)}]
        return httpx2.Response(200, json={"candidates": [{"content": {"parts": parts}}]})

    def last_text(self) -> str:
        """The text of the paper, as Gemini got it."""
        body = json.loads(self.requests[-1].content)
        return str(body["contents"][0]["parts"][0]["text"])
