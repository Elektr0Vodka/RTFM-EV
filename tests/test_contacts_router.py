"""Tests for the contacts router.

Verifies the live contact CRUD, analytics, mark-read, delete,
historical decrypt, and routing override endpoints.

Uses httpx.AsyncClient with real in-memory SQLite database.
"""

from contextlib import asynccontextmanager
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from meshcore import EventType

from app.models import ContactRouteValidation
from app.repository import (
    ContactAdvertPathRepository,
    ContactPathOutcomeRepository,
    ContactRepository,
    MessageRepository,
)
from app.services.analyzer_path_check import AnalyzerCheckError

# Sample 64-char hex public keys for testing
KEY_A = "aa" * 32  # aaaa...aa
KEY_B = "bb" * 32  # bbbb...bb
KEY_C = "cc" * 32  # cccc...cc


def _radio_result(event_type=EventType.OK, payload=None):
    result = MagicMock()
    result.type = event_type
    result.payload = payload or {}
    return result


def _noop_radio_operation(mc=None):
    """Factory for a no-op radio_operation context manager that yields mc."""

    @asynccontextmanager
    async def _ctx(*_args, **_kwargs):
        yield mc

    return _ctx


async def _insert_contact(public_key=KEY_A, name="Alice", on_radio=False, **overrides):
    """Insert a contact into the test database."""
    data = {
        "public_key": public_key,
        "name": name,
        "type": 0,
        "flags": 0,
        "direct_path": None,
        "direct_path_len": -1,
        "direct_path_hash_mode": -1,
        "last_advert": None,
        "lat": None,
        "lon": None,
        "last_seen": None,
        "on_radio": on_radio,
        "last_contacted": None,
        "first_seen": None,
    }
    data.update(overrides)
    await ContactRepository.upsert(data)


class TestListContacts:
    """Test GET /api/contacts."""

    @pytest.mark.asyncio
    async def test_list_returns_contacts(self, test_db, client):
        await _insert_contact(KEY_A, "Alice")
        await _insert_contact(KEY_B, "Bob")

        response = await client.get("/api/contacts")

        assert response.status_code == 200
        data = response.json()
        assert len(data) == 2
        keys = {d["public_key"] for d in data}
        assert KEY_A in keys
        assert KEY_B in keys

    @pytest.mark.asyncio
    async def test_list_pagination_params(self, test_db, client):
        # Insert 3 contacts
        await _insert_contact(KEY_A, "Alice")
        await _insert_contact(KEY_B, "Bob")
        await _insert_contact(KEY_C, "Carol")

        response = await client.get("/api/contacts?limit=2&offset=0")

        assert response.status_code == 200
        data = response.json()
        assert len(data) == 2


class TestCreateContact:
    """Test POST /api/contacts."""

    @pytest.mark.asyncio
    async def test_create_new_contact(self, test_db, client):
        with patch("app.websocket.broadcast_event") as mock_broadcast:
            response = await client.post(
                "/api/contacts",
                json={"public_key": KEY_A, "name": "NewContact"},
            )

        assert response.status_code == 200
        data = response.json()
        assert data["public_key"] == KEY_A
        assert data["name"] == "NewContact"
        # Manually created contacts have no RF observation yet, so last_seen
        # stays NULL until we actually hear them on the air.
        assert data["last_seen"] is None

        # Verify in DB
        contact = await ContactRepository.get_by_key(KEY_A)
        assert contact is not None
        assert contact.name == "NewContact"
        assert contact.last_seen is None
        mock_broadcast.assert_called_once_with("contact", contact.model_dump())

    @pytest.mark.asyncio
    async def test_create_invalid_hex(self, test_db, client):
        """Non-hex public key returns 400."""
        response = await client.post(
            "/api/contacts",
            json={"public_key": "zz" * 32, "name": "Bad"},
        )

        assert response.status_code == 400
        assert "hex" in response.json()["detail"].lower()

    @pytest.mark.asyncio
    async def test_create_short_key_rejected(self, test_db, client):
        """Key shorter than 64 chars is rejected by pydantic validation."""
        response = await client.post(
            "/api/contacts",
            json={"public_key": "aa" * 16, "name": "Short"},
        )

        assert response.status_code == 422

    @pytest.mark.asyncio
    async def test_create_existing_updates_name(self, test_db, client):
        """Creating a contact that exists updates the name."""
        await _insert_contact(KEY_A, "OldName")

        response = await client.post(
            "/api/contacts",
            json={"public_key": KEY_A, "name": "NewName"},
        )

        assert response.status_code == 200
        # Verify name was updated in DB
        contact = await ContactRepository.get_by_key(KEY_A)
        assert contact.name == "NewName"


class TestAdvertPaths:
    """Test repeater advert path endpoints."""

    @pytest.mark.asyncio
    async def test_list_repeater_advert_paths(self, test_db, client):
        repeater_key = KEY_A
        await _insert_contact(repeater_key, "R1", type=2)
        await ContactAdvertPathRepository.record_observation(repeater_key, "1122", 1000)
        await ContactAdvertPathRepository.record_observation(repeater_key, "3344", 1010)

        response = await client.get("/api/contacts/repeaters/advert-paths?limit_per_repeater=1")

        assert response.status_code == 200
        data = response.json()
        assert len(data) == 1
        assert data[0]["public_key"] == repeater_key
        assert len(data[0]["paths"]) == 1
        assert data[0]["paths"][0]["path"] == "3344"
        assert data[0]["paths"][0]["next_hop"] == "33"


class TestContactAnalytics:
    """Test GET /api/contacts/analytics."""

    @pytest.mark.asyncio
    async def test_analytics_returns_keyed_contact_profile_and_series(self, test_db, client):
        now = 2_000_000_000
        chan_key = "11" * 16
        await _insert_contact(KEY_A, "Alice", type=1)

        await MessageRepository.create(
            msg_type="PRIV",
            text="hi",
            conversation_key=KEY_A,
            sender_timestamp=now - 100,
            received_at=now - 100,
            sender_key=KEY_A,
        )
        await MessageRepository.create(
            msg_type="CHAN",
            text="Alice: ping",
            conversation_key=chan_key,
            sender_timestamp=now - 7200,
            received_at=now - 7200,
            sender_name="Alice",
            sender_key=KEY_A,
        )

        with patch("app.repository.messages.time.time", return_value=now):
            response = await client.get("/api/contacts/analytics", params={"public_key": KEY_A})

        assert response.status_code == 200
        data = response.json()
        assert data["lookup_type"] == "contact"
        assert data["contact"]["public_key"] == KEY_A
        assert data["includes_direct_messages"] is True
        assert data["dm_message_count"] == 1
        assert data["channel_message_count"] == 1
        assert len(data["hourly_activity"]) == 24
        assert len(data["weekly_activity"]) == 26
        assert sum(bucket["last_24h_count"] for bucket in data["hourly_activity"]) == 2
        assert sum(bucket["message_count"] for bucket in data["weekly_activity"]) == 2

    @pytest.mark.asyncio
    async def test_analytics_returns_name_only_profile_and_series(self, test_db, client):
        now = 2_000_000_000
        chan_key = "22" * 16

        await MessageRepository.create(
            msg_type="CHAN",
            text="Mystery: hi",
            conversation_key=chan_key,
            sender_timestamp=now - 100,
            received_at=now - 100,
            sender_name="Mystery",
        )
        await MessageRepository.create(
            msg_type="CHAN",
            text="Mystery: hello",
            conversation_key=chan_key,
            sender_timestamp=now - 86400,
            received_at=now - 86400,
            sender_name="Mystery",
        )

        with patch("app.repository.messages.time.time", return_value=now):
            response = await client.get("/api/contacts/analytics", params={"name": "Mystery"})

        assert response.status_code == 200
        data = response.json()
        assert data["lookup_type"] == "name"
        assert data["contact"] is None
        assert data["name"] == "Mystery"
        assert data["name_first_seen_at"] == now - 86400
        assert data["includes_direct_messages"] is False
        assert data["dm_message_count"] == 0
        assert data["channel_message_count"] == 2
        assert len(data["hourly_activity"]) == 24
        assert len(data["weekly_activity"]) == 26
        assert sum(bucket["last_24h_count"] for bucket in data["hourly_activity"]) == 1
        assert sum(bucket["message_count"] for bucket in data["weekly_activity"]) == 2

    @pytest.mark.asyncio
    async def test_analytics_requires_exactly_one_lookup_mode(self, test_db, client):
        response = await client.get(
            "/api/contacts/analytics",
            params={"public_key": KEY_A, "name": "Alice"},
        )
        assert response.status_code == 400
        assert "exactly one" in response.json()["detail"].lower()


