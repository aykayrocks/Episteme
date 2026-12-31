"""Problems with an outside service, such as OpenAlex or Gemini, explained for the user."""

from fastapi import HTTPException


class SourceError(RuntimeError):
    """The service gave no usable answer. The message is written for the user."""


class KeyRefused(SourceError):
    """The service does not accept the key."""


class KeyMissing(KeyRefused):
    """The user has not saved a key yet."""


class Unreachable(SourceError):
    """The computer is most likely offline."""


class TooSlow(SourceError):
    """The service took the question and never answered."""


class LimitReached(SourceError):
    """The service allows no more requests for now."""


class TooManyAtOnce(LimitReached):
    """The service allows more requests after this many seconds, not only tomorrow."""

    def __init__(self, message: str, seconds: float) -> None:
        super().__init__(message)
        self.seconds = seconds


class Busy(LimitReached):
    """The service is only busy, so asking again soon can work."""


class SearchesOver(LimitReached):
    """The free searches of today are used up. With a key of their own, the person can go on."""


def explain(error: SourceError) -> HTTPException:
    """Turn a problem into a reply that the page can show."""
    if isinstance(error, KeyMissing):
        return refuse(400, "key_missing", str(error))
    if isinstance(error, KeyRefused):
        return refuse(400, "key_refused", str(error))
    if isinstance(error, SearchesOver):
        return refuse(429, "searches_over", str(error))
    if isinstance(error, LimitReached):
        return refuse(429, "limit_reached", str(error))
    return refuse(502, "source_problem", str(error))


def refuse(status: int, code: str, message: str) -> HTTPException:
    return HTTPException(status, {"code": code, "message": message})
