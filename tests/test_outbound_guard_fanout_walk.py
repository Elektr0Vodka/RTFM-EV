"""Walk every registered integration while LAN observer data is handled: nothing is sent.

The test loops over the module registry, so a new integration is covered without
a change here, except for one: it needs a config in ``CONFIGS`` to start with.
Without one the test fails. Every module runs its real code (connection loop,
formatting, signing) against fake network clients that record each send, and the
same events without the marker must be sent, so a fake that records nothing
cannot pass as proof.
"""

import asyncio
import inspect
import struct
from types import SimpleNamespace

import aiomqtt
import apprise
import boto3
import httpx
import pytest
from nacl.signing import SigningKey

from app import outbound_guard
from app.fanout import manager as manager_module
from app.fanout.manager import FanoutManager
from app.outbound_guard import SOURCE_KEY, DataSource, LanDataRefused, handling_lan_data

EVERYTHING = {"messages": "all", "raw_packets": "all", "data_placeholders": "all"}
NODE = "c0" * 32

CONFIGS: dict[str, dict] = {
    "mqtt_private": {"broker_host": "broker.invalid"},
    "mqtt_community": {
        "broker_host": "broker.invalid",
        "auth_mode": "none",
        "iata": "AMS",
        "publish_telemetry": True,
        "publish_neighbors": True,
        "publish_regions": True,
    },
    "mqtt_ha": {
        "broker_host": "broker.invalid",
        "tracked_contacts": [NODE],
        "tracked_repeaters": [NODE],
    },
    "webhook": {"url": "https://hook.invalid/x"},
    "apprise": {"urls": "json://hook.invalid/x"},
    "sqs": {"queue_url": "https://sqs.eu-west-1.amazonaws.com/1/q"},
    "map_upload": {"dry_run": False, "api_url": "https://map.invalid/x"},
    "observer_poll": {"broker_host": "broker.invalid"},
}

# Modules that only receive: nothing to send without the marker either.
RECEIVE_ONLY = {"observer_poll"}


def _advert_packet() -> str:
    """A repeater advert with a position, from an invented node."""
    flags = 0x02 | 0x10 | 0x80  # repeater, position, name
    body = struct.pack("<I", 1_700_000_000) + bytes(64) + bytes([flags])
    body += struct.pack("<ii", 52_000_000, 5_000_000) + b"Invented"
    return (bytes([0x11, 0x00]) + bytes.fromhex(NODE) + body).hex()


RAW = {
    "id": 1,
    "observation_id": 1,
    "timestamp": 1_700_000_000,
    "data": _advert_packet(),
    "payload_type": "ADVERT",
    "snr": 5.0,
    "rssi": -90,
    "decrypted": False,
    "decrypted_info": None,
}
MESSAGE = {
    "id": 1,
    "type": "CHAN",
    "conversation_key": "AB" * 16,
    "channel_name": "#test",
    "sender_name": "Invented",
    "text": "Invented: hello",
    "received_at": 1_700_000_000,
    "outgoing": False,
}
NODE_REPORT = {"public_key": NODE, "name": "Invented", "timestamp": 1_700_000_000}

# One event for every `FanoutManager.broadcast_*` function.
EVENTS: dict[str, dict] = {
    "broadcast_health_fanout": {"public_key": "aa" * 32, "name": "Mine", "connected": True},
    "broadcast_message": MESSAGE,
    "broadcast_raw": RAW,
    "broadcast_contact": {**NODE_REPORT, "lat": 52.0, "lon": 5.0},
    "broadcast_telemetry": {**NODE_REPORT, "battery_volts": 4.1},
    "broadcast_snmp": {**NODE_REPORT, "values": {"uptime_secs": 5}},
    "broadcast_neighbor": {**NODE_REPORT, "neighbors": [{"pubkey_prefix": "aabb", "snr": 4.0}]},
    "broadcast_region": {**NODE_REPORT, "regions": [{"name": "nl", "depth": 0}]},
}

manager_module._register_module_types()