class TestPathDiscovery:
    @pytest.mark.asyncio
    async def test_updates_contact_route_and_broadcasts_contact(self, test_db, client):
        await _insert_contact(KEY_A, "Alice", type=1)
        mc = MagicMock()
        mc.commands = MagicMock()
        mc.commands.add_contact = AsyncMock(return_value=_radio_result())
        mc.commands.send_path_discovery = AsyncMock(return_value=_radio_result(EventType.MSG_SENT))
        mc.wait_for_event = AsyncMock(
            return_value=MagicMock(
                payload={
                    "pubkey_pre": KEY_A[:12],
                    "out_path": "11223344",
                    "out_path_len": 2,
                    "out_path_hash_len": 2,
                    "in_path": "778899",
                    "in_path_len": 1,
                    "in_path_hash_len": 3,
                }
            )
        )

        with (
            patch("app.routers.contacts.radio_manager.require_connected", return_value=mc),
            patch("app.routers.contacts.radio_manager") as mock_rm,
            patch("app.websocket.broadcast_event") as mock_broadcast,
        ):
            mock_rm.radio_operation = _noop_radio_operation(mc)
            response = await client.post(f"/api/contacts/{KEY_A}/path-discovery")

        assert response.status_code == 200
        data = response.json()
        assert data["forward_path"] == {
            "path": "11223344",
            "path_len": 2,
            "path_hash_mode": 1,
        }
        assert data["return_path"] == {
            "path": "778899",
            "path_len": 1,
            "path_hash_mode": 2,
        }

        updated = await ContactRepository.get_by_key(KEY_A)
        assert updated is not None
        assert updated.direct_path == "11223344"
        assert updated.direct_path_len == 2
        assert updated.direct_path_hash_mode == 1
        mc.commands.add_contact.assert_awaited()
        mock_broadcast.assert_called_once_with("contact", updated.model_dump())

    @pytest.mark.asyncio
    async def test_returns_422_when_no_response_is_heard(self, test_db, client):
        await _insert_contact(KEY_A, "Alice", type=1)
        mc = MagicMock()
        mc.commands = MagicMock()
        mc.commands.add_contact = AsyncMock(return_value=_radio_result())
        mc.commands.send_path_discovery = AsyncMock(return_value=_radio_result(EventType.MSG_SENT))
        mc.wait_for_event = AsyncMock(return_value=None)

        with (
            patch("app.routers.contacts.radio_manager.require_connected", return_value=mc),
            patch("app.routers.contacts.radio_manager") as mock_rm,
        ):
            mock_rm.radio_operation = _noop_radio_operation(mc)
            response = await client.post(f"/api/contacts/{KEY_A}/path-discovery")

        assert response.status_code == 422
        assert "No path discovery response heard" in response.json()["detail"]


class TestDeleteContactCascade:
    """Test that contact delete cleans up related tables."""

    @pytest.mark.asyncio
    async def test_delete_removes_name_history_and_advert_paths(self, test_db, client):
        await _insert_contact(KEY_A, "Alice")

        from app.repository import ContactNameHistoryRepository

        await ContactNameHistoryRepository.record_name(KEY_A, "Alice", 1000)
        await ContactAdvertPathRepository.record_observation(KEY_A, "1122", 1000)

        # Verify data exists
        assert len(await ContactNameHistoryRepository.get_history(KEY_A)) == 1
        assert len(await ContactAdvertPathRepository.get_recent_for_contact(KEY_A)) == 1

        with patch("app.routers.contacts.radio_manager") as mock_rm:
            mock_rm.is_connected = False
            mock_rm.meshcore = None
            mock_rm.radio_operation = _noop_radio_operation()

            response = await client.delete(f"/api/contacts/{KEY_A}")

        assert response.status_code == 200

        # Verify related data cleaned up
        assert len(await ContactNameHistoryRepository.get_history(KEY_A)) == 0
        assert len(await ContactAdvertPathRepository.get_recent_for_contact(KEY_A)) == 0

    @pytest.mark.asyncio
    async def test_delete_preserves_dms_and_readd_resurfaces_them(self, test_db, client):
        await _insert_contact(KEY_A, "Alice")

        # Create an incoming DM for this contact
        await MessageRepository.create(
            msg_type="PRIV",
            conversation_key=KEY_A,
            text="hello",
            sender_timestamp=1000,
            received_at=1000,
        )

        # Unread count should include the DM
        unreads = await MessageRepository.get_unread_counts()
        assert unreads["counts"].get(f"contact-{KEY_A.lower()}", 0) == 1

        with patch("app.routers.contacts.radio_manager") as mock_rm:
            mock_rm.is_connected = False
            mock_rm.meshcore = None
            mock_rm.radio_operation = _noop_radio_operation()

            response = await client.delete(f"/api/contacts/{KEY_A}")
        assert response.status_code == 200

        # DMs are preserved in the database
        msgs = await MessageRepository.get_all(msg_type="PRIV", conversation_key=KEY_A)
        assert len(msgs) == 1

        # Orphaned DMs still appear in unread counts (LEFT JOIN)
        unreads = await MessageRepository.get_unread_counts()
        assert unreads["counts"].get(f"contact-{KEY_A.lower()}", 0) == 1

        # Re-add the contact
        await _insert_contact(KEY_A, "Alice Returns")

        # Messages re-surface with the re-added contact
        msgs = await MessageRepository.get_all(msg_type="PRIV", conversation_key=KEY_A)
        assert len(msgs) == 1
        unreads = await MessageRepository.get_unread_counts()
        assert unreads["counts"].get(f"contact-{KEY_A.lower()}", 0) == 1


class TestDeleteContactScope:
    """DELETE /api/contacts/{key}?scope=contact|all&messages=... (full node delete)."""

    @staticmethod
    async def _seed_history(key: str) -> None:
        from app.repository import contacts as contacts_repo

        async with contacts_repo.db.tx() as conn:
            await conn.execute(
                "INSERT INTO advert_events (public_key, first_seen, min_path_len)"
                " VALUES (?, 1000, 0)",
                (key,),
            )

    @staticmethod
    async def _advert_events(key: str) -> int:
        from app.repository import contacts as contacts_repo

        async with contacts_repo.db.readonly() as conn:
            async with conn.execute(
                "SELECT COUNT(*) FROM advert_events WHERE public_key = ?", (key,)
            ) as cur:
                row = await cur.fetchone()
        return row[0]

    async def _delete(self, client, url: str):
        with patch("app.routers.contacts.radio_manager") as mock_rm:
            mock_rm.is_connected = False
            mock_rm.meshcore = None
            mock_rm.radio_operation = _noop_radio_operation()
            return await client.delete(url)

    @pytest.mark.asyncio
    async def test_delete_default_scope_unchanged(self, test_db, client):
        await _insert_contact(KEY_A)
        await self._seed_history(KEY_A)

        response = await self._delete(client, f"/api/contacts/{KEY_A}")

        assert response.status_code == 200
        body = response.json()
        assert body["scope"] == "contact"
        assert body["messages_deleted"] is False
        assert await self._advert_events(KEY_A) == 1

    @pytest.mark.asyncio
    async def test_delete_scope_all_purges_history(self, test_db, client):
        await _insert_contact(KEY_A)
        await self._seed_history(KEY_A)
        await MessageRepository.create(
            msg_type="PRIV", conversation_key=KEY_A, text="hi", received_at=1000
        )

        response = await self._delete(client, f"/api/contacts/{KEY_A}?scope=all")

        assert response.status_code == 200
        assert response.json()["scope"] == "all"
        assert await ContactRepository.get_by_key(KEY_A) is None
        assert await self._advert_events(KEY_A) == 0
        msgs = await MessageRepository.get_all(msg_type="PRIV", conversation_key=KEY_A)
        assert len(msgs) == 1

    @pytest.mark.asyncio
    async def test_delete_scope_all_with_messages(self, test_db, client):
        await _insert_contact(KEY_A)
        await MessageRepository.create(
            msg_type="PRIV", conversation_key=KEY_A, text="hi", received_at=1000
        )

        with patch("app.websocket.broadcast_event") as mock_broadcast:
            response = await self._delete(client, f"/api/contacts/{KEY_A}?scope=all&messages=true")

        assert response.status_code == 200
        assert response.json()["messages_deleted"] is True
        msgs = await MessageRepository.get_all(msg_type="PRIV", conversation_key=KEY_A)
        assert msgs == []
        mock_broadcast.assert_any_call(
            "contact_deleted", {"public_key": KEY_A, "messages_deleted": True}
        )

    @pytest.mark.asyncio
    async def test_delete_messages_without_scope_all_is_422(self, test_db, client):
        await _insert_contact(KEY_A)

        response = await self._delete(client, f"/api/contacts/{KEY_A}?messages=true")

        assert response.status_code == 422
        assert await ContactRepository.get_by_key(KEY_A) is not None

    @pytest.mark.asyncio
    async def test_bulk_delete_scope_all_skips_unknown_key(self, test_db, client):
        await _insert_contact(KEY_A)
        await _insert_contact(KEY_B)
        await self._seed_history(KEY_A)
        await self._seed_history(KEY_B)
        await MessageRepository.create(
            msg_type="PRIV", conversation_key=KEY_A, text="hi", received_at=1000
        )

        with patch("app.routers.contacts.radio_manager") as mock_rm:
            mock_rm.is_connected = False
            mock_rm.radio_operation = _noop_radio_operation()
            response = await client.post(
                "/api/contacts/bulk-delete",
                json={
                    "public_keys": [KEY_A, KEY_C, KEY_B],
                    "scope": "all",
                    "messages": True,
                },
            )

        assert response.status_code == 200
        body = response.json()
        assert body["deleted"] == 2
        assert body["scope"] == "all"
        assert body["messages_deleted"] is True
        assert await self._advert_events(KEY_A) == 0
        assert await self._advert_events(KEY_B) == 0
        assert await MessageRepository.get_all(msg_type="PRIV", conversation_key=KEY_A) == []

    @pytest.mark.asyncio
    async def test_bulk_delete_messages_without_scope_all_is_422(self, test_db, client):
        await _insert_contact(KEY_A)
        response = await client.post(
            "/api/contacts/bulk-delete",
            json={"public_keys": [KEY_A], "messages": True},
        )
        assert response.status_code == 422
        assert await ContactRepository.get_by_key(KEY_A) is not None


