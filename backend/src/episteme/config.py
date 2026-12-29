"""Where Episteme keeps its data, and what only the website needs."""

import os
from pathlib import Path

from platformdirs import user_data_path
from sqlalchemy import URL, make_url

from episteme.drive import Drive
from episteme.google import Google
from episteme.lock import Lock
from episteme.visits import Website


def _read(name: str) -> str:
    """A setting. Someone who pastes one easily adds a line break that they cannot see."""
    return os.environ.get(name, "").strip()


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
    address = _read("EPISTEME_DATABASE_URL")
    return make_url(address) if address else get_database_path()


def get_pdf_folder() -> Path:
    return get_data_dir() / "pdfs"


def read_website() -> Website | None:
    """Return what the website needs, or None on someone's own computer.

    EPISTEME_ADDRESS makes the difference. EPISTEME_LOCK is the secret that locks the cookies.
    Raises ValueError if something is missing or wrong. The message never says what a secret is.
    """
    address = _read("EPISTEME_ADDRESS").rstrip("/")
    if not address:
        return None
    if not address.startswith(("https://", "http://localhost")):
        raise ValueError("EPISTEME_ADDRESS has to start with https://")
    names = (
        "EPISTEME_CONTACT",
        "EPISTEME_GOOGLE_ID",
        "EPISTEME_GOOGLE_SECRET",
        "EPISTEME_GOOGLE_KEY",
        "EPISTEME_LOCK",
    )
    values = [_read(name) for name in names]
    missing = [name for name, value in zip(names, values, strict=True) if not value]
    if missing:
        raise ValueError(f"The website also needs {', '.join(missing)}")
    contact, google_id, google_secret, picker_key, secret = values
    try:
        lock = Lock(secret)
    except ValueError:
        raise ValueError("EPISTEME_LOCK is not a secret made by Fernet.generate_key()") from None
    google = Google(google_id, google_secret)
    free_key = _read("EPISTEME_FREE_KEY") or None
    return Website(address, google, lock, Drive(google, lock), picker_key, contact, free_key)
