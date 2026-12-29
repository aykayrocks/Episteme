"""Check signing in with Google, each person's locked keys, and leaving for good."""

from collections.abc import Callable
from datetime import timedelta
from pathlib import Path
from typing import Any

import httpx2
import pytest
from browser import ADDRESS, Browser
from cryptography.fernet import Fernet
from fake_drive import FakeDrive
from fake_europepmc import FakeEuropePMC
from fake_gemini import FakeGemini
from fake_google import CLIENT_ID, CLIENT_SECRET, FakeGoogle
from fake_internet import FakeInternet
from fake_openalex import FakeOpenAlex
from fastapi.testclient import TestClient
from sqlalchemy import Engine, func, select, update
from sqlalchemy.orm import Session
from test_profile import SLEEP_PDF
from test_uploads import make_pdf

from episteme import tries
from episteme.app import create_app
from episteme.config import read_website
from episteme.drive import Drive
from episteme.europepmc import EuropePMC
from episteme.full_text import FullText
from episteme.gemini import Gemini
from episteme.google import Google
from episteme.groq import Groq
from episteme.lock import Lock
from episteme.models import LOCAL_USER, Paper, User, now
from episteme.online import make_app
from episteme.openalex import OpenAlex
from episteme.people import Person
from episteme.relay import BrowserTransport
from episteme.settings import is_groq_on
from episteme.visits import _VISIT, BrowserKeys, Visit, Website

ANN = {"sub": "g-ann", "name": "Ann", "email": "ann@example.com"}
BEN = {"sub": "g-ben", "name": "Ben", "email": "ben@example.com"}

NewBrowser = Callable[[], TestClient]


@pytest.fixture
def account_google() -> FakeGoogle:
    return FakeGoogle()


@pytest.fixture
def drive() -> FakeDrive:
    return FakeDrive()


@pytest.fixture
def new_browser(
    engine: Engine,
    tmp_path: Path,
    website: FakeOpenAlex,
    google: FakeGemini,
    europepmc: FakeEuropePMC,
    internet: FakeInternet,
    account_google: FakeGoogle,
    drive: FakeDrive,
    monkeypatch: pytest.MonkeyPatch,
) -> NewBrowser:
    """Open the website in one more browser, with no cookies yet."""
    # The owner's own keys, which nobody else may ever use.
    for name in ("GEMINI", "OPENALEX", "GROQ"):
        monkeypatch.setenv(f"EPISTEME_{name}_KEY", "key-of-the-owner")
    lock = Lock(Fernet.generate_key().decode())
    keys = BrowserKeys(lock)
    openalex = OpenAlex(
        lambda: keys.read_key("openalex"),
        transport=BrowserTransport(httpx2.MockTransport(website)),
    )
    openalex.wait = 0
    identity = Google(CLIENT_ID, CLIENT_SECRET, transport=httpx2.MockTransport(account_google))
    gemini = Gemini(
        lambda: tries.find_key(keys),
        transport=httpx2.MockTransport(google),
        before_asking=tries.count_request,
    )
    gemini.wait = 0
    app = create_app(
        engine,
        tmp_path / "pdfs",
        openalex,
        gemini,
        FullText(openalex, transport=httpx2.MockTransport(internet)),
        europepmc=EuropePMC(transport=httpx2.MockTransport(europepmc)),
        website=Website(
            ADDRESS,
            identity,
            lock,
            Drive(identity, lock, transport=httpx2.MockTransport(drive)),
            "picker-key",
            "help@episteme.example",
            "key-for-tries",
        ),
    )
    return lambda: Browser(app, website)


@pytest.fixture
def browser(new_browser: NewBrowser) -> TestClient:
    return new_browser()


def sign_in(
    browser: TestClient, google: FakeGoogle, person: dict[str, str] = ANN, **options: str
) -> str:
    """Go to Google and back. Returns the page of Episteme that then opens."""
    google.person = person
    leaving = browser.get("/api/sign-in", params=options)
    back = browser.get("/api/sign-in/done", params=google.agree(leaving.headers["location"]))
    assert back.status_code == 303
    place = back.headers["location"]
    assert place.startswith(f"{ADDRESS}/#")
    return place.removeprefix(f"{ADDRESS}/")


def search(browser: TestClient) -> list[int]:
    papers = browser.get("/api/search", params={"q": "protein"}).json()["papers"]
    return [one["id"] for one in papers]