class TestMarkRead:
    """Test POST /api/contacts/{public_key}/mark-read."""

    @pytest.mark.asyncio
    async def test_mark_read_updates_timestamp(self, test_db, client):
        await _insert_contact(KEY_A)

        response = await client.post(f"/api/contacts/{KEY_A}/mark-read")

        assert response.status_code == 200
        assert response.json()["status"] == "ok"

        # Verify last_read_at was set in DB
        contact = await ContactRepository.get_by_key(KEY_A)
        assert contact.last_read_at is not None

    @pytest.mark.asyncio
    async def test_mark_read_not_found(self, test_db, client):
        response = await client.post(f"/api/contacts/{KEY_A}/mark-read")

        assert response.status_code == 404


class TestMarkUnread:
    """Test POST /api/contacts/{public_key}/mark-unread."""

    @pytest.mark.asyncio
    async def test_mark_unread_from_message_sets_last_read_at_before_it(self, test_db, client):
        await _insert_contact(KEY_A)
        await ContactRepository.update_last_read_at(KEY_A, 5000)

        msg_id = await MessageRepository.create(
            msg_type="PRIV",
            text="hi",
            conversation_key=KEY_A,
            sender_timestamp=2000,
            received_at=2000,
            sender_key=KEY_A,
        )

        response = await client.post(
            f"/api/contacts/{KEY_A}/mark-unread", json={"message_id": msg_id}
        )

        assert response.status_code == 200
        data = response.json()
        assert data["status"] == "ok"
        assert data["message_id"] == msg_id
        assert data["last_read_at"] == 1999

        contact = await ContactRepository.get_by_key(KEY_A)
        assert contact.last_read_at == 1999

        unreads = await MessageRepository.get_unread_counts()
        assert unreads["counts"].get(f"contact-{KEY_A.lower()}") == 1
        assert unreads["first_unread_ids"].get(f"contact-{KEY_A.lower()}") == msg_id

    @pytest.mark.asyncio
    async def test_mark_unread_rejects_outgoing_message(self, test_db, client):
        await _insert_contact(KEY_A)

        msg_id = await MessageRepository.create(
            msg_type="PRIV",
            text="hi",
            conversation_key=KEY_A,
            sender_timestamp=2000,
            received_at=2000,
            outgoing=True,
        )

        response = await client.post(
            f"/api/contacts/{KEY_A}/mark-unread", json={"message_id": msg_id}
        )

        assert response.status_code == 400

    @pytest.mark.asyncio
    async def test_mark_unread_rejects_message_from_other_conversation(self, test_db, client):
        await _insert_contact(KEY_A)
        await _insert_contact(KEY_B, "Bob")

        msg_id = await MessageRepository.create(
            msg_type="PRIV",
            text="hi",
            conversation_key=KEY_B,
            sender_timestamp=2000,
            received_at=2000,
            sender_key=KEY_B,
        )

        response = await client.post(
            f"/api/contacts/{KEY_A}/mark-unread", json={"message_id": msg_id}
        )

        assert response.status_code == 404

    @pytest.mark.asyncio
    async def test_mark_unread_unknown_message_returns_404(self, test_db, client):
        await _insert_contact(KEY_A)

        response = await client.post(
            f"/api/contacts/{KEY_A}/mark-unread", json={"message_id": 999999}
        )

        assert response.status_code == 404

    @pytest.mark.asyncio
    async def test_mark_unread_contact_not_found(self, test_db, client):
        response = await client.post(f"/api/contacts/{KEY_A}/mark-unread", json={"message_id": 1})

        assert response.status_code == 404


class TestDeleteContact:
    """Test DELETE /api/contacts/{public_key}."""

    @pytest.mark.asyncio
    async def test_delete_existing(self, test_db, client):
        await _insert_contact(KEY_A)

        with patch("app.routers.contacts.radio_manager") as mock_rm:
            mock_rm.is_connected = False
            mock_rm.meshcore = None
            mock_rm.radio_operation = _noop_radio_operation()

            response = await client.delete(f"/api/contacts/{KEY_A}")

        assert response.status_code == 200
        assert response.json()["status"] == "ok"

        # Verify deleted from DB
        contact = await ContactRepository.get_by_key(KEY_A)
        assert contact is None

    @pytest.mark.asyncio
    async def test_delete_not_found(self, test_db, client):
        response = await client.delete(f"/api/contacts/{KEY_A}")

        assert response.status_code == 404

    @pytest.mark.asyncio
    async def test_delete_removes_from_radio_if_connected(self, test_db, client):
        """When radio is connected and contact is on radio, remove it first."""
        await _insert_contact(KEY_A, on_radio=True)
        mock_radio_contact = MagicMock()

        mock_mc = MagicMock()
        mock_mc.get_contact_by_key_prefix = MagicMock(return_value=mock_radio_contact)
        mock_mc.commands.remove_contact = AsyncMock()

        with patch("app.routers.contacts.radio_manager") as mock_rm:
            mock_rm.is_connected = True
            mock_rm.meshcore = mock_mc
            mock_rm.radio_operation = _noop_radio_operation(mock_mc)

            response = await client.delete(f"/api/contacts/{KEY_A}")

        assert response.status_code == 200
        mock_mc.commands.remove_contact.assert_called_once_with(mock_radio_contact)

    @pytest.mark.asyncio
    async def test_delete_reports_radio_removal(self, test_db, client):
        await _insert_contact(KEY_A, on_radio=True)
        mock_mc = MagicMock()
        mock_mc.get_contact_by_key_prefix = MagicMock(return_value=MagicMock())
        mock_mc.commands.remove_contact = AsyncMock(return_value=_radio_result())

        with patch("app.routers.contacts.radio_manager") as mock_rm:
            mock_rm.is_connected = True
            mock_rm.radio_operation = _noop_radio_operation(mock_mc)
            response = await client.delete(f"/api/contacts/{KEY_A}")

        assert response.status_code == 200
        assert response.json() == {
            "status": "ok",
            "database_deleted": True,
            "radio_deleted": True,
            "radio_error": None,
            "scope": "contact",
            "messages_deleted": False,
        }

    @pytest.mark.asyncio
    async def test_delete_reports_partial_success_when_radio_rejects_removal(self, test_db, client):
        await _insert_contact(KEY_A, on_radio=True)
        mock_mc = MagicMock()
        mock_mc.get_contact_by_key_prefix = MagicMock(return_value=MagicMock())
        mock_mc.commands.remove_contact = AsyncMock(
            return_value=_radio_result(EventType.ERROR, "contact locked")
        )

        with patch("app.routers.contacts.radio_manager") as mock_rm:
            mock_rm.is_connected = True
            mock_rm.radio_operation = _noop_radio_operation(mock_mc)
            response = await client.delete(f"/api/contacts/{KEY_A}")

        assert response.status_code == 200
        assert response.json() == {
            "status": "partial",
            "database_deleted": True,
            "radio_deleted": False,
            "radio_error": "Radio rejected removal: contact locked",
            "scope": "contact",
            "messages_deleted": False,
        }
        assert await ContactRepository.get_by_key(KEY_A) is None

    @pytest.mark.asyncio
    async def test_delete_reports_partial_success_when_radio_does_not_answer(self, test_db, client):
        await _insert_contact(KEY_A, on_radio=True)
        mock_mc = MagicMock()
        mock_mc.get_contact_by_key_prefix = MagicMock(return_value=MagicMock())
        mock_mc.commands.remove_contact = AsyncMock(return_value=None)

        with patch("app.routers.contacts.radio_manager") as mock_rm:
            mock_rm.is_connected = True
            mock_rm.radio_operation = _noop_radio_operation(mock_mc)
            response = await client.delete(f"/api/contacts/{KEY_A}")

        assert response.status_code == 200
        assert response.json()["status"] == "partial"
        assert response.json()["radio_error"] == "No response from radio"


