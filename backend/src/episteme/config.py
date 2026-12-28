"""Where Episteme keeps its data."""

import os
from pathlib import Path

from platformdirs import user_data_path
from sqlalchemy import URL, make_url


def get_data_dir() -> Path:
    """Return the folder that holds the user's database and PDFs.

    Each operating system has its own place for app data. On Windows it is
    C:\\Users\\<name>\\AppData\\Local\\Episteme. Set EPISTEME_DATA_DIR to use another folder.
    """
    override = os.environ.get("EPISTEME_DATA_DIR")
    if override:
        return Path(override)
    return user_data_path("Episteme", appauthor=False)


def get_database_path() -> Path:
    return get_data_dir() / "episteme.db"


def get_database_place() -> Path | URL:
    """Return the file with the database, or the address of a PostgreSQL database.

    Only the website needs such an address, in EPISTEME_DATABASE_URL. It has a password in it.
    """
    address = os.environ.get("EPISTEME_DATABASE_URL")
    return make_url(address) if address else get_database_path()


def get_pdf_folder() -> Path:
    return get_data_dir() / "pdfs"
