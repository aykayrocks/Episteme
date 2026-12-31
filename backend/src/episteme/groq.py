"""Everything Episteme knows about Groq, which steps in for Gemini on small jobs.

Groq runs open AI models very fast, but its free plan takes only short texts. So it never gets a
long paper, and Episteme works without it. Groq is a company, not the Grok of X.
"""

import json
import logging
import time
from collections.abc import Callable
from typing import Any

import httpx2

from episteme.errors import KeyRefused, LimitReached, SourceError, TooSlow, Unreachable

BASE_URL = "https://api.groq.com/openai/v1"
MODEL = "openai/gpt-oss-120b"
# Tokens a minute on the free plan. A token is about four letters. The instructions, the text and
# the room for the answer have to fit in it together, or Groq refuses the request.
MOST_TOKENS = 8000
ANSWER_TOKENS = 3000
BYTES_PER_TOKEN = 4
# Seconds. Groq answers in seconds or not at all.
TIMES = httpx2.Timeout(60, connect=10)

log = logging.getLogger(__name__)


class Groq:
    def __init__(
        self,
        read_key: Callable[[], str | None],
        transport: httpx2.BaseTransport | None = None,
        is_on: Callable[[], bool] = lambda: True,
    ) -> None:
        self._read_key = read_key
        self._is_on = is_on
        self._client = httpx2.Client(
            timeout=TIMES, headers={"User-Agent": "Episteme"}, transport=transport
        )

    def check_key(self, key: str) -> None:
        """Raise KeyRefused if Groq does not accept this key. This uses no allowance."""
        self._ask("GET", "/models", key)

    def can_take(self, task: str, text: str, form: dict[str, Any]) -> bool:
        """True if the user allows it and has a key, and the job is small enough."""
        # Bytes, because letters outside English take more tokens, and more bytes too.
        size = len((task + text + json.dumps(_translate(form))).encode())
        fits = size / BYTES_PER_TOKEN + ANSWER_TOKENS <= MOST_TOKENS
        return fits and self._is_on() and self._read_key() is not None

    def write(self, task: str, text: str, form: dict[str, Any]) -> Any:
        """Let Groq do a task with a text, and return the filled-in form."""
        key = self._read_key()
        if key is None:
            raise KeyRefused("There is no Groq key.")
        schema = {"name": "answer", "strict": True, "schema": _translate(form)}
        body = {
            "model": MODEL,
            "messages": [{"role": "system", "content": task}, {"role": "user", "content": text}],
            "response_format": {"type": "json_schema", "json_schema": schema},
            "max_completion_tokens": ANSWER_TOKENS,
            # Thinking takes room away from the answer.
            "reasoning_effort": "low",
        }
        start = time.monotonic()
        try:
            answer = _read_reply(self._ask("POST", "/chat/completions", key, body))
        except SourceError as error:
            log.info("Groq failed after %.0f s: %s", time.monotonic() - start, error)
            raise
        log.info("Groq answered in %.0f s", time.monotonic() - start)
        return answer

    def _ask(self, method: str, path: str, key: str, body: Any = None) -> Any:
        try:
            response = self._client.request(
                method, BASE_URL + path, headers={"Authorization": f"Bearer {key}"}, json=body
            )
            if response.is_success:
                return response.json()
        except httpx2.ReadTimeout as error:
            raise TooSlow("Groq took too long to answer. Try again in a minute.") from error
        except (httpx2.TimeoutException, httpx2.NetworkError) as error:
            raise Unreachable(
                "Episteme could not reach Groq. Check your internet connection and try again."
            ) from error
        except (httpx2.HTTPError, ValueError) as error:
            raise SourceError("Groq has a problem right now. Try again in a minute.") from error
        if response.status_code in {401, 403}:
            raise KeyRefused("Groq did not accept the key. Check it and save it again.")
        if response.status_code == 429:
            raise LimitReached("Groq allows no more requests right now.")
        # 413 means that the text was too long after all.
        raise SourceError(f"Groq did not do it (status {response.status_code}).")


def _translate(form: dict[str, Any]) -> dict[str, Any]:
    """Write a form for Gemini the way Groq wants it. Groq also wants no other fields allowed."""
    new: dict[str, Any] = {"type": form["type"].lower()}
    if "description" in form:
        new["description"] = form["description"]
    if "items" in form:
        new["items"] = _translate(form["items"])
    if "properties" in form:
        # Groq fills in the fields in this order, so the quotes still come before the answer.
        new["properties"] = {name: _translate(one) for name, one in form["properties"].items()}
        new["required"] = list(form["properties"])
        new["additionalProperties"] = False
    return new


def _read_reply(reply: Any) -> Any:
    try:
        return json.loads(reply["choices"][0]["message"]["content"])
    except (KeyError, IndexError, TypeError, ValueError) as error:
        raise SourceError("Groq gave no usable answer.") from error
