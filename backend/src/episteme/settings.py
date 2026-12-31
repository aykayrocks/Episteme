"""The user's choices about how Episteme works. Keys are not here: see user_keys.py."""

from fastapi import APIRouter, Request
from pydantic import BaseModel
from sqlalchemy import select

from episteme.models import Setting
from episteme.people import Person, person_of

router = APIRouter(prefix="/api/settings")

USE_GROQ = "use_groq"


class Switch(BaseModel):
    on: bool


def is_groq_on(person: Person) -> bool:
    """True if short texts may go to Groq. Adding a key turns it on, removing it turns it off."""
    with person.session() as session:
        chosen = select(Setting.value).where(Setting.key == USE_GROQ)
        return session.scalar(chosen) == "yes"


def use_groq(person: Person, *, on: bool) -> None:
    with person.session() as session:
        session.merge(Setting(owner_id=person.id, key=USE_GROQ, value="yes" if on else "no"))
        session.commit()


@router.get("/groq")
def get_groq(request: Request) -> Switch:
    return Switch(on=is_groq_on(person_of(request)))


@router.put("/groq")
def set_groq(switch: Switch, request: Request) -> Switch:
    use_groq(person_of(request), on=switch.on)
    return switch
