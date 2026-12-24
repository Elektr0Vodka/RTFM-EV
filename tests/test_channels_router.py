"""Tests for the channels router endpoints."""

import time
from hashlib import sha256
from unittest.mock import AsyncMock, patch

import pytest

from app.channel_constants import PUBLIC_CHANNEL_KEY, PUBLIC_CHANNEL_NAME
from app.repository import ChannelRepository, MessageRepository


class TestChannelFloodScopeOverride:
    @pytest.mark.asyncio
    async def test_sets_channel_flood_scope_override(self, test_db, client):
        key = "AA" * 16
        await ChannelRepository.upsert(key=key, name="#flightless", is_hashtag=True)

        with patch("app.routers.channels.broadcast_event") as mock_broadcast:
            response = await client.post(
                f"/api/channels/{key}/flood-scope-override",
                json={"flood_scope_override": "Esperance"},
            )

        assert response.status_code == 200
        data = response.json()
        assert data["flood_scope_override"] == "#Esperance"

        channel = await ChannelRepository.get_by_key(key)
        assert channel is not None
        assert channel.flood_scope_override == "#Esperance"
        mock_broadcast.assert_called_once()
        assert mock_broadcast.call_args.args[0] == "channel"

    @pytest.mark.asyncio
    async def test_unscoped_marker_forces_channel_unscoped(self, test_db, client):
        """'*' persists as the canonical unscoped marker (issue #303), distinct
        from blank (which clears the override / inherits the global scope)."""
        key = "DD" * 16
        await ChannelRepository.upsert(key=key, name="#flightless", is_hashtag=True)

        with patch("app.routers.channels.broadcast_event"):
            response = await client.post(
                f"/api/channels/{key}/flood-scope-override",
                json={"flood_scope_override": "*"},
            )

        assert response.status_code == 200
        assert response.json()["flood_scope_override"] == "*"

        channel = await ChannelRepository.get_by_key(key)
        assert channel is not None
        assert channel.flood_scope_override == "*"


class TestCreateChannel:
    @pytest.mark.asyncio
    async def test_create_broadcasts_channel_update(self, test_db):
        from app.routers.channels import CreateChannelRequest, create_channel

        with patch("app.routers.channels.broadcast_event") as mock_broadcast:
            result = await create_channel(CreateChannelRequest(name="#mychannel"))

        mock_broadcast.assert_called_once()
        assert mock_broadcast.call_args.args[0] == "channel"
        assert mock_broadcast.call_args.args[1]["key"] == result.key

    @pytest.mark.asyncio
    async def test_existing_hash_is_not_doubled(self, test_db, client):
        key = "CC" * 16
        await ChannelRepository.upsert(key=key, name="#flightless", is_hashtag=True)

        response = await client.post(
            f"/api/channels/{key}/flood-scope-override",
            json={"flood_scope_override": "#Esperance"},
        )

        assert response.status_code == 200
        data = response.json()
        assert data["flood_scope_override"] == "#Esperance"

    @pytest.mark.asyncio
    async def test_blank_override_clears_channel_flood_scope_override(self, test_db, client):
        key = "BB" * 16
        await ChannelRepository.upsert(key=key, name="#flightless", is_hashtag=True)
        await ChannelRepository.update_flood_scope_override(key, "#Esperance")

        response = await client.post(
            f"/api/channels/{key}/flood-scope-override",
            json={"flood_scope_override": "   "},
        )

        assert response.status_code == 200
        data = response.json()
        assert data["flood_scope_override"] is None

        channel = await ChannelRepository.get_by_key(key)
        assert channel is not None
        assert channel.flood_scope_override is None

    @pytest.mark.asyncio
    async def test_bulk_hashtag_create_adds_only_new_rooms(self, test_db, client):
        ops_key = sha256(b"#ops").digest()[:16].hex().upper()
        await ChannelRepository.upsert(key=ops_key, name="#ops", is_hashtag=True)

        # Names are hashed verbatim, so extended characters (e.g. '&') and underscores are
        # valid; only empty/whitespace-only or over-long names are rejected server-side.
        response = await client.post(
            "/api/channels/bulk-hashtag",
            json={
                "channel_names": [
                    "#ops",
                    "mesh-room",
                    "cats&dogs",
                    "mesh-room",
                    "   ",
                    "another-room",
                ],
                "try_historical": False,
            },
        )

        assert response.status_code == 200
        data = response.json()
        assert [channel["name"] for channel in data["created_channels"]] == [
            "#mesh-room",
            "#cats&dogs",
            "#another-room",
        ]
        assert data["existing_count"] == 2
        assert data["invalid_names"] == ["   "]
        assert data["decrypt_started"] is False

    @pytest.mark.asyncio
    async def test_bulk_hashtag_create_can_start_one_decrypt_job(self, test_db, client):
        with (
            patch(
                "app.routers.channels.RawPacketRepository.get_undecrypted_count",
                new=AsyncMock(return_value=7),
            ),
            patch(
                "app.routers.channels._run_historical_channel_decryption_for_channels",
                new=AsyncMock(),
            ) as mock_decrypt,
        ):
            response = await client.post(
                "/api/channels/bulk-hashtag",
                json={
                    "channel_names": ["ops", "mesh-room"],
                    "try_historical": True,
                },
            )

        assert response.status_code == 202
        data = response.json()
        assert data["decrypt_started"] is True
        assert data["decrypt_total_packets"] == 7
        mock_decrypt.assert_awaited_once()


