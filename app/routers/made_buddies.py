"""Buddies made in the character editor, stored per install.

A made buddy is a name and the editor's share code (a look and a name; nothing
that is run). The server keeps the code as it is after checking what is in it:
typed values only, with size limits (``check_made_buddy_code`` in models).
Local only: nothing is sent over RF.
"""

from fastapi import APIRouter, HTTPException

from app.models import MADE_BUDDY_MAX, MadeBuddy, MadeBuddyWrite
from app.repository.made_buddies import MadeBuddyRepository

router = APIRouter(prefix="/buddies/made", tags=["buddies"])


def _not_found() -> HTTPException:
    return HTTPException(status_code=404, detail="Buddy not found")


@router.get("", response_model=list[MadeBuddy])
async def list_made_buddies() -> list[MadeBuddy]:
    """Every made buddy, oldest first."""
    return await MadeBuddyRepository.list()


@router.post("", response_model=MadeBuddy)
async def create_made_buddy(body: MadeBuddyWrite) -> MadeBuddy:
    """Store a made buddy. 409 at the limit."""
    if await MadeBuddyRepository.count() >= MADE_BUDDY_MAX:
        raise HTTPException(status_code=409, detail=f"At most {MADE_BUDDY_MAX} made buddies")
    return await MadeBuddyRepository.create(body.name, body.code)


@router.put("/{buddy_id}", response_model=MadeBuddy)
async def update_made_buddy(buddy_id: str, body: MadeBuddyWrite) -> MadeBuddy:
    """Replace a made buddy's name and code."""
    buddy = await MadeBuddyRepository.update(buddy_id, body.name, body.code)
    if buddy is None:
        raise _not_found()
    return buddy


@router.delete("/{buddy_id}")
async def delete_made_buddy(buddy_id: str) -> dict[str, bool]:
    """Delete a made buddy."""
    if not await MadeBuddyRepository.delete(buddy_id):
        raise _not_found()
    return {"deleted": True}
