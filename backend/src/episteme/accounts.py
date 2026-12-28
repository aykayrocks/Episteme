"""Signing in with Google, signing out, and leaving for good."""

import logging
import re
import secrets
from typing import Annotated, Literal

from fastapi import APIRouter, Query, Request
from fastapi.responses import RedirectResponse
from pydantic import BaseModel
from sqlalchemy import Connection, Engine, delete, func, insert, select, update
from sqlalchemy.exc import IntegrityError

from episteme.compare_list import MOST_PAPERS
from episteme.google import SignInFailed, Welcome
from episteme.lock import Lock
from episteme.models import Paper, User, now
from episteme.people import person_of
from episteme.tries import tries_left
from episteme.visits import (
    KEY_NAMES,
    WHO,
    Visit,
    Website,
    key_cookie,
    new_code,
    remember,
    visit_of,
)

# What a browser remembers while its user is at Google.
TRIP = f"{WHO}-trip"
TRIP_FOR = 15 * 60
# A page of Episteme, such as #question or #paper/12 or #pdf/12/3. Never another website.
PLACE = re.compile(r"#[a-z-]{0,30}(/\d{1,12}){0,2}")

log = logging.getLogger(__name__)

# Every copy of Episteme has this address. The other ones are only for the website.
about = APIRouter()
router = APIRouter()


class Account(BaseModel):
    # False on someone's own computer, where nobody needs to sign in.
    is_online: bool
    is_signed_in: bool = False
    name: str = ""
    email: str = ""
    has_drive: bool = False
    # Where people can write to about the website.
    contact: str = ""
    # How often they can still use the AI without a key of their own.
    tries_left: int = 0


class Goodbye(BaseModel):
    # False if Google may still list Episteme among the apps that this person connected.
    is_google_done: bool


@about.get("/api/account")
def get_account(request: Request) -> Account:
    website: Website | None = request.app.state.website
    if website is None:
        return Account(is_online=False)
    visit = visit_of(request)
    if not visit.is_signed_in:
        return Account(is_online=True, contact=website.contact, tries_left=tries_left(request))
    engine: Engine = request.app.state.engine
    with engine.connect() as connection:
        row = connection.execute(
            select(User.name, User.email, User.drive_permission).where(User.id == visit.user_id)
        ).one()
    return Account(
        is_online=True,
        is_signed_in=True,
        name=row.name or "",
        email=row.email or "",
        has_drive=row.drive_permission is not None,
        contact=website.contact,
        tries_left=tries_left(request),
    )


@router.get("/api/sign-in")
def go_to_google(
    request: Request,
    back: Annotated[str, Query(max_length=60)] = "",
    to: Literal["sign_in", "connect_drive"] = "sign_in",
) -> RedirectResponse:
    """Send the browser to Google, and remember where the person was."""
    website: Website = request.app.state.website
    visit = visit_of(request)
    connects = to == "connect_drive" and visit.is_signed_in
    google_id = _read_google_id(request.app.state.engine, visit) if connects else None
    state, nonce, verifier = (secrets.token_urlsafe(48) for _ in range(3))
    trip = {
        "state": state,
        "nonce": nonce,
        "verifier": verifier,
        "back": back if PLACE.fullmatch(back) else "#",
        # Only this person may come back. None means that anybody may sign in.
        "google_id": google_id,
    }
    visit.cookies[TRIP] = (website.lock.close("trip", trip), TRIP_FOR)
    address = website.google.sign_in_address(
        _come_back_to(website), state, nonce, verifier, google_id
    )
    return RedirectResponse(address, status_code=303)


@router.get("/api/sign-in/done")
def come_back(request: Request, code: str = "", state: str = "") -> RedirectResponse:
    """Google sends the browser here, with a code if the person agreed."""
    website: Website = request.app.state.website
    visit = visit_of(request)
    trip = website.lock.open("trip", request.cookies.get(TRIP), TRIP_FOR)
    visit.cookies[TRIP] = None
    # Without this check, another website could sign someone in to an account that is not theirs.
    if not trip or not secrets.compare_digest(trip["state"].encode(), state.encode()):
        return _show(website, "#sign-in/failed")
    if not code:
        return _show(website, "#settings" if trip["google_id"] else "#sign-in/cancelled")
    try:
        welcome = website.google.finish(
            code, _come_back_to(website), trip["nonce"], trip["verifier"]
        )
    except SignInFailed as problem:
        log.warning("Signing in failed: %s", problem)
        return _show(website, "#sign-in/failed")
    if trip["google_id"] not in (None, welcome.google_id):
        return _show(website, "#settings/other-account")

    engine: Engine = request.app.state.engine
    try:
        is_new = _let_in(engine, website.lock, visit, welcome)
    except IntegrityError:
        # The same person came in twice at the same moment. Now the account is there.
        is_new = _let_in(engine, website.lock, visit, welcome)
    back = trip["back"]
    # Someone who had an account keeps its papers, so the number in the address is of no use.
    is_lost = "/" in back and not is_new and trip["google_id"] is None
    return _show(website, "#question" if is_lost else back)


