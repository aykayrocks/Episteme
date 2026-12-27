"""The user's choices about how Episteme works. Keys are not here: see user_keys.py."""

from fastapi import APIRouter, Request
from pydantic import BaseModel
from sqlalchemy import Engine
from sqlalchemy.orm import Session

from episteme.models import Setting

router = APIRouter(prefix="/api/settings")

USE_GROQ = "use_groq"


class Switch(BaseModel):
    on: bool


def is_groq_on(engine: Engine) -> bool:
    """True if the user lets short texts go to Groq. A key alone is not enough."""
    with Session(engine) as session:
        setting = session.get(Setting, USE_GROQ)
        return setting is not None and setting.value == "yes"


@router.get("/groq")
def get_groq(request: Request) -> Switch:
    return Switch(on=is_groq_on(request.app.state.engine))


@router.put("/groq")
def set_groq(switch: Switch, request: Request) -> Switch:
    with Session(request.app.state.engine) as session:
        session.merge(Setting(key=USE_GROQ, value="yes" if switch.on else "no"))
        session.commit()
    return switch
