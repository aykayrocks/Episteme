"""Start Episteme: `episteme` in a terminal runs main()."""

import copy
import os
import sys
from pathlib import Path
from typing import Any

import uvicorn
from sqlalchemy.exc import DatabaseError
from uvicorn.config import LOGGING_CONFIG

from episteme.app import create_app
from episteme.config import get_database_place, get_pdf_folder, read_website
from episteme.database import create_database_engine, upgrade_database

# 127.0.0.1 means "this computer only". Other devices on the network cannot connect.
HOST = "127.0.0.1"
PORT = 8000
# How long running jobs may go on after Ctrl+C.
SECONDS_TO_FINISH = 3


def log_settings() -> dict[str, Any]:
    """The web server's own log settings, plus the time on each line and our own messages."""
    settings = copy.deepcopy(LOGGING_CONFIG)
    for style in settings["formatters"].values():
        style["fmt"] = f"%(asctime)s {style['fmt']}"
    # Only our own: the messages of other packages can hold whole addresses, with a key in them.
    settings["loggers"]["episteme"] = {"handlers": ["default"], "level": "INFO", "propagate": False}
    return settings


def main() -> None:
    try:
        website = read_website()
    except ValueError as error:
        sys.exit(f"Episteme could not start as a website. {error}")
    place = get_database_place()
    if isinstance(place, Path):
        place.parent.mkdir(parents=True, exist_ok=True)
    engine = create_database_engine(place)

    try:
        upgrade_database(engine)
    except DatabaseError as error:
        sys.exit(f"Episteme could not open its database at {place}\nReason: {error.orig}")

    print(f"Database: {place}")
    uvicorn.run(
        create_app(engine, get_pdf_folder(), website=website),
        host=HOST,
        port=PORT,
        log_config=log_settings(),
        timeout_graceful_shutdown=SECONDS_TO_FINISH,
    )
    # A job that waits for Gemini would keep the program open for minutes. Leaving in the middle of
    # one is safe: a job saves its result in one step at its end, or not at all.
    sys.stdout.flush()
    os._exit(0)


if __name__ == "__main__":
    main()
