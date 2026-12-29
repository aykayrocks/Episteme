"""Check that the student's browser asks OpenAlex, and the website itself does not."""

import gzip
import json
from typing import Any

import httpx2
import pytest
from browser import Browser
from fake_google import FakeGoogle
from fake_openalex import FakeOpenAlex
from fastapi.testclient import TestClient
from test_accounts import (
    account_google,
    browser,
    count_users,
    drive,
    new_browser,
    search,
    sign_in,
)
from test_trends import FakeTopic

from episteme import relay
from episteme.relay import CONTENT_TYPE

__all__ = ["account_google", "browser", "drive", "new_browser"]  # pytest finds them here.

SEARCH = "/api/search?q=protein"


def ask(browser: Browser, address: str) -> httpx2.Response:
    """One request, without asking OpenAlex."""
    return TestClient.request(browser, "GET", address)


def send(browser: Browser, packed: Any, **headers: str) -> httpx2.Response:
    content = packed if isinstance(packed, bytes) else json.dumps(packed).encode()
    given = {"content-type": CONTENT_TYPE, **headers}
    return TestClient.request(browser, "POST", SEARCH, content=content, headers=given)


def test_the_website_says_what_to_ask_and_asks_nothing(
    browser: Browser, website: FakeOpenAlex
) -> None:
    reply = ask(browser, SEARCH)

    assert reply.status_code == 409
    detail = reply.json()["detail"]
    assert detail["code"] == "ask_openalex"
    [address] = detail["questions"]
    assert address.startswith("https://api.openalex.org/works?search=protein&")
    assert website.requests == []


def test_a_visitor_searches_with_one_round(browser: Browser, engine: Any) -> None:
    assert len(search(browser)) > 1
    assert browser.rounds == [1]
    assert count_users(engine) == 1  # Asking twice does not make two visitors.
    search(browser)
    assert browser.rounds == [1]  # The same search again comes from the database.


def test_someone_with_a_key_uses_their_own_allowance(
    browser: Browser, account_google: FakeGoogle, website: FakeOpenAlex
) -> None:
    sign_in(browser, account_google)
    browser.put("/api/keys/openalex", json={"key": "key-of-ann"})
    website.requests.clear()
    assert search(browser)
    assert browser.rounds == []
    assert website.requests[0].headers["authorization"] == "Bearer key-of-ann"


def test_a_used_up_allowance_is_explained(browser: Browser, website: FakeOpenAlex) -> None:
    website.answer = lambda: httpx2.Response(429, text="daily_budget exceeded")
    reply = browser.get(SEARCH)
    assert reply.status_code == 429
    assert "Add a free key" in reply.json()["detail"]["message"]
    # The page then shows its question about a key.
    assert reply.json()["detail"]["code"] == "searches_over"


def test_a_trend_report_takes_few_rounds(
    browser: Browser, account_google: FakeGoogle, website: FakeOpenAlex
) -> None:
    FakeTopic(website)
    sign_in(browser, account_google)
    reply = browser.post("/api/trends", json={"words": "clean air"})
    assert reply.status_code == 201
    assert reply.json()["result"]["total"] == 100
    first, second, *checks = browser.rounds
    assert (first, second) == (1, 7)
    assert len(checks) <= 1


def test_a_repeated_request_passes_the_same_doors(browser: Browser) -> None:
    packed = {"method": "DELETE", "answers": []}
    headers = {"content-type": CONTENT_TYPE}
    reply = TestClient.request(browser, "POST", "/api/account", json=packed, headers=headers)
    assert reply.status_code == 401
    reply = send(browser, {"method": "GET", "answers": []}, **{"sec-fetch-site": "cross-site"})
    assert reply.status_code == 403


@pytest.mark.parametrize(
    "packed",
    [
        b"nonsense",
        b"[]",
        {"method": "TRACE", "answers": []},
        {"method": "GET", "answers": [{"address": "x", "status": 7, "text": ""}]},
    ],
)
def test_refuses_a_damaged_envelope(browser: Browser, packed: Any) -> None:
    assert send(browser, packed).status_code == 422


def test_refuses_a_small_file_that_holds_a_huge_one(
    browser: Browser, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(relay, "LARGEST_UNPACKED", 1000)
    packed = json.dumps({"method": "GET", "answers": [], "body": "a" * 2000}).encode()
    reply = send(browser, gzip.compress(packed), **{"content-encoding": "gzip"})
    assert reply.status_code == 422
    monkeypatch.setattr(relay, "LARGEST_BODY", 10)
    assert send(browser, packed).status_code == 422


def test_a_laptop_asks_openalex_itself(client: TestClient) -> None:
    assert client.get(SEARCH).status_code == 200
