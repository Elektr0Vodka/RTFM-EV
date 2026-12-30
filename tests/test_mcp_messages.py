"""list_channels and search_messages: what may leave the app."""

import hashlib
import json
from unittest.mock import patch

import pytest
from mcp.server.mcpserver.exceptions import ToolError

from app.channel_constants import PUBLIC_CHANNEL_KEY
from app.mcp_server import queries, tools
from app.mcp_server.views import channel_ref
from app.repository import AppSettingsRepository, ChannelRepository, MessageRepository

NOW = 1_800_000_000
PEER = "ab" * 32


def _tag_key(name: str) -> str:
    return hashlib.sha256(name.encode()).hexdigest()[:32].upper()


OPEN = _tag_key("#open")
PRIVATE = "11223344556677889900AABBCCDDEEFF"


@pytest.fixture(autouse=True)
def _now():
    with patch("app.mcp_server.tools.time.time", return_value=NOW):
        yield


@pytest.fixture
async def channels(test_db):
    await ChannelRepository.upsert(key=PUBLIC_CHANNEL_KEY, name="Public")
    await ChannelRepository.upsert(key=OPEN, name="#open", is_hashtag=True)
    await ChannelRepository.upsert(key=PRIVATE, name="Family")


async def _say(body, *, key=OPEN, sender="Bob", at=NOW - 60, **kwargs) -> int:
    message_id = await MessageRepository.create(
        msg_type="CHAN",
        text=f"{sender}: {body}",
        conversation_key=key,
        sender_timestamp=kwargs.pop("sent", at),
        received_at=at,
        sender_name=sender,
        **kwargs,
    )
    assert message_id is not None
    return message_id


async def _search(private=False, channel=None, text=None, sender=None, hours=24, limit=50):
    return await tools.search_messages(private, channel, text, sender, hours, limit)


async def _texts(**kwargs) -> list[str]:
    return [m.text for m in (await _search(**kwargs)).messages]


async def test_newest_first_with_sender_and_more(channels):
    await _say("one", at=NOW - 30)
    await _say("two", at=NOW - 20, sender="Al")
    await _say("three", at=NOW - 10)
    result = await _search(limit=2)
    assert [(m.sender, m.text) for m in result.messages] == [("Bob", "three"), ("Al", "two")]
    assert result.more is True
    assert (await _search(limit=3)).more is False


async def test_direct_and_room_messages_never(channels):
    for kwargs in ({}, {"sender_name": "Room poster"}):
        await MessageRepository.create(
            msg_type="PRIV",
            text="hello needle",
            conversation_key=PEER,
            sender_timestamp=NOW - 5 - len(kwargs),
            received_at=NOW - 5,
            **kwargs,
        )
    assert await _texts(private=True, text="needle") == []
    assert await _texts(private=True) == []


async def test_private_channel_only_with_the_switch(channels):
    await _say("dinner", key=PRIVATE)
    assert await _texts() == []
    with pytest.raises(ToolError) as hidden:
        await _search(channel="Family")
    with pytest.raises(ToolError) as by_ref:
        await _search(channel=channel_ref(PRIVATE))
    with pytest.raises(ToolError) as missing:
        await _search(channel="Nope")
    assert str(hidden.value) == str(missing.value) == str(by_ref.value)
    assert "Family" not in [c.name for c in (await tools.list_channels(False)).channels]
    assert await _texts(private=True, channel="Family") == ["dinner"]
    listed = {c.name: c.is_private for c in (await tools.list_channels(True)).channels}
    assert listed["Family"] is True and listed["#open"] is False and listed["Public"] is False


async def test_hash_name_with_its_own_secret_is_private(channels):
    await ChannelRepository.upsert(key="AA" * 16, name="#club", is_hashtag=True)
    await _say("members only", key="AA" * 16)
    assert await _texts() == []
    assert "#club" not in [c.name for c in (await tools.list_channels(False)).channels]


async def test_no_channel_key_in_any_output(channels):
    for key in (PUBLIC_CHANNEL_KEY, OPEN, PRIVATE):
        await _say(f"join {PRIVATE.lower()} or {OPEN}", key=key)
    out = json.dumps(
        [(await tools.list_channels(True)).model_dump(), (await _search(True)).model_dump()]
    ).lower()
    for key in (PUBLIC_CHANNEL_KEY, OPEN, PRIVATE):
        assert key.lower() not in out