@router.post("/api/sign-out", status_code=204)
def sign_out(request: Request) -> None:
    """Forget whose browser this is. The keys stay, but open only for the same person."""
    visit_of(request).cookies[WHO] = None


@router.delete("/api/account")
def delete_account(request: Request) -> Goodbye:
    """Delete the account and everything in it. Files in Google Drive stay."""
    website: Website = request.app.state.website
    visit = visit_of(request)
    person = person_of(request)
    with person.engine.begin() as connection:
        found = select(User.drive_permission).where(User.id == person.id)
        locked = connection.execute(found).scalar_one_or_none()
        # The database then deletes all that this person owns.
        connection.execute(delete(User).where(User.id == person.id))
    for name in (WHO, *map(key_cookie, KEY_NAMES)):
        visit.cookies[name] = None
    permission = website.lock.open("drive", locked)
    return Goodbye(is_google_done=bool(permission and website.google.take_back(permission)))


def _let_in(engine: Engine, lock: Lock, visit: Visit, welcome: Welcome) -> bool:
    """Open the account of this person, or make it. True if it is new."""
    details: dict[str, str | None] = {"name": welcome.name, "email": welcome.email}
    if not welcome.has_drive:
        details["drive_permission"] = None
    elif welcome.drive_permission:
        details["drive_permission"] = lock.close("drive", welcome.drive_permission)
    # Otherwise the permission that we have still works.

    is_visitor = bool(visit.user_id) and not visit.is_signed_in
    with engine.begin() as connection:
        known = connection.execute(
            select(User.id, User.code).where(User.google_id == welcome.google_id)
        ).first()
        if known:
            user_id, code = known.id, known.code
            connection.execute(update(User).where(User.id == user_id).values(details))
            if is_visitor:
                _bring_along(connection, visit.user_id, user_id)
                connection.execute(delete(User).where(User.id == visit.user_id))
        else:
            code = new_code()
            details |= {"google_id": welcome.google_id, "code": code}
            user_id = 0
            if is_visitor:
                # What they searched and ticked is now theirs to keep. The code is new, in case
                # somebody else knew the old one.
                adopted = (
                    update(User)
                    .where(User.id == visit.user_id, User.google_id.is_(None))
                    .values({**details, "joined_at": now()})
                    .returning(User.id)
                )
                user_id = connection.execute(adopted).scalar_one_or_none() or 0
            if not user_id:
                new = insert(User).values({**details, "joined_at": now()}).returning(User.id)
                user_id = connection.execute(new).scalar_one()
    remember(visit, lock, user_id, code, is_signed_in=True)
    return known is None


def _bring_along(connection: Connection, visitor: int, account: int) -> None:
    """Move the papers that a visitor ticked to the comparison list of their account."""
    is_listed = Paper.listed_at.is_not(None)
    full = select(func.count()).select_from(Paper).where(Paper.owner_id == account, is_listed)
    room = MOST_PAPERS - connection.execute(full).scalar_one()
    ticked = connection.execute(
        select(Paper.id, Paper.openalex_id, Paper.listed_at)
        .where(Paper.owner_id == visitor, is_listed)
        .order_by(Paper.listed_at, Paper.id)
    ).all()
    for paper in ticked:
        same = connection.execute(
            select(Paper.id, Paper.listed_at).where(
                Paper.owner_id == account, Paper.openalex_id == paper.openalex_id
            )
        ).first()
        if room <= 0 or (same and same.listed_at):
            continue
        room -= 1
        if same:
            change = update(Paper).where(Paper.id == same.id).values(listed_at=paper.listed_at)
        else:
            change = update(Paper).where(Paper.id == paper.id).values(owner_id=account)
        connection.execute(change)


def _read_google_id(engine: Engine, visit: Visit) -> str | None:
    with engine.connect() as connection:
        found = select(User.google_id).where(User.id == visit.user_id)
        return connection.execute(found).scalar_one_or_none()


def _come_back_to(website: Website) -> str:
    return f"{website.address}/api/sign-in/done"


def _show(website: Website, place: str) -> RedirectResponse:
    return RedirectResponse(f"{website.address}/{place}", status_code=303)
