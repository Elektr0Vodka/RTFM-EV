"""Chat list previews: the newest shown message per conversation.

``MessageRepository.get_conversation_previews`` must point at the same message
as ``get_unread_counts``'s ``last_message_times`` (same hide filters), leave out
channels the app holds no key for, and read each conversation with one
index seek.
"""

import pytest

from app.repository import MessageRepository
from app.repository.messages import PREVIEW_TEXT_CHARS
from tests.test_unread_counts_scan import (
    FILTER_CASES,
    _channel,
    _contact,
    _insert_message,
    _seed_random,
)

R = MessageRepository

CHAN_A = "A1" * 16
CHAN_ORPHAN = "C3" * 16
DM_A = "d4" * 32
DM_ORPHAN = "e5" * 32


class TestConversationPreviews:
    @pytest.mark.asyncio
    async def test_newest_message_per_conversation(self, test_db):
        conn = test_db.conn
        await _channel(conn, CHAN_A)
        await _contact(conn, DM_A)
        await _insert_message(conn, "CHAN", CHAN_A, "Bob: old", 100, sender_name="Bob")
        newest = await _insert_message(conn, "CHAN", CHAN_A, "Ann: new", 200, sender_name="Ann")
        await _insert_message(conn, "PRIV", DM_A, "hi", 150)
        mine = await _insert_message(conn, "PRIV", DM_A, "hello back", 160, outgoing=1)
        await conn.commit()

        previews = await R.get_conversation_previews()

        assert previews == {
            f"channel-{CHAN_A}": {
                "message_id": newest,
                "text": "Ann: new",
                "sender_name": "Ann",
                "outgoing": False,
                "received_at": 200,
            },
            f"contact-{DM_A}": {
                "message_id": mine,
                "text": "hello back",
                "sender_name": None,
                "outgoing": True,
                "received_at": 160,
            },
        }

    @pytest.mark.asyncio
    async def test_same_second_tie_takes_highest_id(self, test_db):
        conn = test_db.conn
        await _channel(conn, CHAN_A)
        await _insert_message(conn, "CHAN", CHAN_A, "Bob: first", 300)
        second = await _insert_message(conn, "CHAN", CHAN_A, "Bob: second", 300)
        await conn.commit()

        previews = await R.get_conversation_previews()

        assert previews[f"channel-{CHAN_A}"]["message_id"] == second

    @pytest.mark.asyncio
    async def test_channel_without_key_is_left_out(self, test_db):
        """Messages of a channel with no channels row are never returned; a DM
        with no contacts row still is."""
        conn = test_db.conn
        await _insert_message(conn, "CHAN", CHAN_ORPHAN, "Bob: secret", 100)
        await _insert_message(conn, "PRIV", DM_ORPHAN, "stranger", 100)
        await conn.commit()

        previews = await R.get_conversation_previews()

        assert f"channel-{CHAN_ORPHAN}" not in previews
        assert previews[f"contact-{DM_ORPHAN}"]["text"] == "stranger"

    @pytest.mark.asyncio
    async def test_hidden_rows_are_skipped(self, test_db):
        conn = test_db.conn
        await _channel(conn, CHAN_A)
        shown = await _insert_message(conn, "CHAN", CHAN_A, "Ann: ok", 100, sender_name="Ann")
        await _insert_message(
            conn, "CHAN", CHAN_A, "Spammer: buy", 200, sender_name="Spammer", sender_key="aa" * 32
        )
        await _insert_message(conn, "CHAN", CHAN_A, "Bob: junk", 210, spam=1)
        await _insert_message(conn, "CHAN", CHAN_A, "Bob: odd", 220, malformed=1)
        await _insert_message(conn, "CHAN", CHAN_A, "Bob: cli", 230, txt_type=3)
        await conn.commit()

        previews = await R.get_conversation_previews(
            blocked_names=["Spammer"], hide_spam=True, hide_malformed=True
        )
        assert previews[f"channel-{CHAN_A}"]["message_id"] == shown

        by_key = await R.get_conversation_previews(
            blocked_keys=["aa" * 32], hide_spam=True, hide_malformed=True
        )
        assert by_key[f"channel-{CHAN_A}"]["message_id"] == shown

    @pytest.mark.asyncio
    async def test_outgoing_is_never_hidden(self, test_db):
        conn = test_db.conn
        await _channel(conn, CHAN_A)
        mine = await _insert_message(conn, "CHAN", CHAN_A, "Me: sent", 100, outgoing=1, spam=1)
        await conn.commit()

        previews = await R.get_conversation_previews(hide_spam=True)

        assert previews[f"channel-{CHAN_A}"]["message_id"] == mine

    @pytest.mark.asyncio
    async def test_text_is_cut(self, test_db):
        conn = test_db.conn
        await _contact(conn, DM_A)
        await _insert_message(conn, "PRIV", DM_A, "x" * 500, 100)
        await conn.commit()

        previews = await R.get_conversation_previews()

        assert len(previews[f"contact-{DM_A}"]["text"]) == PREVIEW_TEXT_CHARS

    @pytest.mark.asyncio
    @pytest.mark.parametrize("seed", [1, 2])
    async def test_matches_last_message_times(self, test_db, seed):
        """Every preview sits at its conversation's last_message_time, under
        every filter combination the unread counts are checked with."""
        await _seed_random(test_db.conn, seed)
        async with test_db.conn.execute("SELECT key FROM channels") as cursor:
            channel_keys = {f"channel-{row['key']}" for row in await cursor.fetchall()}
        for case in FILTER_CASES:
            args = {k: v for k, v in case.items() if k != "name"}
            previews = await R.get_conversation_previews(**args)
            times = (await R.get_unread_counts(**case))["last_message_times"]
            expected_keys = {k for k in times if not k.startswith("channel-") or k in channel_keys}
            assert set(previews) == expected_keys, case
            for key, preview in previews.items():
                assert preview["received_at"] == times[key], (case, key)

    @pytest.mark.asyncio
    async def test_reads_are_bounded_per_conversation(self, test_db):
        """Each messages access is a (type, conversation_key) seek or a row-id lookup."""
        await _seed_random(test_db.conn, 4)
        plans: list[tuple[str, tuple]] = []
        conn = test_db.conn
        original_execute = conn.execute

        def capturing_execute(sql, params=()):
            if "messages" in sql and not sql.lstrip().upper().startswith("EXPLAIN"):
                plans.append((sql, params))
            return original_execute(sql, params)

        conn.execute = capturing_execute
        try:
            await R.get_conversation_previews(blocked_names=["Spammer"], hidden_hop_widths=[1])
        finally:
            conn.execute = original_execute

        assert plans
        for sql, params in plans:
            async with original_execute(f"EXPLAIN QUERY PLAN {sql}", params) as cursor:
                details = [row[3] for row in await cursor.fetchall()]
            message_steps = [d for d in details if d.split()[1:2] in (["m"], ["messages"])]
            assert message_steps, details
            for detail in message_steps:
                assert detail.startswith("SEARCH"), details
                assert (
                    "conversation_key=?" in detail
                    or "rowid=?" in detail
                    or "COVERING INDEX" in detail
                ), details

    @pytest.mark.asyncio
    async def test_endpoint(self, test_db, client):
        conn = test_db.conn
        await _contact(conn, DM_A)
        await _insert_message(conn, "PRIV", DM_A, "hi there", 100, sender_name="Ann")
        await conn.commit()

        response = await client.get("/api/read-state/previews")

        assert response.status_code == 200
        assert response.json()["previews"][f"contact-{DM_A}"]["text"] == "hi there"
