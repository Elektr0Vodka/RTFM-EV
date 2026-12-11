"""The mentions list: incoming messages that mention the radio's name."""

from unittest.mock import MagicMock, patch

import pytest

from app.repository import AppSettingsRepository, MessageRepository
from app.routers.messages import list_mentions

CHAN = "AA" * 16
DM = "bb" * 32


async def _msg(text: str, ts: int, *, msg_type="CHAN", key=CHAN, outgoing=False, **extra):
    msg_id = await MessageRepository.create(
        msg_type=msg_type,
        text=text,
        conversation_key=key,
        sender_timestamp=ts,
        received_at=ts,
        outgoing=outgoing,
        **extra,
    )
    assert msg_id is not None
    return msg_id


@pytest.mark.asyncio
async def test_lists_incoming_mentions_newest_first(test_db):
    first = await _msg("Bob: hi @[MyNode] there", 100)
    await _msg("Bob: nothing for you", 101)
    dm = await _msg("@[mynode] ping", 102, msg_type="PRIV", key=DM)
    await _msg("MyNode: @[MyNode] talking to myself", 103, outgoing=True)

    rows = await MessageRepository.get_mentions("MyNode")
    assert [m.id for m in rows] == [dm, first]


@pytest.mark.asyncio
async def test_pages_backwards(test_db):
    ids = [await _msg(f"Bob: @[MyNode] {i}", 100 + i) for i in range(3)]
    page1 = await MessageRepository.get_mentions("MyNode", limit=2)
    assert [m.id for m in page1] == [ids[2], ids[1]]
    last = page1[-1]
    page2 = await MessageRepository.get_mentions(
        "MyNode", limit=2, before=last.received_at, before_id=last.id
    )
    assert [m.id for m in page2] == [ids[0]]


@pytest.mark.asyncio
async def test_leaves_out_hidden_traffic(test_db):
    await _msg("Garbled: @[MyNode] xx", 100, malformed=True)
    await _msg("Eve: @[MyNode] hello", 101, sender_name="Eve")
    shown = await _msg("Bob: @[MyNode] ok", 102)

    rows = await MessageRepository.get_mentions(
        "MyNode", blocked_names=["Eve"], hide_malformed=True
    )
    assert [m.id for m in rows] == [shown]


@pytest.mark.asyncio
async def test_endpoint_uses_the_radio_name(test_db):
    shown = await _msg("Bob: @[Radio One] hi", 100)
    await AppSettingsRepository.get()
    mc = MagicMock()
    mc.self_info = {"name": "Radio One"}
    with patch("app.routers.messages.radio_manager") as rm:
        rm.meshcore = mc
        rows = await list_mentions(limit=50, before=None, before_id=None)
    assert [m.id for m in rows] == [shown]


@pytest.mark.asyncio
async def test_endpoint_is_empty_without_a_radio_name(test_db):
    await _msg("Bob: @[Radio One] hi", 100)
    with patch("app.routers.messages.radio_manager") as rm:
        rm.meshcore = None
        assert await list_mentions(limit=50, before=None, before_id=None) == []


@pytest.mark.asyncio
async def test_oldest_first_pages_forwards(test_db):
    ids = [await _msg(f"Bob: @[MyNode] {i}", 100 + i) for i in range(3)]
    await _msg("Bob: not for you", 99)
    page1 = await MessageRepository.get_mentions("MyNode", limit=2, oldest_first=True)
    assert [m.id for m in page1] == [ids[0], ids[1]]
    last = page1[-1]
    page2 = await MessageRepository.get_mentions(
        "MyNode", limit=2, oldest_first=True, after=last.received_at, after_id=last.id
    )
    assert [m.id for m in page2] == [ids[2]]
    # Same received_at: the id breaks the tie in both directions.
    same_a = await _msg("Bob: @[MyNode] tie a", 200)
    same_b = await _msg("Bob: @[MyNode] tie b", 200)
    tail = await MessageRepository.get_mentions(
        "MyNode", oldest_first=True, after=102, after_id=ids[2]
    )
    assert [m.id for m in tail] == [same_a, same_b]


@pytest.mark.asyncio
async def test_endpoint_order_parameter(test_db):
    first = await _msg("Bob: @[Radio One] a", 100)
    second = await _msg("Bob: @[Radio One] b", 101)
    await AppSettingsRepository.get()
    mc = MagicMock()
    mc.self_info = {"name": "Radio One"}
    with patch("app.routers.messages.radio_manager") as rm:
        rm.meshcore = mc

        async def call(order, after=None, after_id=None):
            return await list_mentions(
                limit=1,
                before=None,
                before_id=None,
                after=after,
                after_id=after_id,
                order=order,
            )

        assert [m.id for m in await call("newest")] == [second]
        assert [m.id for m in await call("oldest")] == [first]
        assert [m.id for m in await call("oldest", 100, first)] == [second]


@pytest.mark.asyncio
async def test_sort_by_sender_and_conversation_pages_with_offset(test_db):
    from app.repository import ChannelRepository

    await ChannelRepository.upsert(key=CHAN, name="#zulu")
    other = "BB" * 16
    await ChannelRepository.upsert(key=other, name="#alpha")
    a = await _msg("x: @[MyNode] 1", 100, sender_name="bob")
    b = await _msg("x: @[MyNode] 2", 101, sender_name="Alice", key=other)
    c = await _msg("x: @[MyNode] 3", 102, sender_name="carol")

    by_sender = await MessageRepository.get_mentions("MyNode", sort="sender", oldest_first=True)
    assert [m.id for m in by_sender] == [b, a, c]  # case-insensitive A to Z
    descending = await MessageRepository.get_mentions("MyNode", sort="sender")
    assert [m.id for m in descending] == [c, a, b]
    page2 = await MessageRepository.get_mentions(
        "MyNode", sort="sender", oldest_first=True, limit=2, offset=2
    )
    assert [m.id for m in page2] == [c]
    by_conversation = await MessageRepository.get_mentions(
        "MyNode", sort="conversation", oldest_first=True
    )
    assert by_conversation[0].id == b  # "#alpha" before "#zulu"
    assert {m.id for m in by_conversation} == {a, b, c}


@pytest.mark.asyncio
@pytest.mark.parametrize("sort", ["conversation", "sender"])
async def test_name_sort_scans_the_table_not_an_index(test_db, sort):
    """``outgoing = 0`` must not pull the name sorts onto idx_messages_unread_covering,
    which costs a random table lookup per row (4 times slower on a million messages)."""
    for i in range(20):
        await _msg(f"Bob: @[MyNode] {i}", 100 + i)
    async with test_db.tx() as conn:
        async with conn.execute("ANALYZE"):
            pass
    statements: list[str] = []
    async with test_db.readonly() as conn:
        await conn.set_trace_callback(statements.append)
    rows = await MessageRepository.get_mentions("MyNode", sort=sort)
    assert len(rows) == 20
    async with test_db.readonly() as conn:
        await conn.set_trace_callback(None)
        [sql] = [s for s in statements if "FROM messages m" in s]
        async with conn.execute("EXPLAIN QUERY PLAN " + sql) as cur:
            plan = [row[3] for row in await cur.fetchall()]
    assert "SCAN m" in plan, plan
