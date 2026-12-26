"""Check how we talk to Gemini, above all when it refuses."""

import json
from threading import Event

import httpx2
import pytest
from fake_gemini import FakeGemini

from episteme.errors import KeyMissing, KeyRefused, LimitReached, SourceError
from episteme.gemini import MODELS, Gemini

USED_UP = (429, '{"quotaId": "GenerateRequestsPerDayPerProjectPerModel-FreeTier"}')
BUSY = (503, "high demand")


def make(google: FakeGemini, key: str | None = "my-key") -> Gemini:
    gemini = Gemini(lambda: key, transport=httpx2.MockTransport(google))
    gemini.wait = 0
    return gemini


def test_returns_the_answer_without_the_thinking() -> None:
    google = FakeGemini()
    google.written = {"answer": "yes"}

    assert make(google).write("task", "text", {}) == ({"answer": "yes"}, MODELS[0])
    [request] = google.requests
    assert request.headers["x-goog-api-key"] == "my-key"
    assert "my-key" not in str(request.url)


def test_uses_the_next_model_when_one_is_used_up() -> None:
    google = FakeGemini()
    google.refusals = [USED_UP]

    assert make(google).write("task", "text", {})[1] == MODELS[1]


def test_tries_again_when_gemini_is_busy() -> None:
    google = FakeGemini()
    google.refusals = [BUSY]

    assert make(google).write("task", "text", {})[1] == MODELS[0]


def test_waits_as_long_as_google_asks_and_keeps_the_better_model() -> None:
    google = FakeGemini()
    google.refusals = [(429, '{"quotaId": "PerMinute", "retryDelay": "21.5s"}')]
    gemini = make(google)
    pauses: list[float] = []
    gemini._pause = pauses.append

    assert gemini.write("task", "text", {})[1] == MODELS[0]
    assert pauses == [21.5]


@pytest.mark.parametrize("delay", ["90s", "3000s"])
def test_uses_the_next_model_when_the_wait_is_long(delay: str) -> None:
    google = FakeGemini()
    google.refusals = [(429, f'{{"retryDelay": "{delay}"}}')]

    assert make(google).write("task", "text", {})[1] == MODELS[1]


def test_logs_the_time_of_each_try_but_no_text_or_key(caplog: pytest.LogCaptureFixture) -> None:
    google = FakeGemini()
    google.refusals = [USED_UP]
    caplog.set_level("INFO", logger="episteme")

    make(google).write("task", "secret paper", {})

    assert f"{MODELS[0]} failed after 0 s" in caplog.text
    assert f"{MODELS[1]} answered in 0 s" in caplog.text
    assert "secret paper" not in caplog.text and "my-key" not in caplog.text


def test_says_so_when_everything_is_used_up() -> None:
    google = FakeGemini()
    google.refusals = [USED_UP] * len(MODELS)

    with pytest.raises(LimitReached, match="tomorrow"):
        make(google).write("task", "text", {})


@pytest.mark.parametrize(
    ("status", "text", "message"),
    [
        (400, '{"reason": "API_KEY_INVALID"}', "did not accept"),
        (403, "leaked", "did not accept"),
        (400, "User location is not supported for the API use.", "your country"),
    ],
)
def test_a_refused_key_is_not_tried_again(status: int, text: str, message: str) -> None:
    google = FakeGemini()
    google.refusals = [(status, text)] * 9

    with pytest.raises(KeyRefused, match=message):
        make(google).write("task", "text", {})
    assert len(google.requests) == 1


def test_nothing_is_sent_without_a_key() -> None:
    google = FakeGemini()

    with pytest.raises(KeyMissing):
        make(google, key=None).write("task", "text", {})
    assert google.requests == []


def test_an_unreadable_answer_is_a_problem() -> None:
    google = FakeGemini()
    gemini = Gemini(
        lambda: "k", transport=httpx2.MockTransport(lambda _: httpx2.Response(200, json={}))
    )
    gemini.wait = 0

    with pytest.raises(SourceError, match="no usable answer"):
        gemini.write("task", "text", {})
    assert google.requests == []


def refuse_with(error: type[httpx2.TransportError], asked: list[str]) -> Gemini:
    def fail(request: httpx2.Request) -> httpx2.Response:
        asked.append(request.url.path.split("/")[-1].split(":")[0])
        raise error("no answer")

    gemini = Gemini(lambda: "k", transport=httpx2.MockTransport(fail))
    gemini.wait = 0
    return gemini


@pytest.mark.parametrize("error", [httpx2.ConnectError, httpx2.ConnectTimeout, httpx2.ReadError])
def test_gives_up_soon_when_the_computer_is_offline(error: type[httpx2.TransportError]) -> None:
    asked: list[str] = []

    with pytest.raises(SourceError, match="internet connection"):
        refuse_with(error, asked).write("task", "text", {})
    assert asked == [MODELS[0]] * 2


def test_waits_only_once_for_each_model() -> None:
    asked: list[str] = []

    with pytest.raises(SourceError, match="too long"):
        refuse_with(httpx2.ReadTimeout, asked).write("task", "text", {})
    assert asked == list(MODELS)


def race(slow: dict[str, Event]) -> tuple[Gemini, list[str]]:
    """Gemini, but these models give no answer before their event is set."""
    asked: list[str] = []

    def answer(request: httpx2.Request) -> httpx2.Response:
        model = request.url.path.split("/")[-1].split(":")[0]
        asked.append(model)
        if model in slow:
            assert slow[model].wait(10)
        parts = [{"text": json.dumps({"by": model})}]
        return httpx2.Response(200, json={"candidates": [{"content": {"parts": parts}}]})

    gemini = Gemini(lambda: "k", transport=httpx2.MockTransport(answer))
    gemini.wait = 0
    gemini.patience = 0.05
    return gemini, asked


def test_asks_the_next_model_too_when_one_is_slow() -> None:
    late = Event()
    gemini, asked = race({MODELS[0]: late})

    try:
        assert gemini.write("task", "text", {}) == ({"by": MODELS[1]}, MODELS[1])
    finally:
        late.set()
    assert asked == list(MODELS[:2])


def test_a_slow_model_can_still_win_when_the_others_refuse() -> None:
    late = Event()
    gemini, _ = race({MODELS[0]: late})
    really_ask = gemini._write_with

    def write_with(model: str, key: str, body: object) -> object:
        if model == MODELS[0]:
            return really_ask(model, key, body)
        if model == MODELS[-1]:
            late.set()  # Only now, when all others have refused, the first one answers.
        raise LimitReached("used up")

    gemini._write_with = write_with  # type: ignore[method-assign]

    assert gemini.write("task", "text", {})[1] == MODELS[0]
