"""GET /api/display/feed: one read-only call for a wall display or small screen."""

from unittest.mock import patch

import pytest

from app.repository import (
    AppSettingsRepository,
    ChannelRepository,
    ContactRepository,
    MessageRepository,
)
from app.repository import display as display_repo

NOW = 1_800_000_000
CHANNEL_KEY = "ABCDEF0123456789ABCDEF0123456789"
OTHER_KEY = "11223344556677889900AABBCCDDEEFF"
CONTACT_KEY = "ab" * 32
ROOM_KEY = "cd" * 32


@pytest.fixture(autouse=True)
def _frozen_now():
    with patch("app.routers.display.time.time", return_value=NOW):
        yield


async def _channel(key: str = CHANNEL_KEY, name: str = "#wall") -> None:
    await ChannelRepository.upsert(key=key, name=name, is_hashtag=True)


async def _contact(
    key: str, name: str | None = "Alice", kind: int = 1, last_seen: int | None = NOW - 60
) -> None:
    await ContactRepository.upsert(
        {"public_key": key, "name": name, "type": kind, "last_seen": last_seen}
    )


async def _chan(
    body: str,
    *,
    sender: str = "Bob",
    at: int = NOW - 10,
    key: str = CHANNEL_KEY,
    **kwargs,
) -> int:
    message_id = await MessageRepository.create(
        msg_type="CHAN",
        text=f"{sender}: {body}",
        conversation_key=key,
        sender_timestamp=at,
        received_at=at,
        sender_name=sender,
        **kwargs,
    )
    assert message_id is not None
    return message_id


async def _feed(client, query: str = "") -> dict:
    response = await client.get(f"/api/display/feed{query}")
    assert response.status_code == 200, response.text
    return response.json()


def _texts(feed: dict) -> list[str]:
    return [m["text"] for m in feed["messages"]]


class TestShape:
    async def test_empty_database(self, test_db, client):
        assert await _feed(client) == {
            "generated_at": NOW,
            "radio_connected": False,
            "window_minutes": 60,
            "messages": [],
            "channel_message_total": 0,
            "channel_activity": [],
            "contacts": [],
        }

    async def test_shape_and_no_channel_key(self, test_db, client):
        await _channel()
        await _contact(CONTACT_KEY)
        message_id = await _chan("**hello** wall", at=NOW - 10)

        response = await client.get("/api/display/feed")
        feed = response.json()

        assert feed["messages"] == [
            {
                "id": message_id,
                "channel": "#wall",
                "sender": "Bob",
                "text": "hello wall",
                "outgoing": False,
                "received_at": NOW - 10,
            }
        ]
        assert feed["channel_activity"] == [{"channel": "#wall", "count": 1}]
        assert feed["channel_message_total"] == 1
        assert feed["contacts"] == [
            {"public_key": CONTACT_KEY, "name": "Alice", "type": 1, "last_seen": NOW - 60}
        ]
        assert CHANNEL_KEY.lower() not in response.text.lower()

    async def test_radio_connected(self, test_db, client):
        with patch("app.routers.display.radio_manager") as radio:
            radio.is_connected = True
            assert (await _feed(client))["radio_connected"] is True

    async def test_nickname_wins_and_long_text_is_cut(self, test_db, client):
        await _channel()
        await _contact(CONTACT_KEY)
        await ContactRepository.set_annotations(CONTACT_KEY, {"nickname": "Al"})
        await _chan("x" * 600)

        feed = await _feed(client)

        assert feed["contacts"][0]["name"] == "Al"
        assert len(feed["messages"][0]["text"]) == display_repo.TEXT_CHARS

    async def test_nothing_is_marked_read(self, test_db, client):
        await _channel()
        await _chan("unread")
        before = (await client.get("/api/read-state/unreads")).json()

        await _feed(client)

        assert (await client.get("/api/read-state/unreads")).json() == before


