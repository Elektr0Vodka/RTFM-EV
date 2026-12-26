"""What a user does on purpose with something that only a LAN observer heard.

The one place on the server where that becomes something of our own, and a deliberate way
out: from then on the outbound guard knows nothing of it. Off until the user turns the
switch on (Viewpoints, on the LAN Observers page), and refused here while it is off, also
for a browser that still shows the button.

The router of LAN observers may not write our own tables, so this is a module of its own.
It asks ``lan_observer_service`` one question and reads nothing an observer reported: the
key, name and type come from the browser, as the user saw them in the question they agreed
to. ``LAN_ACTIONS`` in ``tests/test_outbound_paths.py`` lists every action, with the reason.
A new one is the owner's decision first.
"""

from typing import Annotated

from fastapi import APIRouter
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field

from app.lan_observer.service import ObserverRefused, lan_observer_service
from app.mesh_names import shown_name
from app.models import Contact
from app.repository import ContactRepository
from app.routers.contacts import finish_new_contact

router = APIRouter(prefix="/lan-observers", tags=["lan-observers"])


class LanContactAdd(BaseModel):
    """Without a position: that one stays in the viewpoint."""

    model_config = ConfigDict(extra="forbid")

    public_key: Annotated[str, Field(pattern=r"^[0-9a-f]{64}$")]
    name: Annotated[str, Field(max_length=200)] | None = None
    type: Annotated[int, Field(ge=0, le=4, description="As in an advert; 4 is a sensor")] = 0


def _refused(status_code: int, code: str, detail: str) -> JSONResponse:
    return JSONResponse(
        status_code=status_code, content={"detail": detail, "code": code, "params": {}}
    )


@router.post("/add-contact", response_model=Contact)
async def add_lan_node_as_contact(new: LanContactAdd) -> Contact | JSONResponse:
    """Make a contact of a node that only an observer heard.

    403 while the user has not turned this on. 409 for the radio RTFM-EV itself uses and
    for a node that is a contact already: neither is changed. A contact of which only the
    start of the key was known gets the whole key and keeps its name. The name is stored the way
    it is shown, without line breaks and characters that cannot be seen.
    """
    try:
        await lan_observer_service.check_add_contact(new.public_key)
    except ObserverRefused as refused:
        return _refused(403 if refused.code == "switched_off" else 409, refused.code, str(refused))
    name = shown_name(new.name) or None
    if not await ContactRepository.add_if_new(new.public_key, name, new.type):
        return _refused(409, "already_contact", "This node is in your contacts already")
    stored = await ContactRepository.get_by_key(new.public_key)
    return await finish_new_contact(new.public_key, stored.name if stored else name)
