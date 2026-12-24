"""Putting the parts of the backend together."""

from pathlib import Path

from fastapi import FastAPI
from sqlalchemy import Engine
from starlette.middleware.trustedhost import TrustedHostMiddleware

from episteme import health, keys, library, openalex_key, search, uploads
from episteme.openalex import OpenAlex


def create_app(engine: Engine, pdf_folder: Path, openalex: OpenAlex | None = None) -> FastAPI:
    """Build the app around the parts it is given, so tests can pass in stand-ins."""
    app = FastAPI(title="Episteme")
    app.state.engine = engine
    app.state.pdf_folder = pdf_folder
    app.state.openalex = openalex or OpenAlex(lambda: keys.read_key(keys.OPENALEX))

    # Refuse requests that arrive under any other name. Without this, a hostile website
    # could point its own address at this computer and read the replies.
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])

    app.include_router(health.router)
    app.include_router(search.router)
    app.include_router(uploads.router)
    app.include_router(library.router)
    app.include_router(openalex_key.router)
    return app
