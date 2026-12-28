"""The outbound guard: LAN observer data is refused at every way out.

Each choke point is tried three ways: with the marker set (refused, counted,
nothing sent), with a payload from a LAN observer (refused), and without the
marker (works as before). Everything is faked; nothing is transmitted.
"""

import asyncio
import json
import logging
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import httpx
import pytest

from app import outbound_guard
from app.background_tasks import run_in_background
from app.companion_bridge.server import CompanionBridge
from app.fanout.base import FanoutModule
from app.fanout.manager import FanoutManager
from app.fanout.mqtt_base import BaseMqttPublisher
from app.fanout.mqtt_ha import MqttHaModule
from app.outbound_guard import (
    SOURCE_KEY,
    DataSource,
    LanDataRefused,
    OutboundPath,
    check_outbound,
    handling_lan_data,
    is_handling_lan_data,
    refusals,
)
from app.push import manager as push_manager_module
from app.push import send as push_send
from app.radio import RadioManager
from app.repository.dm_outbox import DmOutboxRepository
from app.services.dm_outbox import DmOutboxService
from app.services.fleet_webconfig_client import WebConfigClient
from app.services.host_repeater_tx import HostRepeaterTx
from app.services.openhop_api import OpenHopClient
from app.services.radio_lifecycle import run_post_connect_setup
from app.services.radio_runtime import RadioRuntime
from app.services.spam_backend_openhop import OpenHopBackend
from app.spam.rules import RuleSet
from app.tak_stream.server import TakStreamServer

LAN_PAYLOAD = {SOURCE_KEY: DataSource.LAN_OBSERVER, "text": "secret words"}


@pytest.fixture(autouse=True)
def fresh_counters():
    outbound_guard.reset_refusals()
    yield
    outbound_guard.reset_refusals()


# ── the marker ──────────────────────────────────────────────────────────


def test_marker_is_set_only_inside_the_block():
    assert not is_handling_lan_data()
    with handling_lan_data():
        assert is_handling_lan_data()
        with handling_lan_data():
            pass
        assert is_handling_lan_data()  # leaving an inner block does not lift the outer one
    assert not is_handling_lan_data()


def test_marker_is_lifted_when_the_block_raises():
    with pytest.raises(ValueError):
        with handling_lan_data():
            raise ValueError
    assert not is_handling_lan_data()


async def test_marker_is_inherited_by_everything_started_inside():
    seen: dict[str, bool] = {}
    release = asyncio.Event()

    async def note(name: str) -> None:
        await release.wait()
        seen[name] = is_handling_lan_data()

    with handling_lan_data():
        tasks = [
            asyncio.create_task(note("task")),
            run_in_background(note("background task")),
        ]
        asyncio.get_running_loop().call_soon(
            lambda: seen.__setitem__("call_soon", is_handling_lan_data())
        )
        seen["to_thread"] = await asyncio.to_thread(is_handling_lan_data)
        await asyncio.gather(asyncio.sleep(0))
    outside = asyncio.create_task(note("started outside"))
    release.set()
    await asyncio.gather(*tasks, outside)
    # The first ones ran after the block had ended and still carry the marker.
    assert seen == {
        "task": True,
        "background task": True,
        "call_soon": True,
        "to_thread": True,
        "started outside": False,
    }


# ── the check ───────────────────────────────────────────────────────────


@pytest.mark.parametrize(
    "payload",
    [None, {}, {"text": "own"}, {SOURCE_KEY: DataSource.OWN_RADIO}, {SOURCE_KEY: "own_radio"}],
)
def test_own_data_passes(payload):
    check_outbound(OutboundPath.FANOUT, payload)


def test_a_source_is_found_inside_a_payload():
    for payload in ({"a": [1, {"b": LAN_PAYLOAD}]}, [LAN_PAYLOAD], ({"a": (LAN_PAYLOAD,)},)):
        with pytest.raises(LanDataRefused):
            check_outbound(OutboundPath.FANOUT, payload)
    loop: dict = {"a": 1}
    loop["self"] = [loop]
    check_outbound(OutboundPath.FANOUT, loop)


