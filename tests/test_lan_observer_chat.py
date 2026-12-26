"""Viewpoints: channel messages as LAN observers heard them.

Packets are really encrypted, with made-up channel keys. What our own radio and chat have
goes in through the real repositories and is asked for with the functions ``app/main.py``
hands in. No broker, no radio.
"""

import ast
import asyncio
import hashlib
import hmac
import inspect
import logging
from types import SimpleNamespace

import pytest
from Crypto.Cipher import AES

from app import main, smaz
from app.lan_observer import chat, counts
from app.lan_observer.service import LanObserverService
from app.main import _own_channel_keys, _own_chat_has, _own_radio_gaps, _own_radio_has
from app.packet_processor import process_raw_packet
from app.repository import ChannelRepository, MessageRepository, RawPacketRepository
from tests.test_lan_observer_counts import api, filled, heard  # noqa: F401  (fixture)
from tests.test_lan_observer_packets import (
    KEY,
    NOW,
    OTHER,
    OWN,
    configure,
    count,
    events,  # noqa: F401  (fixture)
    flush,
)

DAY = 86400
ROOM, CLUB, SECRET = "AA" * 16, "BB" * 16, "CC" * 16
MESSAGES = "/api/lan-observers/messages"


def said(
    text: str = "Alice: hello",
    *,
    channel: str = ROOM,
    at: int = NOW - 5,
    path: tuple[str, ...] = ("b1", "b2"),
    route: int = 1,
    version: int = 0,
) -> bytes:
    """A channel message as it is on the air."""
    key = bytes.fromhex(channel)
    plain = at.to_bytes(4, "little") + b"\0" + text.encode()
    plain += bytes(-len(plain) % 16)
    sealed = AES.new(key, AES.MODE_ECB).encrypt(plain)
    mac = hmac.new(key + bytes(16), sealed, hashlib.sha256).digest()[:2]
    head = bytes([version << 6 | 5 << 2 | route, len(path)]) + bytes.fromhex("".join(path))
    return head + hashlib.sha256(key).digest()[:1] + mac + sealed


@pytest.fixture
async def service(test_db, events, monkeypatch):  # noqa: F811
    """Two observers with viewpoints on, and two channels."""

    async def no_reader(self, settings):
        await asyncio.Event().wait()

    async def own_keys():
        return {OWN}

    monkeypatch.setattr(LanObserverService, "_read", no_reader)
    for key, name in ((ROOM, "room"), (CLUB, "club")):
        await ChannelRepository.upsert(key, name)
    clock = SimpleNamespace(now=NOW)
    service = LanObserverService(clock=lambda: clock.now)
    service.test_clock = clock
    hand_ins = (own_keys, _own_radio_has, _own_radio_gaps, _own_channel_keys, _own_chat_has)
    service.test_start = lambda: service.start(*hand_ins)
    await service.test_start()
    for key, name in ((KEY, "Attic"), (OTHER, "Shed")):
        await service.add_observer(key, name=name, color=None, enabled=True)
    await configure(service, viewpoints=True)
    await filled(service)
    events.clear()
    yield service
    await service.stop()


async def texts(service, *keys, extra: bool = False, **wanted) -> list[str]:
    found = await service.messages(list(keys or (KEY, OTHER)), extra=extra, **wanted)
    return [message.text for message in found.messages]


# ── what is read ────────────────────────────────────────────────────────


async def test_a_message_of_an_own_channel(service):
    await heard(service, said())
    [message] = (await service.messages([KEY], extra=True)).messages
    assert message.model_dump(exclude={"hash"}) == {
        "data_source": "lan_observer",
        "channel_key": ROOM,
        "sender": "Alice",
        "text": "hello",
        "sent_at": NOW - 5,
        "received_at": NOW,
        "own_radio": False,
        "reports": [
            {
                "data_source": "lan_observer",
                "observer": KEY,
                "received_at": NOW,
                "hops": 2,
                "snr": 7.5,
                "rssi": -88,
            }
        ],
    }


