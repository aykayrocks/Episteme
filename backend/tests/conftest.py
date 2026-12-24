"""Shared set-up. pytest gives these to any test that names them as an argument."""

from collections.abc import Iterator
from pathlib import Path

import httpx2
import pytest
from fake_openalex import FakeOpenAlex
from fastapi.testclient import TestClient
from sqlalchemy import Engine

from episteme.app import create_app
from episteme.database import create_database_engine, upgrade_database
from episteme.openalex import OpenAlex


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
def website() -> FakeOpenAlex:
    return FakeOpenAlex()


@pytest.fixture
def client(engine: Engine, tmp_path: Path, website: FakeOpenAlex) -> Iterator[TestClient]:
    openalex = OpenAlex(lambda: "my-key", transport=httpx2.MockTransport(website))
    app = create_app(engine, tmp_path / "pdfs", openalex)
    with TestClient(app, base_url="http://127.0.0.1") as client:
        yield client
