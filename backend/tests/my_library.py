"""Look straight into the library of the user of this computer, without going through the page."""

from pathlib import Path

from sqlalchemy import Engine
from sqlalchemy.orm import Session

from episteme.models import LOCAL_USER
from episteme.people import Person


def me(engine: Engine) -> Person:
    return Person(LOCAL_USER, engine, Path("unused"))


def open_library(engine: Engine) -> Session:
    return me(engine).session()