class TestBulkDeleteContacts:
    """Test POST /api/contacts/bulk-delete."""

    @pytest.mark.asyncio
    async def test_reports_radio_failures_separately_from_database_deletes(self, test_db, client):
        await _insert_contact(KEY_A, "Alice", on_radio=True)
        await _insert_contact(KEY_B, "Bob", on_radio=True)
        radio_contacts = {
            KEY_A[:12]: MagicMock(),
            KEY_B[:12]: MagicMock(),
        }
        mock_mc = MagicMock()
        mock_mc.get_contact_by_key_prefix = MagicMock(
            side_effect=lambda prefix: radio_contacts.get(prefix)
        )
        mock_mc.commands.remove_contact = AsyncMock(
            side_effect=[
                _radio_result(),
                _radio_result(EventType.ERROR, "contact locked"),
            ]
        )

        with patch("app.routers.contacts.radio_manager") as mock_rm:
            mock_rm.is_connected = True
            mock_rm.radio_operation = _noop_radio_operation(mock_mc)
            response = await client.post(
                "/api/contacts/bulk-delete",
                json={"public_keys": [KEY_A, KEY_B]},
            )

        assert response.status_code == 200
        assert response.json() == {
            "deleted": 2,
            "radio_deleted": 1,
            "radio_failed": 1,
            "radio_failures": [
                {"public_key": KEY_B, "error": "Radio rejected removal: contact locked"}
            ],
            "scope": "contact",
            "messages_deleted": False,
        }
        assert await ContactRepository.get_by_key(KEY_A) is None
        assert await ContactRepository.get_by_key(KEY_B) is None

    @pytest.mark.asyncio
    async def test_one_failing_removal_does_not_skip_the_rest(self, test_db, client):
        await _insert_contact(KEY_A, "Alice", on_radio=True)
        await _insert_contact(KEY_B, "Bob", on_radio=True)
        mock_mc = MagicMock()
        mock_mc.get_contact_by_key_prefix = MagicMock(return_value=MagicMock())
        mock_mc.commands.remove_contact = AsyncMock(
            side_effect=[RuntimeError("serial hiccup"), _radio_result()]
        )

        with patch("app.routers.contacts.radio_manager") as mock_rm:
            mock_rm.is_connected = True
            mock_rm.radio_operation = _noop_radio_operation(mock_mc)
            response = await client.post(
                "/api/contacts/bulk-delete",
                json={"public_keys": [KEY_A, KEY_B]},
            )

        assert response.status_code == 200
        body = response.json()
        assert body["radio_deleted"] == 1
        # The exception text goes to the log only, not to the API client.
        assert body["radio_failures"] == [{"public_key": KEY_A, "error": "Radio removal failed"}]
        assert mock_mc.commands.remove_contact.await_count == 2

    @pytest.mark.asyncio
    async def test_radio_operation_failure_reports_every_contact_without_exception_text(
        self, test_db, client
    ):
        await _insert_contact(KEY_A, "Alice", on_radio=True)
        await _insert_contact(KEY_B, "Bob", on_radio=True)

        @asynccontextmanager
        async def _failing_radio_operation(*_args, **_kwargs):
            raise RuntimeError("/dev/ttyUSB0 went away")
            yield  # pragma: no cover

        with patch("app.routers.contacts.radio_manager") as mock_rm:
            mock_rm.is_connected = True
            mock_rm.radio_operation = _failing_radio_operation
            response = await client.post(
                "/api/contacts/bulk-delete",
                json={"public_keys": [KEY_A, KEY_B]},
            )

        assert response.status_code == 200
        body = response.json()
        assert body["deleted"] == 2
        assert body["radio_deleted"] == 0
        assert body["radio_failed"] == 2
        assert body["radio_failures"] == [
            {"public_key": KEY_A, "error": "Radio removal failed"},
            {"public_key": KEY_B, "error": "Radio removal failed"},
        ]
        assert "ttyUSB0" not in response.text

    @pytest.mark.asyncio
    async def test_deduplicates_normalized_public_keys(self, test_db, client):
        await _insert_contact(KEY_A, "Alice", on_radio=True)
        mock_radio_contact = MagicMock()
        mock_mc = MagicMock()
        mock_mc.get_contact_by_key_prefix = MagicMock(return_value=mock_radio_contact)
        mock_mc.commands.remove_contact = AsyncMock(return_value=_radio_result())

        with patch("app.routers.contacts.radio_manager") as mock_rm:
            mock_rm.is_connected = True
            mock_rm.radio_operation = _noop_radio_operation(mock_mc)
            response = await client.post(
                "/api/contacts/bulk-delete",
                json={"public_keys": [KEY_A.upper(), KEY_A, KEY_A.upper()]},
            )

        assert response.status_code == 200
        assert response.json()["deleted"] == 1
        assert response.json()["radio_deleted"] == 1
        mock_mc.get_contact_by_key_prefix.assert_called_once_with(KEY_A[:12])
        mock_mc.commands.remove_contact.assert_awaited_once_with(mock_radio_contact)


class TestContactFloodScopeOverride:
    """Test POST /api/contacts/{public_key}/flood-scope-override."""

    @pytest.mark.asyncio
    async def test_sets_contact_flood_scope_override(self, test_db, client):
        await _insert_contact(KEY_A)

        with patch("app.websocket.broadcast_event") as mock_broadcast:
            response = await client.post(
                f"/api/contacts/{KEY_A}/flood-scope-override",
                json={"flood_scope_override": "Esperance"},
            )

        assert response.status_code == 200
        assert response.json()["flood_scope_override"] == "#Esperance"

        contact = await ContactRepository.get_by_key(KEY_A)
        assert contact is not None
        assert contact.flood_scope_override == "#Esperance"
        mock_broadcast.assert_called_once()

    @pytest.mark.asyncio
    async def test_unscoped_marker_forces_contact_unscoped(self, test_db, client):
        """'*' persists as the canonical unscoped marker, distinct from blank."""
        await _insert_contact(KEY_A)

        with patch("app.websocket.broadcast_event"):
            response = await client.post(
                f"/api/contacts/{KEY_A}/flood-scope-override",
                json={"flood_scope_override": "*"},
            )

        assert response.status_code == 200
        assert response.json()["flood_scope_override"] == "*"

    @pytest.mark.asyncio
    async def test_blank_clears_contact_flood_scope_override(self, test_db, client):
        await _insert_contact(KEY_A)
        await ContactRepository.update_flood_scope_override(KEY_A, "#Esperance")

        with patch("app.websocket.broadcast_event"):
            response = await client.post(
                f"/api/contacts/{KEY_A}/flood-scope-override",
                json={"flood_scope_override": ""},
            )

        assert response.status_code == 200
        assert response.json()["flood_scope_override"] is None

        contact = await ContactRepository.get_by_key(KEY_A)
        assert contact is not None
        assert contact.flood_scope_override is None

    @pytest.mark.asyncio
    async def test_unknown_contact_returns_404(self, test_db, client):
        response = await client.post(
            f"/api/contacts/{KEY_C}/flood-scope-override",
            json={"flood_scope_override": "Esperance"},
        )
        assert response.status_code == 404

    @pytest.mark.asyncio
    async def test_contact_list_carries_the_override(self, test_db, client):
        await _insert_contact(KEY_A)
        await ContactRepository.update_flood_scope_override(KEY_A, "#Esperance")

        response = await client.get("/api/contacts")

        assert response.status_code == 200
        by_key = {c["public_key"]: c for c in response.json()}
        assert by_key[KEY_A]["flood_scope_override"] == "#Esperance"


