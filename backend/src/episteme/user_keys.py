"""Saving the user's own keys. A key goes in and never comes back out to the page."""

from typing import Annotated, Literal

from fastapi import APIRouter, Request
from pydantic import BaseModel, SecretStr, StringConstraints
from sqlalchemy import update

from episteme.errors import SourceError, explain, refuse
from episteme.keys import KeyPlace, KeyStoreError
from episteme.models import Paper
from episteme.people import person_of
from episteme.settings import use_groq

router = APIRouter(prefix="/api/keys")

# Each name is also the name of the service in app.state, and of the key in keys.py.
Service = Literal["openalex", "gemini", "groq"]


class KeyStatus(BaseModel):
    saved: bool


class NewKey(BaseModel):
    # SecretStr shows ********** if the value is ever printed or logged.
    key: Annotated[SecretStr, StringConstraints(max_length=200)]


@router.get("/{service}")
def get_status(service: Service, request: Request) -> KeyStatus:
    place: KeyPlace = request.app.state.keys
    return KeyStatus(saved=place.read_key(service) is not None)


@router.put("/{service}")
def save(service: Service, new: NewKey, request: Request) -> KeyStatus:
    key = new.key.get_secret_value().strip()
    if not key.isascii() or not key.isprintable() or not key or " " in key:
        raise refuse(422, "key_refused", "That does not look like a key.")
    try:
        getattr(request.app.state, service).check_key(key)
        request.app.state.keys.save_key(service, key)
        if service == "groq":
            use_groq(person_of(request), on=True)
        if service == "openalex":
            # With a key, OpenAlex gives us PDFs that other websites refused. So look again.
            with person_of(request).session() as session:
                session.execute(update(Paper).values(has_looked_online=False))
                session.commit()
    except SourceError as error:
        raise explain(error) from error
    except KeyStoreError as error:
        message = "This computer's password store did not accept the key."
        raise refuse(503, "key_store", message) from error
    return KeyStatus(saved=True)


@router.delete("/{service}")
def forget(service: Service, request: Request) -> KeyStatus:
    try:
        request.app.state.keys.delete_key(service)
        if service == "groq":
            use_groq(person_of(request), on=False)
    except KeyStoreError as error:
        message = "This computer's password store could not remove the key."
        raise refuse(503, "key_store", message) from error
    return get_status(service, request)