def test_text_is_not_read_as_a_payload():
    """Anyone on the mesh can write this in a message; it may not stop our own traffic."""
    text = json.dumps(LAN_PAYLOAD)
    check_outbound(OutboundPath.FANOUT, {"type": "CHAN", "text": text})
    check_outbound(OutboundPath.FANOUT, text)
    assert refusals() == {}


# What an owner can send to their OpenHop node: the names in `objects`, plugin settings and
# an imported configuration are theirs to choose, so also a key called like ours.
OWNERS_POLICY = {
    "enabled": True,
    "default_action": "allow",
    "objects": {"data_source": {"import": ["0x9C"]}, "pubkeys": {"friends": ["ab" * 32]}},
    "rules": [
        {
            "id": 10,
            "data_source": "import",
            "if": {"all": [{"field": "hop_count", "op": "greater_than", "value": 4}]},
            "then": {"action": "drop"},
        }
    ],
}


@pytest.mark.parametrize(
    "payload",
    [
        OWNERS_POLICY,
        {"id": "weather", "config": {"data_source": "sqlite", "every": 5}},
        *({SOURCE_KEY: value} for value in ("import", "", None, 0, ["lan"], {"a": 1})),
    ],
)
async def test_a_free_dict_of_the_owner_passes(payload):
    sent: list[dict] = []

    def handler(request: httpx.Request) -> httpx.Response:
        sent.append(json.loads(request.content))
        return httpx.Response(200, json={"success": True})

    client = OpenHopClient("http://node", "tok", transport=httpx.MockTransport(handler))
    await client.update_policy(payload)
    await client.aclose()
    assert sent == [payload]
    assert refusals() == {}
    with pytest.raises(LanDataRefused):
        check_outbound(OutboundPath.OPENHOP, {**OWNERS_POLICY, "x": [LAN_PAYLOAD]})


@pytest.mark.parametrize("source", ["lan_observer", *(set(DataSource) - {DataSource.OWN_RADIO})])
def test_every_source_but_our_own_radio_is_refused(source):
    """Also one that is added to ``DataSource`` later."""
    with pytest.raises(LanDataRefused):
        check_outbound(OutboundPath.FANOUT, {SOURCE_KEY: source})
    with pytest.raises(LanDataRefused):
        check_outbound(OutboundPath.FANOUT, SimpleNamespace(**{SOURCE_KEY: source}))
    assert refusals() == {"fanout": 2}


def test_a_broad_except_does_not_swallow_a_refusal():
    with pytest.raises(LanDataRefused), handling_lan_data():
        try:
            check_outbound(OutboundPath.RADIO)
        except Exception:  # noqa: BLE001 - this is what the callers do
            pytest.fail("a broad handler swallowed the refusal")


def test_a_refusal_is_counted_and_logged_even_when_the_exception_is_lost(caplog):
    with caplog.at_level(logging.ERROR, logger="app.outbound_guard"), handling_lan_data():
        for _ in range(2):
            try:
                check_outbound(OutboundPath.WEB_PUSH, LAN_PAYLOAD)
            except BaseException:  # noqa: BLE001, S110
                pass
    assert refusals() == {"web_push": 2}
    assert len(caplog.records) == 2
    assert "web_push" in caplog.records[0].getMessage()
    assert "secret words" not in caplog.text


def test_what_is_refused_is_not_written_to_the_log(caplog):
    with caplog.at_level(logging.ERROR, logger="app.outbound_guard"):
        with pytest.raises(LanDataRefused):
            check_outbound(OutboundPath.FANOUT, LAN_PAYLOAD)
    assert caplog.records and "secret words" not in caplog.text


# ── choke point: radio ──────────────────────────────────────────────────


def _radio() -> tuple[RadioManager, MagicMock]:
    manager = RadioManager()
    mc = MagicMock()
    mc.commands.send_advert = AsyncMock()
    mc.stop_auto_message_fetching = AsyncMock()
    manager._meshcore = mc
    return manager, mc


@pytest.mark.parametrize("blocking", [True, False])
async def test_radio_operation_is_refused(blocking):
    manager, mc = _radio()
    with pytest.raises(LanDataRefused), handling_lan_data():
        async with RadioRuntime(manager).radio_operation(
            "test", blocking=blocking, suspend_auto_fetch=True
        ) as radio:
            await radio.commands.send_advert()
    mc.commands.send_advert.assert_not_called()
    mc.stop_auto_message_fetching.assert_not_called()
    assert manager.operation_queue() == {"holder": None, "waiting": []}
    assert refusals() == {"radio": 1}

    # The lock was never taken, so our own commands go on as before.
    async with manager.radio_operation("test", blocking=blocking) as radio:
        await radio.commands.send_advert()
    mc.commands.send_advert.assert_awaited_once()
    assert refusals() == {"radio": 1}


