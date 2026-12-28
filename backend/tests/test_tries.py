"""Check the free tries, which use the key of the website's owner."""

import httpx2
import pytest
from browser import Browser
from fake_drive import FakeDrive
from fake_gemini import FakeGemini
from fake_google import FakeGoogle
from fastapi.testclient import TestClient
from sqlalchemy import Engine
from test_accounts import (
    BEN,
    NewBrowser,
    account_google,
    add_from_drive,
    browser,
    drive,
    new_browser,
    sign_in,
)
from test_profile import METHOD, SLEEP_PDF, written

from episteme import tries
from episteme.tries import _count_today

__all__ = ["account_google", "browser", "drive", "new_browser"]  # pytest finds them here.

INDIA = {"x-vercel-ip-country": "IN"}


@pytest.fixture
def ann(browser: Browser, account_google: FakeGoogle, google: FakeGemini) -> Browser:
    browser.headers.update(INDIA)
    sign_in(browser, account_google)
    google.written = written(methodology={"quotes": [METHOD], "answer": "A diary."})
    return browser


@pytest.fixture
def paper(ann: Browser, drive: FakeDrive) -> int:
    id_: int = add_from_drive(ann, drive, SLEEP_PDF).json()["paper"]["id"]
    return id_


def make(browser: Browser, paper: int, save: bool = True) -> httpx2.Response:
    return browser.post(f"/api/papers/{paper}/profile", params={"save": save})


def agree(browser: TestClient) -> None:
    assert browser.put("/api/tries/rules", json={"is_adult": True}).status_code == 204


def code_of(reply: httpx2.Response) -> str:
    code: str = reply.json()["detail"]["code"]
    return code


def left(browser: Browser) -> int:
    number: int = browser.get("/api/account").json()["tries_left"]
    return number


def test_two_tries_and_then_an_own_key(ann: Browser, google: FakeGemini, paper: int) -> None:
    assert left(ann) == 2
    # First the rules, and nothing goes to Google before that.
    assert code_of(make(ann, paper)) == "try_rules"
    assert ann.put("/api/tries/rules", json={"is_adult": False}).status_code == 422
    assert code_of(make(ann, paper)) == "try_rules"
    assert google.requests == []

    agree(ann)
    assert make(ann, paper).json()["profile"]["answers"]["methodology"]["state"] == "found"
    assert left(ann) == 1
    google.written = {"quotes": [METHOD], "answer": "Forty."}
    asked = ann.post(f"/api/papers/{paper}/questions", json={"text": "How many?"})
    assert asked.status_code == 200
    assert left(ann) == 0
    assert {one.headers["x-goog-api-key"] for one in google.requests} == {"key-for-tries"}

    google.requests.clear()
    assert code_of(make(ann, paper)) == "tries_used"
    assert google.requests == []
    ann.put("/api/keys/gemini", json={"key": "key-of-ann"})
    google.requests.clear()
    google.written = written()
    assert make(ann, paper).status_code == 200
    assert {one.headers["x-goog-api-key"] for one in google.requests} == {"key-of-ann"}


def test_a_try_without_an_answer_does_not_count(
    ann: Browser, google: FakeGemini, paper: int, engine: Engine
) -> None:
    agree(ann)
    google.written = {"nonsense": True}
    assert make(ann, paper).status_code == 502
    assert left(ann) == 2
    assert _count_today(engine) == 1  # But Google counts the request.


def test_the_website_has_a_limit_for_each_day(
    ann: Browser,
    new_browser: NewBrowser,
    account_google: FakeGoogle,
    google: FakeGemini,
    paper: int,
    engine: Engine,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(tries, "MOST_REQUESTS", 2)
    agree(ann)
    # Google is too busy, so Episteme asks again. The limit also holds in the middle of a try.
    google.refusals = [(503, "busy")] * 20
    reply = make(ann, paper)
    assert code_of(reply) == "tries_over"
    assert "Come back tomorrow" in reply.json()["detail"]["message"]
    assert len(google.requests) == 2
    assert left(ann) == 2

    ben = new_browser()
    ben.headers.update(INDIA)
    sign_in(ben, account_google, BEN)
    agree(ben)
    assert code_of(ben.post("/api/papers/1/profile")) == "tries_over"
    assert _count_today(engine) == 2
    # Someone's own key has nothing to do with this limit.
    google.refusals = []
    ann.put("/api/keys/gemini", json={"key": "key-of-ann"})
    assert make(ann, paper).status_code == 200


@pytest.mark.parametrize("country", ["DE", "GB", "CH", "NO", ""])
def test_no_tries_where_google_does_not_allow_them(
    ann: Browser, google: FakeGemini, paper: int, country: str
) -> None:
    agree(ann)
    ann.headers["x-vercel-ip-country"] = country
    assert left(ann) == 0
    assert code_of(make(ann, paper)) == "key_missing"
    assert google.requests == []


def test_a_comparison_gets_no_try(ann: Browser, google: FakeGemini, paper: int) -> None:
    agree(ann)
    assert code_of(make(ann, paper, save=False)) == "key_missing"
    assert google.requests == []


def test_a_problem_with_the_owners_key_is_not_the_students(
    ann: Browser, google: FakeGemini, paper: int
) -> None:
    agree(ann)
    google.refusals = [(403, "no")]
    assert code_of(make(ann, paper)) == "tries_over"
    assert left(ann) == 2


def test_a_visitor_has_to_sign_in_for_a_try(browser: Browser) -> None:
    browser.headers.update(INDIA)
    assert left(browser) == 2  # What they would get.
    assert browser.post("/api/papers/1/profile").status_code == 401
    assert browser.put("/api/tries/rules", json={"is_adult": True}).status_code == 401


def test_a_laptop_has_no_tries(client: TestClient) -> None:
    assert client.get("/api/account").json()["tries_left"] == 0
    assert client.put("/api/tries/rules", json={"is_adult": True}).status_code == 404