def add_from_drive(
    browser: TestClient, drive: FakeDrive, content: bytes, **options: Any
) -> httpx2.Response:
    """Pick a PDF from the Drive of whoever is signed in."""
    owner = browser.post("/api/drive/pass").json()["token"].removeprefix("pass-of-")
    file = drive.add(owner, content, "draft.pdf")
    return browser.post("/api/drive/uploads", json={"drive_id": file, **options})


def count_users(engine: Engine) -> int:
    """Without the user of a copy on someone's own computer."""
    with Session(engine) as session:
        query = select(func.count()).select_from(User).where(User.id != LOCAL_USER)
        return session.scalar(query) or 0


def test_a_new_person_signs_in_and_out(browser: TestClient, account_google: FakeGoogle) -> None:
    assert browser.get("/api/account").json()["is_signed_in"] is False

    assert sign_in(browser, account_google, back="#pdf/12/3") == "#pdf/12/3"

    assert browser.get("/api/account").json() == {
        "is_online": True,
        "is_signed_in": True,
        "name": "Ann",
        "email": "ann@example.com",
        "has_drive": True,
        "contact": "help@episteme.example",
        "tries_left": 0,
    }
    question = account_google.last_question
    assert question["scope"].split() == [
        "openid",
        "email",
        "profile",
        "https://www.googleapis.com/auth/drive.file",
    ]
    assert question["redirect_uri"] == f"{ADDRESS}/api/sign-in/done"
    assert CLIENT_SECRET not in str(question)

    assert browser.post("/api/sign-out").status_code == 204
    assert browser.get("/api/account").json()["is_signed_in"] is False


def test_cookies_are_safe_and_say_nothing(browser: TestClient, account_google: FakeGoogle) -> None:
    sign_in(browser, account_google)
    reply = browser.put("/api/keys/gemini", json={"key": "secret-key"})
    [cookie] = reply.headers.get_list("set-cookie")
    assert cookie.startswith("__Host-episteme-gemini=")
    for rule in ("HttpOnly", "Secure", "SameSite=lax", "Path=/"):
        assert rule in cookie
    assert "secret-key" not in cookie
    assert "Domain" not in cookie
    assert reply.headers["cache-control"] == "no-store"


def test_someone_can_say_no_to_drive_and_yes_later(
    browser: TestClient, account_google: FakeGoogle
) -> None:
    account_google.allows_drive = False
    sign_in(browser, account_google)
    account = browser.get("/api/account").json()
    assert (account["is_signed_in"], account["has_drive"]) == (True, False)

    account_google.allows_drive = True
    assert sign_in(browser, account_google, back="#settings", to="connect_drive") == "#settings"

    assert account_google.last_question["prompt"] == "consent"
    assert account_google.last_question["login_hint"] == "g-ann"
    assert browser.get("/api/account").json()["has_drive"] is True


def test_signing_in_again_keeps_drive(
    browser: TestClient, new_browser: NewBrowser, account_google: FakeGoogle
) -> None:
    """Google gives the permission only once."""
    sign_in(browser, account_google)
    other = new_browser()
    sign_in(other, account_google)
    assert other.get("/api/account").json()["has_drive"] is True


def test_drive_of_another_account_is_refused(
    browser: TestClient, account_google: FakeGoogle, engine: Engine
) -> None:
    sign_in(browser, account_google)
    place = sign_in(browser, account_google, BEN, to="connect_drive", back="#settings")
    assert place == "#settings/other-account"
    assert browser.get("/api/account").json()["name"] == "Ann"
    assert count_users(engine) == 1


def test_google_permission_is_locked_in_the_database(
    browser: TestClient, account_google: FakeGoogle, engine: Engine
) -> None:
    sign_in(browser, account_google)
    browser.put("/api/keys/gemini", json={"key": "secret-key"})
    with engine.connect() as connection:
        rows = str(connection.execute(select(User.__table__)).all())
    assert "Ann" in rows
    assert "drive-of" not in rows
    assert "secret-key" not in rows


@pytest.mark.parametrize(
    "lie", [{"aud": "another"}, {"iss": "https://evil.example"}, {"exp": 1}, {"nonce": "old"}]
)
def test_a_reply_that_is_not_for_us_is_refused(
    browser: TestClient, account_google: FakeGoogle, engine: Engine, lie: dict[str, Any]
) -> None:
    account_google.lies = lie
    assert sign_in(browser, account_google) == "#sign-in/failed"
    assert count_users(engine) == 0


