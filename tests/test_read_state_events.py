"""Read-state changes are broadcast so other browsers update their unread badges (upstream #368)."""

from unittest.mock import patch

import pytest

from app.repository import ChannelRepository, ContactRepository, MessageRepository

CHANNEL_KEY = "ABCDEF0123456789ABCDEF0123456789"
CONTACT_KEY = "ab" * 32


async def _seed_channel() -> None:
    await ChannelRepository.upsert(key=CHANNEL_KEY, name="#sync", is_hashtag=True)


async def _seed_contact() -> None:
    await ContactRepository.upsert(
        {
            "public_key": CONTACT_KEY,
            "name": "Alice",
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


async def _chan(text: str, received_at: int) -> int:
    return await MessageRepository.create(
        msg_type="CHAN",
        text=text,
        conversation_key=CHANNEL_KEY,
        received_at=received_at,
        sender_name="Bob",
    )


async def _priv(text: str, received_at: int) -> int:
    return await MessageRepository.create(
        msg_type="PRIV",
        text=text,
        conversation_key=CONTACT_KEY,
        sender_timestamp=received_at,
        received_at=received_at,
        sender_key=CONTACT_KEY,
    )


def _read_state_calls(mock) -> list[dict]:
    return [c.args[1] for c in mock.call_args_list if c.args[0] == "read_state"]


class TestChannelReadStateBroadcast:
    @pytest.mark.asyncio
    async def test_mark_read_broadcasts_cleared_state(self, test_db, client):
        await _seed_channel()
        await _chan("Bob: hi", 1000)

        with patch("app.services.read_state_events.broadcast_event") as mock:
            response = await client.post(f"/api/channels/{CHANNEL_KEY.lower()}/mark-read")

        assert response.status_code == 200
        channel = await ChannelRepository.get_by_key(CHANNEL_KEY)
        assert _read_state_calls(mock) == [
            {
                "type": "channel",
                "key": CHANNEL_KEY,
                "last_read_at": channel.last_read_at,
                "has_unread": False,
            }
        ]

    @pytest.mark.asyncio
    async def test_mark_read_through_older_message_reports_remaining_unread(self, test_db, client):
        await _seed_channel()
        first = await _chan("Bob: one", 1000)
        await _chan("Bob: two", 1001)

        with patch("app.services.read_state_events.broadcast_event") as mock:
            response = await client.post(
                f"/api/channels/{CHANNEL_KEY}/mark-read", params={"message_id": first}
            )

        assert response.status_code == 200
        (payload,) = _read_state_calls(mock)
        assert payload["key"] == CHANNEL_KEY
        assert payload["last_read_at"] == 1000
        assert payload["has_unread"] is True

    @pytest.mark.asyncio
    async def test_mark_read_through_newest_message_is_cleared(self, test_db, client):
        await _seed_channel()
        await _chan("Bob: one", 1000)
        newest = await _chan("Bob: two", 1000)

        with patch("app.services.read_state_events.broadcast_event") as mock:
            await client.post(
                f"/api/channels/{CHANNEL_KEY}/mark-read", params={"message_id": newest}
            )

        (payload,) = _read_state_calls(mock)
        assert payload["has_unread"] is False

    @pytest.mark.asyncio
    async def test_outgoing_after_cursor_does_not_count(self, test_db, client):
        await _seed_channel()
        incoming = await _chan("Bob: hi", 1000)
        await MessageRepository.create(
            msg_type="CHAN",
            text="me: reply",
            conversation_key=CHANNEL_KEY,
            received_at=1001,
            outgoing=True,
        )

        with patch("app.services.read_state_events.broadcast_event") as mock:
            await client.post(
                f"/api/channels/{CHANNEL_KEY}/mark-read", params={"message_id": incoming}
            )

        (payload,) = _read_state_calls(mock)
        assert payload["has_unread"] is False

    @pytest.mark.asyncio
    async def test_mark_unread_broadcasts_unread_state(self, test_db, client):
        await _seed_channel()
        msg_id = await _chan("Bob: hi", 2000)
        await ChannelRepository.update_last_read_at(CHANNEL_KEY, 5000)

        with patch("app.services.read_state_events.broadcast_event") as mock:
            response = await client.post(
                f"/api/channels/{CHANNEL_KEY}/mark-unread", json={"message_id": msg_id}
            )

        assert response.status_code == 200
        assert _read_state_calls(mock) == [
            {"type": "channel", "key": CHANNEL_KEY, "last_read_at": 1999, "has_unread": True}
        ]

    @pytest.mark.asyncio
    async def test_failed_mark_read_does_not_broadcast(self, test_db, client):
        with patch("app.services.read_state_events.broadcast_event") as mock:
            response = await client.post(f"/api/channels/{CHANNEL_KEY}/mark-read")

        assert response.status_code == 404
        assert _read_state_calls(mock) == []


class TestContactReadStateBroadcast:
    @pytest.mark.asyncio
    async def test_mark_read_broadcasts_cleared_state(self, test_db, client):
        await _seed_contact()
        await _priv("hi", 1000)

        with patch("app.services.read_state_events.broadcast_event") as mock:
            response = await client.post(f"/api/contacts/{CONTACT_KEY.upper()}/mark-read")

        assert response.status_code == 200
        contact = await ContactRepository.get_by_key(CONTACT_KEY)
        assert _read_state_calls(mock) == [
            {
                "type": "contact",
                "key": CONTACT_KEY,
                "last_read_at": contact.last_read_at,
                "has_unread": False,
            }
        ]

    @pytest.mark.asyncio
    async def test_mark_unread_broadcasts_unread_state(self, test_db, client):
        await _seed_contact()
        msg_id = await _priv("hi", 2000)
        await ContactRepository.update_last_read_at(CONTACT_KEY, 5000)

        with patch("app.services.read_state_events.broadcast_event") as mock:
            response = await client.post(
                f"/api/contacts/{CONTACT_KEY}/mark-unread", json={"message_id": msg_id}
            )

        assert response.status_code == 200
        assert _read_state_calls(mock) == [
            {"type": "contact", "key": CONTACT_KEY, "last_read_at": 1999, "has_unread": True}
        ]


class TestMarkAllReadBroadcast:
    @pytest.mark.asyncio
    async def test_mark_all_read_broadcasts_all(self, test_db, client):
        with patch("app.services.read_state_events.broadcast_event") as mock:
            response = await client.post("/api/read-state/mark-all-read")

        assert response.status_code == 200
        timestamp = response.json()["timestamp"]
        assert _read_state_calls(mock) == [
            {"type": "all", "key": None, "last_read_at": timestamp, "has_unread": False}
        ]
