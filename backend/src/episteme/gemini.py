"""Everything Episteme knows about Gemini, Google's AI. It writes the short answers.

If it is slow and the job is small, Groq helps out. See groq.py.

The rest of the app only calls `write`. Using another AI means writing another class with the
same two functions, write and check_key.
"""

import json
import logging
import re
import time
from collections.abc import Callable
from concurrent.futures import FIRST_COMPLETED, Future, wait
from threading import Event
from typing import Any

import httpx2

from episteme.errors import (
    KeyMissing,
    KeyRefused,
    LimitReached,
    SourceError,
    TooManyAtOnce,
    TooSlow,
    Unreachable,
)
from episteme.groq import MODEL as GROQ_MODEL
from episteme.groq import Groq
from episteme.threads import make_helpers

BASE_URL = "https://generativelanguage.googleapis.com/v1beta"
# All of these are free, and Google gives each one an allowance of its own: about 20 requests a day.
# The next model in the row helps out when one is slow, too busy or used up for today. The last one
# is quicker but simpler.
MODELS = ("gemini-4-hydrogen", "gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.5-flash-lite")
TRIES = 2
# Seconds. An answer can take minutes, but reaching Google cannot.
TIMES = httpx2.Timeout(180, connect=10)
# Seconds. After this long without an answer, we ask the next model too, and the first good answer
# wins. A higher number leaves more of the work to the best model, but the user waits longer.
PATIENCE = 75
# Seconds. If Google allows more requests this soon, waiting is better than a simpler model.
LONGEST_PAUSE = 60

log = logging.getLogger(__name__)


class Gemini:
    def __init__(
        self,
        read_key: Callable[[], str | None],
        transport: httpx2.BaseTransport | None = None,
        groq: Groq | None = None,
        before_asking: Callable[[], None] = lambda: None,
    ) -> None:
        self._read_key = read_key
        # Called before each question. It may raise LimitReached. See tries.py.
        self._before_asking = before_asking
        self._groq = groq
        self.wait = 3.0  # Seconds before trying again. Tests set it to 0.
        self.patience: float = PATIENCE
        self._pause: Callable[[float], None] = time.sleep
        self._client = httpx2.Client(
            timeout=TIMES, headers={"User-Agent": "Episteme"}, transport=transport
        )

    def check_key(self, key: str) -> None:
        """Raise KeyRefused if Google does not accept this key. This uses no allowance."""
        self._ask("GET", f"/models/{MODELS[0]}", key)

    def get_key(self) -> str:
        key = self._read_key()
        if key is None:
            raise KeyMissing("Add your free Gemini key first.")
        return key

    def write(self, task: str, text: str, form: dict[str, Any]) -> tuple[Any, str]:
        """Let the AI do a task with a text. Returns the filled-in form and the model's name."""
        key = self.get_key()
        body = {
            "systemInstruction": {"parts": [{"text": task}]},
            "contents": [{"role": "user", "parts": [{"text": text}]}],
            "generationConfig": {"responseMimeType": "application/json", "responseSchema": form},
        }
        problem: SourceError | None = None
        waiting = list(MODELS)
        groq = self._groq
        if groq and groq.can_take(task, text, form):
            # Second in the row: Gemini's best model goes first, but Groq is by far the quickest.
            waiting.insert(1, GROQ_MODEL)
        running: dict[Future[Any], str] = {}
        is_over = Event()
        # A model that lost the race may still be busy. We do not wait for it.
        helpers = make_helpers(len(waiting))
        try:
            while waiting or running:
                if waiting:
                    model = waiting.pop(0)
                    if groq and model == GROQ_MODEL:
                        running[helpers.submit(groq.write, task, text, form)] = model
                    else:
                        running[helpers.submit(self._try, model, key, body, is_over)] = model
                patience = self.patience if waiting else None
                done, _ = wait(running, patience, return_when=FIRST_COMPLETED)
                if not done:
                    log.info(
                        "%s is slow, so we ask %s too", " and ".join(running.values()), waiting[0]
                    )
                for one in done:
                    model = running.pop(one)
                    if model == GROQ_MODEL and one.exception():
                        continue  # Groq is only a helper. What it cannot do, Gemini still can.
                    try:
                        return one.result(), model
                    except KeyRefused:
                        raise
                    except Unreachable as error:
                        problem = error
                        waiting.clear()  # The other models are at the same address.
                    except (LimitReached, TooSlow) as error:
                        problem = error
                    except SourceError as error:
                        problem = problem or error
        finally:
            is_over.set()
            helpers.shutdown(wait=False)
        assert problem
        raise problem

    def _try(self, model: str, key: str, body: Any, is_over: Event) -> Any:
        """Ask one model, and once more if that can help and no other model has answered yet."""
        for _ in range(TRIES - 1):
            try:
                return self._write_with(model, key, body)
            except TooManyAtOnce as error:
                if error.seconds > LONGEST_PAUSE:
                    raise
                problem: SourceError = error
                self._pause(error.seconds)
            except (KeyRefused, LimitReached, TooSlow):
                raise  # Each model has its own allowance, so the next one may still answer.
            except SourceError as error:
                problem = error
                self._pause(self.wait)
            if is_over.is_set():
                raise problem
        return self._write_with(model, key, body)

    def _write_with(self, model: str, key: str, body: Any) -> Any:
        """Ask one model once, and log how long that took."""
        self._before_asking()
        start = time.monotonic()
        try:
            reply = self._ask("POST", f"/models/{model}:generateContent", key, body)
            answer = _read_reply(reply)
        except SourceError as error:
            log.info("%s failed after %.0f s: %s", model, time.monotonic() - start, error)
            raise
        log.info("%s answered in %.0f s, %s", model, time.monotonic() - start, _count(reply))
        return answer

    def _ask(self, method: str, path: str, key: str, body: Any = None) -> Any:
        try:
            # The key goes in a header, because addresses often end up in logs.
            response = self._client.request(
                method, BASE_URL + path, headers={"x-goog-api-key": key}, json=body
            )
            if response.is_success:
                return response.json()
        except httpx2.ReadTimeout as error:
            raise TooSlow("Gemini took too long to answer. Try again in a minute.") from error
        except (httpx2.TimeoutException, httpx2.NetworkError) as error:
            raise Unreachable(
                "Episteme could not reach Gemini. Check your internet connection and try again."
            ) from error
        except (httpx2.HTTPError, ValueError) as error:
            raise SourceError("Gemini has a problem right now. Try again in a minute.") from error
        raise _refusal(response)


