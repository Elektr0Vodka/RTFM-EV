"""Local contact nickname (migration 189): set, clear, and never touched by adverts."""

import pytest

from app.models import ContactUpsert
from app.repository import ContactRepository

KEY_A = "aa" * 32


async def _insert(name: str = "Alice") -> None:
    await ContactRepository.upsert(ContactUpsert(public_key=KEY_A, name=name, type=1))


async def _row(client) -> dict:
    resp = await client.get("/api/contacts")
    return next(c for c in resp.json() if c["public_key"] == KEY_A)


class TestContactNickname:
    @pytest.mark.asyncio
    async def test_set_trim_and_clear(self, test_db, client):
        await _insert()

        resp = await client.post(f"/api/contacts/{KEY_A}/annotations", json={"nickname": "  Mum  "})
        assert resp.status_code == 200
        row = await _row(client)
        assert row["nickname"] == "Mum"
        assert row["name"] == "Alice"

        # Blank clears it: the advertised name shows again.
        resp = await client.post(f"/api/contacts/{KEY_A}/annotations", json={"nickname": "   "})
        assert resp.status_code == 200
        assert (await _row(client))["nickname"] is None

        await client.post(f"/api/contacts/{KEY_A}/annotations", json={"nickname": "Mum"})
        resp = await client.post(f"/api/contacts/{KEY_A}/annotations", json={"nickname": None})
        assert resp.status_code == 200
        assert (await _row(client))["nickname"] is None

    @pytest.mark.asyncio
    async def test_other_annotations_leave_nickname_alone(self, test_db, client):
        await _insert()
        await client.post(f"/api/contacts/{KEY_A}/annotations", json={"nickname": "Mum"})
        await client.post(f"/api/contacts/{KEY_A}/annotations", json={"notes": "hello"})
        row = await _row(client)
        assert row["nickname"] == "Mum"
        assert row["notes"] == "hello"

    @pytest.mark.asyncio
    async def test_rejects_too_long(self, test_db, client):
        await _insert()
        resp = await client.post(f"/api/contacts/{KEY_A}/annotations", json={"nickname": "x" * 65})
        assert resp.status_code == 422

    @pytest.mark.asyncio
    async def test_advert_upsert_updates_name_but_keeps_nickname(self, test_db, client):
        await _insert("Alice")
        await client.post(f"/api/contacts/{KEY_A}/annotations", json={"nickname": "Mum"})

        # The same write an advert or a radio contact sync makes (packet_processor,
        # radio_sync): a new advertised name, no nickname field at all.
        await ContactRepository.upsert(
            ContactUpsert(public_key=KEY_A, name="Alice 2", type=1, last_advert=1700000000)
        )
        contact = await ContactRepository.get_by_key(KEY_A)
        assert contact is not None
        assert contact.name == "Alice 2"
        assert contact.nickname == "Mum"

        # A full re-upsert from the stored contact (to_upsert) keeps it too.
        await ContactRepository.upsert(contact.to_upsert(name="Alice 3"))
        contact = await ContactRepository.get_by_key(KEY_A)
        assert contact is not None
        assert contact.name == "Alice 3"
        assert contact.nickname == "Mum"
