"""Full node delete: ContactRepository.purge removes everything observed about a node."""

import time

import pytest

from app.repository import ContactRepository, MessageRepository
from app.repository.bookmarks import BookmarkRepository

AA = "aa" * 32
BB = "bb" * 32
NOW = 1_700_000_000

db = None  # set per test to the patched test database


@pytest.fixture(autouse=True)
def _use_test_db(test_db):
    global db
    db = test_db
    yield
    db = None


async def _seed_node(key: str) -> None:
    await ContactRepository.upsert({"public_key": key, "name": f"node-{key[:2]}", "type": 1})
    async with db.tx() as conn:
        await conn.execute(
            "INSERT INTO advert_events (public_key, first_seen, min_path_len) VALUES (?, ?, 0)",
            (key, NOW),
        )
        await conn.execute(
            "INSERT INTO contact_location_history (public_key, lat, lon, first_seen, last_seen)"
            " VALUES (?, 52.0, 5.0, ?, ?)",
            (key, NOW, NOW),
        )
        for table in ("contact_telemetry_history", "repeater_telemetry_history", "snmp_history"):
            await conn.execute(
                f"INSERT INTO {table} (public_key, timestamp, data) VALUES (?, ?, '{{}}')",
                (key, NOW),
            )
        await conn.execute(
            "INSERT INTO device_config_history (public_key, kind, timestamp, data)"
            " VALUES (?, 'k', ?, '{}')",
            (key, NOW),
        )
        await conn.execute(
            "INSERT INTO contact_path_outcomes (public_key, path_len, first_used, last_used)"
            " VALUES (?, 0, ?, ?)",
            (key, NOW, NOW),
        )
        await conn.execute(
            "INSERT INTO analyzer_resolved_names (pubkey, source_site, resolved_at)"
            " VALUES (?, 's', ?)",
            (key, NOW),
        )
        await conn.execute(
            "INSERT INTO partial_node_resolutions"
            " (prefix_hex, resolved_pubkey, created_at, updated_at) VALUES (?, ?, 'x', 'x')",
            (key[:6], key),
        )
        await conn.execute(
            "INSERT INTO link_signal (observer_pubkey, subject_pubkey, source, snr, observed_at)"
            " VALUES ('cc', ?, 's', 1.0, ?)",
            (key, NOW),
        )
        await conn.execute(
            "INSERT INTO link_edge_events"
            " (raw_packet_id, ts, a_pubkey, b_pubkey, hop_width, confidence)"
            " VALUES (1, ?, 'cc', ?, 1, 'high')",
            (NOW, key),
        )
        await conn.execute(
            "INSERT INTO contact_radio_sightings (public_key, freq, bw, sf, cr, first_seen, last_seen)"
            " VALUES (?, 869.6, 62.5, 8, 8, ?, ?)",
            (key, NOW, NOW),
        )


HISTORY_COLUMNS = [
    ("contacts", "public_key"),
    ("advert_events", "public_key"),
    ("contact_location_history", "public_key"),
    ("contact_telemetry_history", "public_key"),
    ("repeater_telemetry_history", "public_key"),
    ("snmp_history", "public_key"),
    ("device_config_history", "public_key"),
    ("contact_path_outcomes", "public_key"),
    ("analyzer_resolved_names", "pubkey"),
    ("partial_node_resolutions", "resolved_pubkey"),
    ("link_signal", "subject_pubkey"),
    ("link_edge_events", "b_pubkey"),
    ("contact_radio_sightings", "public_key"),
]


async def _count(table: str, column: str, key: str) -> int:
    async with db.readonly() as conn:
        async with conn.execute(f"SELECT COUNT(*) FROM {table} WHERE {column} = ?", (key,)) as cur:
            row = await cur.fetchone()
    assert row is not None
    return row[0]


@pytest.mark.asyncio
async def test_purge_removes_observed_history(test_db):
    await _seed_node(AA)
    await _seed_node(BB)
    for table, column in HISTORY_COLUMNS:
        assert await _count(table, column, AA) == 1, table

    removed = await ContactRepository.purge(AA, include_messages=False)

    for table, column in HISTORY_COLUMNS:
        assert await _count(table, column, AA) == 0, table
        assert await _count(table, column, BB) == 1, table
    assert removed["contacts"] == 1


