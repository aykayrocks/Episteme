"""Letting the user's own browser ask OpenAlex, so that each student has their own free searches.

OpenAlex gives every internet connection a small free allowance. If the website asked for
everybody, all students would share one. So when a search needs OpenAlex, the website stops and
answers with the address to ask. The browser asks there, and sends the same request again with what
OpenAlex said.

The rest of Episteme does not know about this. To openalex.py, it looks as if it had asked itself.
"""

import json
import zlib
from collections.abc import Awaitable, Callable, MutableMapping
from contextvars import ContextVar
from dataclasses import dataclass, field
from typing import Any

import httpx2
from fastapi import Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ValidationError

CONTENT_TYPE = "application/x-episteme-answers"
# A trend report needs about 1.3 MB, and 5 MB after unpacking.
LARGEST_BODY = 4_500_000
LARGEST_UNPACKED = 30_000_000
METHODS = {"GET", "POST", "PUT", "DELETE"}

Scope = MutableMapping[str, Any]
Message = MutableMapping[str, Any]
Receive = Callable[[], Awaitable[Message]]
Send = Callable[[Message], Awaitable[None]]


class AskInBrowser(Exception):
    """The browser has to ask OpenAlex first.

    This is no SourceError, because nothing went wrong, and nobody should catch it on the way.
    """


class Answer(BaseModel):
    address: str
    status: int
    text: str


class Repeated(BaseModel):
    """A request that the browser sends again, together with the answers it needs."""

    method: str
    body: str | None = None
    answers: list[Answer]


@dataclass
class Post:
    """What goes back and forth during one request."""

    answers: dict[str, Answer] = field(default_factory=dict)
    questions: list[str] = field(default_factory=list)


_POST: ContextVar[Post | None] = ContextVar("post", default=None)


class BrowserTransport(httpx2.BaseTransport):
    """Takes the place of the internet for openalex.py on the website."""

    def __init__(self, internet: httpx2.BaseTransport | None = None) -> None:
        self._internet = internet or httpx2.HTTPTransport()

    def handle_request(self, request: httpx2.Request) -> httpx2.Response:
        # Someone with a key has an allowance of their own, wherever the question comes from. And
        # OpenAlex charges nothing for looking up one paper, such as /works/W123.
        if "authorization" in request.headers or request.url.path != "/works":
            return self._internet.handle_request(request)
        post = _POST.get()
        if post is None:
            raise RuntimeError("Only a request from a browser can ask OpenAlex.")
        address = str(request.url)
        answer = post.answers.get(address)
        if answer is None:
            post.questions.append(address)
            raise AskInBrowser
        return httpx2.Response(answer.status, text=answer.text)

    def close(self) -> None:
        self._internet.close()


async def explain_questions(_: Request, __: Exception) -> JSONResponse:
    """Tell the browser what to ask. frontend/src/askOpenAlex.ts does the rest."""
    post = _POST.get()
    questions = list(dict.fromkeys(post.questions)) if post else []
    detail = {"code": "ask_openalex", "message": "Ask OpenAlex first.", "questions": questions}
    return JSONResponse({"detail": detail}, status_code=409)


class Unpacker:
    """Turns a request with answers back into the request that it repeats."""

    def __init__(self, app: Callable[[Scope, Receive, Send], Awaitable[None]]) -> None:
        self._app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self._app(scope, receive, send)
            return
        post = Post()
        _POST.set(post)
        headers = dict(scope["headers"])
        if scope["method"] != "POST" or headers.get(b"content-type") != CONTENT_TYPE.encode():
            await self._app(scope, receive, send)
            return
        repeated = await _read(receive, is_packed=headers.get(b"content-encoding") == b"gzip")
        if repeated is None:
            detail = {"code": "invalid", "message": "This request is too large or damaged."}
            await JSONResponse({"detail": detail}, status_code=422)(scope, receive, send)
            return
        post.answers = {one.address: one for one in repeated.answers}
        body = (repeated.body or "").encode()
        gone = {b"content-type", b"content-encoding", b"content-length"}
        new_headers = [one for one in scope["headers"] if one[0] not in gone]
        new_headers.append((b"content-length", str(len(body)).encode()))
        if body:
            new_headers.append((b"content-type", b"application/json"))
        is_sent = False

        async def receive_body() -> Message:
            nonlocal is_sent
            if is_sent:
                return await receive()
            is_sent = True
            return {"type": "http.request", "body": body, "more_body": False}

        inner = {**scope, "method": repeated.method, "headers": new_headers}
        await self._app(inner, receive_body, send)


async def _read(receive: Receive, *, is_packed: bool) -> Repeated | None:
    content = bytearray()
    while True:
        message = await receive()
        if message["type"] != "http.request":
            return None
        content += message.get("body", b"")
        if len(content) > LARGEST_BODY:
            return None
        if not message.get("more_body"):
            break
    try:
        unpacked = bytes(content)
        if is_packed:
            # A small file can hold a huge one, so there is a limit.
            machine = zlib.decompressobj(wbits=31)
            unpacked = machine.decompress(unpacked, LARGEST_UNPACKED)
            if not machine.eof:
                return None
        repeated = Repeated.model_validate(json.loads(unpacked))
    except (zlib.error, ValueError, ValidationError, RecursionError):
        return None
    is_right = repeated.method in METHODS and all(100 < a.status < 600 for a in repeated.answers)
    return repeated if is_right else None
