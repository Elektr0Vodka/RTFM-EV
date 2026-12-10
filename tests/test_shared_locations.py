"""GET /api/messages/locations: location shares for the map layer."""

import threading

import pytest

from app.location_payloads import may_contain_location, parse_location_share
from app.reaction_payloads import message_body
from app.repository import AppSettingsRepository, MessageRepository
from app.routers.messages import list_shared_locations
from app.services.shared_locations import collect_shared_locations

CHAN = "8B3387E9C5CDEA6AC9E5EDBAA115CD72"
ALICE = "aa" * 32
BOB = "bb" * 32


async def _msg(text, received, *, msg_type="CHAN", key=CHAN, outgoing=False, sender_key=None):
    return await MessageRepository.create(
        msg_type=msg_type,
        text=text,
        conversation_key=key,
        sender_timestamp=received - 2,
        received_at=received,
        outgoing=outgoing,
        sender_key=sender_key,
    )


async def _call(since=None, until=None, latest_per_sender=True):
    return await list_shared_locations(
        since=since, until=until, latest_per_sender=latest_per_sender
    )


@pytest.mark.asyncio
async def test_finds_every_format_newest_first(test_db):
    marker_id = await _msg("Alice: m:52.090700,5.121400|Dom|poi", 1000)
    mgrs_id = await _msg("Bob: at 31U FT 45332 73249", 1010)
    decimal_id = await _msg("52.370200, 4.895200", 1020, msg_type="PRIV", key=ALICE)
    await _msg("Carol: nothing here 1.5, 2.5", 1030)

    result = await _call()

    assert [loc.message_id for loc in result.locations] == [decimal_id, mgrs_id, marker_id]
    assert [loc.format for loc in result.locations] == ["decimal", "mgrs", "marker"]
    marker = result.locations[2]
    assert (marker.lat, marker.lon, marker.label, marker.flags) == (52.0907, 5.1214, "Dom", "poi")
    assert marker.sender_name == "Alice"
    assert result.locations[1].precision_m == 1
    assert result.scanned == 4
    assert result.truncated is False


@pytest.mark.asyncio
async def test_channel_sender_prefix_is_not_parsed_as_coordinates(test_db):
    # The "Sender: " prefix is stripped before parsing, so a name cannot leak in.
    await _msg("52.123456, 5.123456: hello", 1000)
    assert (await _call()).locations == []


@pytest.mark.asyncio
async def test_latest_per_sender(test_db):
    await _msg("Alice: 52.000000, 5.000000", 1000)
    newest_alice = await _msg("Alice: 52.100000, 5.100000", 1010)
    bob = await _msg("Bob: 52.200000, 5.200000", 1005)
    dm_old = await _msg("51.000000, 4.000000", 1001, msg_type="PRIV", key=ALICE)
    dm_new = await _msg("51.100000, 4.100000", 1002, msg_type="PRIV", key=ALICE)
    mine = await _msg("Me: 50.000000, 3.000000", 1003, outgoing=True)

    latest = await _call()
    assert [loc.message_id for loc in latest.locations] == [newest_alice, bob, mine, dm_new]

    everything = await _call(latest_per_sender=False)
    assert len(everything.locations) == 6
    assert dm_old in {loc.message_id for loc in everything.locations}


@pytest.mark.asyncio
async def test_channel_sender_key_groups_across_name_changes(test_db):
    await _msg("Old name: 52.000000, 5.000000", 1000, sender_key=BOB)
    newest = await _msg("New name: 52.100000, 5.100000", 1010, sender_key=BOB)

    result = await _call()

    assert [loc.message_id for loc in result.locations] == [newest]


@pytest.mark.asyncio
async def test_window_is_exclusive_below_and_inclusive_above(test_db):
    await _msg("A: 52.000000, 5.000000", 1000)
    inside = await _msg("B: 52.100000, 5.100000", 1010)
    await _msg("C: 52.200000, 5.200000", 1020)

    result = await _call(since=1000, until=1010)

    assert [loc.message_id for loc in result.locations] == [inside]


@pytest.mark.asyncio
async def test_blocked_senders_are_skipped(test_db):
    await _msg("52.000000, 5.000000", 1000, msg_type="PRIV", key=ALICE)
    await AppSettingsRepository.toggle_blocked_key(ALICE)

    assert (await _call()).locations == []


@pytest.mark.asyncio
async def test_scan_limit_reports_truncation(test_db):
    for i in range(5):
        await _msg(f"S{i}: 52.00000{i}, 5.000000", 1000 + i)

    result = await collect_shared_locations(
        since=None, until=None, latest_per_sender=False, scan_limit=3
    )

    assert result.scanned == 3
    assert result.truncated is True
    assert len(result.locations) == 3


@pytest.mark.asyncio
async def test_http_route(test_db, client):
    await _msg("Alice: m:52.090700,5.121400|Dom|poi", 1000)
    await _msg("Alice: 52.100000, 5.100000", 1010)

    response = await client.get("/api/messages/locations?since=0&latest_per_sender=false")

    assert response.status_code == 200
    body = response.json()
    assert [loc["format"] for loc in body["locations"]] == ["decimal", "marker"]
    assert body["locations"][1]["label"] == "Dom"


@pytest.mark.asyncio
async def test_conversation_name_comes_from_channel_or_contact(test_db):
    from app.repository import ChannelRepository, ContactRepository

    await ChannelRepository.upsert(key=CHAN, name="#dmc", is_hashtag=True)
    await ContactRepository.upsert({"public_key": ALICE, "name": "Alice node"})
    await _msg("Bob: 52.100000, 5.100000", 1000)
    await _msg("52.200000, 5.200000", 1010, msg_type="PRIV", key=ALICE)

    result = await _call()

    assert [loc.conversation_name for loc in result.locations] == ["Alice node", "#dmc"]


