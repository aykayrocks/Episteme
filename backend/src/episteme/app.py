"""Putting the parts of the backend together."""

from pathlib import Path

from fastapi import FastAPI
from sqlalchemy import Engine
from starlette.middleware.trustedhost import TrustedHostMiddleware

from episteme import compare, health, keys, library, profile, search, uploads, user_keys
from episteme.gemini import Gemini
from episteme.openalex import OpenAlex


def create_app(
    engine: Engine,
    pdf_folder: Path,
    openalex: OpenAlex | None = None,
    gemini: Gemini | None = None,
) -> FastAPI:
    """Build the app around the parts it is given, so tests can pass in stand-ins."""
    app = FastAPI(title="Episteme")
    app.state.engine = engine
    app.state.pdf_folder = pdf_folder
    app.state.openalex = openalex or OpenAlex(lambda: keys.read_key(keys.OPENALEX))
    app.state.gemini = gemini or Gemini(lambda: keys.read_key(keys.GEMINI))

    # Refuse requests that arrive under any other name. Without this, a hostile website
    # could point its own address at this computer and read the replies.
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])

    app.include_router(health.router)
    app.include_router(search.router)
    app.include_router(uploads.router)
    app.include_router(library.router)
    app.include_router(profile.router)
    app.include_router(compare.router)
    app.include_router(user_keys.router)
    return app
