"""Start Episteme: `episteme` in a terminal runs main()."""

import sys

import uvicorn
from sqlalchemy.exc import DatabaseError

from episteme.app import create_app
from episteme.config import get_database_path, get_pdf_folder
from episteme.database import create_database_engine, upgrade_database

# 127.0.0.1 means "this computer only". Other devices on the network cannot connect.
HOST = "127.0.0.1"
PORT = 8000


def main() -> None:
    path = get_database_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    engine = create_database_engine(path)

    try:
        upgrade_database(engine)
    except DatabaseError as error:
        sys.exit(f"Episteme could not open its database at {path}\nReason: {error.orig}")

    print(f"Database: {path}")
    uvicorn.run(create_app(engine, get_pdf_folder()), host=HOST, port=PORT)


if __name__ == "__main__":
    main()