@pytest.mark.asyncio
async def test_response_is_pinned(test_db):
    """The whole response for a fixture with every format and the near misses."""
    from app.repository import ChannelRepository, ContactRepository

    await ChannelRepository.upsert(key=CHAN, name="#dmc", is_hashtag=True)
    await ContactRepository.upsert({"public_key": ALICE, "name": "Alice node"})
    marker = await _msg("Alice: m:52.090700,5.121400|Dom|poi", 1000)
    mgrs = await _msg("Bob: at 31U FT 45332 73249", 1010)
    compact = await _msg("Carol: 31UFT4533273249", 1020)
    sar = await _msg("Dave: S:🚑:2:52.1,4.3:help", 1030)
    decimal = await _msg("52.370200, 4.895200", 1040, msg_type="PRIV", key=ALICE)
    # \d matches any Unicode digit, so these are shares too.
    arabic = await _msg("Erin: ٥٢.١٢٣٤, ٤.٦٥٤٣", 1050)
    # Near misses and plain text.
    await _msg("Frank: nothing here 1.5, 2.5", 1060)
    await _msg("Grace: see you from: here at 5PM", 1070)
    await _msg("Heidi: hello", 1080)

    def share(message_id, received, sender, lat, lon, fmt, raw, **extra):
        return {
            "message_id": message_id,
            "type": "CHAN",
            "conversation_key": CHAN,
            "conversation_name": "#dmc",
            "sender_key": None,
            "sender_name": sender,
            "outgoing": False,
            "received_at": received,
            "sender_timestamp": received - 2,
            "lat": pytest.approx(lat),
            "lon": pytest.approx(lon),
            "format": fmt,
            "raw": raw,
            "label": "",
            "flags": "",
            "precision_m": None,
            "paths": None,
        } | extra

    result = (await _call(latest_per_sender=False)).model_dump()

    assert result == {
        "scanned": 9,
        "truncated": False,
        "locations": [
            share(arabic, 1050, "Erin", 52.1234, 4.6543, "decimal", "٥٢.١٢٣٤, ٤.٦٥٤٣"),
            share(
                decimal,
                1040,
                None,
                52.3702,
                4.8952,
                "decimal",
                "52.370200, 4.895200",
                type="PRIV",
                conversation_key=ALICE,
                conversation_name="Alice node",
            ),
            share(
                sar,
                1030,
                "Dave",
                52.1,
                4.3,
                "sar",
                "S:🚑:2:52.1,4.3:help",
                label="🚑 help",
                flags="color=2",
            ),
            share(
                compact,
                1020,
                "Carol",
                52.0907007,
                5.1213985,
                "mgrs",
                "31UFT4533273249",
                precision_m=1,
            ),
            share(
                mgrs,
                1010,
                "Bob",
                52.0907007,
                5.1213985,
                "mgrs",
                "31U FT 45332 73249",
                precision_m=1,
            ),
            share(
                marker,
                1000,
                "Alice",
                52.0907,
                5.1214,
                "marker",
                "m:52.090700,5.121400|Dom|poi",
                label="Dom",
                flags="poi",
            ),
        ],
    }


@pytest.mark.asyncio
async def test_scan_limit_counts_every_message_not_only_shares(test_db):
    # The window is the newest N messages of any kind: a share older than that
    # stays out even when fewer than N shares are newer.
    await _msg("Old: 52.000000, 5.000000", 1000)
    newer = await _msg("New: 52.100000, 5.100000", 1010)
    await _msg("Chat: hello", 1020)
    await _msg("Chat: hello again", 1030)

    result = await collect_shared_locations(
        since=None, until=None, latest_per_sender=False, scan_limit=3
    )

    assert [loc.message_id for loc in result.locations] == [newer]
    assert result.scanned == 3
    assert result.truncated is True


@pytest.mark.asyncio
async def test_only_candidate_rows_become_messages_off_the_loop(test_db, monkeypatch):
    for i in range(20):
        await _msg(f"Chat: hello {i}", 1000 + i)
    await _msg("Alice: 52.100000, 5.100000", 2000)
    built: list[int] = []
    original = MessageRepository._row_to_message

    def spy(row):
        built.append(threading.get_ident())
        return original(row)

    monkeypatch.setattr(MessageRepository, "_row_to_message", staticmethod(spy))

    result = await _call()

    assert len(result.locations) == 1
    assert result.scanned == 21
    assert len(built) == 1
    assert built[0] != threading.get_ident()


@pytest.mark.parametrize(
    "text",
    [
        "m:52.090700,5.121400|Dom|poi",
        "at 31U FT 45332 73249",
        "31UFT4533273249",
        "S:🚑:2:52.1,4.3:help",
        "S:🚑:52.1,4.3",
        "here 52.123456 , 4.654321",
        "٥٢.١٢٣٤, ٤.٦٥٤٣",
        "A: ٣١U FT ٤٥٣٣٢ ٧٣٢٤٩",
    ],
)
def test_prefilter_accepts_everything_the_parser_does(text):
    assert parse_location_share(message_body(text, "CHAN")) is not None
    assert may_contain_location(text)


def test_prefilter_rejects_plain_chat():
    assert not may_contain_location("Alice: hallo, 868.1 MHz, om 12.30 uur")
