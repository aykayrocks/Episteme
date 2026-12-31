"""Putting the parts of the backend together."""

from collections.abc import Callable
from pathlib import Path

from fastapi import FastAPI, Request, Response
from fastapi.responses import JSONResponse
from sqlalchemy import Engine
from starlette.middleware.base import RequestResponseEndpoint
from starlette.middleware.trustedhost import TrustedHostMiddleware

from episteme import (
    accounts,
    citations,
    compare,
    compare_list,
    full_text,
    gaps,
    health,
    keys,
    library,
    profile,
    search,
    settings,
    slow_replies,
    trends,
    tries,
    upload_pieces,
    uploads,
    user_keys,
)
from episteme.europepmc import EuropePMC
from episteme.full_text import FullText
from episteme.gemini import Gemini
from episteme.groq import Groq
from episteme.models import LOCAL_USER
from episteme.openalex import OpenAlex
from episteme.people import Person
from episteme.relay import AskInBrowser, BrowserTransport, Unpacker, explain_questions
from episteme.visits import BrowserKeys, Website, current_user, make_doorkeeper, user_of


async def refuse_other_websites(request: Request, call_next: RequestResponseEndpoint) -> Response:
    """Refuse a change or a search that another website asks for behind the user's back.

    Such a website cannot read our reply, but the request alone could send a PDF to Google or use
    up the user's allowance. Browsers say in this header where a request comes from, and a website
    cannot change it. Opening a plain link to Episteme is harmless, so that stays possible.
    """
    came_from = request.headers.get("sec-fetch-site", "none")
    is_link = request.method == "GET" and request.headers.get("sec-fetch-mode") == "navigate"
    if came_from not in {"same-origin", "none"} and not is_link:
        detail = {"code": "other_website", "message": "Another website may not use Episteme."}
        return JSONResponse({"detail": detail}, status_code=403)
    return await call_next(request)


def create_app(
    engine: Engine,
    pdf_folder: Path,
    openalex: OpenAlex | None = None,
    gemini: Gemini | None = None,
    paper_finder: FullText | None = None,
    groq: Groq | None = None,
    europepmc: EuropePMC | None = None,
    who: Callable[[Request], int] = lambda _: LOCAL_USER,
    website: Website | None = None,
) -> FastAPI:
    """Build the app around the parts it is given, so tests can pass in stand-ins.

    who tells which user sent a request. On your own computer, that is always the same one. The
    website looks at who has signed in, and at their own keys.
    """
    app = FastAPI(title="Episteme")
    app.state.engine = engine
    app.state.pdf_folder = pdf_folder
    app.state.website = website
    app.state.who = user_of if website else who
    key_place: keys.KeyPlace = BrowserKeys(website.lock) if website else keys
    app.state.keys = key_place
    app.state.openalex = openalex or OpenAlex(
        lambda: key_place.read_key(keys.OPENALEX),
        transport=BrowserTransport() if website else None,
    )

    def is_groq_on() -> bool:
        user = current_user() if website else LOCAL_USER
        return settings.is_groq_on(Person(user, engine, pdf_folder))

    app.state.groq = groq or Groq(lambda: key_place.read_key(keys.GROQ), is_on=is_groq_on)
    app.state.europepmc = europepmc or EuropePMC()
    app.state.gemini = gemini or Gemini(
        lambda: tries.find_key(key_place),
        groq=app.state.groq,
        before_asking=tries.count_request,
    )
    app.state.full_text = paper_finder or FullText(app.state.openalex)

    # The part that is added last looks at a request first.
    if website:
        app.add_middleware(slow_replies.ReplyKeeper)
        app.middleware("http")(make_doorkeeper(website, engine))
        # The doorkeeper has to see the request that the browser repeats, and not its envelope.
        app.add_middleware(Unpacker)
        app.add_exception_handler(AskInBrowser, explain_questions)

    # Refuse requests that arrive under any other name. Without this, a hostile website
    # could point its own address at this computer and read the replies.
    names = [website.host] if website else ["127.0.0.1", "localhost"]
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=names)
    app.middleware("http")(refuse_other_websites)

    app.include_router(health.router)
    app.include_router(accounts.about)
    if website:
        app.include_router(accounts.router)
        app.include_router(upload_pieces.router)
        app.include_router(tries.router)
        app.include_router(slow_replies.router)
    else:
        app.include_router(uploads.laptop)
    app.include_router(search.router)
    app.include_router(uploads.router)
    app.include_router(full_text.router)
    app.include_router(library.router)
    app.include_router(citations.router)
    app.include_router(profile.router)
    app.include_router(compare.router)
    app.include_router(compare_list.router)
    app.include_router(gaps.router)
    app.include_router(trends.router)
    app.include_router(user_keys.router)
    app.include_router(settings.router)
    return app