class TestLimits:
    async def test_newest_first_up_to_the_limits(self, test_db, client):
        await _channel()
        for i in range(12):
            await _chan(f"m{i}", at=NOW - 100 + i)
        for i in range(12):
            await _contact(f"{i:02x}" * 32, name=f"n{i}", kind=i % 5, last_seen=NOW - 100 + i)

        default = await _feed(client)
        assert _texts(default) == [f"m{i}" for i in range(11, 1, -1)]
        assert [c["name"] for c in default["contacts"]] == [f"n{i}" for i in range(11, 1, -1)]

        small = await _feed(client, "?message_limit=2&contact_limit=3")
        assert _texts(small) == ["m11", "m10"]
        assert [c["name"] for c in small["contacts"]] == ["n11", "n10", "n9"]

    @pytest.mark.parametrize(
        "query",
        [
            "message_limit=0",
            "message_limit=51",
            "contact_limit=0",
            "contact_limit=51",
            "window=0",
            "window=1441",
            "window=abc",
        ],
    )
    async def test_out_of_bounds_is_rejected(self, test_db, client, query):
        response = await client.get(f"/api/display/feed?{query}")
        assert response.status_code == 422

    @pytest.mark.parametrize("window", [1, 1440])
    async def test_window_edges(self, test_db, client, window):
        await _channel()
        await _chan("on the edge", at=NOW - window * 60)
        await _chan("just outside", at=NOW - window * 60 - 1)

        feed = await _feed(client, f"?window={window}")

        assert feed["window_minutes"] == window
        assert feed["channel_message_total"] == 1
        assert feed["channel_activity"] == [{"channel": "#wall", "count": 1}]
        # The window is for the counts; the latest messages are not cut by it.
        assert _texts(feed) == ["on the edge", "just outside"]

    async def test_activity_is_busiest_first_and_capped(self, test_db, client):
        for i in range(display_repo.MAX_ACTIVITY_CHANNELS + 2):
            key = f"{i:032X}"
            await _channel(key, f"#c{i:02d}")
            await _chan("one", key=key)
        await _chan("two", key=f"{5:032X}")

        feed = await _feed(client)

        assert len(feed["channel_activity"]) == display_repo.MAX_ACTIVITY_CHANNELS
        assert feed["channel_activity"][0] == {"channel": "#c05", "count": 2}
        assert feed["channel_message_total"] == display_repo.MAX_ACTIVITY_CHANNELS + 3

    async def test_search_for_messages_is_bounded(self, test_db, client, monkeypatch):
        monkeypatch.setattr(display_repo, "SCAN_ROWS", 3)
        await _channel()
        await _chan("too old to look at", at=NOW - 50)
        for i in range(3):
            await _chan(f"spam{i}", sender="Mallory", at=NOW - 20 + i)
        await AppSettingsRepository.update(blocked_names=["Mallory"])

        assert _texts(await _feed(client)) == []


class TestLeftOut:
    async def test_direct_and_room_messages(self, test_db, client):
        await _channel()
        await _contact(CONTACT_KEY)
        await _contact(ROOM_KEY, name="Room", kind=3)
        for key in (CONTACT_KEY, ROOM_KEY):
            await MessageRepository.create(
                msg_type="PRIV",
                text="private",
                conversation_key=key,
                sender_timestamp=NOW - 5,
                received_at=NOW - 5,
                sender_key=key,
            )

        feed = await _feed(client)

        assert feed["messages"] == []
        assert feed["channel_message_total"] == 0

    async def test_blocked_key_and_name(self, test_db, client):
        await _channel()
        await _contact(CONTACT_KEY, name="Alice")
        await _contact(ROOM_KEY, name="Mallory")
        await _chan("by key", sender="Alice", sender_key=CONTACT_KEY)
        await _chan("by name", sender="Mallory")
        await _chan("fine")
        await AppSettingsRepository.update(blocked_keys=[CONTACT_KEY], blocked_names=["Mallory"])

        feed = await _feed(client)

        assert _texts(feed) == ["fine"]
        assert feed["channel_message_total"] == 1
        assert feed["contacts"] == []

    async def test_muted_channel(self, test_db, client):
        await _channel()
        await _channel(OTHER_KEY, "#quiet")
        await _chan("loud")
        await _chan("muted", key=OTHER_KEY)
        await ChannelRepository.set_muted(OTHER_KEY, True)

        feed = await _feed(client)

        assert _texts(feed) == ["loud"]
        assert feed["channel_activity"] == [{"channel": "#wall", "count": 1}]

    async def test_channel_without_a_stored_key(self, test_db, client):
        await _chan("orphan", key=OTHER_KEY)

        feed = await _feed(client)

        assert feed["messages"] == []
        assert feed["channel_message_total"] == 0

    async def test_spam_and_malformed_when_hidden(self, test_db, client):
        await _channel()
        spam_id = await _chan("spam")
        await MessageRepository.set_spam([spam_id])
        await _chan("broken", malformed=True)

        assert sorted(_texts(await _feed(client))) == ["broken", "spam"]

        await AppSettingsRepository.update(hide_spam=True, hide_malformed=True)
        feed = await _feed(client)
        assert feed["messages"] == []
        assert feed["channel_message_total"] == 0

    async def test_duplicates_when_hidden(self, test_db, client):
        await _channel()
        duplicate_id = await _chan("again")
        await MessageRepository.set_duplicate([duplicate_id])

        assert _texts(await _feed(client)) == ["again"]

        await AppSettingsRepository.update(hide_duplicates=True)
        feed = await _feed(client)
        assert feed["messages"] == []
        assert feed["channel_message_total"] == 0

    async def test_reactions_and_cli_commands(self, test_db, client):
        await _channel()
        await _chan("r:1a2b:00")
        await _chan("reboot", txt_type=3)
        await _chan("fine")

        feed = await _feed(client)

        assert _texts(feed) == ["fine"]
        assert feed["channel_message_total"] == 1

    async def test_meshcomod_command_contact_and_never_heard(self, test_db, client):
        await _contact("4d455348434d" + "0" * 52, name="meshcomod")
        await _contact(CONTACT_KEY, name="never", last_seen=None)

        assert (await _feed(client))["contacts"] == []
