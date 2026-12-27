"""Tests for "Keep this route" (write-back) and "Forget route"."""

import asyncio
from contextlib import asynccontextmanager
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest
from meshcore import EventType

import app.services.message_send as message_send
from app.models import ContactUpsert
from app.repository import ContactRepository
from app.services import kept_route

KEY = "ab" * 32


def _result(type_=EventType.OK, payload=None):
    return MagicMock(type=type_, payload=payload if payload is not None else {})


class FakeRadio:
    """A radio contact table behind the commands the feature uses."""

    def __init__(self):
        self.is_connected = True
        self.is_setup_in_progress = False
        self.lock = asyncio.Lock()
        self.contacts: dict[str, dict] = {}
        self.sent_paths: list[int] = []
        self.meshcore = self.mc = MagicMock()
        self.mc.get_contact_by_key_prefix = MagicMock(return_value=None)
        c = self.mc.commands
        c.get_contact_by_key = AsyncMock(side_effect=self._get)
        c.add_contact = AsyncMock(side_effect=self._add)
        c.reset_path = AsyncMock(side_effect=self._reset)
        c.send_msg = AsyncMock(side_effect=self._send)

    def put(self, path: str, path_len: int, mode: int):
        self.contacts[KEY] = {
            "public_key": KEY,
            "adv_name": "On radio",
            "type": 1,
            "flags": 5,
            "out_path": path,
            "out_path_len": path_len,
            "out_path_hash_mode": mode,
        }

    def route(self):
        c = self.contacts[KEY]
        return c["out_path"], c["out_path_len"]

    async def _get(self, key: bytes):
        record = self.contacts.get(key.hex())
        if record is None:
            return _result(EventType.ERROR, {"error_code": 2})
        return _result(EventType.NEXT_CONTACT, dict(record))

    async def _add(self, record: dict):
        self.contacts[record["public_key"]] = dict(record)
        return _result()

    async def _reset(self, key: str):
        if key not in self.contacts:
            return _result(EventType.ERROR, {"error_code": 2})
        self.contacts[key].update(out_path="", out_path_len=-1, out_path_hash_mode=-1)
        return _result()

    async def _send(self, **_kwargs):
        self.sent_paths.append(self.route()[1])
        return _result(EventType.MSG_SENT, {"expected_ack": b"abcd", "suggested_timeout": 10})

    def require_connected(self):
        from fastapi import HTTPException

        if not self.is_connected:
            raise HTTPException(status_code=423, detail="Radio not connected")
        return self.mc

    @asynccontextmanager
    async def radio_operation(self, *_args, **_kwargs):
        async with self.lock:
            yield self.mc


@pytest.fixture
def radio(monkeypatch):
    fake = FakeRadio()
    monkeypatch.setattr(kept_route, "radio_manager", fake)
    monkeypatch.setattr("app.routers.contacts.radio_manager", fake)
    for state in (kept_route._requested, kept_route._running, kept_route._next_check_at):
        state.clear()
    monkeypatch.setattr(kept_route, "broadcast_event", MagicMock())
    return fake


async def _contact(*, keep=True, override=("3f2aa1c4", 2, 1)):
    await ContactRepository.upsert(ContactUpsert(public_key=KEY, name="Alice", type=1))
    if override:
        await ContactRepository.set_routing_override(KEY, *override)
    await ContactRepository.set_route_keep(KEY, keep)
    return await ContactRepository.get_by_key(KEY)


async def _settle():
    for _ in range(400):
        if not kept_route._running:
            return
        await asyncio.sleep(0.005)
    raise AssertionError("route check did not finish")


async def _path_update():
    from app.event_handlers import on_path_update

    await on_path_update(MagicMock(payload={"public_key": KEY}))


