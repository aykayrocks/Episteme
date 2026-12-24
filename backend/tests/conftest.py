"""Shared set-up. pytest gives these to any test that names them as an argument."""

from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine

from episteme.app import create_app
from episteme.database import create_database_engine, upgrade_database


@pytest.fixture
def database_path(tmp_path: Path) -> Path:
    """A new temporary file for each test, so tests never touch real data."""
    return tmp_path / "test.db"


@pytest.fixture
def engine(database_path: Path) -> Engine:
    engine = create_database_engine(database_path)
    upgrade_database(engine)
    return engine


@pytest.fixture
def client(engine: Engine) -> Iterator[TestClient]:
    with TestClient(create_app(engine), base_url="http://127.0.0.1") as client:
        yield client