def test_signing_in_only_works_in_the_browser_that_asked(
    browser: TestClient, new_browser: NewBrowser, account_google: FakeGoogle, engine: Engine
) -> None:
    """Otherwise another website could sign someone in to a stranger's account."""
    leaving = browser.get("/api/sign-in")
    answer = account_google.agree(leaving.headers["location"])
    other = new_browser()
    other.get("/api/sign-in")
    for victim in (other, new_browser()):
        reply = victim.get("/api/sign-in/done", params=answer)
        assert reply.headers["location"].endswith("#sign-in/failed")
    assert count_users(engine) == 0


def test_says_no_at_google_or_google_is_down(
    browser: TestClient, account_google: FakeGoogle
) -> None:
    leaving = browser.get("/api/sign-in")
    state = account_google.agree(leaving.headers["location"])["state"]
    reply = browser.get("/api/sign-in/done", params={"error": "access_denied", "state": state})
    assert reply.headers["location"].endswith("#sign-in/cancelled")

    account_google.is_down = True
    assert sign_in(browser, account_google) == "#sign-in/failed"


@pytest.mark.parametrize("back", ["https://evil.example", "//evil.example", "#a@evil.example", "x"])
def test_comes_back_only_to_a_page_of_episteme(
    browser: TestClient, account_google: FakeGoogle, back: str
) -> None:
    assert sign_in(browser, account_google, back=back) == "#"


def test_a_visitor_can_search_and_tick_but_nothing_else(
    browser: TestClient, new_browser: NewBrowser, engine: Engine
) -> None:
    app: Any = browser.app
    assert browser.get("/api/papers").json() == []
    assert count_users(engine) == 0  # Looking around leaves nothing behind.

    paper, *_ = search(browser)
    assert browser.put(f"/api/comparison-list/{paper}").status_code == 200
    cited = browser.post("/api/citations", json={"paper_ids": [paper], "format": "apa"})
    assert cited.json()["text"]
    assert new_browser().get("/api/comparison-list").json() == []

    allowed = set()
    for path, methods in app.openapi()["paths"].items():
        address = path.format(
            **dict.fromkeys(
                ("paper_id", "note_id", "collection_id", "comparison_id", "gap_id", "report_id"), 1
            ),
            service="gemini",
            ticket="x",
        )
        for method in set(methods) - {"get"}:
            reply = browser.request(method, address, json={})
            if reply.status_code != 401:
                allowed.add(f"{method} {path}")
            else:
                assert reply.json()["detail"]["code"] == "sign_in"
    assert allowed == {
        "put /api/comparison-list/{paper_id}",
        "delete /api/comparison-list/{paper_id}",
        "delete /api/comparison-list",
        "post /api/citations",
        "post /api/papers/fields",
        "post /api/sign-out",
    }


def test_what_a_visitor_found_is_there_after_signing_in(
    browser: TestClient, account_google: FakeGoogle, engine: Engine
) -> None:
    paper, *_ = search(browser)
    browser.put(f"/api/comparison-list/{paper}")
    before = browser.cookies["__Host-episteme"]

    assert sign_in(browser, account_google, back=f"#paper/{paper}") == f"#paper/{paper}"

    assert count_users(engine) == 1
    assert [one["id"] for one in browser.get("/api/comparison-list").json()] == [paper]
    assert browser.put(f"/api/papers/{paper}/saved").json()["is_saved"] is True
    # Somebody who knew the old cookie gets nothing with it.
    browser.cookies.clear()
    browser.cookies.set("__Host-episteme", before, domain="episteme.example")
    assert browser.get("/api/papers").json() == []


def test_ticked_papers_come_along_to_an_old_account(
    browser: TestClient, new_browser: NewBrowser, account_google: FakeGoogle, engine: Engine
) -> None:
    sign_in(browser, account_google)
    kept, *_ = search(browser)
    browser.put(f"/api/papers/{kept}/saved")
    browser.post(f"/api/papers/{kept}/notes", json={"text": "My note"})
    browser.delete("/api/comparison-list")

    other = new_browser()
    first, second, *_ = search(other)
    for paper in (first, second):
        other.put(f"/api/comparison-list/{paper}")
    assert sign_in(other, account_google, back=f"#paper/{first}") == "#question"

    listed = other.get("/api/comparison-list").json()
    assert len(listed) == 2
    assert listed[0]["id"] == kept  # Not twice, and with its note.
    assert listed[0]["notes"][0]["text"] == "My note"
    assert count_users(engine) == 1
    # The papers that were not ticked went with the visitor.
    with Session(engine) as session:
        assert len(set(session.scalars(select(Paper.owner_id)))) == 1