class TestWriteBack:
    @pytest.mark.asyncio
    async def test_path_update_writes_kept_route_back(self, test_db, radio):
        await _contact()
        radio.put("77", 1, 0)

        await _path_update()
        await _settle()

        written = radio.mc.commands.add_contact.await_args.args[0]
        assert (written["out_path"], written["out_path_len"]) == ("3f2aa1c4", 2)
        assert written["out_path_hash_mode"] == 1
        # The rest of the radio's record stays as the radio had it.
        assert written["adv_name"] == "On radio"
        assert written["flags"] == 5
        contact = await ContactRepository.get_by_key(KEY)
        assert contact.route_replaced_at is not None
        assert contact.route_written_back_at >= contact.route_replaced_at
        kept_route.broadcast_event.assert_called_once()

    @pytest.mark.asyncio
    async def test_kept_flood_is_written_as_flood_not_direct(self, test_db, radio):
        await _contact(override=("", -1, -1))
        radio.put("77", 1, 0)

        await _path_update()
        await _settle()

        assert radio.route() == ("", -1)

    @pytest.mark.asyncio
    async def test_same_route_is_left_alone(self, test_db, radio):
        await _contact()
        radio.put("3f2aa1c4", 2, 1)

        await _path_update()
        await _settle()

        radio.mc.commands.add_contact.assert_not_awaited()
        assert (await ContactRepository.get_by_key(KEY)).route_replaced_at is None

    @pytest.mark.asyncio
    async def test_keep_off_notes_the_replacement_but_does_not_write(self, test_db, radio):
        await _contact(keep=False)
        radio.put("77", 1, 0)

        await _path_update()
        await _settle()

        radio.mc.commands.add_contact.assert_not_awaited()
        contact = await ContactRepository.get_by_key(KEY)
        assert contact.route_replaced_at is not None
        assert contact.route_written_back_at is None

    @pytest.mark.asyncio
    async def test_no_override_does_not_touch_the_radio(self, test_db, radio):
        await _contact(keep=False, override=None)
        radio.put("77", 1, 0)

        await _path_update()
        await _settle()

        radio.mc.commands.get_contact_by_key.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_contact_not_on_the_radio_is_not_added(self, test_db, radio):
        await _contact()

        await _path_update()
        await _settle()

        radio.mc.commands.get_contact_by_key.assert_awaited_once()
        radio.mc.commands.add_contact.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_disconnected_radio_is_not_written(self, test_db, radio):
        await _contact()
        radio.put("77", 1, 0)
        radio.is_connected = False

        await _path_update()
        await _settle()

        radio.mc.commands.get_contact_by_key.assert_not_awaited()
        radio.mc.commands.add_contact.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_failed_write_is_not_recorded_as_written(self, test_db, radio):
        await _contact()
        radio.put("77", 1, 0)
        radio.mc.commands.add_contact = AsyncMock(return_value=_result(EventType.ERROR))

        await _path_update()
        await _settle()

        contact = await ContactRepository.get_by_key(KEY)
        assert contact.route_replaced_at is not None
        assert contact.route_written_back_at is None


class TestRateLimit:
    @pytest.fixture
    def interval(self, monkeypatch):
        """The wait of the worker, held until ``release``: no clock, so a busy
        machine cannot let the interval pass during a check."""
        gate = asyncio.Event()
        waits: list[float] = []

        async def held(seconds: float) -> None:
            waits.append(seconds)
            await gate.wait()

        async def reached() -> None:
            async with asyncio.timeout(10):
                while not waits:
                    await asyncio.sleep(0.005)

        fake = SimpleNamespace(**{**vars(asyncio), "sleep": held})
        monkeypatch.setattr(kept_route, "asyncio", fake)
        yield SimpleNamespace(waits=waits, reached=reached, release=gate.set)
        gate.set()

    @pytest.mark.asyncio
    async def test_burst_gives_one_write_now_and_one_after_the_interval(
        self, test_db, radio, interval
    ):
        await _contact()
        radio.put("77", 1, 0)
        kept_route.request_check(KEY, path_updated_at=1)
        while radio.mc.commands.add_contact.await_count == 0:
            await asyncio.sleep(0.005)

        for _ in range(20):
            radio.put("88", 1, 0)
            kept_route.request_check(KEY, path_updated_at=2)
        await interval.reached()
        assert radio.mc.commands.add_contact.await_count == 1
        assert radio.route() == ("88", 1)

        interval.release()
        await _settle()
        assert radio.mc.commands.add_contact.await_count == 2
        assert radio.mc.commands.get_contact_by_key.await_count == 2
        assert radio.route() == ("3f2aa1c4", 2)
        assert (await ContactRepository.get_by_key(KEY)).route_replaced_at == 2

    @pytest.mark.asyncio
    async def test_interval_also_holds_after_the_worker_finished(self, test_db, radio, interval):
        await _contact()
        radio.put("77", 1, 0)
        kept_route.request_check(KEY)
        await _settle()

        radio.put("88", 1, 0)
        kept_route.request_check(KEY)
        await interval.reached()
        assert radio.mc.commands.add_contact.await_count == 1
        assert 0 < interval.waits[0] <= kept_route.CHECK_INTERVAL_SECONDS
        interval.release()
        await _settle()
        assert radio.mc.commands.add_contact.await_count == 2


