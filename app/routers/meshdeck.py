"""MeshDeck: the stored column set of the side-by-side message page.

Only the column set lives here. Columns load their messages through
``GET /api/messages`` (channel, contact, or ``q`` for a keyword) and follow new
ones over the WebSocket ``message`` event, matched in the browser. Local only:
nothing is sent over RF.
"""

from fastapi import APIRouter

from app.models import MeshDeckState
from app.repository.meshdeck import MeshDeckRepository

router = APIRouter(prefix="/meshdeck", tags=["meshdeck"])


@router.get("", response_model=MeshDeckState)
async def get_meshdeck() -> MeshDeckState:
    """The stored MeshDeck columns, left to right (empty until the first save)."""
    return MeshDeckState(columns=await MeshDeckRepository.get())


@router.put("", response_model=MeshDeckState)
async def put_meshdeck(state: MeshDeckState) -> MeshDeckState:
    """Replace the stored column set (the whole list, in display order)."""
    return MeshDeckState(columns=await MeshDeckRepository.set(state.columns))