def test_libraries_of_old_visitors_are_deleted(new_browser: NewBrowser, engine: Engine) -> None:
    search(new_browser())
    with Session(engine) as session:
        session.execute(
            update(User).where(User.id != LOCAL_USER).values(joined_at=now() - timedelta(days=3))
        )
        session.commit()
    search(new_browser())
    assert count_users(engine) == 1
    with Session(engine) as session:
        assert session.get(User, LOCAL_USER)


def test_each_person_uses_only_their_own_key(
    browser: TestClient,
    new_browser: NewBrowser,
    account_google: FakeGoogle,
    google: FakeGemini,
    drive: FakeDrive,
) -> None:
    sign_in(browser, account_google)
    ben = new_browser()
    sign_in(ben, account_google, BEN)
    browser.put("/api/keys/gemini", json={"key": "key-of-ann"})

    assert browser.get("/api/keys/gemini").json() == {"saved": True}
    assert ben.get("/api/keys/gemini").json() == {"saved": False}

    papers = {
        one: add_from_drive(one, drive, SLEEP_PDF).json()["paper"]["id"] for one in (browser, ben)
    }
    google.requests.clear()
    refused = ben.post(f"/api/papers/{papers[ben]}/profile")
    assert refused.json()["detail"]["code"] == "key_missing"
    assert google.requests == []
    browser.post(f"/api/papers/{papers[browser]}/profile")
    assert {one.headers["x-goog-api-key"] for one in google.requests} == {"key-of-ann"}


def test_helpers_use_the_keys_of_the_person_who_asked() -> None:
    """Groq answers in another thread, which does not know the person by itself."""
    asked: list[str] = []

    def outside(request: httpx2.Request) -> httpx2.Response:
        asked.append(request.headers["authorization"])
        return httpx2.Response(200, json={"choices": [{"message": {"content": "{}"}}]})

    lock = Lock(Fernet.generate_key().decode())
    keys = BrowserKeys(lock)
    visit = Visit(user_id=LOCAL_USER, code="x", is_signed_in=True)
    token = _VISIT.set(visit)
    keys.save_key("gemini", "gemini-of-ann")
    keys.save_key("groq", "groq-of-ann")
    groq = Groq(lambda: keys.read_key("groq"), httpx2.MockTransport(outside))
    busy = httpx2.MockTransport(lambda _: httpx2.Response(429, text="no more"))
    gemini = Gemini(lambda: keys.read_key("gemini"), busy, groq)
    form = {"type": "OBJECT", "properties": {}}
    assert gemini.write("Task", "Text", form)[0] == {}
    assert asked == ["Bearer groq-of-ann"]
    _VISIT.reset(token)


def test_the_choice_for_groq_belongs_to_each_person(
    browser: TestClient, account_google: FakeGoogle, engine: Engine
) -> None:
    sign_in(browser, account_google)
    browser.put("/api/settings/groq", json={"on": True})
    assert browser.get("/api/settings/groq").json() == {"on": True}
    assert not is_groq_on(Person(LOCAL_USER, engine, Path("unused")))


def test_a_key_does_not_open_for_another_person(
    browser: TestClient, account_google: FakeGoogle
) -> None:
    """Two people share a browser."""
    sign_in(browser, account_google)
    browser.put("/api/keys/gemini", json={"key": "key-of-ann"})
    browser.post("/api/sign-out")
    assert browser.get("/api/keys/gemini").json() == {"saved": False}

    sign_in(browser, account_google, BEN)
    assert browser.get("/api/keys/gemini").json() == {"saved": False}

    browser.post("/api/sign-out")
    sign_in(browser, account_google)
    assert browser.get("/api/keys/gemini").json() == {"saved": True}
    assert browser.delete("/api/keys/gemini").json() == {"saved": False}
    assert browser.get("/api/keys/gemini").json() == {"saved": False}


def test_a_changed_or_swapped_cookie_opens_nothing(
    browser: TestClient, account_google: FakeGoogle
) -> None:
    sign_in(browser, account_google)
    browser.put("/api/keys/gemini", json={"key": "key-of-ann"})
    who, key = browser.cookies["__Host-episteme"], browser.cookies["__Host-episteme-gemini"]
    for false in (who[:-5] + "AAAA=", key, "nonsense", "", "ключ".encode().decode("latin-1")):
        reply = browser.get(
            "/api/account", headers={b"cookie": f"__Host-episteme={false}".encode("latin-1")}
        )
        assert reply.json()["is_signed_in"] is False