class TestPublicChannelProtection:
    @pytest.mark.asyncio
    async def test_create_public_uses_canonical_key(self, test_db):
        from app.routers.channels import CreateChannelRequest, create_channel

        result = await create_channel(CreateChannelRequest(name="Public"))

        assert result.key == PUBLIC_CHANNEL_KEY
        assert result.name == PUBLIC_CHANNEL_NAME
        assert result.is_hashtag is False

    @pytest.mark.asyncio
    async def test_create_public_rejects_conflicting_key(self, test_db, client):
        response = await client.post(
            "/api/channels",
            json={"name": "Public", "key": "AA" * 16},
        )

        assert response.status_code == 400
        assert "canonical Public key" in response.json()["detail"]
        assert await ChannelRepository.get_by_key("AA" * 16) is None

    @pytest.mark.asyncio
    async def test_create_non_public_rejects_public_key(self, test_db, client):
        response = await client.post(
            "/api/channels",
            json={"name": "Ops", "key": PUBLIC_CHANNEL_KEY},
        )

        assert response.status_code == 400
        assert PUBLIC_CHANNEL_NAME in response.json()["detail"]

    @pytest.mark.asyncio
    async def test_delete_public_channel_is_rejected(self, test_db, client):
        await ChannelRepository.upsert(
            key=PUBLIC_CHANNEL_KEY,
            name=PUBLIC_CHANNEL_NAME,
            is_hashtag=False,
            on_radio=False,
        )

        response = await client.delete(f"/api/channels/{PUBLIC_CHANNEL_KEY}")

        assert response.status_code == 400
        assert "cannot be deleted" in response.json()["detail"]
        channel = await ChannelRepository.get_by_key(PUBLIC_CHANNEL_KEY)
        assert channel is not None