class TestRetryReset:
    async def _retry(self, contact, radio):
        repo = MagicMock()
        repo.get_ack_and_paths = AsyncMock(return_value=(0, []))
        repo.mark_failed = AsyncMock(return_value=False)

        async def no_wait(_seconds):
            await asyncio.sleep(0)

        await message_send._retry_direct_message_until_acked(
            contact=contact,
            text="hi",
            message_id=1,
            sender_timestamp=1,
            radio_manager=radio,
            track_pending_ack_fn=MagicMock(return_value=False),
            broadcast_fn=MagicMock(),
            wait_timeout_ms=1,
            sleep_fn=no_wait,
            message_repository=repo,
        )
        await _settle()

    @pytest.mark.asyncio
    async def test_final_retry_floods_then_the_kept_route_returns(self, test_db, radio):
        contact = await _contact()
        radio.put("3f2aa1c4", 2, 1)

        await self._retry(contact, radio)

        assert radio.sent_paths == [2, -1]
        assert radio.route() == ("3f2aa1c4", 2)
        updated = await ContactRepository.get_by_key(KEY)
        assert updated.route_written_back_at is not None
        # Our own reset is not a new route from the radio.
        assert updated.route_replaced_at is None

    @pytest.mark.asyncio
    async def test_without_keep_the_reset_stays(self, test_db, radio):
        contact = await _contact(keep=False)
        radio.put("3f2aa1c4", 2, 1)

        await self._retry(contact, radio)

        assert radio.sent_paths == [2, -1]
        assert radio.route() == ("", -1)

    @pytest.mark.asyncio
    async def test_route_returns_when_the_final_send_fails(self, test_db, radio):
        contact = await _contact()
        radio.put("3f2aa1c4", 2, 1)
        radio.mc.commands.send_msg = AsyncMock(side_effect=RuntimeError("serial"))

        await self._retry(contact, radio)

        assert radio.route() == ("3f2aa1c4", 2)


class TestKeepEndpoint:
    @pytest.mark.asyncio
    async def test_turning_on_restores_a_replaced_route(self, test_db, client, radio):
        await _contact(keep=False)
        radio.put("77", 1, 0)

        response = await client.post(f"/api/contacts/{KEY}/keep-route", json={"keep": True})
        await _settle()

        assert response.status_code == 200
        assert response.json()["route_keep"] is True
        assert radio.route() == ("3f2aa1c4", 2)

    @pytest.mark.asyncio
    async def test_needs_an_override(self, test_db, client, radio):
        await _contact(keep=False, override=None)

        response = await client.post(f"/api/contacts/{KEY}/keep-route", json={"keep": True})

        assert response.status_code == 409
        assert (await ContactRepository.get_by_key(KEY)).route_keep is False

    @pytest.mark.asyncio
    async def test_clearing_the_override_turns_keep_off(self, test_db, client, radio):
        await _contact()

        await client.post(f"/api/contacts/{KEY}/routing-override", json={"route": ""})

        contact = await ContactRepository.get_by_key(KEY)
        assert contact.route_keep is False
        assert contact.route_override_set_at is None

    @pytest.mark.asyncio
    async def test_changing_the_override_keeps_the_flag(self, test_db, client, radio):
        await _contact()
        await ContactRepository.record_route_check(KEY, replaced_at=1, written_back_at=2)

        await client.post(f"/api/contacts/{KEY}/routing-override", json={"route": "0"})

        contact = await ContactRepository.get_by_key(KEY)
        assert contact.route_keep is True
        assert contact.route_override_set_at is not None
        # Those times were about the previous override.
        assert contact.route_replaced_at is None
        assert contact.route_written_back_at is None


