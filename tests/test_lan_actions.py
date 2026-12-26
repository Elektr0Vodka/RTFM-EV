"""What the user may do on purpose with something only a LAN observer heard.

The switches are stored on the server and hold there: a browser that still shows a button
gets nowhere with it. What is ours already is never changed.
"""

import pytest

from app.repository import ContactRepository
from app.routers import lan_actions
from tests.test_lan_observer_chat import service  # noqa: F401  (fixture)
from tests.test_lan_observer_counts import api  # noqa: F401  (fixture)
from tests.test_lan_observer_packets import OWN, configure, events  # noqa: F401  (fixture)

LAKE = "c4" * 32
ADD = "/api/lan-observers/add-contact"


@pytest.fixture
async def allowed(api, service, monkeypatch):  # noqa: F811
    monkeypatch.setattr(lan_actions, "lan_observer_service", service)
    await configure(service, viewpoints=True, add_contacts=True)
    return api


async def add(client, **changes):
    return await client.post(ADD, json={"public_key": LAKE, "name": "Lake", "type": 2, **changes})


async def test_it_becomes_a_contact(allowed, monkeypatch):
    told = []
    monkeypatch.setattr("app.websocket.broadcast_event", lambda *event: told.append(event[0]))
    answer = await add(allowed)
    assert answer.status_code == 200
    contact = await ContactRepository.get_by_key(LAKE)
    assert contact is not None
    assert (contact.name, contact.type) == ("Lake", 2)
    assert (contact.lat, contact.lon, contact.last_seen, contact.last_advert) == (None,) * 4
    assert not contact.on_radio and not contact.favorite
    assert answer.json()["public_key"] == LAKE
    assert told == ["contact"]


@pytest.mark.parametrize(
    "off",
    [{"add_contacts": False}, {"viewpoints": False}, {"read_packets": False}, {"enabled": False}],
)
async def test_refused_while_the_switch_or_viewpoints_are_off(allowed, service, off):  # noqa: F811
    settings = {"viewpoints": True, "add_contacts": True, "reply": True, **off}
    await configure(service, **settings)
    answer = await add(allowed)
    assert (answer.status_code, answer.json()["code"]) == (403, "switched_off")
    assert await ContactRepository.get_by_key(LAKE) is None


async def test_a_contact_is_never_changed(allowed):
    await ContactRepository.upsert({"public_key": LAKE, "name": "My own name", "type": 1})
    before = await ContactRepository.get_by_key(LAKE)
    answer = await add(allowed, name="Old advert name")
    assert (answer.status_code, answer.json()["code"]) == (409, "already_contact")
    assert await ContactRepository.get_by_key(LAKE) == before


async def test_a_contact_with_only_the_start_of_the_key_keeps_its_name(allowed):
    await ContactRepository.upsert({"public_key": LAKE[:12], "name": "My own name", "type": 0})
    assert (await add(allowed, name="Old advert name")).json()["name"] == "My own name"
    contact = await ContactRepository.get_by_key(LAKE)
    assert contact is not None and (contact.name, contact.type) == ("My own name", 2)
    assert await ContactRepository.get_by_key(LAKE[:12]) is None


@pytest.mark.parametrize(
    ("start", "also"),
    [
        ({"public_key": LAKE[:12]}, None),  # without a name, as a direct message leaves it
        ({"public_key": LAKE[:2], "name": "Whose?"}, "c4" + "00" * 31),  # fits two nodes
    ],
)
async def test_else_it_gets_the_name_that_was_asked(allowed, start, also):
    await ContactRepository.upsert({"type": 0, **start})
    if also:
        await ContactRepository.upsert({"public_key": also, "name": "Other", "type": 1})
    assert (await add(allowed)).json()["name"] == "Lake"


async def test_our_own_radio_is_refused(allowed):
    answer = await add(allowed, public_key=OWN)
    assert (answer.status_code, answer.json()["code"]) == (409, "own_radio")
    assert await ContactRepository.get_by_key(OWN) is None
    assert (await allowed.get("/api/lan-observers")).json()["own_keys"] == [OWN]


@pytest.mark.parametrize(
    ("name", "stored"),
    [
        ("Bob\n!reboot now \u202ewww.evil.example", "Bob!reboot now www.evil.example"),
        ("\u200b \n", None),
        ("", None),
        (None, None),
        ("Caf\u00e9 \U0001f3d4\ufe0f", "Caf\u00e9 \U0001f3d4\ufe0f"),
    ],
)
async def test_the_name_is_stored_as_it_is_shown(allowed, name, stored):
    assert (await add(allowed, name=name)).status_code == 200
    contact = await ContactRepository.get_by_key(LAKE)
    assert contact is not None and contact.name == stored


async def test_every_kind_of_node(allowed):
    for kind in range(5):  # 4 is a sensor, which POST /contacts does not take
        key = f"{kind:02x}" * 32
        assert (await add(allowed, public_key=key, type=kind)).status_code == 200
        contact = await ContactRepository.get_by_key(key)
        assert contact is not None and contact.type == kind


@pytest.mark.parametrize(
    "changes", [{"public_key": "c4"}, {"public_key": "C4" * 32}, {"type": 5}, {"lat": 52.1}]
)
async def test_nothing_else_goes_in(allowed, changes):
    assert (await add(allowed, **changes)).status_code == 422