async def test_nothing_is_read_while_viewpoints_are_off(service, test_db):
    await configure(service, viewpoints=False)
    await heard(service, said())
    await service.prune()
    assert await count(test_db, "lan_messages") == await count(test_db, "lan_channels") == 0


async def test_only_channels_the_user_has(service, test_db):
    await heard(service, said(channel=SECRET))
    assert await count(test_db, "lan_messages") == 0


async def test_a_wrong_key_with_the_same_first_byte_leaves_nothing(service, test_db):
    wrong = bytearray(said())
    wrong[-1] ^= 1
    await heard(service, bytes(wrong))
    assert await count(test_db, "lan_messages") == 0


async def test_direct_messages_stay_closed(service, test_db):
    packet = bytearray(said())
    packet[0] = 2 << 2 | 1
    await heard(service, bytes(packet))
    assert await count(test_db, "lan_packets") == 1
    assert await count(test_db, "lan_messages") == 0


async def test_what_the_observer_sent_was_not_heard(service, test_db):
    await heard(service, said(), direction="tx")
    assert await count(test_db, "lan_messages") == 0


async def test_a_version_the_firmware_drops_is_left_alone(service, test_db):
    await heard(service, said(version=1))
    assert await count(test_db, "lan_messages") == 0


async def test_a_compressed_text_is_readable(service):
    packed = smaz.encode_if_smaller("the quick brown fox and the other fox")
    assert packed.startswith("s:")
    await heard(service, said(f"Alice: {packed}"))
    assert await texts(service) == ["the quick brown fox and the other fox"]


async def test_the_hops_of_a_direct_packet_are_not_what_it_travelled(service):
    await heard(service, said(route=2))
    [message] = (await service.messages([KEY], extra=False)).messages
    assert message.reports[0].hops is None


async def test_two_observers_make_one_message(service):
    await heard(service, said(path=("b1",)))
    service.test_clock.now += 3
    await heard(service, said(path=("b1", "b2", "b3")), key=OTHER)
    [message] = (await service.messages([KEY, OTHER], extra=True)).messages
    assert [(r.observer, r.hops) for r in message.reports] == [(KEY, 1), (OTHER, 3)]
    assert message.received_at == NOW
    [message] = (await service.messages([OTHER], extra=True)).messages
    assert message.received_at == NOW + 3


async def test_a_text_that_breaks_the_reader_does_not_stop_the_next(service, monkeypatch, caplog):
    def broken(text):
        if "bad" in text:
            raise RuntimeError("bad secret text")
        return text, False

    monkeypatch.setattr(chat, "decode_message_body", broken)
    with caplog.at_level(logging.DEBUG):
        await heard(service, said("Alice: bad"), said("Alice: good"))
    assert await texts(service) == ["good"]
    assert "RuntimeError" in caplog.text
    assert "secret" not in caplog.text


async def test_no_text_or_key_is_logged(service, caplog):
    with caplog.at_level(logging.DEBUG, logger="app"):
        await heard(service, said("Alice: something private"))
        await service.prune()
        await texts(service)
    assert "private" not in caplog.text and ROOM not in caplog.text


# ── what was stored before, and channels that come and go ───────────────


async def test_a_new_channel_is_read_back(service):
    await heard(service, said("Eve: before", channel=SECRET))
    await ChannelRepository.upsert(SECRET, "secret")
    service.test_clock.now += 1
    await heard(service, said("Eve: after", channel=SECRET))
    await filled(service)
    assert await texts(service, channel=SECRET) == ["after", "before"]


async def test_packets_from_before_viewpoints_were_on(service, monkeypatch):
    monkeypatch.setattr(chat, "CHUNK", 3)
    await configure(service, viewpoints=False)
    await heard(service, *(said(f"Alice: {n}") for n in range(8)))
    assert await texts(service) == []
    await configure(service, viewpoints=True)
    await filled(service)
    assert sorted(await texts(service)) == [str(n) for n in range(8)]


