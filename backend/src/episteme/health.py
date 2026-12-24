"""The health check: can the backend answer, and can it read the database?"""

import logging
from typing import Literal

from fastapi import APIRouter, Request, Response, status
from pydantic import BaseModel
from sqlalchemy.exc import SQLAlchemyError

from episteme.database import read_schema_version

logger = logging.getLogger(__name__)
router = APIRouter()


class Health(BaseModel):
    """The shape of the reply. FastAPI turns it into JSON and checks it for us."""

    status: Literal["healthy", "unhealthy"]
    database: Literal["connected", "unavailable"]
    schema_version: str | None


@router.get("/api/health", responses={503: {"model": Health}})
def get_health(request: Request, response: Response) -> Health:
    try:
        version = read_schema_version(request.app.state.engine)
    except SQLAlchemyError:
        # The full error goes to the terminal. The page only learns that something is wrong.
        logger.exception("The health check could not read the database")
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
        return Health(status="unhealthy", database="unavailable", schema_version=None)
    return Health(status="healthy", database="connected", schema_version=version)