@pytest.mark.asyncio
async def test_purge_removes_node_on_either_side_of_a_link(test_db):
    await _seed_node(BB)
    async with db.tx() as conn:
        await conn.execute(
            "INSERT INTO link_signal (observer_pubkey, subject_pubkey, source, snr, observed_at)"
            " VALUES (?, 'dd', 's', 1.0, ?)",
            (AA, NOW),
        )
        await conn.execute(
            "INSERT INTO link_edge_events"
            " (raw_packet_id, ts, a_pubkey, b_pubkey, hop_width, confidence)"
            " VALUES (1, ?, ?, 'dd', 1, 'high')",
            (NOW, AA),
        )

    await ContactRepository.purge(AA, include_messages=False)

    assert await _count("link_signal", "observer_pubkey", AA) == 0
    assert await _count("link_edge_events", "a_pubkey", AA) == 0
    assert await _count("link_signal", "subject_pubkey", BB) == 1
    assert await _count("link_edge_events", "b_pubkey", BB) == 1


@pytest.mark.asyncio
async def test_purge_keeps_user_config(test_db):
    await _seed_node(AA)
    async with db.tx() as conn:
        await conn.execute(
            "INSERT INTO bot_lists (id, name, source, created_at) VALUES (900, 'test-list', 'manual', 1)"
        )
        await conn.execute(
            "INSERT INTO bot_list_entries (list_id, name, public_key) VALUES (900, 'n', ?)",
            (AA,),
        )
        await conn.execute(
            "INSERT INTO sensor_push_subscriptions (public_key, updated_at) VALUES (?, ?)",
            (AA, NOW),
        )

    await ContactRepository.purge(AA, include_messages=False)

    assert await _count("bot_list_entries", "public_key", AA) == 1
    assert await _count("sensor_push_subscriptions", "public_key", AA) == 1


async def _messages(key: str) -> tuple[int, int, int]:
    now = int(time.time())
    dm = await MessageRepository.create(
        msg_type="PRIV", text="dm", received_at=now, conversation_key=key
    )
    chan = await MessageRepository.create(
        msg_type="CHAN",
        text="spam",
        received_at=now,
        conversation_key="AB" * 16,
        sender_name="spammer",
        sender_key=key,
    )
    other = await MessageRepository.create(
        msg_type="CHAN",
        text="fine",
        received_at=now,
        conversation_key="AB" * 16,
        sender_name="other",
        sender_key=BB,
    )
    assert dm is not None and chan is not None and other is not None
    await BookmarkRepository.set(chan, None)
    return dm, chan, other


async def _message_ids() -> set[int]:
    async with db.readonly() as conn:
        async with conn.execute("SELECT id FROM messages") as cur:
            return {r[0] for r in await cur.fetchall()}


@pytest.mark.asyncio
async def test_purge_keeps_messages_by_default(test_db):
    await _seed_node(AA)
    dm, chan, other = await _messages(AA)

    await ContactRepository.purge(AA, include_messages=False)

    assert {dm, chan, other} <= await _message_ids()
    assert await BookmarkRepository.get(chan) is not None


@pytest.mark.asyncio
async def test_purge_with_messages_removes_dms_and_channel_posts(test_db):
    await _seed_node(AA)
    dm, chan, other = await _messages(AA)
    async with db.tx() as conn:
        await conn.execute(
            "INSERT INTO raw_packets (timestamp, data, message_id) VALUES (?, x'01', ?)",
            (NOW, chan),
        )

    removed = await ContactRepository.purge(AA, include_messages=True)

    ids = await _message_ids()
    assert dm not in ids
    assert chan not in ids
    assert other in ids
    assert await BookmarkRepository.get(chan) is None
    assert removed["messages"] == 2
    async with db.readonly() as conn:
        async with conn.execute(
            "SELECT COUNT(*) FROM raw_packets WHERE message_id = ?", (chan,)
        ) as cur:
            row = await cur.fetchone()
    assert row is not None and row[0] == 0


def test_contact_deleted_ws_event_keeps_messages_deleted_flag():
    import json

    from app.events import dump_ws_event

    with_flag = json.loads(
        dump_ws_event("contact_deleted", {"public_key": AA, "messages_deleted": True})
    )
    assert with_flag["data"] == {"public_key": AA, "messages_deleted": True}
    plain = json.loads(dump_ws_event("contact_deleted", {"public_key": AA}))
    assert plain["data"] == {"public_key": AA}