async def test_reading_goes_on_after_a_restart(service, monkeypatch):
    read: list[int] = []
    really = chat._open
    monkeypatch.setattr(
        chat, "_open", lambda rows, now: read.append(len(rows)) or really(rows, now)
    )
    await heard(service, said("Alice: 1"), said("Alice: 2"))
    await service.stop()
    await service.test_start()
    await filled(service)
    assert sum(read) == 2
    await heard(service, said("Alice: 3"))
    assert sum(read) == 3


async def test_a_removed_channel_takes_its_messages_along(service, test_db):
    await heard(service, said("Alice: room"), said("Alice: club", channel=CLUB))
    await ChannelRepository.delete(ROOM)
    await heard(service, said("Alice: more", channel=CLUB))
    assert sorted(await texts(service)) == ["club", "more"]
    async with test_db.readonly() as conn:
        cursor = await conn.execute("SELECT channel_key FROM lan_channels")
        read = {row[0] for row in await cursor.fetchall()}
    assert CLUB in read and ROOM not in read


async def test_a_removed_channel_is_gone_at_once(service, test_db):
    await heard(service, said("Alice: room"), said("Alice: club", channel=CLUB))
    await ChannelRepository.delete(ROOM)
    assert await texts(service) == await texts(service, query="Alice") == ["club"]
    assert await texts(service, channel=ROOM) == []
    # Also stored no longer, without a new packet and with viewpoints off by then.
    await configure(service, viewpoints=False)
    await service.prune()
    assert await count(test_db, "lan_messages") == 1


async def test_a_removed_channel_goes_a_piece_at_a_time(service, test_db, monkeypatch):
    monkeypatch.setattr(chat, "PRUNE_CHUNK", 3)
    await heard(service, *(said(f"Alice: {n}") for n in range(8)))
    async with test_db.readonly() as conn:
        async with conn.execute("SELECT channel_key FROM lan_channels") as cursor:
            others = {row[0] for row in await cursor.fetchall()} - {ROOM}
    pieces = []
    really = test_db.tx

    def tx():
        pieces.append(1)
        if len(pieces) == 3:
            raise RuntimeError("stopped halfway")
        return really()

    monkeypatch.setattr(test_db, "tx", tx)
    with pytest.raises(RuntimeError):
        await chat.forget_other_channels(others)  # only ROOM goes, so the count is its own
    monkeypatch.setattr(test_db, "tx", really)
    assert await count(test_db, "lan_messages") == 2
    # The user has the channel after all: what was removed is read again.
    await filled(service)
    await service.recheck()
    while await chat.read_some({ROOM, CLUB}, _own_chat_has):
        pass
    assert len(await texts(service)) == 8
    await chat.forget_other_channels({CLUB})
    assert await count(test_db, "lan_messages") == 0


async def test_a_search_uses_the_reader_for_long_reads(service, test_db, monkeypatch):
    await heard(service, said())
    used = []
    really = test_db.heavy_readonly
    monkeypatch.setattr(test_db, "heavy_readonly", lambda: used.append(1) or really())
    assert await texts(service, channel=ROOM) == ["hello"] and used == []
    assert await texts(service, query="hel") == ["hello"] and used == [1]


async def test_numbers_of_reports_that_are_given_out_again(service):
    """Without its newest rows SQLite numbers new reports from below what was read."""
    await heard(service, said("Alice: 1"), said("Alice: 2"), key=OTHER)
    await service.delete_observer(OTHER)
    await heard(service, said("Alice: 3"))
    assert await texts(service, KEY) == ["3"]


async def test_a_message_that_comes_in_while_older_ones_are_read(service):
    await configure(service, viewpoints=False)
    await heard(service, said("Alice: before"))
    await configure(service, viewpoints=True)
    assert service.filling
    await heard(service, said("Alice: during"))
    await filled(service)
    assert sorted(await texts(service)) == ["before", "during"]


async def test_reports_that_are_removed_while_they_are_read(service, test_db, monkeypatch):
    async def own_texts(wanted):  # asked between reading them and writing what was found
        async with test_db.tx() as conn:
            await conn.execute("DELETE FROM lan_receptions")
        return set()

    monkeypatch.setattr(service, "_own_texts", own_texts)
    await heard(service, said("Alice: 1"), said("Alice: 2"))
    monkeypatch.setattr(service, "_own_texts", _own_chat_has)
    await heard(service, said("Alice: 3"))
    assert sorted(await texts(service)) == ["1", "2", "3"]


