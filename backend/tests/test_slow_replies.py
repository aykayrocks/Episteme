"""Check that the page can pick up a reply that got lost, and that nobody else can."""

from datetime import timedelta

import pytest
from browser import Browser
from fake_drive import FakeDrive
from fake_gemini import FakeGemini
from fake_google import FakeGoogle
from fastapi.testclient import TestClient
from sqlalchemy import Engine, func, select, update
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

from episteme.models import SlowReply, now
from episteme.slow_replies import STATE, TICKET

__all__ = ["account_google", "browser", "drive", "new_browser"]  # pytest finds them here.

ONE = "11111111-1111-4111-8111-111111111111"
TWO = "22222222-2222-4222-8222-222222222222"


@pytest.fixture
def ann(browser: Browser, account_google: FakeGoogle, google: FakeGemini) -> Browser:
    sign_in(browser, account_google)
    browser.put("/api/keys/gemini", json={"key": "key-of-ann"})
    google.written = written(methodology={"quotes": [METHOD], "answer": "A diary."})
    return browser


@pytest.fixture
def paper(ann: Browser, drive: FakeDrive) -> int:
    id_: int = add_from_drive(ann, drive, SLEEP_PDF).json()["paper"]["id"]
    return id_


def test_a_reply_can_be_picked_up_by_its_owner(
    ann: Browser, paper: int, new_browser: NewBrowser, account_google: FakeGoogle
) -> None:
    sent = ann.post(f"/api/papers/{paper}/profile", headers={TICKET: ONE})
    assert sent.status_code == 200

    again = ann.get(f"/api/replies/{ONE}")
    assert (again.status_code, again.headers[STATE]) == (200, "done")
    assert again.json() == sent.json()
    assert again.headers["cache-control"] == "no-store"

    ben = new_browser()
    assert ben.get(f"/api/replies/{ONE}").headers[STATE] == "unknown"
    sign_in(ben, account_google, BEN)
    assert ben.get(f"/api/replies/{ONE}").headers[STATE] == "unknown"


def test_a_problem_can_be_picked_up_too(ann: Browser, paper: int, google: FakeGemini) -> None:
    google.written = {"nonsense": True}
    sent = ann.post(f"/api/papers/{paper}/profile", headers={TICKET: ONE})
    again = ann.get(f"/api/replies/{ONE}")
    assert (again.status_code, again.headers[STATE]) == (502, "done")
    assert again.json() == sent.json()


def test_an_unfinished_reply_says_so(ann: Browser, paper: int, engine: Engine) -> None:
    ann.post(f"/api/papers/{paper}/profile", headers={TICKET: ONE})
    with engine.begin() as connection:
        connection.execute(update(SlowReply).values(status=None, body=None))
    reply = ann.get(f"/api/replies/{ONE}")
    assert (reply.status_code, reply.headers[STATE]) == (202, "waiting")


def test_a_crash_does_not_leave_the_page_waiting(
    ann: Browser, monkeypatch: pytest.MonkeyPatch
) -> None:
    def crash(*_: object, **__: object) -> None:
        raise RuntimeError("bug")

    monkeypatch.setattr("episteme.profile.check_access", crash)
    with pytest.raises(RuntimeError):
        ann.post("/api/papers/1/questions", json={"text": "Why?"}, headers={TICKET: ONE})
    reply = ann.get(f"/api/replies/{ONE}")
    assert (reply.status_code, reply.headers[STATE]) == (500, "done")
    assert reply.json()["detail"]["code"] == "unknown"


def test_old_replies_go_and_others_are_not_kept(ann: Browser, paper: int, engine: Engine) -> None:
    address = f"/api/papers/{paper}/profile"
    ann.post(address)
    ann.post(address, headers={TICKET: "short"})
    ann.post(address, headers={TICKET: ONE})
    with engine.begin() as connection:
        assert connection.scalar(select(func.count()).select_from(SlowReply)) == 1
        connection.execute(update(SlowReply).values(started_at=now() - timedelta(hours=2)))
    ann.post(address, headers={TICKET: TWO})
    assert ann.get(f"/api/replies/{ONE}").headers[STATE] == "unknown"
    assert ann.get(f"/api/replies/{TWO}").headers[STATE] == "done"


def test_a_laptop_needs_none_of_this(client: TestClient) -> None:
    assert client.get(f"/api/replies/{ONE}").status_code == 404


def test_a_request_that_arrives_twice_is_done_once(
    ann: Browser, paper: int, google: FakeGemini, engine: Engine
) -> None:
    address = f"/api/papers/{paper}/profile"
    first = ann.post(address, headers={TICKET: ONE})
    asked = len(google.requests)

    again = ann.post(address, headers={TICKET: ONE})
    assert (again.status_code, again.headers[STATE]) == (200, "done")
    assert again.json() == first.json()

    with engine.begin() as connection:
        connection.execute(update(SlowReply).values(status=None, body=None))
    early = ann.post(address, headers={TICKET: ONE})
    assert (early.status_code, early.headers[STATE]) == (202, "waiting")
    assert len(google.requests) == asked