async def test_radio_is_refused_while_our_own_command_holds_the_lock():
    manager, _mc = _radio()

    async def from_lan() -> None:
        with handling_lan_data():
            async with manager.radio_operation("lan"):
                pass

    async with manager.radio_operation("own"):
        with pytest.raises(LanDataRefused):
            await asyncio.wait_for(from_lan(), 1)  # refused at once, it does not queue


async def test_setup_after_connecting_is_refused():
    """Setup sends our advert and takes the lock without ``radio_operation``."""
    manager, mc = _radio()
    with pytest.raises(LanDataRefused), handling_lan_data():
        await run_post_connect_setup(manager)
    assert mc.commands.mock_calls == []
    assert refusals() == {"radio": 1}
    assert manager._setup_in_progress is False


# ── choke point: integrations ───────────────────────────────────────────


class RecordingModule(FanoutModule):
    def __init__(self) -> None:
        super().__init__("rec", {})
        self.got: list[dict] = []

    async def on_message(self, data: dict) -> None:
        self.got.append(data)

    @property
    def status(self) -> str:
        return "connected"


async def test_dispatch_is_refused():
    manager, module = FanoutManager(), RecordingModule()
    manager._modules["rec"] = (module, {"messages": "all"})
    own = {"type": "PRIV", "text": "own"}
    with pytest.raises(LanDataRefused), handling_lan_data():
        await manager.broadcast_message(own)
    with pytest.raises(LanDataRefused):
        await manager.broadcast_message({**own, **LAN_PAYLOAD})
    assert module.got == []
    assert refusals() == {"fanout": 2}

    await manager.broadcast_message(own)
    assert module.got == [own]


async def test_dispatch_is_refused_with_no_integration_configured():
    """A mistake must show on every install, not only on one with integrations."""
    with pytest.raises(LanDataRefused), handling_lan_data():
        await FanoutManager().broadcast_raw({})


class Publisher(BaseMqttPublisher):
    _is_configured = _build_client_kwargs = _on_connected = _on_error = MagicMock()


async def test_mqtt_publish_is_refused():
    """The community publisher's timer publishes without the dispatcher."""
    publisher = Publisher()
    publisher._client, publisher.connected = AsyncMock(), True
    with pytest.raises(LanDataRefused), handling_lan_data():
        await publisher.publish("topic", {"a": 1})
    with pytest.raises(LanDataRefused):
        await publisher.publish("topic", LAN_PAYLOAD)
    publisher._client.publish.assert_not_called()
    assert publisher.connected and publisher.publish_failures == 0
    assert refusals() == {"mqtt_publish": 2}

    await publisher.publish("topic", {"a": 1})
    publisher._client.publish.assert_awaited_once()


async def test_home_assistant_topic_cleanup_is_refused():
    """It writes to the broker without the shared publish function."""
    module = MqttHaModule("ha", {"broker_host": "broker.invalid"})
    module._publisher._client = AsyncMock()
    with pytest.raises(LanDataRefused), handling_lan_data():
        await module._clear_retained_topics(["a"])
    module._publisher._client.publish.assert_not_called()
    assert refusals() == {"mqtt_publish": 1}

    await module._clear_retained_topics(["a"])
    module._publisher._client.publish.assert_awaited_once()


# ── choke point: host repeater ──────────────────────────────────────────


def test_host_repeater_queue_is_refused():
    tx = HostRepeaterTx()
    tx._runtime = MagicMock()
    tx.runtime.settings = SimpleNamespace(max_forward_latency_ms=5000, max_pending_forwards=4)
    decision = SimpleNamespace(
        forward=True,
        forwarded=b"\x15\x00",
        delay_ms=0.0,
        priority=0,
        packet_hash="ab",
        payload_type_name="GRP_TXT",
        airtime_ms=1.0,
        claim=None,
    )
    with pytest.raises(LanDataRefused), handling_lan_data():
        tx.enqueue(decision, 0.0)  # also while disarmed
    tx.armed = True
    with pytest.raises(LanDataRefused), handling_lan_data():
        tx.enqueue(decision, 0.0)
    assert tx.queued == 0
    assert refusals() == {"host_repeater": 2}

    tx.enqueue(decision, 0.0)
    assert tx.queued == 1


