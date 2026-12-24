"""Tests for room-server contact routes."""

from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi import HTTPException
from meshcore import EventType

from app.models import CommandRequest, RepeaterLoginResponse, RoomLoginRequest
from app.radio import radio_manager
from app.repository import ContactRepository
from app.routers.repeaters import send_repeater_command
from app.routers.rooms import room_acl, room_login, room_lpp_telemetry, room_status

ROOM_KEY = "cc" * 32
AUTHOR_KEY = "12345678" + ("dd" * 28)


@pytest.fixture(autouse=True)
def _reset_radio_state():
    prev = radio_manager._meshcore
    prev_lock = radio_manager._operation_lock
    yield
    radio_manager._meshcore = prev
    radio_manager._operation_lock = prev_lock


def _radio_result(event_type=EventType.OK, payload=None):
    result = MagicMock()
    result.type = event_type
    result.payload = payload or {}
    return result


def _mock_mc():
    mc = MagicMock()
    mc.commands = MagicMock()
    mc.commands.send_login = AsyncMock(return_value=_radio_result(EventType.MSG_SENT))
    mc.commands.req_status_sync = AsyncMock()
    mc.commands.req_acl_sync = AsyncMock()
    mc.commands.send_cmd = AsyncMock(return_value=_radio_result(EventType.OK))
    mc.commands.get_msg = AsyncMock()
    mc.commands.add_contact = AsyncMock(return_value=_radio_result(EventType.OK))
    mc.subscribe = MagicMock(return_value=MagicMock(unsubscribe=MagicMock()))
    mc.stop_auto_message_fetching = AsyncMock()
    mc.start_auto_message_fetching = AsyncMock()
    return mc


