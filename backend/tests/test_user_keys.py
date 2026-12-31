"""Check that the user's key is tested, saved and never shown."""

from collections.abc import Iterator
from pathlib import Path

import httpx2
import keyring
import pytest
from fastapi.testclient import TestClient
from keyring.backend import KeyringBackend
from my_library import me
from sqlalchemy import Engine

from episteme import keys
from episteme.app import create_app
from episteme.groq import Groq
from episteme.openalex import OpenAlex
from episteme.settings import is_groq_on


class MemoryStore(KeyringBackend):
    """A password store for tests, so they never touch the real one."""

    priority = 1

    def __init__(self) -> None:
        super().__init__()  # type: ignore[no-untyped-call]
        self.saved: dict[tuple[str, str], str] = {}

    def get_password(self, service: str, username: str) -> str | None:
        return self.saved.get((service, username))

    def set_password(self, service: str, username: str, password: str) -> None:
        self.saved[service, username] = password

    def delete_password(self, service: str, username: str) -> None:
        self.saved.pop((service, username), None)


@pytest.fixture
def store(monkeypatch: pytest.MonkeyPatch) -> Iterator[MemoryStore]:
    monkeypatch.delenv("EPISTEME_OPENALEX_KEY", raising=False)
    usual = keyring.get_keyring()
    store = MemoryStore()
    keyring.set_keyring(store)
    yield store
    keyring.set_keyring(usual)


@pytest.fixture
def client(engine: Engine, tmp_path: Path, store: MemoryStore) -> Iterator[TestClient]:
    def website(request: httpx2.Request) -> httpx2.Response:
        good = request.headers.get("Authorization") == "Bearer good-key"
        return httpx2.Response(200 if good else 401, json={"id": "W1"})

    openalex = OpenAlex(
        lambda: keys.read_key(keys.OPENALEX), transport=httpx2.MockTransport(website)
    )
    groq = Groq(
        lambda: None,
        transport=httpx2.MockTransport(lambda _: httpx2.Response(200, json={})),
        is_on=lambda: False,
    )
    app = create_app(engine, tmp_path / "pdfs", openalex, groq=groq)
    with TestClient(app, base_url="http://127.0.0.1") as client:
        yield client


def test_saves_a_good_key_and_forgets_it(client: TestClient, store: MemoryStore) -> None:
    assert client.get("/api/keys/openalex").json() == {"saved": False}

    response = client.put("/api/keys/openalex", json={"key": " good-key\n"})

    assert response.json() == {"saved": True}
    assert store.saved == {("Episteme", "openalex"): "good-key"}
    assert client.delete("/api/keys/openalex").json() == {"saved": False}


@pytest.mark.parametrize("key", ["bad-key", "", "two words", "ключ"])
def test_does_not_save_a_bad_key(client: TestClient, store: MemoryStore, key: str) -> None:
    response = client.put("/api/keys/openalex", json={"key": key})

    assert response.status_code in {400, 422}
    assert response.json()["detail"]["code"] == "key_refused"
    assert store.saved == {}


def test_a_groq_key_is_used_from_when_it_is_added_until_it_is_removed(
    client: TestClient, engine: Engine
) -> None:
    assert not is_groq_on(me(engine))

    client.put("/api/keys/groq", json={"key": "good-key"})
    assert is_groq_on(me(engine))

    client.delete("/api/keys/groq")
    assert not is_groq_on(me(engine))
