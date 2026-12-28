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

from episteme.errors import NoDrive, SourceError

SIGN_IN = "https://accounts.google.com/o/oauth2/v2/auth"
TOKENS = "https://oauth2.googleapis.com/token"
REVOKE = "https://oauth2.googleapis.com/revoke"
ISSUERS = {"https://accounts.google.com", "accounts.google.com"}
# This lets Episteme open only the files that the person picks, and the ones it made itself.
DRIVE = "https://www.googleapis.com/auth/drive.file"


class SignInFailed(RuntimeError):
    """Google did not say who this is."""


@dataclass(frozen=True)
class Welcome:
    """What Google tells us after someone signed in."""

    google_id: str
    name: str
    email: str
    has_drive: bool
    # Google gives this only the first time. It works until the person takes it back.
    drive_permission: str | None


class Google:
    def __init__(
        self, client_id: str, client_secret: str, transport: httpx2.BaseTransport | None = None
    ) -> None:
        self._id = client_id
        self._secret = client_secret
        self._client = httpx2.Client(
            timeout=15, headers={"User-Agent": "Episteme"}, transport=transport
        )

    def sign_in_address(
        self, come_back_to: str, state: str, nonce: str, verifier: str, drive_for: str | None
    ) -> str:
        """The page of Google where someone signs in.

        drive_for is the Google ID of someone who said no to Drive before and now wants it.
        """
        fingerprint = hashlib.sha256(verifier.encode()).digest()
        details = {
            "client_id": self._id,
            "redirect_uri": come_back_to,
            "response_type": "code",
            "scope": f"openid email profile {DRIVE}",
            "access_type": "offline",
            "state": state,
            "nonce": nonce,
            "code_challenge": base64.urlsafe_b64encode(fingerprint).decode().rstrip("="),
            "code_challenge_method": "S256",
            # Google asks for a permission again only if we tell it to.
            "prompt": "consent" if drive_for else "select_account",
        }
        if drive_for:
            details["login_hint"] = drive_for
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
            has_drive = DRIVE in reply.get("scope", "").split()
            return Welcome(
                google_id=about["sub"],
                name=about.get("name") or email or "You",
                email=email,
                has_drive=has_drive,
                drive_permission=reply.get("refresh_token") if has_drive else None,
            )
        except (httpx2.HTTPError, ValueError, KeyError, TypeError) as error:
            # Only the kind of error. Its text could hold the code or a permission.
            raise SignInFailed(type(error).__name__) from None

    @property
    def project(self) -> str:
        """The number of our project at Google. A client ID starts with it."""
        return self._id.split("-")[0]

    def renew(self, permission: str) -> str:
        """Get a pass that opens the person's files in Drive for an hour."""
        form = {
            "client_id": self._id,
            "client_secret": self._secret,
            "refresh_token": permission,
            "grant_type": "refresh_token",
        }
        try:
            response = self._client.post(TOKENS, data=form)
            reply = response.json()
            if response.status_code == 400 and reply.get("error") == "invalid_grant":
                raise NoDrive
            return str(reply["access_token"])
        except (httpx2.HTTPError, ValueError, KeyError, TypeError) as error:
            # Only the kind of error. Its text could hold the permission.
            kind = type(error).__name__
            raise SourceError(f"Google gave no usable answer ({kind}). Try again.") from None

    def take_back(self, permission: str) -> bool:
        """Tell Google that Episteme no longer needs any permission. False if that failed."""
        try:
            response = self._client.post(REVOKE, data={"token": permission})
        except httpx2.HTTPError:
            return False
        # 400 means that the person took it back already.
        return response.is_success or response.status_code == 400


def _read_token(token: str) -> dict[str, Any]:
    """Read who signed in. It came straight from Google, so its signature needs no check."""
    middle = token.split(".")[1]
    about: dict[str, Any] = json.loads(base64.urlsafe_b64decode(middle + "=" * (-len(middle) % 4)))
    return about
