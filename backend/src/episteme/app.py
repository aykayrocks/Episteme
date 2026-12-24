"""Putting the parts of the backend together."""

from fastapi import FastAPI
from sqlalchemy import Engine
from starlette.middleware.trustedhost import TrustedHostMiddleware

from episteme import health


def create_app(engine: Engine) -> FastAPI:
    """Build the app around the database it is given, so tests can pass in a temporary one."""
    app = FastAPI(title="Episteme")
    app.state.engine = engine

    # Refuse requests that arrive under any other name. Without this, a hostile website
    # could point its own address at this computer and read the replies.
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])

    app.include_router(health.router)
    return app