# ── choke point: other nodes that forward by themselves ─────────────────


async def test_openhop_writes_are_refused_and_reads_are_not():
    seen: list[tuple[str, str]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append((request.method, request.url.path))
        return httpx.Response(200, json={"success": True})

    client = OpenHopClient("http://node", "tok", transport=httpx.MockTransport(handler))
    with handling_lan_data():
        for write in (
            client.update_policy({}),
            client.cli("ver"),
            client.delete_policy_group("k", "g"),
            client.delete_transport_key("1"),
        ):
            with pytest.raises(LanDataRefused):
                await write
    assert seen == []
    assert refusals() == {"openhop": 4}

    await client.update_policy({})
    await client.delete_policy_group("k", "g")
    assert seen == [("POST", "/api/policy"), ("DELETE", "/api/policy_groups")]
    await client.aclose()


def test_every_openhop_write_is_checked():
    """A function that sends anything but a GET starts with the check."""
    from tests.source_scan import app_modules, last_name

    module = next(m for m in app_modules() if m.path == "app/services/openhop_api.py")
    writes = {"post", "put", "patch", "delete", "request", "send", "stream"}
    writers = {module.place(c) for c in module.calls if last_name(c.func) in writes}
    checked = {module.place(c) for c in module.calls if last_name(c.func) == "check_outbound"}
    assert writers == checked and len(writers) == 3


def test_spam_guard_rules_for_openhop_are_refused_before_the_worker():
    """The sync worker runs in its own task, where the marker is not set."""
    backend = OpenHopBackend()
    rules = RuleSet(before=[{"name": "x"}])
    with pytest.raises(LanDataRefused), handling_lan_data():
        backend.want(rules)
    assert not backend._dirty and not backend._wake.is_set()
    assert refusals() == {"openhop": 1}

    backend.want(rules)
    assert backend._dirty and backend._wake.is_set()


async def test_web_config_save_is_refused():
    handler = MagicMock(return_value=httpx.Response(202, json={}))
    async with WebConfigClient("192.0.2.1", transport=httpx.MockTransport(handler)) as client:
        with pytest.raises(LanDataRefused), handling_lan_data():
            await client.save("repeat", "on")
        handler.assert_not_called()
        assert refusals() == {"web_config": 1}
        await client.save("repeat", "on")
        handler.assert_called_once()


# ── choke point: DM outbox ──────────────────────────────────────────────


async def test_dm_outbox_is_refused(monkeypatch):
    """Its worker sends later, from its own task, where the marker is not set."""
    create, force = AsyncMock(), AsyncMock(return_value=True)
    monkeypatch.setattr(DmOutboxRepository, "create", create)
    monkeypatch.setattr(DmOutboxRepository, "force", force)
    service = DmOutboxService()
    monkeypatch.setattr(service, "broadcast", AsyncMock())
    new = {"contact_key": "ab" * 32, "text": "x", "smaz": False, "mode": "at_time", "send_at": 1}
    with handling_lan_data():
        with pytest.raises(LanDataRefused):
            await service.create(**new)
        with pytest.raises(LanDataRefused):
            await service.send_now(1)
    create.assert_not_called()
    force.assert_not_called()
    assert refusals() == {"dm_outbox": 2}

    create.return_value = SimpleNamespace(id=1, contact_key="ab" * 32)
    await service.create(**new)
    assert await service.send_now(1)


# ── choke point: Web Push ───────────────────────────────────────────────


async def test_send_push_is_refused():
    with patch.object(push_send, "_send_push_with_fallback", return_value=201) as send:
        with pytest.raises(LanDataRefused), handling_lan_data():
            await push_send.send_push({}, "{}", "key", {})
        send.assert_not_called()
        assert refusals() == {"web_push": 1}
        assert await push_send.send_push({}, "{}", "key", {}) == 201


async def test_push_alert_refusal_reaches_the_caller(monkeypatch):
    """``_send_all`` gathers with ``return_exceptions``, which would hide a refusal per device."""
    get_all = AsyncMock(return_value=[{"id": "1", "endpoint": "e", "p256dh": "p", "auth": "a"}])
    monkeypatch.setattr(push_manager_module.PushSubscriptionRepository, "get_all", get_all)
    monkeypatch.setattr(
        push_manager_module.PushSubscriptionRepository, "batch_record_outcomes", AsyncMock()
    )
    monkeypatch.setattr(push_manager_module, "get_vapid_private_key", lambda: "key")
    monkeypatch.setattr(push_manager_module, "get_vapid_claims", lambda: {})
    alert = {"kind": "distress", "title": "t", "body": "b"}
    with patch.object(push_send, "_send_push_with_fallback", return_value=201) as send:
        with pytest.raises(LanDataRefused), handling_lan_data():
            await push_manager_module.push_manager.dispatch_alert(**alert)
        send.assert_not_called()
        await push_manager_module.push_manager.dispatch_alert(**alert)
        send.assert_called_once()


# ── choke point: phone apps and TAK ─────────────────────────────────────


async def test_companion_bridge_event_is_refused(monkeypatch):
    bridge = CompanionBridge()
    with pytest.raises(LanDataRefused), handling_lan_data():
        bridge.on_event("message", {})  # also while it is not running
    bridge._server = MagicMock()
    session = SimpleNamespace(queue=[])
    bridge._sessions = {id(session): session}.values()  # type: ignore[assignment]
    monkeypatch.setattr(bridge, "_message_frame", lambda _s, _d: b"frame")
    monkeypatch.setattr(bridge, "_write", AsyncMock())
    with pytest.raises(LanDataRefused):
        bridge.on_event("message", LAN_PAYLOAD)
    assert session.queue == []
    assert refusals() == {"companion_bridge": 2}

    bridge.on_event("message", {})
    assert session.queue == [b"frame"]


def test_tak_stream_is_refused(monkeypatch):
    server = TakStreamServer()
    sent: list = []
    monkeypatch.setattr(server, "_broadcast", sent.extend)
    monkeypatch.setattr("app.tak_stream.server.object_event", lambda _item, _now: b"event")
    item = SimpleNamespace()
    with pytest.raises(LanDataRefused), handling_lan_data():
        server.publish_tracker(item)  # type: ignore[arg-type]
    server._server, server._clients = MagicMock(), {MagicMock()}
    with pytest.raises(LanDataRefused):
        server.publish_tracker(SimpleNamespace(**LAN_PAYLOAD))  # type: ignore[arg-type]
    assert sent == []
    assert refusals() == {"tak_stream": 2}

    server.publish_tracker(item)  # type: ignore[arg-type]
    assert sent == [b"event"]


# ── the whole event path ────────────────────────────────────────────────


async def test_broadcast_event_by_mistake_reaches_nothing_outside(monkeypatch):
    """``broadcast_event`` hands on in new tasks: they inherit the marker."""
    from app import websocket
    from app.fanout.manager import fanout_manager
    from app.push.manager import push_manager

    module, tasks = RecordingModule(), []
    monkeypatch.setattr(fanout_manager, "_modules", {"rec": (module, {"messages": "all"})})
    monkeypatch.setattr(push_manager, "_send_all", send_all := AsyncMock())

    def start(coro):
        tasks.append(asyncio.create_task(coro))
        return tasks[-1]

    monkeypatch.setattr(websocket, "run_in_background", start)
    with pytest.raises(LanDataRefused), handling_lan_data():
        websocket.broadcast_event("message", {"type": "PRIV", "text": "x", "outgoing": True})
    results = await asyncio.gather(*tasks, return_exceptions=True)
    assert any(isinstance(r, LanDataRefused) for r in results)
    assert module.got == []
    send_all.assert_not_called()
    assert refusals() == {"fanout": 1, "companion_bridge": 1}


def test_every_outbound_path_is_used_by_a_check():
    """A name without a check would promise protection that is not there."""
    from tests.source_scan import app_modules, last_name

    checked = {
        last_name(call.args[0])
        for module in app_modules()
        for call in module.calls
        if last_name(call.func) == "check_outbound" and call.args
    }
    assert checked == {path.name for path in OutboundPath}
