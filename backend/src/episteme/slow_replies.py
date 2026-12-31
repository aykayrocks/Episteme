"""Keeping the replies to slow requests, so that the page can pick them up a second time.

Google's AI can need minutes. A connection on which nothing happens for that long often breaks on
its way through the internet. We then finish the work, but the reply gets lost. So on the website,
the page puts a ticket on each slow request: a random text. We keep the reply under that ticket for
a while, and the page asks for it. frontend/src/fetchSlowly.ts is the other half.

When a connection breaks, some browsers also send the same request again by themselves, and tell
nobody. The ticket is the same then, so we do not do the work, and ask Google, a second time.
"""

import logging
from collections.abc import Awaitable, Callable, MutableMapping
from datetime import timedelta
from re import fullmatch
from typing import Any

from fastapi import APIRouter, Request, Response
from fastapi.concurrency import run_in_threadpool
from sqlalchemy import delete, select, update
from sqlalchemy.exc import IntegrityError, SQLAlchemyError

from episteme.models import SlowReply, now
from episteme.people import Person, person_of

TICKET = "Episteme-Ticket"
# Says what we know about a ticket: "waiting", "done" or "unknown". A reply that is "done" is the
# lost one, with its own status. So the status alone cannot tell the page.
STATE = "Episteme-Reply"
KEEP_FOR = timedelta(hours=1)
PROBLEM = '{"detail":{"code":"unknown","message":"Something went wrong in Episteme. Try again."}}'

Scope = MutableMapping[str, Any]
Message = MutableMapping[str, Any]
Receive = Callable[[], Awaitable[Message]]
Send = Callable[[Message], Awaitable[None]]

log = logging.getLogger(__name__)
router = APIRouter()


@router.get("/api/replies/{ticket}")
def pick_up(ticket: str, request: Request) -> Response:
    return _find(person_of(request), ticket)


def _find(person: Person, ticket: str) -> Response:
    with person.session() as session:
        found = session.scalar(select(SlowReply).where(SlowReply.ticket == ticket))
        if found is None:
            return Response(status_code=404, headers={STATE: "unknown"})
        if found.status is None:
            return Response(status_code=202, headers={STATE: "waiting"})
        return Response(
            found.body, found.status, headers={STATE: "done"}, media_type="application/json"
        )


class ReplyKeeper:
    """Stands right around the endpoints, so it sees who sent a request and the finished reply."""

    def __init__(self, app: Callable[[Scope, Receive, Send], Awaitable[None]]) -> None:
        self._app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or scope["method"] != "POST":
            await self._app(scope, receive, send)
            return
        request = Request(scope)
        ticket = request.headers.get(TICKET, "")
        if not fullmatch(r"[\w-]{20,64}", ticket):
            await self._app(scope, receive, send)
            return
        person = person_of(request)
        if not await run_in_threadpool(_start, person, ticket):
            again = await run_in_threadpool(_find, person, ticket)
            await again(scope, receive, send)
            return
        status = 500
        body = bytearray()

        async def keep_and_send(message: Message) -> None:
            nonlocal status
            if message["type"] == "http.response.start":
                status = message["status"]
            elif message["type"] == "http.response.body":
                body.extend(message.get("body", b""))
                if not message.get("more_body"):
                    # Before sending, because the connection may be gone.
                    await run_in_threadpool(_finish, person, ticket, status, body.decode())
            await send(message)

        try:
            await self._app(scope, receive, keep_and_send)
        except Exception:
            await run_in_threadpool(_finish, person, ticket, 500, PROBLEM)
            raise


def _start(person: Person, ticket: str) -> bool:
    """Write the ticket down. False means that we have it already."""
    try:
        with person.engine.begin() as connection:
            is_old = SlowReply.started_at < now() - KEEP_FOR
            connection.execute(delete(SlowReply).where(is_old))
        with person.session() as session:
            session.add(SlowReply(ticket=ticket))
            session.commit()
    except IntegrityError:
        return False
    except SQLAlchemyError:
        # This is only a safety net. The request itself can still work.
        log.exception("Could not keep a ticket")
    return True


def _finish(person: Person, ticket: str, status: int, body: str) -> None:
    try:
        with person.session() as session:
            mine = update(SlowReply).where(SlowReply.ticket == ticket)
            session.execute(mine.values(status=status, body=body))
            session.commit()
    except SQLAlchemyError:
        log.exception("Could not keep a slow reply")