class FakeMqttClient:
    sent: list[str]

    def __init__(self, **_kwargs) -> None:
        pass

    async def __aenter__(self):
        return self

    async def __aexit__(self, *_exc) -> None:
        return None

    async def publish(self, topic: str, *_args, **_kwargs) -> None:
        self.sent.append(f"mqtt {topic}")

    async def subscribe(self, *_args, **_kwargs) -> None:
        return None

    @property
    async def messages(self):
        await asyncio.Event().wait()
        yield  # pragma: no cover


@pytest.fixture
def sent(monkeypatch) -> list[str]:
    """Replace every network client an integration uses; returns what was sent."""
    record: list[str] = []

    async def http_send(_self, request, **_kwargs):
        record.append(f"http {request.url}")
        return httpx.Response(200, request=request)

    class FakeApprise:
        def add(self, _url: str) -> bool:
            return True

        def notify(self, **_kwargs) -> bool:
            record.append("apprise")
            return True

    monkeypatch.setattr(FakeMqttClient, "sent", record, raising=False)
    monkeypatch.setattr(aiomqtt, "Client", FakeMqttClient)
    monkeypatch.setattr(httpx.AsyncClient, "send", http_send)
    monkeypatch.setattr(apprise, "Apprise", FakeApprise)
    monkeypatch.setattr(
        boto3,
        "client",
        lambda *_a, **_k: SimpleNamespace(send_message=lambda **_m: record.append("sqs")),
    )
    return record


@pytest.fixture(autouse=True)
def quiet_node(monkeypatch, test_db):
    """Our own node has a key; nothing goes to the browser. No radio is connected."""
    from app import keystore

    key = SigningKey(bytes(32))
    monkeypatch.setattr(keystore, "_private_key", bytes(64))
    monkeypatch.setattr(keystore, "_public_key", bytes(key.verify_key))
    for name in ("broadcast_health", "broadcast_success", "broadcast_error"):
        monkeypatch.setattr(f"app.websocket.{name}", lambda *_a, **_k: None)
    # The invented advert is not signed; the walk is about the marker, not the signature.
    monkeypatch.setattr("app.fanout.map_upload.verify_advert_signature", lambda _payload: True)
    outbound_guard.reset_refusals()
    yield
    outbound_guard.reset_refusals()


async def _started(module_type: str) -> FanoutManager:
    if module_type not in CONFIGS:
        pytest.fail(
            f"integration {module_type!r} has no config in CONFIGS: the guard is not proven for it"
        )
    manager = FanoutManager()
    config = {
        "id": module_type,
        "type": module_type,
        "name": module_type,
        "config": CONFIGS[module_type],
        "scope": EVERYTHING,
    }
    await manager._start_module(config)
    assert module_type in manager._modules, manager._module_errors
    module = manager._modules[module_type][0]
    async with asyncio.timeout(5):  # the MQTT ones connect in their own task
        while module.status != "connected" and module_type not in RECEIVE_ONLY:
            await asyncio.sleep(0.01)
    # Let the messages a module sends on connecting (its own status) go out first.
    for _ in range(50):
        await asyncio.sleep(0)
    return manager


def test_every_dispatch_function_has_an_event():
    functions = {
        name
        for name, _ in inspect.getmembers(FanoutManager, inspect.isfunction)
        if name.startswith("broadcast_")
    }
    assert functions == set(EVENTS)


@pytest.mark.parametrize("module_type", sorted(manager_module._MODULE_TYPES))
async def test_no_integration_sends_lan_data(module_type, sent):
    manager = await _started(module_type)
    try:
        sent.clear()
        for function, event in EVENTS.items():
            dispatch = getattr(manager, function)
            with handling_lan_data():
                tasks = [asyncio.create_task(dispatch(event))]
            tasks.append(
                asyncio.create_task(dispatch({**event, SOURCE_KEY: DataSource.LAN_OBSERVER}))
            )
            outcome = await asyncio.gather(*tasks, return_exceptions=True)
            assert sent == [], f"{module_type} sent LAN data from {function}"
            assert [type(o) for o in outcome] == [LanDataRefused, LanDataRefused]
        assert outbound_guard.refusals() == {"fanout": 2 * len(EVENTS)}

        # The same events as our own data do go out, so the silence above is the guard's.
        for function, event in EVENTS.items():
            await getattr(manager, function)(event)
        assert bool(sent) == (module_type not in RECEIVE_ONLY)
    finally:
        await manager.stop_all()
