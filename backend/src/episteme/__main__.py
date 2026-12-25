"""Start Episteme: `episteme` in a terminal runs main()."""

import os
import sys

import uvicorn
from sqlalchemy.exc import DatabaseError

from episteme.app import create_app
from episteme.config import get_database_path, get_pdf_folder
from episteme.database import create_database_engine, upgrade_database

# 127.0.0.1 means "this computer only". Other devices on the network cannot connect.
HOST = "127.0.0.1"
PORT = 8000
# How long running jobs may go on after Ctrl+C.
SECONDS_TO_FINISH = 3


def main() -> None:
    path = get_database_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    engine = create_database_engine(path)

    try:
        upgrade_database(engine)
    except DatabaseError as error:
        sys.exit(f"Episteme could not open its database at {path}\nReason: {error.orig}")

    print(f"Database: {path}")
    uvicorn.run(
        create_app(engine, get_pdf_folder()),
        host=HOST,
        port=PORT,
        timeout_graceful_shutdown=SECONDS_TO_FINISH,
    )
    # A job that waits for Gemini would keep the program open for minutes. Leaving in the middle of
    # one is safe: a job saves its result in one step at its end, or not at all.
    sys.stdout.flush()
    os._exit(0)


if __name__ == "__main__":
    main()