class TestCreateContactWithHistorical:
    """Test POST /api/contacts with try_historical=true."""

    @pytest.mark.asyncio
    async def test_new_contact_triggers_historical_decrypt(self, test_db, client):
        """Creating a new contact with try_historical triggers DM decryption."""
        with patch(
            "app.routers.contacts.start_historical_dm_decryption", new_callable=AsyncMock
        ) as mock_start:
            response = await client.post(
                "/api/contacts",
                json={"public_key": KEY_A, "name": "Alice", "try_historical": True},
            )

        assert response.status_code == 200
        assert response.json()["public_key"] == KEY_A

        mock_start.assert_awaited_once()
        # Verify correct args: (background_tasks, public_key, name)
        call_args = mock_start.call_args
        assert call_args[0][1] == KEY_A  # public_key
        assert call_args[0][2] == "Alice"  # display_name

    @pytest.mark.asyncio
    async def test_new_contact_without_historical(self, test_db, client):
        """Creating a new contact without try_historical does not trigger decryption."""
        with patch(
            "app.routers.contacts.start_historical_dm_decryption", new_callable=AsyncMock
        ) as mock_start:
            response = await client.post(
                "/api/contacts",
                json={"public_key": KEY_A, "name": "Alice", "try_historical": False},
            )

        assert response.status_code == 200
        mock_start.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_existing_contact_with_historical(self, test_db, client):
        """Existing contact with try_historical still triggers decryption."""
        await _insert_contact(KEY_A, "Alice")

        with patch(
            "app.routers.contacts.start_historical_dm_decryption", new_callable=AsyncMock
        ) as mock_start:
            response = await client.post(
                "/api/contacts",
                json={"public_key": KEY_A, "name": "Alice", "try_historical": True},
            )

        assert response.status_code == 200
        mock_start.assert_awaited_once()

    @pytest.mark.asyncio
    async def test_existing_contact_updates_name_and_decrypts(self, test_db, client):
        """Existing contact with try_historical updates name AND triggers decryption."""
        await _insert_contact(KEY_A, "OldName")

        with patch(
            "app.routers.contacts.start_historical_dm_decryption", new_callable=AsyncMock
        ) as mock_start:
            response = await client.post(
                "/api/contacts",
                json={"public_key": KEY_A, "name": "NewName", "try_historical": True},
            )

        assert response.status_code == 200
        mock_start.assert_awaited_once()

        # Verify name was also updated
        contact = await ContactRepository.get_by_key(KEY_A)
        assert contact.name == "NewName"

    @pytest.mark.asyncio
    async def test_default_try_historical_is_false(self, test_db, client):
        """try_historical defaults to false when not provided."""
        with patch(
            "app.routers.contacts.start_historical_dm_decryption", new_callable=AsyncMock
        ) as mock_start:
            response = await client.post(
                "/api/contacts",
                json={"public_key": KEY_A, "name": "Alice"},
            )

        assert response.status_code == 200
        mock_start.assert_not_awaited()


class TestRoutingOverride:
    """Test POST /api/contacts/{public_key}/routing-override."""

    @pytest.mark.asyncio
    async def test_set_explicit_routing_override(self, test_db, client):
        await _insert_contact(KEY_A, direct_path="11", direct_path_len=1, direct_path_hash_mode=0)

        with (
            patch("app.routers.contacts.radio_manager") as mock_rm,
            patch("app.websocket.broadcast_event") as mock_broadcast,
        ):
            mock_rm.is_connected = False
            response = await client.post(
                f"/api/contacts/{KEY_A}/routing-override",
                json={"route": "ae92,f13e"},
            )

        assert response.status_code == 200
        contact = await ContactRepository.get_by_key(KEY_A)
        assert contact is not None
        assert contact.direct_path == "11"
        assert contact.direct_path_len == 1
        assert contact.route_override_path == "ae92f13e"
        assert contact.route_override_len == 2
        assert contact.route_override_hash_mode == 1
        mock_broadcast.assert_called_once()

    @pytest.mark.asyncio
    async def test_force_flood_routing_override_pushes_effective_route(self, test_db, client):
        await _insert_contact(
            KEY_A,
            on_radio=True,
            direct_path="11",
            direct_path_len=1,
            direct_path_hash_mode=0,
        )

        mock_mc = MagicMock()
        mock_result = MagicMock()
        mock_result.type = EventType.OK
        mock_mc.commands.add_contact = AsyncMock(return_value=mock_result)

        with (
            patch("app.routers.contacts.radio_manager") as mock_rm,
            patch("app.websocket.broadcast_event"),
        ):
            mock_rm.is_connected = True
            mock_rm.radio_operation = _noop_radio_operation(mock_mc)
            response = await client.post(
                f"/api/contacts/{KEY_A}/routing-override",
                json={"route": "-1"},
            )

        assert response.status_code == 200
        payload = mock_mc.commands.add_contact.call_args.args[0]
        assert payload["out_path"] == ""
        assert payload["out_path_len"] == -1
        assert payload["out_path_hash_mode"] == -1

        contact = await ContactRepository.get_by_key(KEY_A)
        assert contact is not None
        assert contact.route_override_len == -1
        assert contact.direct_path == "11"
        assert contact.direct_path_len == 1

    @pytest.mark.asyncio
    async def test_blank_route_clears_override_and_preserves_learned_path(self, test_db, client):
        await _insert_contact(
            KEY_A,
            direct_path="11",
            direct_path_len=1,
            direct_path_hash_mode=0,
            direct_path_updated_at=1700000000,
            route_override_path="ae92f13e",
            route_override_len=2,
            route_override_hash_mode=1,
        )

        with (
            patch("app.routers.contacts.radio_manager") as mock_rm,
            patch("app.websocket.broadcast_event"),
        ):
            mock_rm.is_connected = False
            response = await client.post(
                f"/api/contacts/{KEY_A}/routing-override",
                json={"route": ""},
            )

        assert response.status_code == 200
        contact = await ContactRepository.get_by_key(KEY_A)
        assert contact is not None
        assert contact.route_override_len is None
        assert contact.direct_path == "11"
        assert contact.direct_path_len == 1
        assert contact.direct_path_hash_mode == 0
        assert contact.direct_path_updated_at == 1700000000

    @pytest.mark.asyncio
    async def test_rejects_invalid_explicit_route(self, test_db, client):
        await _insert_contact(KEY_A)

        response = await client.post(
            f"/api/contacts/{KEY_A}/routing-override",
            json={"route": "ae,f13e"},
        )

        assert response.status_code == 400
        assert "same width" in response.json()["detail"].lower()


class TestRouteSuggestions:
    """Test GET /api/contacts/{public_key}/route-suggestions."""

    @pytest.mark.asyncio
    async def test_builds_reversed_routes_from_adverts_and_incoming_dms(self, test_db, client):
        now = 2_000_000_000
        await _insert_contact(KEY_A, "Alice", type=1)
        await ContactAdvertPathRepository.record_observation(KEY_A, "aa11bb22", now, hop_count=2)
        # Same route again on an incoming DM, plus one only DMs came in on.
        for text, path, path_len in (("one", "aa11bb22", 2), ("two", "cc", 1), ("three", "", 0)):
            await MessageRepository.create(
                msg_type="PRIV",
                text=text,
                conversation_key=KEY_A,
                sender_timestamp=now,
                received_at=now,
                path=path,
                path_len=path_len,
            )
        # Paths of our own messages are not paths the contact was heard on.
        await MessageRepository.create(
            msg_type="PRIV",
            text="mine",
            conversation_key=KEY_A,
            sender_timestamp=now,
            received_at=now,
            path="dd",
            path_len=1,
            outgoing=True,
        )
        await ContactPathOutcomeRepository.record_attempt(KEY_A, "bb22aa11", 2, now)
        await ContactPathOutcomeRepository.record_success(KEY_A, "bb22aa11", 2, now, 900)

        with patch("app.services.route_suggestions.time.time", return_value=now):
            response = await client.get(f"/api/contacts/{KEY_A}/route-suggestions")

        assert response.status_code == 200
        data = response.json()
        assert data["public_key"] == KEY_A
        assert data["validated"] is False
        assert data["analyzer_url"] == "https://meshcore-analyzer.eu"
        by_route = {s["route"]: s for s in data["suggestions"]}
        assert set(by_route) == {"bb22,aa11", "cc"}
        assert by_route["bb22,aa11"]["sources"] == ["advert", "dm"]
        assert by_route["bb22,aa11"]["heard_count"] == 2
        assert by_route["bb22,aa11"]["success_count"] == 1
        assert by_route["bb22,aa11"]["validation"] is None
        assert by_route["cc"]["sources"] == ["dm"]

    @pytest.mark.asyncio
    async def test_marks_the_route_already_in_use(self, test_db, client):
        await _insert_contact(KEY_A, direct_path="bbaa", direct_path_len=2, direct_path_hash_mode=0)
        await ContactAdvertPathRepository.record_observation(KEY_A, "aabb", 1000, hop_count=2)

        response = await client.get(f"/api/contacts/{KEY_A}/route-suggestions")

        [only] = response.json()["suggestions"]
        assert (only["route"], only["is_current"]) == ("bb,aa", True)

    @pytest.mark.asyncio
    async def test_does_not_ask_the_analyzer_unless_told_to(self, test_db, client):
        await _insert_contact(KEY_A)
        await ContactAdvertPathRepository.record_observation(KEY_A, "aabb", 1000, hop_count=2)

        with patch("app.routers.contacts.validate_suggestions", new=AsyncMock()) as mock_validate:
            await client.get(f"/api/contacts/{KEY_A}/route-suggestions")
            mock_validate.assert_not_awaited()

            mock_validate.return_value = [
                ContactRouteValidation(status="partial", chain="observed", last_hop="not_seen")
            ]
            response = await client.get(
                f"/api/contacts/{KEY_A}/route-suggestions", params={"validate": "true"}
            )

        data = response.json()
        assert data["validated"] is True
        assert data["suggestions"][0]["validation"]["status"] == "partial"
        base_url, contact_key, suggestions = mock_validate.await_args.args
        assert (base_url, contact_key) == ("https://meshcore-analyzer.eu", KEY_A)
        assert [s.route for s in suggestions] == ["bb,aa"]

    @pytest.mark.asyncio
    async def test_analyzer_failure_still_returns_the_suggestions(self, test_db, client):
        await _insert_contact(KEY_A)
        await ContactAdvertPathRepository.record_observation(KEY_A, "aabb", 1000, hop_count=2)

        with patch(
            "app.routers.contacts.validate_suggestions",
            new=AsyncMock(side_effect=AnalyzerCheckError("Analyzer returned HTTP 503")),
        ):
            response = await client.get(
                f"/api/contacts/{KEY_A}/route-suggestions", params={"validate": "true"}
            )

        assert response.status_code == 200
        data = response.json()
        assert data["validated"] is False
        assert data["validation_error"] == "Analyzer returned HTTP 503"
        assert [s["route"] for s in data["suggestions"]] == ["bb,aa"]

    @pytest.mark.asyncio
    async def test_no_heard_paths_means_no_suggestions_and_no_analyzer_call(self, test_db, client):
        await _insert_contact(KEY_A)

        with patch("app.routers.contacts.validate_suggestions", new=AsyncMock()) as mock_validate:
            response = await client.get(
                f"/api/contacts/{KEY_A}/route-suggestions", params={"validate": "true"}
            )

        assert response.json()["suggestions"] == []
        mock_validate.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_unknown_contact_is_404(self, test_db, client):
        response = await client.get(f"/api/contacts/{KEY_A}/route-suggestions")
        assert response.status_code == 404


