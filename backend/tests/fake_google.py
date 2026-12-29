"""A stand-in for signing in with Google, so tests need no account and no internet."""

import base64
import hashlib
import json
import time
from typing import Any
from urllib.parse import parse_qs, urlsplit

import httpx2

CLIENT_ID = "our-id"
CLIENT_SECRET = "our-secret"


class FakeGoogle:
    """Each test sets who is at the computer."""

    def __init__(self) -> None:
        self.person = {"sub": "g-ann", "name": "Ann", "email": "ann@example.com"}
        self.lies: dict[str, Any] = {}  # Wrong things to say about who signed in.
        self.is_down = False
        self.last_question: dict[str, str] = {}
        self._codes: dict[str, dict[str, str]] = {}

    def agree(self, address: str) -> dict[str, str]:
        """What a person does at Google. Returns what the browser takes back to Episteme."""
        question = {name: one[0] for name, one in parse_qs(urlsplit(address).query).items()}
        self.last_question = question
        code = f"code-{len(self._codes)}"
        self._codes[code] = question
        return {"code": code, "state": question["state"]}

    def __call__(self, request: httpx2.Request) -> httpx2.Response:
        if self.is_down:
            raise httpx2.ConnectError("offline")
        form = {name: one[0] for name, one in parse_qs(request.content.decode()).items()}
        question = self._codes.pop(form["code"], None)
        fingerprint = hashlib.sha256(form["code_verifier"].encode()).digest()
        is_right = (
            question is not None
            and form["client_secret"] == CLIENT_SECRET
            and form["redirect_uri"] == question["redirect_uri"]
            and base64.urlsafe_b64encode(fingerprint).decode().rstrip("=")
            == question["code_challenge"]
        )
        if question is None or not is_right:
            return httpx2.Response(400, json={"error": "invalid_grant"})
        about = {
            "iss": "https://accounts.google.com",
            "aud": CLIENT_ID,
            "exp": time.time() + 3600,
            "nonce": question["nonce"],
            **self.person,
            **self.lies,
        }
        middle = base64.urlsafe_b64encode(json.dumps(about).encode()).decode().rstrip("=")
        reply = {"id_token": f"head.{middle}.signature", "scope": "openid", "access_token": "a"}
        return httpx2.Response(200, json=reply)