class TestChannelDetail:
    """Test GET /api/channels/{key}/detail."""

    CHANNEL_KEY = "AABBCCDDAABBCCDDAABBCCDDAABBCCDD"

    async def _seed_channel(self):
        """Create a channel in the DB."""
        await ChannelRepository.upsert(
            key=self.CHANNEL_KEY,
            name="#test-channel",
            is_hashtag=True,
            on_radio=True,
        )

    async def _insert_message(
        self,
        conversation_key: str,
        text: str,
        received_at: int,
        sender_key: str | None = None,
        sender_name: str | None = None,
    ) -> int | None:
        return await MessageRepository.create(
            msg_type="CHAN",
            text=text,
            received_at=received_at,
            conversation_key=conversation_key,
            sender_key=sender_key,
            sender_name=sender_name,
        )

    @pytest.mark.asyncio
    async def test_detail_basic_stats(self, test_db, client):
        """Channel with messages returns correct counts."""
        await self._seed_channel()
        now = int(time.time())
        # Insert messages at different ages
        await self._insert_message(self.CHANNEL_KEY, "recent1", now - 60, "aaa", "Alice")
        await self._insert_message(self.CHANNEL_KEY, "recent2", now - 120, "bbb", "Bob")
        await self._insert_message(self.CHANNEL_KEY, "old", now - 90000, "aaa", "Alice")

        response = await client.get(f"/api/channels/{self.CHANNEL_KEY}/detail")
        assert response.status_code == 200
        data = response.json()

        assert data["channel"]["key"] == self.CHANNEL_KEY
        assert data["channel"]["name"] == "#test-channel"
        assert data["message_counts"]["all_time"] == 3
        assert data["message_counts"]["last_1h"] == 2
        assert data["unique_sender_count"] == 2
        assert data["first_message_at"] == now - 90000

    @pytest.mark.asyncio
    async def test_detail_404_unknown_key(self, test_db, client):
        """Unknown channel key returns 404."""
        response = await client.get("/api/channels/FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF/detail")
        assert response.status_code == 404

    @pytest.mark.asyncio
    async def test_detail_empty_stats(self, test_db, client):
        """Channel with no messages returns zeroed stats."""
        await self._seed_channel()

        response = await client.get(f"/api/channels/{self.CHANNEL_KEY}/detail")
        assert response.status_code == 200
        data = response.json()

        assert data["message_counts"]["all_time"] == 0
        assert data["message_counts"]["last_1h"] == 0
        assert data["unique_sender_count"] == 0
        assert data["first_message_at"] is None
        assert data["top_senders_24h"] == []

    @pytest.mark.asyncio
    async def test_detail_time_window_bucketing(self, test_db, client):
        """Messages at different ages fall into correct time buckets."""
        await self._seed_channel()
        now = int(time.time())

        # 30 min ago → last_1h, last_24h, last_48h, last_7d
        await self._insert_message(self.CHANNEL_KEY, "m1", now - 1800, "aaa")
        # 2 hours ago → last_24h, last_48h, last_7d (not last_1h)
        await self._insert_message(self.CHANNEL_KEY, "m2", now - 7200, "bbb")
        # 30 hours ago → last_48h, last_7d (not last_1h or last_24h)
        await self._insert_message(self.CHANNEL_KEY, "m3", now - 108000, "ccc")
        # 3 days ago → last_7d only
        await self._insert_message(self.CHANNEL_KEY, "m4", now - 259200, "ddd")
        # 10 days ago → all_time only
        await self._insert_message(self.CHANNEL_KEY, "m5", now - 864000, "eee")

        response = await client.get(f"/api/channels/{self.CHANNEL_KEY}/detail")
        data = response.json()
        counts = data["message_counts"]

        assert counts["last_1h"] == 1
        assert counts["last_24h"] == 2
        assert counts["last_48h"] == 3
        assert counts["last_7d"] == 4
        assert counts["all_time"] == 5

    @pytest.mark.asyncio
    async def test_detail_top_senders_ordering(self, test_db, client):
        """Top senders are ordered by message count descending."""
        await self._seed_channel()
        now = int(time.time())

        # Alice: 3 messages, Bob: 1 message
        for i in range(3):
            await self._insert_message(
                self.CHANNEL_KEY, f"alice-{i}", now - 60 * (i + 1), "aaa", "Alice"
            )
        await self._insert_message(self.CHANNEL_KEY, "bob-1", now - 300, "bbb", "Bob")

        response = await client.get(f"/api/channels/{self.CHANNEL_KEY}/detail")
        data = response.json()

        senders = data["top_senders_24h"]
        assert len(senders) == 2
        assert senders[0]["sender_name"] == "Alice"
        assert senders[0]["message_count"] == 3
        assert senders[1]["sender_name"] == "Bob"
        assert senders[1]["message_count"] == 1