def _refusal(response: httpx2.Response) -> SourceError:
    if "location is not supported" in response.text:
        return KeyRefused("Google does not offer its free Gemini service in your country.")
    if response.status_code in {401, 403} or "API_KEY_INVALID" in response.text:
        return KeyRefused("Google did not accept the Gemini key. Check it and save it again.")
    if response.status_code == 429:
        if "PerDay" in response.text:
            return LimitReached("Today's free Gemini allowance is used up. Try again tomorrow.")
        message = "Gemini allows no more requests right now. Try again in a minute."
        # Google says how long to wait, such as "retryDelay": "21s".
        delay = re.search(r'"retryDelay":\s*"([\d.]+)s"', response.text)
        return TooManyAtOnce(message, float(delay[1])) if delay else LimitReached(message)
    return SourceError("Gemini is busy right now. Try again in a minute.")


def _count(reply: Any) -> str:
    """How much Gemini read, thought and wrote. A token is about three quarters of a word."""
    used = reply.get("usageMetadata") or {}
    read, thought, wrote = (
        used.get(f"{what}TokenCount", 0) for what in ("prompt", "thoughts", "candidates")
    )
    return f"tokens read {read}, thought {thought}, wrote {wrote}"


def _read_reply(reply: Any) -> Any:
    try:
        parts = reply["candidates"][0]["content"]["parts"]
        # A part marked "thought" is the model thinking aloud, not its answer.
        return json.loads("".join(one["text"] for one in parts if not one.get("thought")))
    except (KeyError, IndexError, TypeError, ValueError) as error:
        raise SourceError("Gemini gave no usable answer. Try again.") from error
