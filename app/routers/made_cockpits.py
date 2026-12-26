"""Cockpits saved from the cockpit editor or imported, stored per install.

A cockpit is a small file of typed values; ``app/cockpit_documents.py`` rebuilds
it before it is stored, so nothing else can be in here. Local only: nothing is
sent over RF, no field can hold an address, and a cockpit never holds a message,
a node name or a position.
"""

from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Request

from app.cockpit_documents import COCKPIT_BYTES_MAX, CockpitError, parse_cockpit
from app.models import MadeCockpit
from app.repository.made_cockpits import MadeCockpitRepository

MADE_COCKPIT_MAX = 40

router = APIRouter(prefix="/cockpits/made", tags=["cockpits"])

_BODY = {
    "requestBody": {
        "required": True,
        "content": {"application/json": {"schema": {"type": "object"}}},
        "description": f"The cockpit file, at most {COCKPIT_BYTES_MAX} bytes",
    }
}


async def _cockpit_in_body(request: Request) -> dict[str, Any]:
    """The checked cockpit file in the body. Reading stops at the size limit.

    JSON only: a request that says it carries something else is one a page of
    another site can send without asking first.
    """
    kind = request.headers.get("content-type", "").split(";")[0].strip().lower()
    if kind != "application/json":
        raise HTTPException(status_code=415, detail="The cockpit file is sent as application/json")
    raw = bytearray()
    async for chunk in request.stream():
        raw += chunk
        if len(raw) > COCKPIT_BYTES_MAX:
            raise HTTPException(status_code=413, detail="The cockpit file is too large")
    try:
        return parse_cockpit(bytes(raw))
    except CockpitError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


CockpitBody = Annotated[dict[str, Any], Depends(_cockpit_in_body)]


def _not_found() -> HTTPException:
    return HTTPException(status_code=404, detail="Cockpit not found")


@router.get("", response_model=list[MadeCockpit])
async def list_made_cockpits() -> list[MadeCockpit]:
    """Every saved cockpit, oldest first."""
    return await MadeCockpitRepository.list()


@router.post("", response_model=MadeCockpit, openapi_extra=_BODY)
async def create_made_cockpit(cockpit: CockpitBody) -> MadeCockpit:
    """Store a cockpit file.

    409 at the limit, 413 too large, 415 not sent as JSON, 422 not a usable cockpit.
    """
    made = await MadeCockpitRepository.create(cockpit, MADE_COCKPIT_MAX)
    if made is None:
        raise HTTPException(status_code=409, detail=f"At most {MADE_COCKPIT_MAX} cockpits")
    return made


@router.put("/{cockpit_id}", response_model=MadeCockpit, openapi_extra=_BODY)
async def update_made_cockpit(cockpit_id: str, cockpit: CockpitBody) -> MadeCockpit:
    """Replace a saved cockpit."""
    made = await MadeCockpitRepository.update(cockpit_id, cockpit)
    if made is None:
        raise _not_found()
    return made


@router.delete("/{cockpit_id}")
async def delete_made_cockpit(cockpit_id: str) -> dict[str, bool]:
    """Delete a saved cockpit."""
    if not await MadeCockpitRepository.delete(cockpit_id):
        raise _not_found()
    return {"deleted": True}