class TestMarkUnread:
    """Test POST /api/channels/{key}/mark-unread."""

    CHANNEL_KEY = "1122334411223344112233441122334"

    async def _seed_channel(self):
        await ChannelRepository.upsert(key=self.CHANNEL_KEY, name="#test-unread", is_hashtag=True)

    @pytest.mark.asyncio
    async def test_mark_unread_from_message_sets_last_read_at_before_it(self, test_db, client):
        await self._seed_channel()
        await ChannelRepository.update_last_read_at(self.CHANNEL_KEY, 5000)

        msg_id = await MessageRepository.create(
            msg_type="CHAN",
            text="Alice: hi",
            conversation_key=self.CHANNEL_KEY,
            received_at=2000,
            sender_name="Alice",
        )

        response = await client.post(
            f"/api/channels/{self.CHANNEL_KEY}/mark-unread", json={"message_id": msg_id}
        )

        assert response.status_code == 200
        data = response.json()
        assert data["status"] == "ok"
        assert data["message_id"] == msg_id
        assert data["last_read_at"] == 1999

        channel = await ChannelRepository.get_by_key(self.CHANNEL_KEY)
        assert channel.last_read_at == 1999

        unreads = await MessageRepository.get_unread_counts()
        assert unreads["counts"].get(f"channel-{self.CHANNEL_KEY}") == 1
        assert unreads["first_unread_ids"].get(f"channel-{self.CHANNEL_KEY}") == msg_id

    @pytest.mark.asyncio
    async def test_mark_unread_rejects_outgoing_message(self, test_db, client):
        await self._seed_channel()

        msg_id = await MessageRepository.create(
            msg_type="CHAN",
            text="Me: hi",
            conversation_key=self.CHANNEL_KEY,
            received_at=2000,
            outgoing=True,
        )

        response = await client.post(
            f"/api/channels/{self.CHANNEL_KEY}/mark-unread", json={"message_id": msg_id}
        )

        assert response.status_code == 400

    @pytest.mark.asyncio
    async def test_mark_unread_rejects_message_from_other_channel(self, test_db, client):
        await self._seed_channel()
        other_key = "5566778855667788556677885566778"
        await ChannelRepository.upsert(key=other_key, name="#other", is_hashtag=True)

        msg_id = await MessageRepository.create(
            msg_type="CHAN",
            text="Bob: hi",
            conversation_key=other_key,
            received_at=2000,
            sender_name="Bob",
        )

        response = await client.post(
            f"/api/channels/{self.CHANNEL_KEY}/mark-unread", json={"message_id": msg_id}
        )

        assert response.status_code == 404

    @pytest.mark.asyncio
    async def test_mark_unread_unknown_message_returns_404(self, test_db, client):
        await self._seed_channel()

        response = await client.post(
            f"/api/channels/{self.CHANNEL_KEY}/mark-unread", json={"message_id": 999999}
        )

        assert response.status_code == 404

    @pytest.mark.asyncio
    async def test_mark_unread_channel_not_found(self, test_db, client):
        response = await client.post(
            "/api/channels/FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF/mark-unread", json={"message_id": 1}
        )

        assert response.status_code == 404


def _hashtag_key(name: str) -> str:
    return sha256(name.encode("utf-8")).digest()[:16].hex().upper()


