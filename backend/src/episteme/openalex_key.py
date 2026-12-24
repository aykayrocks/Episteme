"""Saving the user's OpenAlex key. The key goes in and never comes back out to the page."""

from typing import Annotated

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, SecretStr, StringConstraints

from episteme import keys
from episteme.openalex import SourceError
from episteme.search import explain

router = APIRouter(prefix="/api/openalex-key")


class KeyStatus(BaseModel):
    saved: bool


class NewKey(BaseModel):
    # SecretStr shows ********** if the value is ever printed or logged.
    key: Annotated[SecretStr, StringConstraints(max_length=200)]


@router.get("")
def get_status() -> KeyStatus:
    return KeyStatus(saved=keys.read_key(keys.OPENALEX) is not None)


@router.put("")
def save(new: NewKey, request: Request) -> KeyStatus:
    key = new.key.get_secret_value().strip()
    if not key.isascii() or not key.isprintable() or not key or " " in key:
        raise HTTPException(
            422, {"code": "key_refused", "message": "That does not look like an OpenAlex key."}
        )
    try:
        request.app.state.openalex.check_key(key)
        keys.save_key(keys.OPENALEX, key)
    except SourceError as error:
        raise explain(error) from error
    except keys.KeyStoreError as error:
        message = "This computer's password store did not accept the key."
        raise HTTPException(503, {"code": "key_store", "message": message}) from error
    return KeyStatus(saved=True)


@router.delete("")
def forget() -> KeyStatus:
    try:
        keys.delete_key(keys.OPENALEX)
    except keys.KeyStoreError as error:
        message = "This computer's password store could not remove the key."
        raise HTTPException(503, {"code": "key_store", "message": message}) from error
    return get_status()
