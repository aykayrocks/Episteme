"""Check that Groq helps with small jobs only, and that Gemini never depends on it."""

import json
from threading import Event

import httpx2
import pytest
from fake_gemini import FakeGemini
from test_gemini import USED_UP

from episteme.compare import FORM
from episteme.errors import KeyRefused, LimitReached
from episteme.gemini import MODELS, Gemini
from episteme.groq import MODEL, Groq
from episteme.profile import PROFILE_FORM, PROFILE_TASK

FORM_OF_ONE = {"type": "OBJECT", "properties": {"by": {"type": "STRING"}}, "required": ["by"]}


class FakeGroq:
    def __init__(self, status: int = 200) -> None:
        self.requests: list[httpx2.Request] = []
        self.status = status

    def __call__(self, request: httpx2.Request) -> httpx2.Response:
        self.requests.append(request)
        reply = {"choices": [{"message": {"content": '{"by": "groq"}'}}]}
        return httpx2.Response(self.status, json=reply)


def make_groq(website: FakeGroq, key: str | None = "groq-key") -> Groq:
    return Groq(lambda: key, transport=httpx2.MockTransport(website))


def make_both(google: FakeGemini, website: FakeGroq, key: str | None = "groq-key") -> Gemini:
    gemini = Gemini(
        lambda: "k", transport=httpx2.MockTransport(google), groq=make_groq(website, key)
    )
    gemini.wait = 0
    return gemini


def test_groq_is_not_asked_when_gemini_answers() -> None:
    website = FakeGroq()
    google = FakeGemini()
    google.written = {"by": "google"}

    assert make_both(google, website).write("task", "text", FORM_OF_ONE)[1] == MODELS[0]
    assert website.requests == []


def test_groq_helps_when_gemini_is_slow() -> None:
    website = FakeGroq()
    late = Event()

    def slow(_: httpx2.Request) -> httpx2.Response:
        late.wait(10)
        return httpx2.Response(503)

    gemini = Gemini(lambda: "k", transport=httpx2.MockTransport(slow), groq=make_groq(website))
    gemini.wait = 0
    gemini.patience = 0.05
    try:
        assert gemini.write("task", "text", FORM_OF_ONE) == ({"by": "groq"}, MODEL)
    finally:
        late.set()
    [request] = website.requests
    assert request.headers["Authorization"] == "Bearer groq-key"


@pytest.mark.parametrize(("key", "text"), [(None, "short"), ("groq-key", "A long paper. " * 3000)])
def test_groq_gets_no_long_text_and_nothing_without_a_key(key: str | None, text: str) -> None:
    website = FakeGroq()
    google = FakeGemini()
    google.refusals = [USED_UP]

    assert make_both(google, website, key).write("task", text, FORM_OF_ONE)[1] == MODELS[1]
    assert website.requests == []


@pytest.mark.parametrize("status", [401, 413, 429, 500])
def test_gemini_goes_on_when_groq_cannot_help(status: int) -> None:
    google = FakeGemini()
    google.refusals = [USED_UP]

    assert make_both(google, FakeGroq(status)).write("task", "text", FORM_OF_ONE)[1] == MODELS[1]


def test_the_user_hears_about_gemini_and_not_about_groq() -> None:
    google = FakeGemini()
    google.refusals = [USED_UP] * len(MODELS)

    with pytest.raises(LimitReached, match="tomorrow"):
        make_both(google, FakeGroq(401)).write("task", "text", FORM_OF_ONE)


def test_checks_a_key() -> None:
    make_groq(FakeGroq()).check_key("good")
    with pytest.raises(KeyRefused, match="Groq did not accept"):
        make_groq(FakeGroq(401)).check_key("bad")


def test_an_abstract_fits_and_groq_gets_the_form_as_it_wants_it() -> None:
    website = FakeGroq()
    groq = make_groq(website)
    abstract = "We asked forty students about their sleep. " * 40

    assert groq.can_take(PROFILE_TASK, abstract, PROFILE_FORM)
    groq.write(PROFILE_TASK, abstract, PROFILE_FORM)
    groq.write("task", "text", FORM)

    for request in website.requests:
        body = json.loads(request.content)
        assert body["response_format"]["json_schema"]["strict"] is True
        check_closed(body["response_format"]["json_schema"]["schema"])
    profile = json.loads(website.requests[0].content)["response_format"]["json_schema"]["schema"]
    assert list(profile["properties"]["findings"]["properties"]) == ["quotes", "answer"]


def check_closed(schema: dict[str, object]) -> None:
    """Groq refuses a form unless every part of it is required and nothing else is allowed."""
    assert schema["type"] in {"object", "array", "string", "integer"}
    if schema["type"] == "object":
        parts = schema["properties"]
        assert isinstance(parts, dict)
        assert schema["additionalProperties"] is False and schema["required"] == list(parts)
        for part in parts.values():
            check_closed(part)
    if schema["type"] == "array":
        assert isinstance(schema["items"], dict)
        check_closed(schema["items"])
