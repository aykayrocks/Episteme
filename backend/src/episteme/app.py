"""Putting the parts of the backend together."""

from collections.abc import Callable
from pathlib import Path

from fastapi import FastAPI, Request, Response
from fastapi.responses import JSONResponse
from sqlalchemy import Engine
from starlette.middleware.base import RequestResponseEndpoint
from starlette.middleware.trustedhost import TrustedHostMiddleware

from episteme import (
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
    trends,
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
) -> FastAPI:
    """Build the app around the parts it is given, so tests can pass in stand-ins.

    who tells which user sent a request. On your own computer, that is always the same one. The
    website will look at who has signed in.
    """
    app = FastAPI(title="Episteme")
    app.state.engine = engine
    app.state.pdf_folder = pdf_folder
    app.state.who = who
    app.state.openalex = openalex or OpenAlex(lambda: keys.read_key(keys.OPENALEX))
    # The keys, and so this switch, still belong to the computer and not to a person.
    local_user = Person(LOCAL_USER, engine, pdf_folder)
    app.state.groq = groq or Groq(
        lambda: keys.read_key(keys.GROQ), is_on=lambda: settings.is_groq_on(local_user)
    )
    app.state.europepmc = europepmc or EuropePMC()
    app.state.gemini = gemini or Gemini(lambda: keys.read_key(keys.GEMINI), groq=app.state.groq)
    app.state.full_text = paper_finder or FullText(app.state.openalex)

    # Refuse requests that arrive under any other name. Without this, a hostile website
    # could point its own address at this computer and read the replies.
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])
    app.middleware("http")(refuse_other_websites)

    app.include_router(health.router)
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