# ── what our own radio has ──────────────────────────────────────────────


async def test_a_packet_our_radio_has_is_no_extra(service):
    packet = said()
    await RawPacketRepository.create(packet, NOW)
    await heard(service, packet, said("Alice: other"))
    assert await texts(service, extra=True) == ["other"]
    assert sorted(await texts(service)) == ["hello", "other"]


async def test_our_radio_may_hear_it_later(service):
    packet = said()
    await heard(service, packet)
    assert await texts(service, extra=True) == ["hello"]
    await process_raw_packet(packet, timestamp=NOW + 5)
    service.test_clock.now += 61
    await service.prune()
    assert await texts(service, extra=True) == []
    assert await texts(service) == ["hello"]


async def test_another_observer_reports_it_after_our_radio_heard_it(service):
    packet = said()
    await heard(service, packet)
    await RawPacketRepository.create(packet, NOW + 1)
    await heard(service, packet, key=OTHER)
    assert await texts(service, KEY, extra=True) == []


async def test_a_message_the_user_sent_is_in_our_own_chat(service):
    """Our radio has no packet of what it sends, only of an echo it hears."""

    async def sent(text: str) -> None:
        await MessageRepository.create(
            msg_type="CHAN",
            text=text,
            received_at=NOW,
            conversation_key=ROOM,
            sender_timestamp=NOW - 5,
            outgoing=True,
        )

    await sent("Me: one")
    await heard(service, said("Me: one"), said("Me: two"))
    assert await texts(service, extra=True) == ["two"]
    await sent("Me: two")
    service.test_clock.now += 61
    await service.prune()
    assert await texts(service, extra=True) == []


async def test_which_texts_our_own_chat_has(test_db):
    wanted = [(ROOM, f"Me: {n}", NOW) for n in range(450)]
    for text in (0, 449):
        await MessageRepository.create(
            msg_type="CHAN",
            text=f"Me: {text}",
            received_at=NOW,
            conversation_key=ROOM,
            sender_timestamp=NOW,
        )
    assert await _own_chat_has(wanted) == {wanted[0], wanted[449]}
    assert await _own_chat_has([(CLUB, "Me: 0", NOW), (ROOM, "Me: 0", NOW + 1)]) == set()
    assert await _own_chat_has([]) == set()


# ── pages and search ────────────────────────────────────────────────────


async def test_pages_do_not_skip_or_repeat(service):
    for n in range(5):
        await heard(service, said(f"Alice: {n}a"), said(f"Alice: {n}b"))
        service.test_clock.now += 1
    seen, before = [], None
    while True:
        page = await service.messages([KEY], extra=True, before=before, limit=3)
        seen += [message.text for message in page.messages]
        if not page.more:
            break
        last = page.messages[-1]
        before = (last.received_at, bytes.fromhex(last.hash))
    assert len(seen) == 10 and len(set(seen)) == 10
    assert [text[0] for text in seen] == sorted((text[0] for text in seen), reverse=True)


async def test_the_api(api, service):  # noqa: F811
    await heard(service, said("Alice: Hello 100%"), said("Bob: other", channel=CLUB))

    async def ask(**params):
        answer = await api.get(MESSAGES, params={"observer": KEY, **params})
        assert answer.status_code == 200, answer.text
        assert answer.json()["data_source"] == "lan_observer"
        return [message["text"] for message in answer.json()["messages"]]

    assert await ask(channel=ROOM.lower()) == ["Hello 100%"]
    assert await ask(q="hello") == ["Hello 100%"]
    assert await ask(q="BOB") == ["other"]
    assert await ask(q="0%") == ["Hello 100%"]
    assert await ask(q="%%") == []
    # From one page to the next with what the answer gives.
    page = {"observer": KEY, "limit": 1}
    first = (await api.get(MESSAGES, params=page)).json()
    assert first["more"] is True
    [last] = first["messages"]
    page |= {"before_ts": last["received_at"], "before_hash": last["hash"]}
    second = (await api.get(MESSAGES, params=page)).json()
    assert second["more"] is False
    assert {last["text"], second["messages"][0]["text"]} == {"Hello 100%", "other"}
    for wrong in ({"channel": "zz"}, {"q": "x"}, {"before_ts": 5}, {"limit": 201}):
        answer = await api.get(MESSAGES, params={"observer": KEY, **wrong})
        assert answer.status_code == 422
    assert (await api.get(MESSAGES)).status_code == 422