class TestChannelExportImport:
    @pytest.mark.asyncio
    async def test_export_all_lists_name_and_key(self, test_db, client):
        await ChannelRepository.upsert(key="AA" * 16, name="#alpha", is_hashtag=True)
        await ChannelRepository.upsert(key="BB" * 16, name="#bravo", is_hashtag=True)

        response = await client.get("/api/channels/export?mode=all")

        assert response.status_code == 200
        assert response.headers["content-type"].startswith("text/plain")
        body = response.text
        assert f"#alpha - {'aa' * 16}" in body
        assert f"#bravo - {'bb' * 16}" in body

    @pytest.mark.asyncio
    async def test_export_selected_filters_by_key(self, test_db, client):
        await ChannelRepository.upsert(key="AA" * 16, name="#alpha", is_hashtag=True)
        await ChannelRepository.upsert(key="BB" * 16, name="#bravo", is_hashtag=True)

        response = await client.get(f"/api/channels/export?mode=selected&keys={'AA' * 16}")

        assert response.status_code == 200
        body = response.text
        assert "#alpha" in body
        assert "#bravo" not in body

    @pytest.mark.asyncio
    async def test_import_creates_new_and_reports_duplicates_and_invalid(self, test_db, client):
        # Pre-existing channel to trigger a duplicate.
        await ChannelRepository.upsert(key="CC" * 16, name="#existing", is_hashtag=True)

        content = "\n".join(
            [
                "# MeshCore Channel Export - 2026-01-01",  # comment, skipped
                "",  # blank, skipped
                f"#newchan - {'aa' * 16}",  # valid, new
                f"plainname - {'bb' * 16}",  # valid, new, keeps its name
                f"#existing - {'cc' * 16}",  # duplicate
                "malformed line without separator",  # invalid (no '#', no key)
                f"#badkey - {'zz' * 16}",  # starts with '#', no valid key -> comment, skipped
            ]
        )

        with patch("app.routers.channels.broadcast_event"):
            response = await client.post(
                "/api/channels/import",
                files={"file": ("channels.txt", content, "text/plain")},
            )

        assert response.status_code == 200
        data = response.json()
        assert data["duplicate_count"] == 1
        assert len(data["imported_channels"]) == 2
        assert data["invalid_lines"] == ["malformed line without separator"]
        assert data["decrypt_started"] is False

        imported_keys = {c["key"] for c in data["imported_channels"]}
        assert ("AA" * 16) in imported_keys
        assert ("BB" * 16) in imported_keys

        # A name without '#' whose key is not derived from it is a private channel.
        stored = await ChannelRepository.get_by_key("BB" * 16)
        assert stored is not None
        assert stored.name == "plainname"
        assert stored.is_hashtag is False

    @staticmethod
    async def _import(client, content):
        with patch("app.routers.channels.broadcast_event"):
            response = await client.post(
                "/api/channels/import",
                files={"file": ("channels.txt", content, "text/plain")},
            )
        assert response.status_code == 200
        return {
            c["key"]: (c["name"], c["is_hashtag"]) for c in response.json()["imported_channels"]
        }

    @pytest.mark.asyncio
    async def test_export_import_round_trip_keeps_names_and_kinds(self, test_db, client):
        expected = {
            _hashtag_key("#mesh"): ("#mesh", True),
            # A hashtag channel whose key is not derived from its name.
            "DD" * 16: ("#custom", True),
            "AA" * 16: ("Ops Team", False),
            "BB" * 16: ("Ops - Night", False),
            PUBLIC_CHANNEL_KEY: ("Public", False),
        }
        for key, (name, is_hashtag) in expected.items():
            await ChannelRepository.upsert(key=key, name=name, is_hashtag=is_hashtag)

        exported = (await client.get("/api/channels/export?mode=all")).text
        assert f"\nOps Team - {'aa' * 16}\n" in exported
        for key in expected:
            await ChannelRepository.delete(key)

        assert await self._import(client, exported) == expected

    @pytest.mark.asyncio
    async def test_import_reads_an_export_made_before_names_were_kept(self, test_db, client):
        # That format put '#' in front of every name.
        content = "\n".join(
            [
                "# MeshCore Channel Export - 2026-01-01",
                "# Format: #channel-name - 32-char-hex-key",
                "",
                f"#mesh - {_hashtag_key('#mesh').lower()}",
                f"#Ops Team - {'aa' * 16}",
                f"#Public - {PUBLIC_CHANNEL_KEY.lower()}",
            ]
        )
        await ChannelRepository.delete(PUBLIC_CHANNEL_KEY)

        assert await self._import(client, content) == {
            _hashtag_key("#mesh"): ("#mesh", True),
            "AA" * 16: ("Ops Team", False),
            PUBLIC_CHANNEL_KEY: ("Public", False),
        }

    @pytest.mark.asyncio
    async def test_import_of_a_hashtag_name_written_without_hash(self, test_db, client):
        content = f"mesh - {_hashtag_key('#mesh').lower()}\n"

        assert await self._import(client, content) == {_hashtag_key("#mesh"): ("#mesh", True)}


class TestBulkDeleteChannels:
    @pytest.mark.asyncio
    async def test_deletes_given_keys_and_skips_public(self, test_db, client):
        alpha = "AA" * 16
        bravo = "BB" * 16
        await ChannelRepository.upsert(key=alpha, name="#alpha", is_hashtag=True)
        await ChannelRepository.upsert(key=bravo, name="#bravo", is_hashtag=True)
        await ChannelRepository.upsert(
            key=PUBLIC_CHANNEL_KEY, name=PUBLIC_CHANNEL_NAME, is_hashtag=False
        )

        response = await client.post(
            "/api/channels/bulk-delete",
            json={"keys": [alpha, bravo, PUBLIC_CHANNEL_KEY]},
        )

        assert response.status_code == 200
        body = response.json()
        assert body["deleted"] == 2
        assert body["skipped"] == [PUBLIC_CHANNEL_KEY]
        assert await ChannelRepository.get_by_key(alpha) is None
        assert await ChannelRepository.get_by_key(bravo) is None
        assert await ChannelRepository.get_by_key(PUBLIC_CHANNEL_KEY) is not None

    @pytest.mark.asyncio
    async def test_broadcasts_channel_deleted_per_key(self, test_db, client):
        alpha = "AA" * 16
        await ChannelRepository.upsert(key=alpha, name="#alpha", is_hashtag=True)

        with patch("app.routers.channels.broadcast_event") as mock_broadcast:
            response = await client.post("/api/channels/bulk-delete", json={"keys": [alpha]})

        assert response.status_code == 200
        mock_broadcast.assert_any_call("channel_deleted", {"key": alpha})

    @pytest.mark.asyncio
    async def test_missing_keys_are_ignored(self, test_db, client):
        response = await client.post("/api/channels/bulk-delete", json={"keys": ["CC" * 16]})
        assert response.status_code == 200
        assert response.json()["deleted"] == 0
