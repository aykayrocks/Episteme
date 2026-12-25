"""Everything Episteme knows about Gemini, Google's AI. It writes the short answers.

The rest of the app only calls `write`. Using another AI means writing another class with the
same two functions, write and check_key.
"""

import json
import time
from collections.abc import Callable
from typing import Any

import httpx2

from episteme.errors import (
    KeyMissing,
    KeyRefused,
    LimitReached,
    SourceError,
    TooSlow,
    Unreachable,
)

BASE_URL = "https://generativelanguage.googleapis.com/v1beta"
# All of these are free, and Google gives each one an allowance of its own: about 20 requests a day.
# The next model in the row helps out when one is too busy or used up for today. The last one is
# quicker but simpler.
MODELS = ("gemini-4-hydrogen", "gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.5-flash-lite")
TRIES = 2
# Seconds. An answer can take minutes, but reaching Google cannot.
TIMES = httpx2.Timeout(180, connect=10)


class Gemini:
    def __init__(
        self, read_key: Callable[[], str | None], transport: httpx2.BaseTransport | None = None
    ) -> None:
        self._read_key = read_key
        self.wait = 3.0  # Seconds before trying again. Tests set it to 0.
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
        """Let Gemini do a task with a text. Returns the filled-in form and the model's name."""
        key = self.get_key()
        body = {
            "systemInstruction": {"parts": [{"text": task}]},
            "contents": [{"role": "user", "parts": [{"text": text}]}],
            "generationConfig": {"responseMimeType": "application/json", "responseSchema": form},
        }
        problem: SourceError | None = None
        for model in MODELS:
            for attempt in range(TRIES):
                try:
                    reply = self._ask("POST", f"/models/{model}:generateContent", key, body)
                    return _read_reply(reply), model
                except KeyRefused:
                    raise
                except (LimitReached, TooSlow) as error:
                    problem = error
                    break  # Each model has its own allowance, so try the next one.
                except Unreachable:
                    if attempt + 1 == TRIES:
                        raise  # The other models are at the same address.
                    time.sleep(self.wait)
                except SourceError as error:
                    problem = problem or error
                    if attempt + 1 < TRIES:
                        time.sleep(self.wait)
        assert problem
        raise problem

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
        return LimitReached("Gemini allows no more requests right now. Try again in a minute.")
    return SourceError("Gemini is busy right now. Try again in a minute.")


def _read_reply(reply: Any) -> Any:
    try:
        parts = reply["candidates"][0]["content"]["parts"]
        # A part marked "thought" is the model thinking aloud, not its answer.
        return json.loads("".join(one["text"] for one in parts if not one.get("thought")))
    except (KeyError, IndexError, TypeError, ValueError) as error:
        raise SourceError("Gemini gave no usable answer. Try again.") from error
