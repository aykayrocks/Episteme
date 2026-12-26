"""Shared set-up. pytest gives these to any test that names them as an argument."""

from collections.abc import Callable, Iterator
from pathlib import Path

import httpx2
import pytest
from fake_europepmc import FakeEuropePMC
from fake_gemini import FakeGemini
from fake_internet import FakeInternet
from fake_openalex import FakeOpenAlex
from fastapi.testclient import TestClient
from sqlalchemy import Engine

from episteme.app import create_app
from episteme.database import create_database_engine, upgrade_database
from episteme.europepmc import EuropePMC
from episteme.full_text import FullText
from episteme.gemini import Gemini
from episteme.groq import Groq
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
def europepmc() -> FakeEuropePMC:
    return FakeEuropePMC()


@pytest.fixture
def google() -> FakeGemini:
    return FakeGemini()


@pytest.fixture
def internet() -> FakeInternet:
    return FakeInternet()


@pytest.fixture
def make_client(
    engine: Engine,
    tmp_path: Path,
    website: FakeOpenAlex,
    google: FakeGemini,
    internet: FakeInternet,
    europepmc: FakeEuropePMC,
) -> Callable[[str | None], TestClient]:
    """Start the backend with this Gemini key, or without one."""

    def make(gemini_key: str | None) -> TestClient:
        openalex = OpenAlex(lambda: "my-key", transport=httpx2.MockTransport(website))
        openalex.wait = 0
        gemini = Gemini(lambda: gemini_key, transport=httpx2.MockTransport(google))
        gemini.wait = 0
        full_text = FullText(openalex, transport=httpx2.MockTransport(internet))
        app = create_app(
            engine,
            tmp_path / "pdfs",
            openalex,
            gemini,
            full_text,
            Groq(lambda: None),
            EuropePMC(transport=httpx2.MockTransport(europepmc)),
        )
        return TestClient(app, base_url="http://127.0.0.1")

    return make


@pytest.fixture
def client(make_client: Callable[[str | None], TestClient]) -> Iterator[TestClient]:
    with make_client("my-gemini-key") as client:
        yield client