async def _insert_contact(public_key: str, name: str, contact_type: int):
    await ContactRepository.upsert(
        {
            "public_key": public_key,
            "name": name,
            "type": contact_type,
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


class TestRoomResyncClock:
    @pytest.mark.asyncio
    @pytest.mark.parametrize(("authenticated", "marked"), [(True, True), (False, False)])
    async def test_only_a_confirmed_resync_counts(self, test_db, authenticated, marked):
        await _insert_contact(ROOM_KEY, name="Room Server", contact_type=3)
        radio_manager._meshcore = _mock_mc()
        login = RepeaterLoginResponse(status="ok", authenticated=authenticated)

        with (
            patch("app.routers.rooms._reset_room_sync_cursor", new=AsyncMock()),
            patch(
                "app.routers.rooms.prepare_authenticated_contact_connection",
                new=AsyncMock(return_value=login),
            ),
            patch("app.routers.rooms.poll_for_messages", new=AsyncMock()),
            patch("app.routers.rooms.mark_resynced") as mark,
            patch("app.routers.rooms.radio_manager.require_connected"),
        ):
            await room_login(ROOM_KEY, RoomLoginRequest(password="pw", resync_history=True))

        assert mark.called is marked


class TestRoomLogin:
    @pytest.mark.asyncio
    async def test_room_login_success(self, test_db):
        mc = _mock_mc()
        await _insert_contact(ROOM_KEY, name="Room Server", contact_type=3)
        subscriptions: dict[EventType, tuple[object, object]] = {}

        def _subscribe(event_type, callback, attribute_filters=None):
            subscriptions[event_type] = (callback, attribute_filters)
            return MagicMock(unsubscribe=MagicMock())

        async def _send_login(*args, **kwargs):
            callback, _filters = subscriptions[EventType.LOGIN_SUCCESS]
            callback(_radio_result(EventType.LOGIN_SUCCESS, {"pubkey_prefix": ROOM_KEY[:12]}))
            return _radio_result(EventType.MSG_SENT)

        mc.subscribe = MagicMock(side_effect=_subscribe)
        mc.commands.send_login = AsyncMock(side_effect=_send_login)

        with (
            patch("app.routers.rooms.radio_manager.require_connected", return_value=mc),
            patch.object(radio_manager, "_meshcore", mc),
        ):
            response = await room_login(ROOM_KEY, RoomLoginRequest(password="hello"))

        assert response.status == "ok"
        assert response.authenticated is True

    @pytest.mark.asyncio
    async def test_room_login_fetches_waiting_messages_once_confirmed(self, test_db):
        """The room server pushes the posts since the last sync as soon as it
        accepts the login. Auto-fetch is stopped for the duration of the login
        and does not look at the queue when it starts again, so a post that
        arrived in that window stayed on the radio until the next message or
        the hourly audit. A confirmed login now asks the radio itself."""
        mc = _mock_mc()
        await _insert_contact(ROOM_KEY, name="Room Server", contact_type=3)
        subscriptions: dict[EventType, tuple[object, object]] = {}

        def _subscribe(event_type, callback, attribute_filters=None):
            subscriptions[event_type] = (callback, attribute_filters)
            return MagicMock(unsubscribe=MagicMock())

        async def _send_login(*args, **kwargs):
            callback, _filters = subscriptions[EventType.LOGIN_SUCCESS]
            callback(_radio_result(EventType.LOGIN_SUCCESS, {"pubkey_prefix": ROOM_KEY[:12]}))
            return _radio_result(EventType.MSG_SENT)

        mc.subscribe = MagicMock(side_effect=_subscribe)
        mc.commands.send_login = AsyncMock(side_effect=_send_login)
        mc.commands.get_msg = AsyncMock(return_value=_radio_result(EventType.NO_MORE_MSGS))

        with (
            patch("app.routers.rooms.radio_manager.require_connected", return_value=mc),
            patch.object(radio_manager, "_meshcore", mc),
        ):
            response = await room_login(ROOM_KEY, RoomLoginRequest(password="hello"))

        assert response.authenticated is True
        mc.commands.get_msg.assert_awaited()

    @pytest.mark.asyncio
    async def test_room_login_leaves_the_queue_alone_when_refused(self, test_db):
        mc = _mock_mc()
        await _insert_contact(ROOM_KEY, name="Room Server", contact_type=3)
        subscriptions: dict[EventType, tuple[object, object]] = {}

        def _subscribe(event_type, callback, attribute_filters=None):
            subscriptions[event_type] = (callback, attribute_filters)
            return MagicMock(unsubscribe=MagicMock())

        async def _send_login(*args, **kwargs):
            callback, _filters = subscriptions[EventType.LOGIN_FAILED]
            callback(_radio_result(EventType.LOGIN_FAILED, {"pubkey_prefix": ROOM_KEY[:12]}))
            return _radio_result(EventType.MSG_SENT)

        mc.subscribe = MagicMock(side_effect=_subscribe)
        mc.commands.send_login = AsyncMock(side_effect=_send_login)
        mc.commands.get_msg = AsyncMock(return_value=_radio_result(EventType.NO_MORE_MSGS))

        with (
            patch("app.routers.rooms.radio_manager.require_connected", return_value=mc),
            patch.object(radio_manager, "_meshcore", mc),
        ):
            response = await room_login(ROOM_KEY, RoomLoginRequest(password="wrong"))

        assert response.authenticated is False
        mc.commands.get_msg.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_room_login_rejects_non_room(self, test_db):
        mc = _mock_mc()
        await _insert_contact(ROOM_KEY, name="Client", contact_type=1)

        with (
            patch("app.routers.rooms.radio_manager.require_connected", return_value=mc),
            patch.object(radio_manager, "_meshcore", mc),
        ):
            with pytest.raises(HTTPException) as exc:
                await room_login(ROOM_KEY, RoomLoginRequest(password="hello"))

        assert exc.value.status_code == 400


class TestRoomHistoryResync:
    """``resync_history``: remove the room from the radio so the login adds it fresh.

    A fresh add zeroes the radio's per-room sync cursor, and the room server
    then sends every post it still holds again. The radio is a mock here.
    """

    @staticmethod
    def _accepting_mc():
        mc = _mock_mc()
        calls: list[str] = []
        subscriptions: dict[EventType, tuple[object, object]] = {}

        def _subscribe(event_type, callback, attribute_filters=None):
            subscriptions[event_type] = (callback, attribute_filters)
            return MagicMock(unsubscribe=MagicMock())

        async def _send_login(*args, **kwargs):
            calls.append("login")
            callback, _filters = subscriptions[EventType.LOGIN_SUCCESS]
            callback(_radio_result(EventType.LOGIN_SUCCESS, {"pubkey_prefix": ROOM_KEY[:12]}))
            return _radio_result(EventType.MSG_SENT)

        async def _add_contact(*args, **kwargs):
            calls.append("add")
            return _radio_result(EventType.OK)

        async def _remove_contact(*args, **kwargs):
            calls.append("remove")
            return _radio_result(EventType.OK)

        mc.subscribe = MagicMock(side_effect=_subscribe)
        mc.commands.send_login = AsyncMock(side_effect=_send_login)
        mc.commands.add_contact = AsyncMock(side_effect=_add_contact)
        mc.commands.remove_contact = AsyncMock(side_effect=_remove_contact)
        mc.commands.get_msg = AsyncMock(return_value=_radio_result(EventType.NO_MORE_MSGS))
        mc._contacts = {ROOM_KEY: {"public_key": ROOM_KEY}, "ee" * 32: {"public_key": "ee" * 32}}
        return mc, calls

    @pytest.mark.asyncio
    async def test_removes_the_room_before_the_login_adds_it_again(self, test_db):
        mc, calls = self._accepting_mc()
        await _insert_contact(ROOM_KEY, name="Room Server", contact_type=3)

        with (
            patch("app.routers.rooms.radio_manager.require_connected", return_value=mc),
            patch.object(radio_manager, "_meshcore", mc),
        ):
            response = await room_login(
                ROOM_KEY, RoomLoginRequest(password="hello", resync_history=True)
            )

        assert response.authenticated is True
        assert calls == ["remove", "add", "login"]
        mc.commands.remove_contact.assert_awaited_once_with(ROOM_KEY)
        # The library keeps its own contact cache; only the room leaves it.
        assert ROOM_KEY not in mc._contacts
        assert "ee" * 32 in mc._contacts

    @pytest.mark.asyncio
    async def test_a_normal_login_never_removes_the_room(self, test_db):
        mc, calls = self._accepting_mc()
        await _insert_contact(ROOM_KEY, name="Room Server", contact_type=3)

        with (
            patch("app.routers.rooms.radio_manager.require_connected", return_value=mc),
            patch.object(radio_manager, "_meshcore", mc),
        ):
            await room_login(ROOM_KEY, RoomLoginRequest(password="hello"))

        assert calls == ["add", "login"]
        mc.commands.remove_contact.assert_not_awaited()
        assert ROOM_KEY in mc._contacts

    @pytest.mark.asyncio
    async def test_a_room_the_radio_does_not_have_is_still_logged_in_to(self, test_db):
        mc, calls = self._accepting_mc()
        mc.commands.remove_contact = AsyncMock(
            return_value=_radio_result(EventType.ERROR, {"error_code": 2})
        )
        await _insert_contact(ROOM_KEY, name="Room Server", contact_type=3)

        with (
            patch("app.routers.rooms.radio_manager.require_connected", return_value=mc),
            patch.object(radio_manager, "_meshcore", mc),
        ):
            response = await room_login(
                ROOM_KEY, RoomLoginRequest(password="hello", resync_history=True)
            )

        assert response.authenticated is True
        assert calls == ["add", "login"]

    @pytest.mark.asyncio
    async def test_is_refused_for_a_contact_that_is_not_a_room(self, test_db):
        mc, _calls = self._accepting_mc()
        await _insert_contact(ROOM_KEY, name="Client", contact_type=1)

        with (
            patch("app.routers.rooms.radio_manager.require_connected", return_value=mc),
            patch.object(radio_manager, "_meshcore", mc),
        ):
            with pytest.raises(HTTPException):
                await room_login(ROOM_KEY, RoomLoginRequest(password="x", resync_history=True))

        mc.commands.remove_contact.assert_not_awaited()

    def test_off_unless_asked_for(self):
        # A client that sends only a password, as before, gets a plain login.
        assert RoomLoginRequest.model_validate({"password": "hello"}).resync_history is False
        assert RoomLoginRequest.model_validate({}).password == ""


class TestRoomStatus:
    @pytest.mark.asyncio
    async def test_room_status_maps_fields(self, test_db):
        mc = _mock_mc()
        await _insert_contact(ROOM_KEY, name="Room Server", contact_type=3)
        mc.commands.req_status_sync = AsyncMock(
            return_value={
                "bat": 4025,
                "tx_queue_len": 1,
                "noise_floor": -118,
                "last_rssi": -82,
                "last_snr": 6.0,
                "nb_recv": 80,
                "nb_sent": 40,
                "airtime": 120,
                "rx_airtime": 240,
                "uptime": 600,
                "sent_flood": 5,
                "sent_direct": 35,
                "recv_flood": 7,
                "recv_direct": 73,
                "flood_dups": 2,
                "direct_dups": 1,
                "full_evts": 0,
                "recv_errors": 7,
            }
        )

        with (
            patch("app.routers.rooms.radio_manager.require_connected", return_value=mc),
            patch.object(radio_manager, "_meshcore", mc),
        ):
            response = await room_status(ROOM_KEY)

        assert response.battery_volts == 4.025
        assert response.packets_received == 80
        assert response.recv_direct == 73
        assert response.recv_errors == 7
        # A 56-byte frame (repeater layout, e.g. OpenHop) keeps RX airtime.
        assert response.rx_airtime_seconds == 240
        assert response.room_posted is None

    @pytest.mark.asyncio
    async def test_room_firmware_status_maps_post_counters_not_rx_airtime(self, test_db):
        """Room firmware's 52-byte ServerStats ends with uint16 n_posted and
        uint16 n_post_push where the repeater frame has a uint32 RX airtime; the
        library still decodes those 4 bytes as ``rx_airtime`` (little-endian)."""
        mc = _mock_mc()
        await _insert_contact(ROOM_KEY, name="Room Server", contact_type=3)
        mc.commands.req_status_sync = AsyncMock(
            return_value={
                "bat": 4025,
                "tx_queue_len": 0,
                "noise_floor": -118,
                "last_rssi": -82,
                "last_snr": 6.0,
                "nb_recv": 80,
                "nb_sent": 40,
                "airtime": 120,
                "rx_airtime": (3 << 16) | 12,  # n_post_push=3, n_posted=12
                "uptime": 600,
                "sent_flood": 5,
                "sent_direct": 35,
                "recv_flood": 7,
                "recv_direct": 73,
                "flood_dups": 2,
                "direct_dups": 1,
                "full_evts": 0,
                "recv_errors": None,  # 52-byte frame: no n_recv_errors
            }
        )

        with (
            patch("app.routers.rooms.radio_manager.require_connected", return_value=mc),
            patch.object(radio_manager, "_meshcore", mc),
        ):
            response = await room_status(ROOM_KEY)

        assert response.rx_airtime_seconds is None
        assert response.room_posted == 12
        assert response.room_post_pushes == 3

    @pytest.mark.asyncio
    async def test_room_status_timeout_returns_422(self, test_db):
        mc = _mock_mc()
        await _insert_contact(ROOM_KEY, name="Room Server", contact_type=3)
        mc.commands.req_status_sync = AsyncMock(return_value=None)

        with (
            patch("app.routers.rooms.radio_manager.require_connected", return_value=mc),
            patch.object(radio_manager, "_meshcore", mc),
        ):
            with pytest.raises(HTTPException) as exc:
                await room_status(ROOM_KEY)

        assert exc.value.status_code == 422
        assert "No status response from room server" in exc.value.detail

    @pytest.mark.asyncio
    async def test_room_lpp_telemetry_timeout_returns_422(self, test_db):
        mc = _mock_mc()
        await _insert_contact(ROOM_KEY, name="Room Server", contact_type=3)
        mc.commands.req_telemetry_sync = AsyncMock(return_value=None)

        with (
            patch("app.routers.rooms.radio_manager.require_connected", return_value=mc),
            patch.object(radio_manager, "_meshcore", mc),
        ):
            with pytest.raises(HTTPException) as exc:
                await room_lpp_telemetry(ROOM_KEY)

        assert exc.value.status_code == 422
        assert "No telemetry response from room server" in exc.value.detail

    @pytest.mark.asyncio
    async def test_room_acl_maps_entries(self, test_db):
        mc = _mock_mc()
        await _insert_contact(ROOM_KEY, name="Room Server", contact_type=3)
        await _insert_contact(AUTHOR_KEY, name="Author", contact_type=1)
        mc.commands.req_acl_sync = AsyncMock(return_value=[{"key": AUTHOR_KEY[:12], "perm": 3}])

        with (
            patch("app.routers.rooms.radio_manager.require_connected", return_value=mc),
            patch.object(radio_manager, "_meshcore", mc),
        ):
            response = await room_acl(ROOM_KEY)

        assert len(response.acl) == 1
        assert response.acl[0].name == "Author"
        assert response.acl[0].permission_name == "Admin"


class TestRoomTelemetryForwarding:
    @pytest.mark.asyncio
    async def test_room_status_records_and_forwards(self, test_db):
        from app.repository.repeater_telemetry import RepeaterTelemetryRepository

        mc = _mock_mc()
        await _insert_contact(ROOM_KEY, name="Room Server", contact_type=3)
        mc.commands.req_status_sync = AsyncMock(return_value={"bat": 4025, "uptime": 600})

        with (
            patch("app.routers.rooms.radio_manager.require_connected", return_value=mc),
            patch.object(radio_manager, "_meshcore", mc),
            patch(
                "app.fanout.manager.fanout_manager.broadcast_telemetry", new=AsyncMock()
            ) as bcast,
        ):
            await room_status(ROOM_KEY)

        latest = await RepeaterTelemetryRepository.get_latest(ROOM_KEY)
        assert latest is not None
        assert latest["data"]["battery_volts"] == 4.025
        bcast.assert_called_once()
        assert bcast.call_args.args[0]["public_key"] == ROOM_KEY

    @pytest.mark.asyncio
    async def test_room_lpp_telemetry_records_and_forwards(self, test_db):
        from app.repository.contact_telemetry import ContactTelemetryRepository

        mc = _mock_mc()
        await _insert_contact(ROOM_KEY, name="Room Server", contact_type=3)
        mc.commands.req_telemetry_sync = AsyncMock(
            return_value=[{"channel": 1, "type": "temperature", "value": 20.5}]
        )

        with (
            patch("app.routers.rooms.radio_manager.require_connected", return_value=mc),
            patch.object(radio_manager, "_meshcore", mc),
            patch(
                "app.fanout.manager.fanout_manager.broadcast_telemetry", new=AsyncMock()
            ) as bcast,
        ):
            response = await room_lpp_telemetry(ROOM_KEY)

        assert response.sensors[0].type_name == "temperature"
        latest = await ContactTelemetryRepository.get_latest(ROOM_KEY)
        assert latest is not None
        assert latest["data"]["lpp_sensors"][0]["value"] == 20.5
        bcast.assert_called_once()


class TestRoomCommandReuse:
    @pytest.mark.asyncio
    async def test_generic_command_route_accepts_room_servers(self, test_db):
        mc = _mock_mc()
        await _insert_contact(ROOM_KEY, name="Room Server", contact_type=3)
        # The CLI send path now flushes the radio buffer before sending, so get_msg
        # must report an empty buffer (NO_MORE_MSGS) for that drain to terminate;
        # the command's actual reply is returned by the subsequent fetch.
        mc.commands.get_msg = AsyncMock(
            side_effect=[
                _radio_result(EventType.NO_MORE_MSGS),
                _radio_result(
                    EventType.CONTACT_MSG_RECV,
                    {"pubkey_prefix": ROOM_KEY[:12], "text": "> ok", "txt_type": 1},
                ),
            ]
        )

        with (
            patch("app.routers.repeaters.radio_manager.require_connected", return_value=mc),
            patch.object(radio_manager, "_meshcore", mc),
        ):
            response = await send_repeater_command(ROOM_KEY, CommandRequest(command="ver"))

        assert response.response == "ok"
