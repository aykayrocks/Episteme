"""The free tries: a student can use the AI twice before adding a key of their own.

They use a key of the website's owner, on a Google project without a payment card. Google gives that
project a small allowance each day, so there is also a limit for the whole website.
"""

import logging
from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy import Engine, insert, select, update
from sqlalchemy.exc import IntegrityError

from episteme import keys
from episteme.errors import KeyMissing, LimitReached, explain, refuse
from episteme.gemini import Gemini
from episteme.keys import KeyPlace
from episteme.models import FreeRequests, User
from episteme.visits import Website, visit_of

MOST_TRIES = 2
MOST_REQUESTS = 40  # For the whole website, each day. One try takes one request, or a few.

# Google's free service may not be offered to people in these places: the countries of the European
# Economic Area with their far territories, Switzerland and the United Kingdom.
NOT_IN = frozenset(
    ("AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT")
    + ("LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE", "IS", "LI", "NO")
    + ("CH", "GB", "AX", "GF", "GP", "MQ", "RE", "YT", "MF")
)

OVER = "Today’s free tries are used up. Come back tomorrow, or add your own free key."
USED = f"You have used your {MOST_TRIES} free tries. Add your own free Gemini key to go on."

log = logging.getLogger(__name__)
router = APIRouter(prefix="/api/tries")


@dataclass(frozen=True)
class FreeTry:
    engine: Engine
    key: str


_TRY: ContextVar[FreeTry | None] = ContextVar("free_try", default=None)


def find_key(place: KeyPlace) -> str | None:
    """The person's own key, or the owner's key during a free try."""
    if own := place.read_key(keys.GEMINI):
        return own
    free = _TRY.get()
    return free.key if free else None


def count_request() -> None:
    """Called before each question to Gemini. Raises LimitReached if the day's limit is reached."""
    free = _TRY.get()
    if free is None:
        return  # Someone's own key has an allowance of its own.
    today = _today()
    with free.engine.begin() as connection:
        one_more = (
            update(FreeRequests)
            .where(FreeRequests.day == today, FreeRequests.count < MOST_REQUESTS)
            .values(count=FreeRequests.count + 1)
        )
        if connection.execute(one_more).rowcount:
            return
    try:
        with free.engine.begin() as connection:
            connection.execute(insert(FreeRequests).values(day=today, count=1))
    except IntegrityError:
        # Today has a row already. Someone else may have made it a moment ago.
        with free.engine.begin() as connection:
            if not connection.execute(one_more).rowcount:
                raise LimitReached(OVER) from None


def tries_left(request: Request) -> int:
    """How many tries this person can still use. 0 for someone who has a key and needs none.

    A visitor hears how many they would get after signing in.
    """
    website: Website | None = request.app.state.website
    if website is None or website.free_key is None:
        return 0
    if request.app.state.keys.read_key(keys.GEMINI) or not _is_allowed_here(request):
        return 0
    if not visit_of(request).is_signed_in:
        return MOST_TRIES
    return max(0, MOST_TRIES - _read_person(request)[0])


def check_access(request: Request, *, may_try: bool) -> bool:
    """Make sure that the person can use the AI. True if that will take one of their free tries.

    This comes first, so that nobody waits for a download and then hears that they need a key.
    """
    website: Website | None = request.app.state.website
    gemini: Gemini = request.app.state.gemini
    try:
        gemini.get_key()
        return False
    except KeyMissing as error:
        is_on = website is not None and website.free_key is not None and _is_allowed_here(request)
        if not is_on or not may_try:
            raise explain(error) from error
    used, knows_rules = _read_person(request)
    if used >= MOST_TRIES:
        raise refuse(400, "tries_used", USED)
    if not knows_rules:
        raise refuse(409, "try_rules", "Read the rules for a free try first.")
    if _count_today(request.app.state.engine) >= MOST_REQUESTS:
        raise refuse(429, "tries_over", OVER)
    return True


@contextmanager
def free_try(request: Request, *, is_try: bool) -> Iterator[None]:
    """Use the owner's key inside this block. A try that gives no answer does not count."""
    if not is_try:
        yield
        return
    engine: Engine = request.app.state.engine
    website: Website = request.app.state.website
    assert website.free_key
    person = User.id == visit_of(request).user_id
    # Two tabs at the same moment cannot use the last try twice.
    with engine.begin() as connection:
        take = update(User).where(person, User.tries_used < MOST_TRIES)
        if not connection.execute(take.values(tries_used=User.tries_used + 1)).rowcount:
            raise refuse(400, "tries_used", USED)
    token = _TRY.set(FreeTry(engine, website.free_key))
    try:
        yield
    except BaseException as error:
        with engine.begin() as connection:
            connection.execute(update(User).where(person).values(tries_used=User.tries_used - 1))
        if isinstance(error, HTTPException) and isinstance(error.detail, dict):
            code = error.detail.get("code")
            if code == "key_refused":
                log.error("Google did not accept the key for the free tries.")
            if code in {"key_refused", "limit_reached"}:
                # The person cannot do anything about the owner's key.
                raise refuse(429, "tries_over", OVER) from error
        raise
    finally:
        _TRY.reset(token)


class Rules(BaseModel):
    is_adult: bool


@router.put("/rules", status_code=204)
def accept_rules(rules: Rules, request: Request) -> None:
    """Remember that this person is 18 or older, and has read what happens to the text."""
    if not rules.is_adult:
        raise refuse(422, "not_adult", "Google’s rules allow this only from the age of 18.")
    engine: Engine = request.app.state.engine
    with engine.begin() as connection:
        person = update(User).where(User.id == visit_of(request).user_id)
        connection.execute(person.values(knows_try_rules=True))


def _read_person(request: Request) -> tuple[int, bool]:
    engine: Engine = request.app.state.engine
    with engine.connect() as connection:
        found = select(User.tries_used, User.knows_try_rules)
        row = connection.execute(found.where(User.id == visit_of(request).user_id)).one()
    return row.tries_used, row.knows_try_rules


def _is_allowed_here(request: Request) -> bool:
    """Vercel says in this header where a visitor is. If we cannot tell, there are no free tries."""
    country = request.headers.get("x-vercel-ip-country", "")
    return bool(country) and country.upper() not in NOT_IN


def _count_today(engine: Engine) -> int:
    with engine.connect() as connection:
        found = select(FreeRequests.count).where(FreeRequests.day == _today())
        return connection.execute(found).scalar_one_or_none() or 0


def _today() -> date:
    """Google's day, which starts at midnight in California. In summer this is an hour late."""
    return (datetime.now(UTC) - timedelta(hours=8)).date()