@pytest.mark.parametrize(
    ("setting", "row", "column"),
    [
        ({"blocked_keys": [PEER]}, {"sender_key": PEER}, None),
        ({"blocked_names": ["Eve"]}, {"sender": "Eve"}, None),
        ({"hide_spam": True}, {}, "spam = 1"),
        ({"hide_malformed": True}, {}, "malformed = 1"),
        ({"hide_name_filtered": True}, {}, "name_filtered = 1"),
        ({"hide_duplicates": True}, {}, "duplicate = 1"),
        ({"hidden_radio_sfs": [7]}, {}, "radio_sf = 7"),
        ({"hidden_hop_widths": [1]}, {"path": "aabb", "path_len": 2}, None),
    ],
)
async def test_what_the_chat_hides_is_left_out(channels, setting, row, column):
    await _say("shown", at=NOW - 50)
    hidden = await _say("hidden", **row)
    if column:
        async with queries.db.tx() as conn:
            async with conn.execute(f"UPDATE messages SET {column} WHERE id = ?", (hidden,)):
                pass
    assert sorted(await _texts()) == ["hidden", "shown"]
    await AppSettingsRepository.update(**setting)
    assert await _texts() == ["shown"]


async def test_wildcards_are_literal(channels):
    await _say("battery 50% left")
    await _say("sold 500", at=NOW - 50)
    assert await _texts(text="50%") == ["battery 50% left"]
    assert await _texts(text="5_0") == []


async def test_sender_filter(channels):
    await _say("a", sender="PA0ABC", at=NOW - 3)
    await _say("PA0ABC is here", sender="Bob", at=NOW - 2)
    assert await _texts(sender="pa0abc") == ["a"]


async def test_window_uses_the_receive_time(channels):
    await _say("future clock", at=NOW - 2 * 86400, sent=1_900_000_000)
    await _say("old clock", at=NOW - 60, sent=1_500_000_000)
    assert await _texts() == ["old clock"]


async def test_same_name_twice_lists_refs(channels):
    await ChannelRepository.upsert(key="CC" * 16, name="family")
    with pytest.raises(ToolError) as excinfo:
        await _search(private=True, channel="FAMILY")
    assert channel_ref(PRIVATE) in str(excinfo.value)
    assert channel_ref("CC" * 16) in str(excinfo.value)
    await _say("found", key=PRIVATE)
    assert await _texts(private=True, channel=channel_ref(PRIVATE)) == ["found"]


async def test_names_that_differ_only_in_capitals_are_found_by_their_exact_name(channels):
    await ChannelRepository.upsert(key=_tag_key("#Open"), name="#Open", is_hashtag=True)
    await _say("lower")
    await _say("upper", key=_tag_key("#Open"))
    assert await _texts(channel="#Open") == ["upper"]
    assert await _texts(channel="open") == ["lower"]
    with pytest.raises(ToolError, match="Several channels"):
        await _search(channel="#OPEN")


async def test_hashtag_without_its_hash_is_found(channels):
    await _say("hi")
    assert await _texts(channel="open") == ["hi"]


async def test_no_channels_at_all(test_db):
    async with queries.db.tx() as conn:
        async with conn.execute("DELETE FROM channels"):
            pass
    assert await _texts() == []


@pytest.mark.parametrize("keys", [[OPEN], [OPEN, PRIVATE]])
async def test_query_uses_an_index(channels, keys):
    sql, params = await queries.channel_message_sql(
        channel_keys=keys, text="x", sender="y", since=0, limit=5
    )
    async with queries._reader() as conn:
        async with conn.execute(f"EXPLAIN QUERY PLAN {sql}", params) as cursor:
            plan = " | ".join(row["detail"] for row in await cursor.fetchall())
    assert "SEARCH m USING INDEX" in plan and "SCAN m" not in plan


async def test_status(channels):
    await _say("x", at=NOW - 500)
    await _say("y", at=NOW - 5)
    await _say("private", key=PRIVATE, at=NOW - 1)
    status = await tools.get_status(False, lambda: True)
    assert status.radio_connected is True
    assert status.server_time == "2027-01-15T08:00:00Z"
    assert status.newest_channel_message_at == "2027-01-15T07:59:55Z"
    assert status.searchable_channels == len((await tools.list_channels(False)).channels)


async def test_search_cannot_probe_a_removed_key(channels):
    await _say(f"join secret={PRIVATE.lower()} now")
    assert await _texts(text="now") == ["join secret=[key removed] now"]
    assert await _texts(text=PRIVATE[:4]) == []
    assert await _texts(text=f"secret={PRIVATE[:6]}") == []


async def test_text_filter_ignores_the_sender_and_case(channels):
    await _say("hello", sender="Bob")
    await _say("Gr\u00fc\u00dfe aus M\u00dcNCHEN", sender="Al", at=NOW - 50)
    assert await _texts(text="bob") == []
    assert await _texts(text="m\u00fcnchen") == ["Gr\u00fc\u00dfe aus M\u00dcNCHEN"]
