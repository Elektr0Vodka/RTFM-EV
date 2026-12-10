"""Tests for the Contacts page bulk endpoints (bulk-favorite, bulk-radio-policy)."""

import asyncio
from unittest.mock import AsyncMock, patch

import pytest

from app.repository import ContactRepository

KEY_A = "aa" * 32
KEY_B = "bb" * 32
KEY_MISSING = "ee" * 32


async def _insert(public_key: str, name: str) -> None:
    await ContactRepository.upsert(
        {
            "public_key": public_key,
            "name": name,
            "type": 1,
            "flags": 0,
            "direct_path": None,
            "direct_path_len": -1,
            "direct_path_hash_mode": -1,
            "last_advert": None,
            "lat": None,
            "lon": None,
            "last_seen": None,
            "on_radio": False,
            "last_contacted": None,
            "first_seen": None,
        }
    )


class TestBulkFavorite:
    @pytest.mark.asyncio
    async def test_sets_flag_and_loads_new_favorites_to_radio(self, test_db, client):
        await _insert(KEY_A, "Alice")
        await _insert(KEY_B, "Bob")
        await ContactRepository.set_favorite(KEY_B, True)

        with patch("app.radio_sync.ensure_contact_on_radio", new=AsyncMock()) as ensure:
            resp = await client.post(
                "/api/contacts/bulk-favorite",
                json={"public_keys": [KEY_A, KEY_B.upper(), KEY_A], "favorite": True},
            )
            # Let the background radio-load task run.
            await asyncio.sleep(0)
            await asyncio.sleep(0)

        assert resp.status_code == 200
        body = resp.json()
        assert body["updated"] == [KEY_A, KEY_B]
        assert body["failed"] == []
        a = await ContactRepository.get_by_key(KEY_A)
        b = await ContactRepository.get_by_key(KEY_B)
        assert a is not None and a.favorite is True
        assert b is not None and b.favorite is True
        # Only the contact that changed is loaded onto the radio.
        ensure.assert_awaited_once_with(KEY_A, force=True)

    @pytest.mark.asyncio
    async def test_unfavorite_reports_missing_keys(self, test_db, client):
        await _insert(KEY_A, "Alice")
        await ContactRepository.set_favorite(KEY_A, True)

        with patch("app.radio_sync.ensure_contact_on_radio", new=AsyncMock()) as ensure:
            resp = await client.post(
                "/api/contacts/bulk-favorite",
                json={"public_keys": [KEY_A, KEY_MISSING], "favorite": False},
            )

        assert resp.status_code == 200
        body = resp.json()
        assert body["updated"] == [KEY_A]
        assert body["failed"] == [{"public_key": KEY_MISSING, "error": "Contact not found"}]
        a = await ContactRepository.get_by_key(KEY_A)
        assert a is not None and a.favorite is False
        ensure.assert_not_called()


class TestBulkRadioPolicy:
    @pytest.mark.asyncio
    async def test_sets_policy_with_partial_failure(self, test_db, client):
        await _insert(KEY_A, "Alice")
        await _insert(KEY_B, "Bob")

        resp = await client.post(
            "/api/contacts/bulk-radio-policy",
            json={"public_keys": [KEY_A, KEY_MISSING, KEY_B], "policy": "excluded"},
        )

        assert resp.status_code == 200
        body = resp.json()
        assert body["updated"] == [KEY_A, KEY_B]
        assert [f["public_key"] for f in body["failed"]] == [KEY_MISSING]
        for key in (KEY_A, KEY_B):
            contact = await ContactRepository.get_by_key(key)
            assert contact is not None and contact.radio_policy == "excluded"

    @pytest.mark.asyncio
    async def test_rejects_unknown_policy(self, test_db, client):
        resp = await client.post(
            "/api/contacts/bulk-radio-policy",
            json={"public_keys": [KEY_A], "policy": "bogus"},
        )
        assert resp.status_code == 422
