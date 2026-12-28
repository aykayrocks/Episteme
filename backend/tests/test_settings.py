"""Check that nothing goes to Groq when it is off."""

import httpx2
import pytest
from fastapi.testclient import TestClient
from my_library import me
from sqlalchemy import Engine

from episteme.groq import Groq
from episteme.settings import is_groq_on


def test_groq_is_off_until_the_user_turns_it_on(client: TestClient, engine: Engine) -> None:
    assert client.get("/api/settings/groq").json() == {"on": False}

    assert client.put("/api/settings/groq", json={"on": True}).json() == {"on": True}
    assert client.get("/api/settings/groq").json() == {"on": True}
    assert is_groq_on(me(engine))

    client.put("/api/settings/groq", json={"on": False})
    assert not is_groq_on(me(engine))


@pytest.mark.parametrize("on", [True, False])
def test_a_key_that_is_turned_off_is_not_used(on: bool) -> None:
    transport = httpx2.MockTransport(lambda _: httpx2.Response(200))
    groq = Groq(lambda: "groq-key", transport=transport, is_on=lambda: on)

    assert groq.can_take("task", "text", {"type": "STRING"}) is on
