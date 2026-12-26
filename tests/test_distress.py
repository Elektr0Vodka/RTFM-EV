"""Distress alerts: detectors, throttle, ingest, push bypass, block list, API."""

import json
import time
from unittest.mock import AsyncMock, patch

import pytest
from fastapi import HTTPException

from app.distress import (
    DistressSettings,
    classify,
    headline,
    is_sos_channel,
    parse_fieldmesh,
    parse_keyword,
    parse_mecp,
)
from app.models import DistressSettingsModel
from app.push.manager import PushManager
from app.repository import MessageRepository
from app.repository.channels import ChannelRepository
from app.repository.distress import DistressRepository
from app.repository.settings import AppSettingsRepository
from app.routers import distress as distress_router
from app.services.distress import (
    GLOBAL_MAX,
    HOUR_MAX,
    HOUR_WINDOW,
    PER_SENDER_MAX,
    PER_SENDER_WINDOW,
    DistressThrottle,
    distress_service,
    is_blocked_sender,
)

CHAN_KEY = "AB" * 16
SOS_CHAN_KEY = "CD" * 16
CONTACT_KEY = "ef" * 32
ALL_ON = DistressSettings(mecp=True, fieldmesh=True, keyword=True, keyword_text="SOS")


class TestMecp:
    def test_mayday_alarms(self):
        info = parse_mecp("MECP/0/M01 P02 2 pax 52.0907,5.1214")
        assert info is not None
        assert info.kind == "mecp"
        assert info.severity == 0
        assert info.codes == ("M01", "P02")
        assert info.alarm is True
        assert info.drill is False
        assert (info.lat, info.lon) == (52.0907, 5.1214)
        assert headline(info) == "MAYDAY: M01 P02"

    def test_urgent_alarms_without_freetext(self):
        info = parse_mecp("MECP/1/F03")
        assert info is not None and info.alarm is True and info.severity == 1
        assert info.lat is None and info.lon is None

    @pytest.mark.parametrize("severity", [2, 3])
    def test_safety_and_routine_do_not_alarm(self, severity):
        info = parse_mecp(f"MECP/{severity}/W01 road closed")
        assert info is not None and info.alarm is False

    @pytest.mark.parametrize("code", ["D01", "D02"])
    def test_drill_codes_never_alarm(self, code):
        info = parse_mecp(f"MECP/0/M01 {code} exercise")
        assert info is not None
        assert info.drill is True
        assert info.alarm is False
        assert headline(info) == f"MAYDAY (drill): M01 {code}"

    def test_one_trailing_line_end_is_allowed(self):
        assert parse_mecp("MECP/0/M01\n") is not None
        assert parse_mecp("MECP/0/M01\r\n") is not None
        assert parse_mecp("MECP/0/M01 help\r") is not None

    def test_embedded_or_double_line_break_is_rejected(self):
        assert parse_mecp("MECP/0/M01 help\nmore") is None
        assert parse_mecp("MECP/0/M01\n\n") is None

    def test_200_byte_limit(self):
        head = "MECP/0/M01 "
        fits = head + "x" * (200 - len(head))
        assert len(fits.encode("utf-8")) == 200
        assert parse_mecp(fits) is not None
        assert parse_mecp(fits + "x") is None
        # Bytes, not characters: 2-byte characters count twice.
        wide = head + "é" * ((200 - len(head)) // 2 + 1)
        assert len(wide) <= 200 < len(wide.encode("utf-8"))
        assert parse_mecp(wide) is None

    @pytest.mark.parametrize(
        "text",
        [
            "MECP/4/M01",  # severity out of range
            "MECP/0/",  # no code
            "MECP/0/m01",  # lower-case code
            "MECP/0/M1",  # short code
            "MECP/0/M01,P02",  # wrong separator
            "mecp/0/M01",  # lower-case tag
            " MECP/0/M01",  # leading space
            "Re: MECP/0/M01",  # not at the start
            "MECP/0/M01 ",  # empty freetext
        ],
    )
    def test_malformed_is_rejected(self, text):
        assert parse_mecp(text) is None

    def test_zero_position_is_no_position(self):
        info = parse_mecp("MECP/0/M01 0.0,0.0")
        assert info is not None and info.lat is None


class TestFieldMesh:
    def test_with_position_and_battery(self):
        info = parse_fieldmesh("!SOS 48.7758,9.1829 bat78%")
        assert info is not None
        assert info.kind == "fieldmesh" and info.alarm is True
        assert (info.lat, info.lon, info.battery) == (48.7758, 9.1829, 78)

    def test_no_gps(self):
        info = parse_fieldmesh("!SOS no GPS bat5%")
        assert info is not None
        assert info.lat is None and info.battery == 5

    def test_other_tail_still_counts(self):
        info = parse_fieldmesh("!SOS stuck in the river")
        assert info is not None and info.alarm is True and info.battery is None

    @pytest.mark.parametrize("text", ["SOS 48.7,9.1 bat7%", "!SOSO", "hello !SOS", ""])
    def test_not_fieldmesh(self, text):
        assert parse_fieldmesh(text) is None

    @pytest.mark.parametrize(
        ("name", "expected"),
        [("SOS", True), ("#sos-nl", True), ("FieldSos", True), ("Public", False), (None, False)],
    )
    def test_channel_rule(self, name, expected):
        assert is_sos_channel(name) is expected

    def test_alarms_only_in_sos_channels(self):
        text = "!SOS 48.7758,9.1829 bat78%"
        only_fieldmesh = DistressSettings(mecp=True, fieldmesh=True, keyword=False)
        assert classify(text, msg_type="CHAN", channel_name="sos", settings=only_fieldmesh)
        assert (
            classify(text, msg_type="CHAN", channel_name="Public", settings=only_fieldmesh) is None
        )
        assert classify(text, msg_type="PRIV", channel_name=None, settings=only_fieldmesh) is None


class TestKeyword:
    def test_startswith_ignores_case(self):
        assert parse_keyword("SOS need help", "SOS") is not None
        assert parse_keyword("sos", "SOS") is not None
        assert parse_keyword("Sos!", "sos") is not None

    def test_startswith_only(self):
        assert parse_keyword("help SOS", "SOS") is None
        assert parse_keyword(" SOS", "SOS") is None

    def test_mclite_startswith_matches_longer_words(self):
        # MCLite matches any text that starts with the keyword; that is why it is off by default.
        assert parse_keyword("SOSO is here", "SOS") is not None

    def test_position_tail(self):
        info = parse_keyword("SOS @ 52.37,4.89", "SOS")
        assert info is not None and (info.lat, info.lon) == (52.37, 4.89)

    def test_empty_keyword_never_matches(self):
        assert parse_keyword("anything", "  ") is None

    def test_off_by_default(self):
        assert DistressSettings().keyword is False
        assert DistressSettingsModel().keyword is False
        assert DistressSettingsModel().keyword_text == "SOS"
        assert (
            classify("SOS help", msg_type="PRIV", channel_name=None, settings=DistressSettings())
            is None
        )
        assert classify("SOS help", msg_type="PRIV", channel_name=None, settings=ALL_ON) is not None

    def test_switches(self):
        off = DistressSettings(mecp=False, fieldmesh=False, keyword=False)
        assert classify("MECP/0/M01", msg_type="CHAN", channel_name="sos", settings=off) is None
        assert (
            classify("!SOS no GPS bat1%", msg_type="CHAN", channel_name="sos", settings=off) is None
        )


class TestThrottle:
    def test_per_sender_limit_and_window(self):
        throttle = DistressThrottle()
        now = 1000.0
        results = [throttle.allow("a", now + i * 20) for i in range(PER_SENDER_MAX + 1)]
        assert results == [True] * PER_SENDER_MAX + [False]
        assert throttle.allow("a", now + PER_SENDER_WINDOW + 1) is True

    def test_global_limit(self):
        throttle = DistressThrottle()
        results = [throttle.allow(f"s{i}", 50.0) for i in range(GLOBAL_MAX + 1)]
        assert results == [True] * GLOBAL_MAX + [False]

    def test_hourly_limit_over_all_senders(self):
        throttle = DistressThrottle()
        results = [throttle.allow(f"s{i}", 1000.0 + i * 15) for i in range(HOUR_MAX + 10)]
        assert results == [True] * HOUR_MAX + [False] * 10
        # An hour after the first one sounded there is room again.
        assert throttle.allow("later", 1000.0 + HOUR_WINDOW + 1) is True

    def test_hourly_limit_does_not_hold_a_known_contact(self):
        throttle = DistressThrottle()
        for i in range(HOUR_MAX):
            throttle.allow(f"s{i}", 1000.0 + i * 15)
        at = 1000.0 + HOUR_MAX * 15
        assert throttle.check("stranger", at) == "hour"
        assert throttle.check("friend", at, known=True) is None
        # A known contact has the per-sender limit like anybody.
        results = [throttle.check("friend", at + 20 * (i + 1), known=True) for i in range(3)]
        assert results == [None, None, "sender"]

    def test_acknowledging_gives_the_hour_back(self):
        throttle = DistressThrottle()
        for i in range(HOUR_MAX):
            throttle.allow(f"s{i}", 1000.0 + i * 15)
        throttle.acknowledged()
        assert throttle.check("next", 1000.0 + HOUR_MAX * 15 + 61) is None

    def test_reset_clears_the_long_limits(self):
        throttle = DistressThrottle()
        for i in range(HOUR_MAX):
            throttle.allow(f"s{i}", 1000.0 + i * 15)
        throttle.reset()
        assert throttle.allow("again", 1000.0 + HOUR_MAX * 15) is True


class TestBlockList:
    def test_own_block_list(self):
        dm = {"type": "PRIV", "conversation_key": CONTACT_KEY, "text": "MECP/0/M01"}
        assert is_blocked_sender(dm, [CONTACT_KEY.upper()], []) is True
        chan = {"type": "CHAN", "conversation_key": CHAN_KEY, "text": "Mallory: MECP/0/M01"}
        assert is_blocked_sender(chan, [], ["Mallory"]) is True
        room = {"type": "PRIV", "conversation_key": "aa" * 32, "sender_key": "bb" * 6}
        assert is_blocked_sender(room, ["BB" * 6], []) is True
        assert is_blocked_sender(chan, [], ["Alice"]) is False


async def _store(text: str, *, key: str = CHAN_KEY, msg_type: str = "CHAN", **extra) -> dict:
    received_at = int(time.time())
    msg_id = await MessageRepository.create(
        msg_type=msg_type,
        text=text,
        received_at=received_at,
        conversation_key=key,
        sender_name=extra.get("sender_name"),
        sender_key=extra.get("sender_key"),
    )
    assert msg_id is not None
    return {
        "id": msg_id,
        "type": msg_type,
        "conversation_key": key,
        "text": text,
        "received_at": received_at,
        "outgoing": False,
        **extra,
    }


def _push_mock():
    return patch("app.push.manager.push_manager.dispatch_alert", new_callable=AsyncMock)


def _ws_mock():
    return patch("app.websocket.ws_manager.broadcast", new_callable=AsyncMock)


class TestIngest:
    async def test_mayday_is_stored_broadcast_and_pushed(self, test_db):
        data = await _store("Alice: MECP/0/M01 52.1,5.1", sender_name="Alice")
        with _ws_mock() as ws, _push_mock() as push:
            event = await distress_service.on_message({**data, "channel_name": "Public"})
        assert event is not None
        assert event.kind == "mecp" and event.alarm and not event.throttled
        assert event.text == "MECP/0/M01 52.1,5.1"
        assert event.sender_name == "Alice"
        assert event.conversation_name == "Public"
        assert (event.lat, event.lon) == (52.1, 5.1)
        ws.assert_awaited_once()
        assert ws.await_args.args[0] == "distress"
        assert ws.await_args.args[1]["notify"] is True
        push.assert_awaited_once()
        kwargs = push.await_args.kwargs
        assert kwargs["kind"] == "distress"
        assert kwargs["title"] == "MAYDAY: M01 from Alice"
        assert kwargs["url_hash"] == f"#channel/{CHAN_KEY}"
        assert kwargs["require_interaction"] is True
        stored = await DistressRepository.list_events(open_only=True)
        assert [e.id for e in stored] == [event.id]

    async def test_same_message_twice_makes_one_alert(self, test_db):
        data = await _store("Bob: MECP/1/F03", sender_name="Bob")
        with _ws_mock(), _push_mock() as push:
            first = await distress_service.on_message(data)
            second = await distress_service.on_message(data)
        assert first is not None and second is None
        assert push.await_count == 1

    async def test_drill_is_stored_without_alarm_or_push(self, test_db):
        data = await _store("Bob: MECP/0/M01 D01", sender_name="Bob")
        with _ws_mock() as ws, _push_mock() as push:
            event = await distress_service.on_message(data)
        assert event is not None and event.drill and not event.alarm
        assert ws.await_args.args[1]["notify"] is False
        push.assert_not_awaited()
        assert await DistressRepository.list_events(open_only=True) == []

    async def test_fieldmesh_uses_stored_channel_name(self, test_db):
        await ChannelRepository.upsert(SOS_CHAN_KEY, "SOS")
        await ChannelRepository.upsert(CHAN_KEY, "Public")
        sos = await _store("Ann: !SOS 48.7758,9.1829 bat78%", key=SOS_CHAN_KEY)
        public = await _store("Ann: !SOS 48.7758,9.1829 bat78%", key=CHAN_KEY)
        with _ws_mock(), _push_mock():
            assert await distress_service.on_message(public) is None
            event = await distress_service.on_message(sos)
        assert event is not None
        assert event.kind == "fieldmesh" and event.battery == 78
        assert event.sender_name == "Ann"
        assert event.conversation_name == "SOS"

    async def test_normal_message_makes_nothing(self, test_db):
        data = await _store("Ann: SOS is a band", sender_name="Ann")
        with _ws_mock() as ws, _push_mock():
            assert await distress_service.on_message(data) is None
        ws.assert_not_awaited()

    async def test_keyword_when_switched_on(self, test_db):
        await DistressRepository.put_settings(
            DistressSettingsModel(keyword=True, keyword_text="help")
        )
        distress_service.reset()
        data = await _store("HELP @ 52.37,4.89", key=CONTACT_KEY, msg_type="PRIV")
        with _ws_mock(), _push_mock() as push:
            event = await distress_service.on_message(data)
        assert event is not None and event.kind == "keyword"
        assert (event.lat, event.lon) == (52.37, 4.89)
        assert push.await_args.kwargs["url_hash"] == f"#contact/{CONTACT_KEY}"

    async def test_push_switch_off_still_stores_and_broadcasts(self, test_db):
        await DistressRepository.put_settings(DistressSettingsModel(push=False))
        distress_service.reset()
        data = await _store("Bob: MECP/0/M01", sender_name="Bob")
        with _ws_mock() as ws, _push_mock() as push:
            event = await distress_service.on_message(data)
        assert event is not None and event.alarm
        ws.assert_awaited_once()
        push.assert_not_awaited()

    async def test_blocked_sender_makes_no_alert(self, test_db):
        await AppSettingsRepository.update(blocked_names=["Mallory"])
        data = await _store("Mallory: MECP/0/M01", sender_name="Mallory")
        with _ws_mock() as ws, _push_mock() as push:
            assert await distress_service.on_message(data) is None
        ws.assert_not_awaited()
        push.assert_not_awaited()
        assert await DistressRepository.list_events() == []

    async def test_hide_filters_and_spam_do_not_suppress(self, test_db):
        await AppSettingsRepository.update(
            hide_spam=True, hide_malformed=True, hide_name_filtered=True, hidden_hop_widths=[1]
        )
        data = await _store("Bob: MECP/0/M01", sender_name="Bob")
        flagged = {
            **data,
            "spam": True,
            "malformed": True,
            "name_filtered": True,
            "duplicate": True,
        }
        with _ws_mock(), _push_mock() as push:
            event = await distress_service.on_message(flagged)
        assert event is not None and event.alarm
        push.assert_awaited_once()

    async def test_flood_is_throttled_but_stored(self, test_db):
        events = []
        with _ws_mock(), _push_mock() as push:
            for i in range(PER_SENDER_MAX + 1):
                data = await _store(f"Bob: MECP/0/M0{i}", sender_name="Bob")
                events.append(await distress_service.on_message(data))
        assert [e.throttled for e in events] == [False] * PER_SENDER_MAX + [True]
        assert push.await_count == PER_SENDER_MAX
        assert len(await DistressRepository.list_events(open_only=True)) == PER_SENDER_MAX + 1

    async def test_repeated_broadcast_does_not_use_up_the_throttle(self, test_db):
        repeat = await _store("Bob: MECP/0/M01", sender_name="Bob")
        with _ws_mock(), _push_mock() as push:
            results = [await distress_service.on_message(repeat) for _ in range(3)]
            fresh = await _store("Bob: MECP/0/M02", sender_name="Bob")
            second = await distress_service.on_message(fresh)
        assert results[0] is not None and results[1:] == [None, None]
        assert second is not None and not second.throttled
        assert push.await_count == 2

    async def test_channel_lookup_only_for_sos_bodies(self, test_db):
        data = await _store("Bob: hello there", sender_name="Bob")
        sos = await _store("Ann: !SOS no GPS bat5%", sender_name="Ann")
        with (
            _ws_mock(),
            _push_mock(),
            patch(
                "app.repository.channels.ChannelRepository.get_by_key",
                new_callable=AsyncMock,
                return_value=None,
            ) as lookup,
        ):
            assert await distress_service.on_message(data) is None
            lookup.assert_not_awaited()
            await distress_service.on_message(sos)
            lookup.assert_awaited_once_with(CHAN_KEY)

    @pytest.mark.parametrize(
        "extra",
        [{"outgoing": True}, {"txt_type": 3}],
    )
    async def test_outgoing_and_cli_are_ignored(self, test_db, extra):
        data = await _store("Bob: MECP/0/M01", sender_name="Bob")
        with _ws_mock(), _push_mock():
            assert await distress_service.on_message({**data, **extra}) is None

    async def test_alert_survives_message_deletion(self, test_db):
        data = await _store("Bob: MECP/0/M01", sender_name="Bob")
        with _ws_mock(), _push_mock():
            event = await distress_service.on_message(data)
        assert event is not None
        await MessageRepository.delete_with_raw_packets([data["id"]])
        [kept] = await DistressRepository.list_events()
        assert kept.id == event.id and kept.message_id is None
        assert kept.text == "MECP/0/M01"


class TestPushAlert:
    async def test_dispatch_alert_skips_conversation_gate(self):
        manager = PushManager()
        send_one = AsyncMock(return_value=None)
        get_conversations = AsyncMock(return_value=[])
        with (
            patch(
                "app.push.manager.AppSettingsRepository.get_push_conversations", get_conversations
            ),
            patch(
                "app.push.manager.PushSubscriptionRepository.get_all",
                new_callable=AsyncMock,
                return_value=[{"id": "s1", "endpoint": "https://x", "p256dh": "p", "auth": "a"}],
            ),
            patch("app.push.manager.get_vapid_private_key", return_value="key"),
            patch.object(manager, "_send_one", send_one),
        ):
            await manager.dispatch_alert(
                kind="distress", title="MAYDAY", body="b", url_hash="#x", require_interaction=True
            )
        get_conversations.assert_not_awaited()
        send_one.assert_awaited_once()
        payload = json.loads(send_one.await_args.args[1])
        assert payload["kind"] == "distress"
        assert payload["require_interaction"] is True
        assert payload["tag"] == "meshcore-alert-distress"


class TestRouter:
    async def test_list_ack_and_settings(self, test_db):
        data = await _store("Bob: MECP/0/M01", sender_name="Bob")
        with _ws_mock(), _push_mock():
            event = await distress_service.on_message(data)
        assert event is not None
        assert [e.id for e in await distress_router.list_distress(open=True, limit=10)] == [
            event.id
        ]
        with patch("app.routers.distress.broadcast_event") as broadcast:
            result = await distress_router.acknowledge(event.id)
        assert result == {"acknowledged": [event.id]}
        broadcast.assert_called_once_with("distress_ack", {"ids": [event.id]}, realtime=False)
        assert await distress_router.list_distress(open=True, limit=10) == []
        assert len(await distress_router.list_distress(open=False, limit=10)) == 1
        with pytest.raises(HTTPException) as exc:
            await distress_router.acknowledge(999_999)
        assert exc.value.status_code == 404

        stored = await distress_router.put_distress_settings(
            DistressSettingsModel(keyword=True, keyword_text="  ")
        )
        assert stored.keyword_text == "SOS"
        assert (await distress_router.get_distress_settings()).keyword is True
        assert (await distress_service.settings()).keyword is True

    async def test_ack_all(self, test_db):
        with _ws_mock(), _push_mock():
            for name in ("Ann", "Bob"):
                await distress_service.on_message(
                    await _store(f"{name}: MECP/1/F03", sender_name=name)
                )
        with patch("app.routers.distress.broadcast_event"):
            result = await distress_router.acknowledge_all()
        assert len(result["acknowledged"]) == 2
        assert await DistressRepository.list_events(open_only=True) == []


def test_settings_model_defaults_match_decisions():
    s = DistressSettingsModel()
    assert (s.mecp, s.fieldmesh, s.keyword, s.keyword_text, s.push) == (
        True,
        True,
        False,
        "SOS",
        True,
    )
