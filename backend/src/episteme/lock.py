"""Locking a small secret, so that only the website itself can open it again.

What a browser keeps for us is locked like this, so nobody can read it there or make one up.
"""

import json
from typing import Any


class Lock:
    def __init__(self, secret: str) -> None:
        """secret comes from Fernet.generate_key(). Raises ValueError if it does not."""
        # Only the website has this package. A laptop never gets here.
        from cryptography.fernet import Fernet, InvalidToken

        self._fernet = Fernet(secret)
        self._refusal = InvalidToken

    def close(self, purpose: str, content: Any) -> str:
        """Lock something. It opens only for the same purpose, so one cannot pass for another."""
        text = json.dumps({"purpose": purpose, "content": content})
        return self._fernet.encrypt(text.encode()).decode()

    def open(self, purpose: str, locked: str | None, seconds: int | None = None) -> Any:
        """Return what is inside. None if it is not ours, changed, or older than this."""
        if not locked:
            return None
        try:
            inside = json.loads(self._fernet.decrypt(locked.encode(), ttl=seconds))
        except self._refusal:
            return None
        return inside["content"] if inside["purpose"] == purpose else None