class TestContactTelemetry:
    """Tests for on-demand contact telemetry endpoint."""

    @pytest.mark.asyncio
    async def test_telemetry_happy_path(self, test_db, client):
        """Successful telemetry request returns sensors and persists history."""
        await _insert_contact(KEY_A, name="Alice")

        mock_mc = MagicMock()
        mock_mc.commands.add_contact = AsyncMock(return_value=_radio_result())
        mock_mc.commands.req_telemetry_sync = AsyncMock(
            return_value=[
                {"channel": 1, "type": "voltage", "value": 3.7},
                {"channel": 1, "type": "temperature", "value": 22.5},
            ]
        )

        with (
            patch("app.routers.contacts.radio_manager") as mock_rm,
            patch("app.websocket.broadcast_event"),
        ):
            mock_rm.is_connected = True
            mock_rm.require_connected = MagicMock()
            mock_rm.radio_operation = _noop_radio_operation(mock_mc)

            response = await client.post(f"/api/contacts/{KEY_A}/telemetry")

        assert response.status_code == 200
        data = response.json()
        assert len(data["sensors"]) == 2
        assert data["sensors"][0]["type_name"] == "voltage"
        assert data["sensors"][0]["value"] == 3.7
        assert data["fetched_at"] > 0
        assert len(data["telemetry_history"]) >= 1

    @pytest.mark.asyncio
    async def test_telemetry_timeout_returns_504(self, test_db, client):
        """No response from contact returns 504."""
        await _insert_contact(KEY_A)

        mock_mc = MagicMock()
        mock_mc.commands.add_contact = AsyncMock(return_value=_radio_result())
        mock_mc.commands.req_telemetry_sync = AsyncMock(return_value=None)

        with (
            patch("app.routers.contacts.radio_manager") as mock_rm,
        ):
            mock_rm.is_connected = True
            mock_rm.require_connected = MagicMock()
            mock_rm.radio_operation = _noop_radio_operation(mock_mc)

            response = await client.post(f"/api/contacts/{KEY_A}/telemetry")

        assert response.status_code == 504

    @pytest.mark.asyncio
    async def test_telemetry_history_endpoint(self, test_db, client):
        """History endpoint returns stored telemetry snapshots."""
        import time

        from app.repository.contact_telemetry import ContactTelemetryRepository

        await _insert_contact(KEY_A)
        now = int(time.time())
        await ContactTelemetryRepository.record(
            KEY_A, now, {"lpp_sensors": [{"channel": 1, "type_name": "voltage", "value": 3.6}]}
        )

        response = await client.get(f"/api/contacts/{KEY_A}/telemetry-history")
        assert response.status_code == 200
        data = response.json()
        assert len(data) == 1
        assert data[0]["data"]["lpp_sensors"][0]["value"] == 3.6

    @pytest.mark.asyncio
    async def test_telemetry_contact_not_found(self, test_db, client):
        """Telemetry for non-existent contact returns 404."""
        with patch("app.routers.contacts.radio_manager") as mock_rm:
            mock_rm.is_connected = True
            mock_rm.require_connected = MagicMock()

            response = await client.post(f"/api/contacts/{KEY_A}/telemetry")

        assert response.status_code == 404


class TestRadioPolicy:
    """Test POST /api/contacts/{public_key}/radio-policy and repository plumbing."""

    @pytest.mark.asyncio
    async def test_default_policy_is_auto(self, test_db, client):
        """A freshly inserted contact reads radio_policy == 'auto'."""
        await _insert_contact(KEY_A)
        contact = await ContactRepository.get_by_key(KEY_A)
        assert contact is not None
        assert contact.radio_policy == "auto"

    @pytest.mark.asyncio
    async def test_set_pinned_persists_and_broadcasts(self, test_db, client):
        await _insert_contact(KEY_A)

        with patch("app.websocket.broadcast_event") as mock_broadcast:
            response = await client.post(
                f"/api/contacts/{KEY_A}/radio-policy",
                json={"policy": "pinned"},
            )

        assert response.status_code == 200
        body = response.json()
        assert body["status"] == "ok"
        assert body["radio_policy"] == "pinned"
        contact = await ContactRepository.get_by_key(KEY_A)
        assert contact is not None
        assert contact.radio_policy == "pinned"
        mock_broadcast.assert_called_once()

    @pytest.mark.asyncio
    async def test_set_excluded_persists(self, test_db, client):
        await _insert_contact(KEY_A)

        with patch("app.websocket.broadcast_event"):
            response = await client.post(
                f"/api/contacts/{KEY_A}/radio-policy",
                json={"policy": "excluded"},
            )

        assert response.status_code == 200
        contact = await ContactRepository.get_by_key(KEY_A)
        assert contact is not None
        assert contact.radio_policy == "excluded"

    @pytest.mark.asyncio
    async def test_set_auto_resets(self, test_db, client):
        await _insert_contact(KEY_A)
        await ContactRepository.set_radio_policy(KEY_A, "pinned")

        with patch("app.websocket.broadcast_event"):
            response = await client.post(
                f"/api/contacts/{KEY_A}/radio-policy",
                json={"policy": "auto"},
            )

        assert response.status_code == 200
        contact = await ContactRepository.get_by_key(KEY_A)
        assert contact is not None
        assert contact.radio_policy == "auto"

    @pytest.mark.asyncio
    async def test_invalid_policy_returns_422(self, test_db, client):
        await _insert_contact(KEY_A)

        response = await client.post(
            f"/api/contacts/{KEY_A}/radio-policy",
            json={"policy": "bogus"},
        )

        assert response.status_code == 422

    @pytest.mark.asyncio
    async def test_policy_contact_not_found(self, test_db, client):
        response = await client.post(
            f"/api/contacts/{KEY_A}/radio-policy",
            json={"policy": "pinned"},
        )

        assert response.status_code == 404

    @pytest.mark.asyncio
    async def test_get_pinned_returns_only_pinned(self, test_db, client):
        await _insert_contact(KEY_A, name="Alice")
        await _insert_contact(KEY_B, name="Bob")
        await _insert_contact(KEY_C, name="Carol")
        await ContactRepository.set_radio_policy(KEY_A, "pinned")
        await ContactRepository.set_radio_policy(KEY_B, "excluded")

        pinned = await ContactRepository.get_pinned()
        assert [c.public_key for c in pinned] == [KEY_A]


