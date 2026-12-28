"""Who sends each request to the website, and what their browser keeps for them.

A browser keeps two kinds of cookies for us. One says whose browser it is. The others hold the
person's own keys. All are locked, so only the website can open them, and no script can read them.

Somebody who only searches gets a library too, which lasts a day. So searching and ticking papers
work in the same way for everybody, and stay when they sign in.
"""

import secrets
from collections.abc import Awaitable, Callable
from contextvars import ContextVar
from dataclasses import dataclass, field
from datetime import timedelta
from urllib.parse import urlsplit

from fastapi import Request, Response
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse
from sqlalchemy import Engine, delete, insert, select
from starlette.middleware.base import RequestResponseEndpoint

from episteme import keys
from episteme.drive import Drive
from episteme.google import Google
from episteme.lock import Lock
from episteme.models import LOCAL_USER, User, now

DAY = 24 * 60 * 60
SIGNED_IN_FOR = 30 * DAY
VISIT_FOR = DAY
KEY_FOR = 180 * DAY

# No user ever has this number. Its library is empty.
NOBODY = 0

# Browsers accept a name that starts like this only for this very website, and only over a safe
# connection.
WHO = "__Host-episteme"
KEY_NAMES = (keys.OPENALEX, keys.GEMINI, keys.GROQ)

# What a visitor may change without signing in. Everything else is refused, also what we add later.
OPEN_TO_ALL = ("/api/comparison-list", "/api/citations", "/api/papers/fields", "/api/sign-out")


@dataclass(frozen=True)
class Website:
    """What only the website has. A copy of Episteme on someone's own computer has none."""

    # Such as https://episteme.example, without a slash at the end.
    address: str
    google: Google
    lock: Lock
    drive: Drive
    # Google's window for picking a file asks for this. It is not a secret.
    picker_key: str
    # Where people can write to, an email address or a web address. The privacy page shows it.
    contact: str
    # The owner's own Gemini key for the free tries (see tries.py). None turns them off.
    free_key: str | None = None

    @property
    def host(self) -> str:
        return urlsplit(self.address).hostname or ""


@dataclass
class Visit:
    """One request, and the cookies that its reply will change."""

    user_id: int = NOBODY
    code: str = ""
    is_signed_in: bool = False
    keys: dict[str, str] = field(default_factory=dict)
    # The locked text and its seconds. None removes the cookie.
    cookies: dict[str, tuple[str, int] | None] = field(default_factory=dict)


_VISIT: ContextVar[Visit | None] = ContextVar("visit", default=None)


def visit_of(request: Request) -> Visit:
    visit: Visit = request.state.visit
    return visit


def user_of(request: Request) -> int:
    return visit_of(request).user_id


def current_user() -> int:
    visit = _VISIT.get()
    return visit.user_id if visit else NOBODY


def new_code() -> str:
    return secrets.token_urlsafe(32)


def key_cookie(name: str) -> str:
    return f"{WHO}-{name}"


class BrowserKeys:
    """Keeps each person's keys in their own browser. The website stores none."""

    def __init__(self, lock: Lock) -> None:
        self._lock = lock

    def read_key(self, name: str) -> str | None:
        visit = _VISIT.get()
        return visit.keys.get(name) if visit else None

    def save_key(self, name: str, key: str) -> None:
        visit = _VISIT.get()
        if visit is None or not visit.is_signed_in:
            raise PermissionError("Only someone who signed in has keys.")
        visit.keys[name] = key
        # The code ties the key to this account. In any other, or in none, the key does not open.
        locked = self._lock.close(name, {"code": visit.code, "key": key})
        visit.cookies[key_cookie(name)] = (locked, KEY_FOR)

    def delete_key(self, name: str) -> None:
        visit = _VISIT.get()
        if visit:
            visit.keys.pop(name, None)
            visit.cookies[key_cookie(name)] = None


def remember(visit: Visit, lock: Lock, user_id: int, code: str, *, is_signed_in: bool) -> None:
    """From now on, this browser belongs to this person."""
    visit.user_id, visit.code, visit.is_signed_in = user_id, code, is_signed_in
    seconds = SIGNED_IN_FOR if is_signed_in else VISIT_FOR
    visit.cookies[WHO] = (lock.close("who", code), seconds)


def make_doorkeeper(
    website: Website, engine: Engine
) -> Callable[[Request, RequestResponseEndpoint], Awaitable[Response]]:
    """Make the part that every request passes first. It finds out who it is, and stops visitors."""
    lock = website.lock

    def find(request: Request) -> Visit:
        visit = Visit()
        code = lock.open("who", request.cookies.get(WHO), SIGNED_IN_FOR)
        if not code:
            return visit
        with engine.connect() as connection:
            found = connection.execute(
                select(User.id, User.google_id).where(User.code == code)
            ).first()
        if found is None:
            return visit
        visit.user_id, visit.code, visit.is_signed_in = found.id, code, found.google_id is not None
        if visit.is_signed_in:
            for name in KEY_NAMES:
                inside = lock.open(name, request.cookies.get(key_cookie(name)), KEY_FOR)
                if inside and inside["code"] == code:
                    visit.keys[name] = inside["key"]
        return visit

    def add_visitor(visit: Visit) -> None:
        code = new_code()
        with engine.begin() as connection:
            forget_old_visitors = delete(User).where(
                User.google_id.is_(None),
                User.id != LOCAL_USER,
                # Later than their cookie, so nobody's library goes while they use it.
                User.joined_at < now() - timedelta(seconds=2 * VISIT_FOR),
            )
            connection.execute(forget_old_visitors)
            new = insert(User).values(code=code, joined_at=now()).returning(User.id)
            user_id = connection.execute(new).scalar_one()
        remember(visit, lock, user_id, code, is_signed_in=False)

    async def look_who_it_is(request: Request, call_next: RequestResponseEndpoint) -> Response:
        path = request.url.path
        if path == "/api/health":
            # It has to answer even if the database does not.
            return await call_next(request)
        visit = await run_in_threadpool(find, request)
        if not visit.is_signed_in and not _is_open(request.method, path):
            detail = {"code": "sign_in", "message": "Sign in with Google first. It is free."}
            return JSONResponse({"detail": detail}, status_code=401)
        if visit.user_id == NOBODY and path == "/api/search":
            await run_in_threadpool(add_visitor, visit)
        request.state.visit = visit
        _VISIT.set(visit)
        response = await call_next(request)
        # Nothing between us and the browser may keep a reply, because it is about one person.
        response.headers.setdefault("Cache-Control", "no-store")
        for name, cookie in visit.cookies.items():
            _set_cookie(response, name, cookie)
        return response

    return look_who_it_is


def _is_open(method: str, path: str) -> bool:
    if method in {"GET", "HEAD"}:
        return True
    return any(path == one or path.startswith(f"{one}/") for one in OPEN_TO_ALL)


def _set_cookie(response: Response, name: str, cookie: tuple[str, int] | None) -> None:
    text, seconds = cookie or ("", 0)
    response.set_cookie(
        name, text, max_age=seconds, path="/", secure=True, httponly=True, samesite="lax"
    )
