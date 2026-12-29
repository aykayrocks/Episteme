"""Shared set-up. pytest gives these to any test that names them as an argument."""

import os
import shutil
from collections.abc import Callable, Iterator
from pathlib import Path
from uuid import uuid4

import httpx2
import pytest
from fake_europepmc import FakeEuropePMC
from fake_gemini import FakeGemini
from fake_internet import FakeInternet
from fake_openalex import FakeOpenAlex
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, make_url, text

from episteme.app import create_app
from episteme.database import create_database_engine, upgrade_database
from episteme.europepmc import EuropePMC
from episteme.full_text import FullText
from episteme.gemini import Gemini
from episteme.groq import Groq
from episteme.openalex import OpenAlex

# Set this to run the same tests on PostgreSQL, which the website uses.
ONLINE_DATABASE = os.environ.get("EPISTEME_TEST_DATABASE")


@pytest.fixture
def on_a_laptop() -> None:
    """For tests of old versions, which only ever ran with a SQLite file."""
    if ONLINE_DATABASE:
        pytest.skip("This test is about the SQLite file.")


@pytest.fixture
def database_path(tmp_path: Path, on_a_laptop: None) -> Path:
    """A new temporary file for each test, so tests never touch real data."""
    return tmp_path / "test.db"


@pytest.fixture(scope="session")
def new_database(tmp_path_factory: pytest.TempPathFactory) -> Path:
    """An empty database, made once. On Windows, making one for each test takes minutes."""
    path = tmp_path_factory.mktemp("new") / "new.db"
    upgrade_database(create_database_engine(path))
    return path


@pytest.fixture
def engine(tmp_path: Path, request: pytest.FixtureRequest) -> Iterator[Engine]:
    if not ONLINE_DATABASE:
        new_database: Path = request.getfixturevalue("new_database")
        shutil.copyfile(new_database, tmp_path / "test.db")
        yield create_database_engine(tmp_path / "test.db")
        return
    # Each test gets a part of the PostgreSQL database for itself.
    address = make_url(ONLINE_DATABASE).set(drivername="postgresql+psycopg")
    name = f"test_{uuid4().hex}"
    main = create_engine(address, isolation_level="AUTOCOMMIT")
    with main.connect() as connection:
        connection.execute(text(f"CREATE SCHEMA {name}"))
    engine = create_database_engine(address.update_query_dict({"options": f"-csearch_path={name}"}))
    upgrade_database(engine)
    yield engine
    engine.dispose()
    with main.connect() as connection:
        connection.execute(text(f"DROP SCHEMA {name} CASCADE"))
    main.dispose()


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