class TestTelemetryPermissions:
    """Test POST /api/contacts/{public_key}/telemetry-permissions."""

    @staticmethod
    def _mc(radio_contact=None, result=None):
        mc = MagicMock()
        mc.get_contact_by_key_prefix = MagicMock(return_value=radio_contact)
        mc.commands.change_contact_flags = AsyncMock(return_value=result or _radio_result())
        return mc

    @pytest.mark.asyncio
    async def test_disconnected_stores_perms(self, test_db, client):
        await _insert_contact(KEY_A, flags=0x01)

        with (
            patch("app.routers.contacts.radio_manager") as mock_rm,
            patch("app.websocket.broadcast_event") as mock_broadcast,
        ):
            mock_rm.is_connected = False
            response = await client.post(
                f"/api/contacts/{KEY_A}/telemetry-permissions",
                json={"base": True, "location": False, "environment": True},
            )

        assert response.status_code == 200
        body = response.json()
        assert body["telemetry_perms"] == 0x05
        assert body["applied_to_radio"] is False
        contact = await ContactRepository.get_by_key(KEY_A)
        assert contact is not None
        assert contact.telemetry_perms == 0x05
        assert contact.flags == 0x01 | 0x0A
        mock_broadcast.assert_called_once()

    @pytest.mark.asyncio
    async def test_loaded_contact_pushes_flags_to_radio(self, test_db, client):
        await _insert_contact(KEY_A, flags=0x01)
        radio_contact = {"public_key": KEY_A, "flags": 0x01}
        mc = self._mc(radio_contact)

        with (
            patch("app.routers.contacts.radio_manager") as mock_rm,
            patch("app.websocket.broadcast_event"),
        ):
            mock_rm.is_connected = True
            mock_rm.radio_operation = _noop_radio_operation(mc)
            response = await client.post(
                f"/api/contacts/{KEY_A}/telemetry-permissions",
                json={"base": True, "location": True, "environment": False},
            )

        assert response.status_code == 200
        assert response.json()["applied_to_radio"] is True
        mc.commands.change_contact_flags.assert_awaited_once_with(radio_contact, 0x01 | 0x06)

    @pytest.mark.asyncio
    async def test_contact_not_loaded_is_not_added_to_radio(self, test_db, client):
        await _insert_contact(KEY_A)
        mc = self._mc(radio_contact=None)

        with (
            patch("app.routers.contacts.radio_manager") as mock_rm,
            patch("app.websocket.broadcast_event"),
        ):
            mock_rm.is_connected = True
            mock_rm.radio_operation = _noop_radio_operation(mc)
            response = await client.post(
                f"/api/contacts/{KEY_A}/telemetry-permissions",
                json={"base": True, "location": False, "environment": False},
            )

        assert response.status_code == 200
        assert response.json()["applied_to_radio"] is False
        mc.commands.change_contact_flags.assert_not_awaited()
        contact = await ContactRepository.get_by_key(KEY_A)
        assert contact is not None
        assert contact.telemetry_perms == 0x01

    @pytest.mark.asyncio
    async def test_radio_error_keeps_stored_perms(self, test_db, client):
        await _insert_contact(KEY_A)
        mc = self._mc({"public_key": KEY_A, "flags": 0}, _radio_result(EventType.ERROR))

        with (
            patch("app.routers.contacts.radio_manager") as mock_rm,
            patch("app.websocket.broadcast_event"),
        ):
            mock_rm.is_connected = True
            mock_rm.radio_operation = _noop_radio_operation(mc)
            response = await client.post(
                f"/api/contacts/{KEY_A}/telemetry-permissions",
                json={"base": False, "location": False, "environment": True},
            )

        assert response.status_code == 200
        assert response.json()["applied_to_radio"] is False
        contact = await ContactRepository.get_by_key(KEY_A)
        assert contact is not None
        assert contact.telemetry_perms == 0x04

    @pytest.mark.asyncio
    async def test_missing_field_returns_422(self, test_db, client):
        await _insert_contact(KEY_A)

        response = await client.post(
            f"/api/contacts/{KEY_A}/telemetry-permissions", json={"base": True}
        )

        assert response.status_code == 422

    @pytest.mark.asyncio
    async def test_contact_not_found(self, test_db, client):
        response = await client.post(
            f"/api/contacts/{KEY_A}/telemetry-permissions",
            json={"base": True, "location": True, "environment": True},
        )

        assert response.status_code == 404


class TestRadioResidency:
    """Test GET /api/contacts/radio-residency (derived on-radio set + reasons)."""

    @pytest.mark.asyncio
    async def test_residency_reports_reasons_and_excludes(self, test_db, client):
        await _insert_contact(KEY_A, name="Pinned")
        await ContactRepository.set_radio_policy(KEY_A, "pinned")
        await _insert_contact(KEY_B, name="Fav")
        await ContactRepository.set_favorite(KEY_B, True)
        await _insert_contact(KEY_C, name="FavExcluded")
        await ContactRepository.set_favorite(KEY_C, True)
        await ContactRepository.set_radio_policy(KEY_C, "excluded")

        with patch(
            "app.radio_sync.AppSettingsRepository.get",
            new_callable=AsyncMock,
            return_value=MagicMock(max_radio_contacts=200, tracked_telemetry_repeaters=[]),
        ):
            response = await client.get("/api/contacts/radio-residency")

        assert response.status_code == 200
        by_key = {e["public_key"]: e["reason"] for e in response.json()}
        assert by_key.get(KEY_A) == "pinned"
        assert by_key.get(KEY_B) == "favorite"
        assert KEY_C not in by_key  # excluded wins over favorite


class TestContactAnnotations:
    """Tests for POST /contacts/{public_key}/annotations."""

    @pytest.mark.asyncio
    async def test_set_notes_and_manual_gps(self, test_db, client):
        await _insert_contact(KEY_A)
        resp = await client.post(
            f"/api/contacts/{KEY_A}/annotations",
            json={"notes": "hello", "manual_lat": 52.0, "manual_lon": 5.0},
        )
        assert resp.status_code == 200
        get = await client.get("/api/contacts")
        row = next(c for c in get.json() if c["public_key"] == KEY_A)
        assert row["notes"] == "hello"
        assert row["manual_lat"] == 52.0
        assert row["manual_lon"] == 5.0

    @pytest.mark.asyncio
    async def test_set_battery_chemistry_override_and_clear(self, test_db, client):
        """The per-node override is stored and null reverts to the global default."""
        await _insert_contact(KEY_A)
        resp = await client.post(
            f"/api/contacts/{KEY_A}/annotations",
            json={"battery_chemistry": "lifepo4"},
        )
        assert resp.status_code == 200
        get = await client.get("/api/contacts")
        row = next(c for c in get.json() if c["public_key"] == KEY_A)
        assert row["battery_chemistry"] == "lifepo4"

        clear = await client.post(
            f"/api/contacts/{KEY_A}/annotations",
            json={"battery_chemistry": None},
        )
        assert clear.status_code == 200
        get = await client.get("/api/contacts")
        row = next(c for c in get.json() if c["public_key"] == KEY_A)
        assert row["battery_chemistry"] is None

    @pytest.mark.asyncio
    async def test_battery_chemistry_rejects_unknown_value(self, test_db, client):
        await _insert_contact(KEY_A)
        resp = await client.post(
            f"/api/contacts/{KEY_A}/annotations",
            json={"battery_chemistry": "alkaline"},
        )
        assert resp.status_code == 422

    @pytest.mark.asyncio
    async def test_set_power_source_override_and_clear(self, test_db, client):
        """The per-node override is stored and null reverts to name detection."""
        await _insert_contact(KEY_A)
        resp = await client.post(
            f"/api/contacts/{KEY_A}/annotations",
            json={"power_source": "solar_battery"},
        )
        assert resp.status_code == 200
        get = await client.get("/api/contacts")
        row = next(c for c in get.json() if c["public_key"] == KEY_A)
        assert row["power_source"] == "solar_battery"

        clear = await client.post(
            f"/api/contacts/{KEY_A}/annotations",
            json={"power_source": None},
        )
        assert clear.status_code == 200
        get = await client.get("/api/contacts")
        row = next(c for c in get.json() if c["public_key"] == KEY_A)
        assert row["power_source"] is None

    @pytest.mark.asyncio
    async def test_set_vessel_type_and_clear(self, test_db, client):
        """The per-contact vessel type (map beacon icon) is stored and null clears it."""
        await _insert_contact(KEY_A)
        resp = await client.post(
            f"/api/contacts/{KEY_A}/annotations",
            json={"vessel_type": "sailing"},
        )
        assert resp.status_code == 200
        get = await client.get("/api/contacts")
        row = next(c for c in get.json() if c["public_key"] == KEY_A)
        assert row["vessel_type"] == "sailing"

        clear = await client.post(
            f"/api/contacts/{KEY_A}/annotations",
            json={"vessel_type": None},
        )
        assert clear.status_code == 200
        get = await client.get("/api/contacts")
        row = next(c for c in get.json() if c["public_key"] == KEY_A)
        assert row["vessel_type"] is None

    @pytest.mark.asyncio
    async def test_vessel_type_rejects_unknown_value(self, test_db, client):
        await _insert_contact(KEY_A)
        resp = await client.post(
            f"/api/contacts/{KEY_A}/annotations",
            json={"vessel_type": "submarine"},
        )
        assert resp.status_code == 422

    @pytest.mark.asyncio
    async def test_power_source_rejects_unknown_value(self, test_db, client):
        await _insert_contact(KEY_A)
        resp = await client.post(
            f"/api/contacts/{KEY_A}/annotations",
            json={"power_source": "nuclear"},
        )
        assert resp.status_code == 422

    @pytest.mark.asyncio
    async def test_owner_key_must_reference_existing_contact(self, test_db, client):
        await _insert_contact(KEY_A)
        resp = await client.post(f"/api/contacts/{KEY_A}/annotations", json={"owner_key": KEY_C})
        assert resp.status_code == 422

    @pytest.mark.asyncio
    async def test_owner_key_accepts_the_radios_own_key(self, test_db, client):
        """The radio itself is not a contact, but it may own contacts (Owned section)."""
        await _insert_contact(KEY_A)
        with patch("app.routers.contacts.radio_manager") as mock_rm:
            mock_rm.meshcore.self_info = {"public_key": KEY_C.upper(), "name": "Me"}
            ok = await client.post(
                f"/api/contacts/{KEY_A}/annotations", json={"owner_key": KEY_C.upper()}
            )
        assert ok.status_code == 200
        get = await client.get("/api/contacts")
        row = next(c for c in get.json() if c["public_key"] == KEY_A)
        assert row["owner_key"] == KEY_C

    @pytest.mark.asyncio
    async def test_owner_key_rejects_unknown_key_when_radio_key_differs(self, test_db, client):
        await _insert_contact(KEY_A)
        with patch("app.routers.contacts.radio_manager") as mock_rm:
            mock_rm.meshcore.self_info = {"public_key": KEY_B}
            resp = await client.post(
                f"/api/contacts/{KEY_A}/annotations", json={"owner_key": KEY_C}
            )
        assert resp.status_code == 422

    @pytest.mark.asyncio
    async def test_owner_key_accepts_existing_and_clears(self, test_db, client):
        await _insert_contact(KEY_A)
        await _insert_contact(KEY_B, name="Bob")
        ok = await client.post(f"/api/contacts/{KEY_A}/annotations", json={"owner_key": KEY_B})
        assert ok.status_code == 200
        get = await client.get("/api/contacts")
        row = next(c for c in get.json() if c["public_key"] == KEY_A)
        assert row["owner_key"] == KEY_B

        clear = await client.post(f"/api/contacts/{KEY_A}/annotations", json={"owner_key": None})
        assert clear.status_code == 200
        get = await client.get("/api/contacts")
        row = next(c for c in get.json() if c["public_key"] == KEY_A)
        assert row["owner_key"] is None

    @pytest.mark.asyncio
    async def test_unknown_contact_404(self, test_db, client):
        resp = await client.post(f"/api/contacts/{KEY_A}/annotations", json={"notes": "x"})
        assert resp.status_code == 404