def test_deleting_the_account_deletes_everything(
    browser: TestClient,
    new_browser: NewBrowser,
    account_google: FakeGoogle,
    drive: FakeDrive,
    engine: Engine,
    tmp_path: Path,
) -> None:
    sign_in(browser, account_google)
    ben, phone = new_browser(), new_browser()
    sign_in(ben, account_google, BEN)
    sign_in(phone, account_google)
    phone.put("/api/keys/gemini", json={"key": "key-of-ann"})
    for one in (browser, ben):
        add_from_drive(one, drive, make_pdf("Draft"))
    old_cookies = dict(browser.cookies)

    assert browser.delete("/api/account").json() == {"is_google_done": True}

    assert account_google.taken_back == ["drive-of-g-ann"]
    assert count_users(engine) == 1
    assert len(drive.pdfs("g-ann")) == 1  # That file is hers.
    assert not (tmp_path / "pdfs").exists()
    assert len(ben.get("/api/papers").json()) == 1
    assert not dict(browser.cookies)
    # Neither another device nor a copy of the cookie gets back in.
    assert phone.get("/api/account").json()["is_signed_in"] is False
    assert phone.get("/api/keys/gemini").json() == {"saved": False}
    for name, value in old_cookies.items():
        browser.cookies.set(name, value, domain="episteme.example")
    assert browser.get("/api/account").json()["is_signed_in"] is False

    # Signing in again starts with an empty library.
    browser.cookies.clear()
    sign_in(browser, account_google)
    assert browser.get("/api/papers").json() == []
    assert browser.get("/api/account").json()["has_drive"] is True


def test_the_account_goes_even_if_google_is_down(
    browser: TestClient, account_google: FakeGoogle, engine: Engine
) -> None:
    sign_in(browser, account_google)
    account_google.is_down = True
    assert browser.delete("/api/account").json() == {"is_google_done": False}
    assert count_users(engine) == 0


def test_only_our_own_page_can_delete_an_account(
    browser: TestClient, account_google: FakeGoogle, engine: Engine
) -> None:
    sign_in(browser, account_google)
    reply = browser.delete("/api/account", headers={"sec-fetch-site": "cross-site"})
    assert reply.status_code == 403
    assert count_users(engine) == 1


def test_a_laptop_has_no_accounts(client: TestClient) -> None:
    assert client.get("/api/account").json()["is_online"] is False
    assert client.get("/api/sign-in").status_code == 404
    assert client.delete("/api/account").status_code == 405


def test_the_website_needs_all_its_settings(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("EPISTEME_ADDRESS", raising=False)
    assert read_website() is None
    monkeypatch.setenv("EPISTEME_ADDRESS", f"{ADDRESS}/")
    monkeypatch.setenv("EPISTEME_CONTACT", "help@episteme.example")
    monkeypatch.setenv("EPISTEME_GOOGLE_ID", "id")
    monkeypatch.setenv("EPISTEME_GOOGLE_SECRET", "do-not-show")
    monkeypatch.setenv("EPISTEME_GOOGLE_KEY", "picker-key\n")
    with pytest.raises(ValueError, match="EPISTEME_LOCK"):
        read_website()
    monkeypatch.setenv("EPISTEME_LOCK", "too-short")
    with pytest.raises(ValueError, match="not a secret") as problem:
        read_website()
    assert "too-short" not in str(problem.value)
    monkeypatch.setenv("EPISTEME_LOCK", Fernet.generate_key().decode())
    website = read_website()
    assert website and website.address == ADDRESS
    assert website.picker_key == "picker-key"


def test_the_website_does_not_start_without_its_database(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("EPISTEME_ADDRESS", raising=False)
    monkeypatch.delenv("EPISTEME_DATABASE_URL", raising=False)
    with pytest.raises(ValueError, match="EPISTEME_ADDRESS"):
        make_app()
    monkeypatch.setenv("EPISTEME_ADDRESS", ADDRESS)
    for name in ("CONTACT", "GOOGLE_ID", "GOOGLE_SECRET", "GOOGLE_KEY"):
        monkeypatch.setenv(f"EPISTEME_{name}", "something")
    monkeypatch.setenv("EPISTEME_LOCK", Fernet.generate_key().decode())
    with pytest.raises(ValueError, match="EPISTEME_DATABASE_URL"):
        make_app()
    # Only the website has this package. GitHub runs the rest of this test with it.
    pytest.importorskip("psycopg")
    # The engine opens no connection until somebody needs one.
    monkeypatch.setenv("EPISTEME_DATABASE_URL", "postgresql://someone@127.0.0.1:1/nothing")
    assert make_app().state.website.address == ADDRESS