# ── removal ─────────────────────────────────────────────────────────────


async def test_old_messages_go_with_the_history(service, test_db):
    await configure(service, viewpoints=True, history_days=2)
    await filled(service)
    await heard(service, said("Alice: old"))
    service.test_clock.now += DAY
    await heard(service, said("Alice: new"))
    service.test_clock.now += DAY + 1
    await service.prune()
    assert await texts(service) == ["new"]


async def test_the_oldest_go_above_the_limit(service, monkeypatch):
    monkeypatch.setattr(chat, "MAX_MESSAGES", 3)
    monkeypatch.setattr(chat, "PRUNE_CHUNK", 2)
    for n in range(8):
        await heard(service, said(f"Alice: {n}"))
        service.test_clock.now += 1
    await service.prune()
    assert await texts(service) == ["7", "6", "5"]


async def test_an_observer_takes_its_messages_along(service, test_db, monkeypatch):
    monkeypatch.setattr(chat, "PRUNE_CHUNK", 2)
    await heard(service, *(said(f"Alice: {n}") for n in range(5)))
    await heard(service, said("Alice: 0"), key=OTHER)
    await service.delete_observer(KEY)
    assert await texts(service) == ["0"]
    assert await count(test_db, "lan_messages") == 1


# ── what it does not do ─────────────────────────────────────────────────


async def test_nothing_of_our_own_changes_and_only_the_browser_hears_of_it(
    service, test_db, monkeypatch
):
    """Not a message, a contact, an unread count, a notification or an integration."""
    from app import websocket

    sent: list = []
    monkeypatch.setattr(websocket, "broadcast_event", lambda *a, **k: sent.append(a))

    async def everything() -> dict[str, int]:
        async with test_db.readonly() as conn:
            cursor = await conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'")
            tables = [row[0] for row in await cursor.fetchall()]
        ours = [t for t in tables if not t.startswith(("lan_", "sqlite_"))]
        return {table: await count(test_db, table) for table in ours}

    before = await everything()
    await heard(service, said("Alice: @[Me] see https://example.org #newchannel"))
    await service.prune()
    assert await texts(service, extra=True) != []
    assert await everything() == before
    assert sent == []


async def test_the_switches_for_what_a_user_may_do_are_off(service):
    settings = (await service.overview()).settings
    assert (settings.add_contacts, settings.reply) == (False, False)
    task = service._task
    await configure(service, viewpoints=True, reply=True)
    settings = (await service.overview()).settings
    assert (settings.add_contacts, settings.reply) == (False, True)
    assert service._task is task  # no new connection for it


def test_what_the_app_hands_in():
    """All that LAN observers learn about our own data, by name. Each only reads."""
    tree = ast.parse(inspect.getsource(main))
    [start] = [
        node
        for node in ast.walk(tree)
        if isinstance(node, ast.Call) and ast.unparse(node.func) == "lan_observer_service.start"
    ]
    assert [ast.unparse(argument) for argument in start.args] == [
        "_own_radio_keys",
        "_own_radio_has",
        "_own_radio_gaps",
        "_own_channel_keys",
        "_own_chat_has",
    ]
    assert start.keywords == []


def test_the_mark_of_an_own_packet_is_that_of_the_counts():
    assert chat.OWN == counts.OWN


async def test_the_browser_hears_of_it_after_it_can_be_read(service, events):  # noqa: F811
    await heard(service, said())
    await flush(service)
    assert [name for name, _ in events] == ["lan_packets"]