class TestForget:
    @pytest.mark.asyncio
    async def test_clears_radio_override_and_learned_route(self, test_db, client, radio):
        await _contact()
        await ContactRepository.update_direct_path(KEY, "77", 1, 0)
        radio.put("3f2aa1c4", 2, 1)

        response = await client.post(f"/api/contacts/{KEY}/forget-route")

        assert response.status_code == 200
        assert radio.route() == ("", -1)
        contact = await ContactRepository.get_by_key(KEY)
        # Flood because no route is known, not a stored forced flood.
        assert contact.effective_route_source == "flood"
        assert contact.route_override is None
        assert contact.route_keep is False
        assert contact.direct_route is None
        assert contact.to_radio_dict()["out_path_len"] == -1

        # The next reply teaches a route again.
        await ContactRepository.update_direct_path(KEY, "55", 1, 0)
        contact = await ContactRepository.get_by_key(KEY)
        assert contact.effective_route_source == "direct"

    @pytest.mark.asyncio
    async def test_pending_write_back_does_not_undo_a_forget(self, test_db, client, radio):
        await _contact()
        radio.put("77", 1, 0)

        async with radio.lock:
            forget = asyncio.create_task(client.post(f"/api/contacts/{KEY}/forget-route"))
            await asyncio.sleep(0.05)
            kept_route.request_check(KEY)
            await asyncio.sleep(0.05)
        assert (await forget).status_code == 200
        await _settle()

        assert radio.route() == ("", -1)

    @pytest.mark.asyncio
    async def test_contact_not_on_the_radio_is_still_forgotten(self, test_db, client, radio):
        await _contact()

        response = await client.post(f"/api/contacts/{KEY}/forget-route")

        assert response.status_code == 200
        assert (await ContactRepository.get_by_key(KEY)).route_override is None

    @pytest.mark.asyncio
    @pytest.mark.parametrize(
        ("answer", "status"),
        [(None, 504), (_result(EventType.ERROR, {"error_code": 4}), 422)],
    )
    async def test_radio_failure_changes_nothing(self, test_db, client, radio, answer, status):
        await _contact()
        radio.mc.commands.reset_path = AsyncMock(return_value=answer)

        response = await client.post(f"/api/contacts/{KEY}/forget-route")

        assert response.status_code == status
        contact = await ContactRepository.get_by_key(KEY)
        assert contact.route_override is not None
        assert contact.route_keep is True

    @pytest.mark.asyncio
    async def test_disconnected_is_refused(self, test_db, client, radio):
        await _contact()
        radio.is_connected = False

        response = await client.post(f"/api/contacts/{KEY}/forget-route")

        assert response.status_code == 423
        assert (await ContactRepository.get_by_key(KEY)).route_override is not None


class TestLearnedRouteSource:
    @pytest.mark.asyncio
    async def test_source_follows_the_learned_route(self, test_db):
        await _contact(override=None)
        await ContactRepository.update_direct_path(KEY, "77", 1, 0)
        assert (await ContactRepository.get_by_key(KEY)).direct_path_source == "reply"

        # The radio's table has the same route: still the one from the reply.
        same = {"direct_path": "77", "direct_path_len": 1, "direct_path_hash_mode": 0}
        await ContactRepository.upsert(ContactUpsert(public_key=KEY, **same))
        assert (await ContactRepository.get_by_key(KEY)).direct_path_source == "reply"

        # An advert says nothing about the route.
        await ContactRepository.upsert(ContactUpsert(public_key=KEY, name="Alice"))
        assert (await ContactRepository.get_by_key(KEY)).direct_path_source == "reply"

        # Another route in the radio's table: we do not know where it came from.
        await ContactRepository.upsert(
            ContactUpsert(public_key=KEY, **{**same, "direct_path": "88"})
        )
        assert (await ContactRepository.get_by_key(KEY)).direct_path_source is None

        await ContactRepository.update_direct_path(KEY, "99", 1, 0, source="discovery")
        assert (await ContactRepository.get_by_key(KEY)).direct_path_source == "discovery"