class TestResolveContactName:
    """Plan 16 case (a): analyzer name resolution endpoints."""

    async def _seed_directory(self, key: str, name: str) -> None:
        from app.models import ExternalMapNode
        from app.repository.external_map import ExternalMapRepository

        await ExternalMapRepository.replace_all(
            [ExternalMapNode(pubkey=key, name=name, lat=52.0, lon=4.0)], "src", 1
        )

    @pytest.mark.asyncio
    async def test_applies_name_from_synced_directory(self, test_db, client):
        await _insert_contact(KEY_A, name=None)
        await self._seed_directory(KEY_A, "Dir Node")

        resp = await client.post(f"/api/contacts/{KEY_A}/resolve-name")

        assert resp.status_code == 200
        assert resp.json() == {
            "status": "resolved",
            "name": "Dir Node",
            "source": "external_map",
            "cached": False,
        }
        get = await client.get("/api/contacts")
        row = next(c for c in get.json() if c["public_key"] == KEY_A)
        assert row["name"] == "Dir Node"

    @pytest.mark.asyncio
    async def test_named_contact_is_left_alone(self, test_db, client):
        await _insert_contact(KEY_A, name="Alice")
        await self._seed_directory(KEY_A, "Dir Node")

        resp = await client.post(f"/api/contacts/{KEY_A}/resolve-name")

        assert resp.status_code == 200
        assert resp.json()["status"] == "already_named"
        get = await client.get("/api/contacts")
        assert next(c for c in get.json() if c["public_key"] == KEY_A)["name"] == "Alice"

    @pytest.mark.asyncio
    async def test_no_sources_when_nothing_can_be_asked(self, test_db, client):
        await _insert_contact(KEY_A, name=None)

        resp = await client.post(f"/api/contacts/{KEY_A}/resolve-name")

        assert resp.status_code == 200
        assert resp.json()["status"] == "no_sources"

    @pytest.mark.asyncio
    async def test_unknown_contact_is_404(self, test_db, client):
        resp = await client.post(f"/api/contacts/{KEY_C}/resolve-name")
        assert resp.status_code == 404

    @pytest.mark.asyncio
    async def test_bulk_resolves_unnamed_contacts(self, test_db, client):
        await _insert_contact(KEY_A, name=None)
        await _insert_contact(KEY_B, name=None)
        await _insert_contact(KEY_C, name="Named")
        await self._seed_directory(KEY_A, "Dir Node")

        resp = await client.post("/api/contacts/resolve-names")

        assert resp.status_code == 200
        assert resp.json() == {"checked": 2, "resolved": 1, "not_found": 0, "no_sources": True}
        get = await client.get("/api/contacts")
        names = {c["public_key"]: c["name"] for c in get.json()}
        assert names[KEY_A] == "Dir Node"
        assert not names[KEY_B]
        assert names[KEY_C] == "Named"


class TestCreateContactLocation:
    """POST /api/contacts with a hand-entered location (manual_lat / manual_lon)."""

    @pytest.mark.asyncio
    async def test_create_with_location(self, test_db, client):
        response = await client.post(
            "/api/contacts",
            json={"public_key": KEY_A, "manual_lat": 52.1, "manual_lon": -5.25},
        )

        assert response.status_code == 200
        contact = await ContactRepository.get_by_key(KEY_A)
        assert (contact.manual_lat, contact.manual_lon) == (52.1, -5.25)
        # The advertised position is the node's own; it stays empty.
        assert (contact.lat, contact.lon) == (None, None)
        assert contact.to_radio_dict()["adv_lat"] == 0.0

    @pytest.mark.asyncio
    async def test_update_existing_with_location(self, test_db, client):
        await _insert_contact(KEY_A, "Alice", lat=51.0, lon=4.0)

        response = await client.post(
            "/api/contacts",
            json={"public_key": KEY_A.upper(), "manual_lat": 52.1, "manual_lon": 5.2},
        )

        assert response.status_code == 200
        assert response.json()["manual_lat"] == 52.1
        contact = await ContactRepository.get_by_key(KEY_A)
        assert (contact.name, contact.lat, contact.lon) == ("Alice", 51.0, 4.0)
        assert (contact.manual_lat, contact.manual_lon) == (52.1, 5.2)

    @pytest.mark.asyncio
    @pytest.mark.parametrize("extra", [{}, {"manual_lat": 0, "manual_lon": 0}])
    async def test_update_existing_without_location_keeps_it(self, test_db, client, extra):
        await _insert_contact(KEY_A, "Alice")
        await ContactRepository.set_annotations(KEY_A, {"manual_lat": 52.1, "manual_lon": 5.2})

        response = await client.post(
            "/api/contacts", json={"public_key": KEY_A, "name": "Alice2", **extra}
        )

        assert response.status_code == 200
        contact = await ContactRepository.get_by_key(KEY_A)
        assert (contact.manual_lat, contact.manual_lon) == (52.1, 5.2)

    @pytest.mark.asyncio
    async def test_create_with_zero_zero_stores_no_location(self, test_db, client):
        response = await client.post(
            "/api/contacts", json={"public_key": KEY_A, "manual_lat": 0, "manual_lon": 0}
        )

        assert response.status_code == 200
        contact = await ContactRepository.get_by_key(KEY_A)
        assert (contact.manual_lat, contact.manual_lon) == (None, None)

    @pytest.mark.asyncio
    @pytest.mark.parametrize(
        "body",
        [
            '"manual_lat": 52.1',
            '"manual_lon": 5.2',
            '"manual_lat": 90.1, "manual_lon": 5.2',
            '"manual_lat": -90.1, "manual_lon": 5.2',
            '"manual_lat": 52.1, "manual_lon": 180.1',
            '"manual_lat": 52.1, "manual_lon": -180.1',
            '"manual_lat": NaN, "manual_lon": 5.2',
            '"manual_lat": 52.1, "manual_lon": Infinity',
        ],
    )
    async def test_bad_location_is_rejected(self, test_db, client, body):
        response = await client.post(
            "/api/contacts",
            content=f'{{"public_key": "{KEY_A}", {body}}}',
            headers={"Content-Type": "application/json"},
        )

        assert response.status_code == 422
        assert await ContactRepository.get_by_key(KEY_A) is None
