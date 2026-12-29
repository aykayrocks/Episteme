"""Starting Episteme as a website. On someone's own computer, __main__.py does this instead.

`python -m episteme.online` prepares the database. That happens once for each new version, before
people can use it.
"""

import logging
from pathlib import Path

from fastapi import FastAPI
from sqlalchemy import URL

from episteme.app import create_app
from episteme.config import get_database_place, get_pdf_folder, read_website
from episteme.database import create_database_engine, upgrade_database


def make_app() -> FastAPI:
    # These packages can write whole addresses to the log, with a key in them.
    for name in ("httpx2", "httpcore2"):
        logging.getLogger(name).setLevel(logging.WARNING)
    website = read_website()
    if website is None:
        raise ValueError("EPISTEME_ADDRESS is missing, so this is not a website")
    # Nothing goes into the folder for PDFs. The website keeps only their text (see files.py).
    return create_app(create_database_engine(_get_place()), get_pdf_folder(), website=website)


def _get_place() -> URL:
    place = get_database_place()
    if isinstance(place, Path):
        # A host forgets its files, and everybody's library would be gone with them.
        raise ValueError("EPISTEME_DATABASE_URL is missing")
    return place


if __name__ == "__main__":
    upgrade_database(create_database_engine(_get_place()))
    print("The database is ready.")
