"""Everything Episteme knows about signing in with Google.

The steps are those of https://developers.google.com/identity/protocols/oauth2/web-server
"""

import base64
import hashlib
import json
import time
from dataclasses import dataclass
from typing import Any
from urllib.parse import urlencode

import httpx2

SIGN_IN = "https://accounts.google.com/o/oauth2/v2/auth"
TOKENS = "https://oauth2.googleapis.com/token"
ISSUERS = {"https://accounts.google.com", "accounts.google.com"}


class SignInFailed(RuntimeError):
    """Google did not say who this is."""


@dataclass(frozen=True)
class Welcome:
    """What Google tells us after someone signed in."""

    google_id: str
    name: str
    email: str


class Google:
    def __init__(
        self, client_id: str, client_secret: str, transport: httpx2.BaseTransport | None = None
    ) -> None:
        self._id = client_id
        self._secret = client_secret
        self._client = httpx2.Client(
            timeout=15, headers={"User-Agent": "Episteme"}, transport=transport
        )

    def sign_in_address(self, come_back_to: str, state: str, nonce: str, verifier: str) -> str:
        """The page of Google where someone signs in."""
        fingerprint = hashlib.sha256(verifier.encode()).digest()
        details = {
            "client_id": self._id,
            "redirect_uri": come_back_to,
            "response_type": "code",
            "scope": "openid email profile",
            "state": state,
            "nonce": nonce,
            "code_challenge": base64.urlsafe_b64encode(fingerprint).decode().rstrip("="),
            "code_challenge_method": "S256",
            # Several people can use one browser.
            "prompt": "select_account",
        }
        return f"{SIGN_IN}?{urlencode(details)}"

    def finish(self, code: str, come_back_to: str, nonce: str, verifier: str) -> Welcome:
        """Exchange the code that the browser brought back for the person's name."""
        form = {
            "client_id": self._id,
            "client_secret": self._secret,
            "code": code,
            "code_verifier": verifier,
            "grant_type": "authorization_code",
            "redirect_uri": come_back_to,
        }
        try:
            response = self._client.post(TOKENS, data=form)
            if not response.is_success:
                raise SignInFailed(f"Google answered with status {response.status_code}.")
            reply = response.json()
            about = _read_token(reply["id_token"])
            is_ours = (
                about["iss"] in ISSUERS
                and about["aud"] == self._id
                and about["exp"] > time.time()
                and about["nonce"] == nonce
            )
            if not is_ours:
                raise SignInFailed("The reply was not meant for us.")
            email = about.get("email", "")
            return Welcome(about["sub"], about.get("name") or email or "You", email)
        except (httpx2.HTTPError, ValueError, KeyError, TypeError) as error:
            # Only the kind of error. Its text could hold the code.
            raise SignInFailed(type(error).__name__) from None


def _read_token(token: str) -> dict[str, Any]:
    """Read who signed in. It came straight from Google, so its signature needs no check."""
    middle = token.split(".")[1]
    about: dict[str, Any] = json.loads(base64.urlsafe_b64decode(middle + "=" * (-len(middle) % 4)))
    return about
