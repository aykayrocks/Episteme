"""The user's keys for outside services, kept in the operating system's password store.

The website keeps them in each person's own browser instead (see visits.py).

On Windows that is the Credential Manager. Keys never go in the database, in Git or in a log.
"""

import os
from typing import Protocol

import keyring
from keyring.errors import KeyringError, PasswordDeleteError

SERVICE = "Episteme"
OPENALEX = "openalex"
GEMINI = "gemini"
GROQ = "groq"


class KeyStoreError(RuntimeError):
    """The password store cannot be used on this computer."""


class KeyPlace(Protocol):
    """Where keys are kept. This module is one such place."""

    def read_key(self, name: str) -> str | None: ...

    def save_key(self, name: str, key: str) -> None: ...

    def delete_key(self, name: str) -> None: ...


def read_key(name: str) -> str | None:
    """Return the key, or None. EPISTEME_OPENALEX_KEY and similar variables are used first."""
    from_environment = os.environ.get(f"EPISTEME_{name.upper()}_KEY")
    if from_environment:
        return from_environment
    try:
        return keyring.get_password(SERVICE, name)
    except KeyringError:
        # Without a password store there is no saved key. Episteme still works, with less.
        return None


def save_key(name: str, key: str) -> None:
    try:
        keyring.set_password(SERVICE, name, key)
    except KeyringError as error:
        raise KeyStoreError from error


def delete_key(name: str) -> None:
    try:
        keyring.delete_password(SERVICE, name)
    except PasswordDeleteError:
        return
    except KeyringError as error:
        raise KeyStoreError from error
