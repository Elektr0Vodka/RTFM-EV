"""LAN observers phase B: broker settings, observer list, status and config.

Messages are the files in ``tests/fixtures/lan_observer`` (invented keys and
names, shaped like the DMC observer firmware's builders) fed straight into the
handler. No broker, no radio.
"""

import asyncio
import json
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock

import httpx
import pytest

from app import outbound_guard
from app.lan_observer import broker as broker_module
from app.lan_observer import messages, repository
from app.lan_observer import service as service_module
from app.lan_observer.broker import CountingQueue, SubscribeOnlyClient
from app.lan_observer.messages import Rejected
from app.lan_observer.models import LanObserverSettingsUpdate
from app.lan_observer.service import LanObserverService, lan_observer_service

FIXTURES = Path(__file__).parent / "fixtures" / "lan_observer"
KEY = "a1" * 32
OTHER = "d4" * 32
OWN = "e5" * 32
NOW = 1_800_000_000
STATUS_TOPIC = f"meshcore/XYZ/{KEY.upper()}/status"
CONFIG_TOPIC = f"meshcore/XYZ/{KEY.upper()}/config"


def fixture(name: str) -> bytes:
    return (FIXTURES / name).read_bytes()


def changed(name: str, **changes) -> bytes:
    return json.dumps(json.loads(fixture(name)) | changes).encode()


@pytest.fixture(autouse=True)
def _fresh_counters():
    outbound_guard.reset_refusals()
    yield
    outbound_guard.reset_refusals()


@pytest.fixture
def events(monkeypatch):
    """Events that went to the browser."""
    sent: list[tuple[str, dict]] = []

    async def broadcast(event_type, data):
        sent.append((event_type, data))

    monkeypatch.setattr(service_module.ws_manager, "broadcast", broadcast)
    return sent


@pytest.fixture
async def service(test_db, events):
    async def own_keys():
        return {OWN}

    clock = SimpleNamespace(now=NOW)
    service = LanObserverService(clock=lambda: clock.now)
    service.test_clock = clock
    await service.start(own_keys)
    await service.add_observer(KEY, name="Attic", color=None, enabled=True)
    yield service
    await service.stop()


async def only_observer(service):
    [observer] = (await service.overview()).observers
    return observer


# ── reading a message ───────────────────────────────────────────────────


@pytest.mark.parametrize(
    ("topic", "prefix", "expected"),
    [
        (STATUS_TOPIC, "meshcore", (KEY, "status")),
        (CONFIG_TOPIC, "meshcore", (KEY, "config")),
        (f"home/mesh/{KEY}/status", "home/mesh", (KEY, "status")),
        (f"home/mesh/XYZ/{KEY}/status", "home/mesh", (KEY, "status")),
        (f"meshcore/XYZ/{KEY}/packets", "meshcore", (KEY, "packets")),
        (f"meshcore/XYZ/{KEY}/raw", "meshcore", None),
        (f"other/XYZ/{KEY}/status", "meshcore", None),
        (f"meshcore/a/b/{KEY}/status", "meshcore", None),
        ("meshcore/XYZ/nothex/status", "meshcore", None),
        (f"meshcore/XYZ/{KEY}0/status", "meshcore", None),
        ("meshcore", "meshcore", None),
        ("", "meshcore", None),
    ],
)
def test_topic(topic, prefix, expected):
    assert messages.parse_topic(topic, prefix) == expected


def test_subscriptions_without_packets():
    assert messages.subscriptions("meshcore", packets=False) == [
        "meshcore/+/status",
        "meshcore/+/+/status",
        "meshcore/+/config",
        "meshcore/+/+/config",
    ]


def test_status_fields():
    report = messages.read_status(fixture("status.json"), KEY)
    assert report.name == "Attic Observer"
    assert report.reported_at == 1798107330
    assert report.data.status == "online"
    assert report.data.battery_mv == 4012
    assert report.data.noise_floor == -112
    assert report.data.role == "repeater"
    assert report.data.mqtt_slots_up == 2


def test_config_keeps_a_fixed_list_without_owner_or_position():
    report = messages.read_config(fixture("config.json"), KEY)
    assert report.data.radio.freq == 869.618
    assert report.data.mqtt.tx == 2
    assert report.data.mqtt.slot_presets[:2] == ["dutchmeshcore-1", "custom"]
    kept = report.data.model_dump_json()
    for private in ("INVENTED OWNER", "b2b2", "12.34", "23.45", "gps", "owner"):
        assert private not in kept


@pytest.mark.parametrize(
    ("payload", "reason"),
    [
        (fixture("broken_not_json.txt"), "not_json"),
        (b"\xff\xfe\x00", "not_json"),
        (b"[]", "not_json"),
        (b"[" * 4000, "not_json"),
        (b'{"origin_id": NaN}', "not_json"),
        (changed("status.json", origin_id=OTHER), "wrong_origin"),
        (changed("status.json", origin_id=None), "wrong_origin"),
        (changed("status.json", origin_id=5), "wrong_origin"),
        (changed("status.json", status=7), "wrong_field"),
        (changed("status.json", model="x" * 500), "wrong_field"),
        (changed("status.json", origin=["x"]), "wrong_field"),
        (changed("status.json", stats=[1]), "wrong_field"),
        (changed("status.json", stats={"battery_mv": "4000"}), "wrong_field"),
        (changed("status.json", stats={"battery_mv": True}), "wrong_field"),
        (changed("status.json", stats={"battery_mv": 10**12}), "wrong_field"),
        (changed("status.json", junk="x" * 5000), "too_large"),
    ],
)
def test_broken_status_is_rejected(payload, reason):
    with pytest.raises(Rejected) as rejected:
        messages.read_status(payload, KEY)
    assert rejected.value.reason == reason


@pytest.mark.parametrize(
    ("changes", "reason"),
    [
        ({"radio": "fast"}, "wrong_field"),
        ({"mqtt": {"tx": "on"}}, "wrong_field"),
        ({"mqtt": {"slot_presets": ["custom"] * 50}}, "wrong_field"),
        ({"junk": "x" * 20_000}, "too_large"),
    ],
)
def test_broken_config_is_rejected(changes, reason):
    with pytest.raises(Rejected) as rejected:
        messages.read_config(changed("config.json", **changes), KEY)
    assert rejected.value.reason == reason


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        ("2026-12-24T10:15:30.000000+00:00", 1798107330),
        ("2026-12-24T10:15:30", 1798107330),
        ("2024-01-01T12:00:00.000000+00:00", None),  # the firmware had no clock
        ("1970-01-01T00:00:05+00:00", None),
        ("yesterday", None),
        (12, None),
        (None, None),
    ],
)
def test_reported_time(value, expected):
    assert messages.reported_time(value) == expected


# ── the handler ─────────────────────────────────────────────────────────


async def test_status_and_config_become_the_latest_snapshot(service, events):
    assert await service.handle(STATUS_TOPIC, fixture("status.json")) == "accepted"
    service.test_clock.now += 5
    assert await service.handle(CONFIG_TOPIC, fixture("config.json")) == "accepted"

    observer = await only_observer(service)
    assert observer.last_seen == NOW + 5
    assert observer.reported_name == "Attic Observer"
    assert observer.status.received_at == NOW
    assert observer.status.reported_at == 1798107330
    assert observer.status.data.battery_mv == 4012
    assert observer.config.received_at == NOW + 5
    assert observer.config.data.mqtt.tx == 2
    assert observer.accepted == 2

    await asyncio.sleep(0)
    types = {event_type for event_type, _ in events}
    assert types == {"lan_observer"}
    assert events[-1][1]["observer"]["public_key"] == KEY


async def test_only_listed_observers_are_read(service):
    topic = f"meshcore/XYZ/{OTHER}/status"
    # The payload is not even looked at: broken, and still only "not listed".
    assert await service.handle(topic, b"{broken") == "not_listed"
    overview = await service.overview()
    assert [o.public_key for o in overview.observers] == [KEY]
    assert [u.public_key for u in overview.unlisted] == [OTHER]
    assert overview.unlisted[0].last_seen == NOW


async def test_the_list_of_unlisted_nodes_is_bounded(service):
    for i in range(200):
        await service.handle(f"meshcore/XYZ/{i:064x}/status", b"{}")
    assert len((await service.overview()).unlisted) == service_module.MAX_UNLISTED


async def test_a_disabled_observer_is_not_read(service):
    await service.update_observer(KEY, enabled=False)
    assert await service.handle(STATUS_TOPIC, fixture("status.json")) == "disabled"
    assert (await only_observer(service)).status is None


async def test_our_own_radio_is_never_read(service):
    topic = f"meshcore/XYZ/{OWN}/status"
    assert await service.handle(topic, changed("status.json", origin_id=OWN)) == "own_radio"
    assert (await service.overview()).unlisted == []
    with pytest.raises(service_module.ObserverRefused) as refused:
        await service.add_observer(OWN.upper(), name="Me", color=None, enabled=True)
    assert refused.value.code == "own_radio"


async def test_a_listed_key_that_becomes_our_own_radio_is_refused(service):
    """Added while the radio was not connected yet, or the radio was swapped."""

    async def own_keys():
        return {KEY}

    await service.start(own_keys)
    assert await service.handle(STATUS_TOPIC, fixture("status.json")) == "own_radio"
    observer = await only_observer(service)
    assert observer.own_radio is True
    assert observer.status is None


async def test_the_topic_key_must_be_the_origin(service):
    payload = changed("status.json", origin_id=OTHER)
    assert await service.handle(STATUS_TOPIC, payload) == "wrong_origin"
    observer = await only_observer(service)
    assert observer.status is None
    assert observer.last_seen is None
    assert observer.rejected == {"wrong_origin": 1}


async def test_retained_messages_are_skipped(service):
    """The broker may have kept it for days: it says nothing about now."""
    assert await service.handle(STATUS_TOPIC, fixture("status.json"), retained=True) == "retained"
    assert (await only_observer(service)).last_seen is None


@pytest.mark.parametrize("name", ["packets_rx", "packets_tx", "neighbors", "filter"])
async def test_other_topics_are_not_used(service, name):
    """Packets and neighbours each have a switch, and both are off here."""
    kind = name.split("_")[0]
    outcome = await service.handle(f"meshcore/XYZ/{KEY}/{kind}", fixture(f"{name}.json"))
    assert outcome == "other_topic"
    assert (await only_observer(service)).last_seen is None


async def test_rate_limit_is_per_observer_and_recovers(service):
    await service.add_observer(OTHER, name="Second", color=None, enabled=True)
    payload = fixture("status.json")
    outcomes = [await service.handle(STATUS_TOPIC, payload) for _ in range(100)]
    assert outcomes[: service_module.RATE_BURST] == ["accepted"] * service_module.RATE_BURST
    assert set(outcomes[service_module.RATE_BURST :]) == {"rate_limited"}

    second = changed("status.json", origin_id=OTHER)
    assert await service.handle(f"meshcore/XYZ/{OTHER}/status", second) == "accepted"
    service.test_clock.now += 60
    assert await service.handle(STATUS_TOPIC, payload) == "accepted"


async def test_status_history_is_light_and_pruned(service):
    start = NOW
    for minute in range(0, 31):
        service.test_clock.now = start + minute * 60
        assert await service.handle(STATUS_TOPIC, fixture("status.json")) == "accepted"
    rows = await service.history(KEY, hours=24)
    assert 5 <= len(rows) <= 8  # not one per message
    assert rows[0].battery_mv == 4012
    assert rows == sorted(rows, key=lambda row: row.received_at)

    service.test_clock.now = start + 8 * 86400
    await service.handle(STATUS_TOPIC, fixture("status.json"))
    assert len(await service.history(KEY, hours=24 * 30)) == 1


async def test_deleting_an_observer_deletes_its_data(service, test_db):
    await service.handle(STATUS_TOPIC, fixture("status.json"))
    await service.delete_observer(KEY)
    async with test_db.readonly() as conn:
        for table in ("lan_observers", "lan_status_history"):
            async with conn.execute(f"SELECT COUNT(*) FROM {table}") as cursor:
                assert (await cursor.fetchone())[0] == 0
    assert await service.handle(STATUS_TOPIC, fixture("status.json")) == "not_listed"


async def test_the_list_survives_a_restart(service):
    await service.handle(STATUS_TOPIC, fixture("status.json"))
    again = LanObserverService(clock=lambda: NOW)
    await again.start(AsyncMock(return_value=set()))
    observer = await only_observer(again)
    assert (observer.name, observer.status.data.battery_mv) == ("Attic", 4012)
    await again.stop()


# ── never forward ───────────────────────────────────────────────────────


async def test_a_message_is_handled_inside_the_marker(service, monkeypatch):
    seen = []
    original = repository.LanObserverRepository.save_status

    async def spy(*args, **kwargs):
        seen.append(outbound_guard.is_handling_lan_data())
        return await original(*args, **kwargs)

    monkeypatch.setattr(repository.LanObserverRepository, "save_status", spy)
    await service.handle(STATUS_TOPIC, fixture("status.json"))
    assert seen == [True]
    assert outbound_guard.is_handling_lan_data() is False


async def test_a_refusal_is_caught_per_message(service, monkeypatch):
    """A bug that tries to send is refused, and the next message is read as usual."""
    original = repository.LanObserverRepository.save_status

    async def forward(*args, **kwargs):
        outbound_guard.check_outbound(outbound_guard.OutboundPath.MQTT_PUBLISH)

    monkeypatch.setattr(repository.LanObserverRepository, "save_status", forward)
    assert await service.handle(STATUS_TOPIC, fixture("status.json")) == "refused"
    monkeypatch.setattr(repository.LanObserverRepository, "save_status", original)
    assert await service.handle(STATUS_TOPIC, fixture("status.json")) == "accepted"
    assert (await service.overview()).refusals == {"mqtt_publish": 1}


async def test_an_unexpected_error_does_not_stop_the_reader_or_log_content(
    service, monkeypatch, caplog
):
    monkeypatch.setattr(
        repository.LanObserverRepository,
        "save_status",
        AsyncMock(side_effect=RuntimeError("Attic Observer 4012")),
    )
    assert await service.handle(STATUS_TOPIC, fixture("status.json")) == "error"
    assert "RuntimeError" in caplog.text
    assert "4012" not in caplog.text


async def test_contacts_messages_and_packets_stay_untouched(service, test_db):
    async def counts():
        found = {}
        async with test_db.readonly() as conn:
            async with conn.execute(
                "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'lan_%'"
            ) as cursor:
                tables = [row[0] for row in await cursor.fetchall()]
            for table in tables:
                async with conn.execute(f'SELECT * FROM "{table}"') as cursor:
                    found[table] = [tuple(row) for row in await cursor.fetchall()]
        return found

    before = await counts()
    for path in sorted(FIXTURES.iterdir()):
        kind = path.stem.split("_")[0]
        await service.handle(f"meshcore/XYZ/{KEY}/{kind}", path.read_bytes())
    assert (await only_observer(service)).accepted == 2
    assert await counts() == before


# ── the broker client ───────────────────────────────────────────────────


def test_the_client_can_only_subscribe():
    public = {name for name in dir(SubscribeOnlyClient) if not name.startswith("_")}
    assert public == {"messages", "subscribe"}


async def test_the_client_is_opened_without_a_last_will(monkeypatch):
    opened = {}

    class FakeClient:
        def __init__(self, **kwargs):
            opened.update(kwargs)

    monkeypatch.setattr(broker_module.aiomqtt, "Client", FakeClient)
    stored = repository.StoredSettings(
        enabled=True, broker_host="broker.lan", username="reader", password="pw"
    )
    SubscribeOnlyClient(stored, CountingQueue)
    assert "will" not in opened
    assert opened["hostname"] == "broker.lan"
    assert opened["max_queued_incoming_messages"] > 0
    assert opened["tls_context"] is None


@pytest.mark.parametrize("code", [128, 135, SimpleNamespace(value=135)])
async def test_a_refused_subscription_is_an_error(monkeypatch, code):
    """Else the page would say "connected" and nothing would ever arrive."""
    fake = SimpleNamespace(subscribe=AsyncMock(return_value=[code]))
    monkeypatch.setattr(broker_module.aiomqtt, "Client", lambda **kwargs: fake)
    client = SubscribeOnlyClient(repository.StoredSettings(broker_host="b"), CountingQueue)
    with pytest.raises(broker_module.SubscriptionRefused, match="does not allow"):
        await client.subscribe(["meshcore/+/status"])
    fake.subscribe.return_value = [1]
    await client.subscribe(["meshcore/+/status"])


def test_a_full_queue_counts_instead_of_logging():
    queue = CountingQueue(maxsize=1)
    for item in range(3):
        queue.put_nowait(item)
    assert queue.qsize() == 1
    assert queue.dropped == 2


class FakeBroker:
    """Stands in for SubscribeOnlyClient: gives its messages, then stays connected."""

    opened: list["FakeBroker"] = []
    to_send: list[SimpleNamespace] = []
    error: Exception | None = None

    def __init__(self, settings, queue_type):
        self.settings = settings
        self.topics: list[str] = []
        FakeBroker.opened.append(self)

    async def __aenter__(self):
        if FakeBroker.error:
            raise FakeBroker.error
        return self

    async def __aexit__(self, *exc):
        return None

    async def subscribe(self, topics):
        self.topics = topics

    async def messages(self):
        for message in FakeBroker.to_send:
            yield message
        await asyncio.Event().wait()


@pytest.fixture
def fake_broker(monkeypatch):
    FakeBroker.opened, FakeBroker.to_send, FakeBroker.error = [], [], None
    monkeypatch.setattr(service_module, "SubscribeOnlyClient", FakeBroker)
    monkeypatch.setattr(service_module, "_loop_has_no_mqtt", lambda: False)
    return FakeBroker


async def wait_for(condition):
    async with asyncio.timeout(5):
        while not condition():
            await asyncio.sleep(0.01)


async def test_off_by_default(service, fake_broker):
    overview = await service.overview()
    assert overview.settings.enabled is False
    assert overview.link.state == "off"
    await asyncio.sleep(0.02)
    assert fake_broker.opened == []


async def test_the_reader_connects_reads_and_stops(service, fake_broker):
    fake_broker.to_send = [
        SimpleNamespace(topic=STATUS_TOPIC, payload=b"{broken", retain=False),
        SimpleNamespace(topic=STATUS_TOPIC, payload=fixture("status.json"), retain=False),
    ]
    await service.save_settings(LanObserverSettingsUpdate(enabled=True, broker_host="broker.lan"))
    await wait_for(lambda: service.link().state == "connected" and service.last_message_at)
    assert fake_broker.opened[0].topics == messages.subscriptions("meshcore", packets=False)
    observer = await only_observer(service)
    assert (observer.accepted, observer.rejected) == (1, {"not_json": 1})
    # The task that lives on is not marked: only each message is.
    assert outbound_guard.is_handling_lan_data() is False

    await service.save_settings(LanObserverSettingsUpdate(enabled=False, broker_host="broker.lan"))
    assert service.link().state == "off"
    assert len(fake_broker.opened) == 1


async def test_a_failed_connection_shows_the_error_and_is_tried_again(
    service, fake_broker, monkeypatch
):
    monkeypatch.setattr(service_module, "BACKOFF_MIN", 0.01)
    fake_broker.error = OSError("connection refused")
    await service.save_settings(LanObserverSettingsUpdate(enabled=True, broker_host="broker.lan"))
    await wait_for(lambda: len(fake_broker.opened) >= 3)
    link = service.link()
    assert (link.state, link.error) == ("error", "connection refused")
    fake_broker.error = None
    await wait_for(lambda: service.link().state == "connected")
    assert service.link().error is None


async def test_a_windows_event_loop_without_mqtt_is_named(service, fake_broker, monkeypatch):
    monkeypatch.setattr(service_module, "_loop_has_no_mqtt", lambda: True)
    fake_broker.error = NotImplementedError()
    await service.save_settings(LanObserverSettingsUpdate(enabled=True, broker_host="broker.lan"))
    await wait_for(lambda: service.link().state == "error")
    assert service.link().error_code == "event_loop"


# ── settings and API ────────────────────────────────────────────────────


@pytest.fixture
async def api(service, fake_broker, monkeypatch):
    from app.main import app
    from app.routers import lan_observers

    monkeypatch.setattr(lan_observers, "lan_observer_service", service)
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        yield client


SETTINGS = {
    "enabled": True,
    "broker_host": "broker.lan",
    "broker_port": 1883,
    "username": "reader",
    "password": "s3cret-pw",
}


async def test_the_password_is_never_returned(api):
    saved = await api.put("/api/lan-observers/settings", json=SETTINGS)
    assert saved.status_code == 200
    assert saved.json()["settings"]["password_set"] is True
    read = await api.get("/api/lan-observers")
    assert "s3cret-pw" not in saved.text + read.text
    assert "s3cret-pw" not in repr(await repository.LanObserverRepository.get_settings())


async def test_leaving_the_password_out_keeps_it_for_the_same_broker_only(api, service):
    await api.put("/api/lan-observers/settings", json=SETTINGS)
    without = {k: v for k, v in SETTINGS.items() if k != "password"}

    async def stored():
        return (await repository.LanObserverRepository.get_settings()).password

    await api.put("/api/lan-observers/settings", json=without | {"username": "other"})
    assert await stored() == "s3cret-pw"
    # A changed address must not get the password of the old one.
    await api.put("/api/lan-observers/settings", json=without | {"broker_host": "evil.lan"})
    assert await stored() == ""
    await api.put("/api/lan-observers/settings", json=SETTINGS)
    await api.put("/api/lan-observers/settings", json=without | {"password": ""})
    assert await stored() == ""


@pytest.mark.parametrize(
    ("before", "after", "kept"),
    [
        ({"use_tls": False}, {"use_tls": True}, True),
        ({"use_tls": True}, {"use_tls": False}, False),
        ({"use_tls": True}, {"use_tls": True, "tls_insecure": True}, False),
        ({"use_tls": True, "tls_insecure": True}, {"use_tls": True}, True),
        ({}, {"broker_port": 1884}, False),
    ],
)
async def test_a_stored_password_is_not_used_with_less_protection(api, before, after, kept):
    await api.put("/api/lan-observers/settings", json=SETTINGS | before)
    without = {k: v for k, v in SETTINGS.items() if k != "password"}
    saved = await api.put("/api/lan-observers/settings", json=without | after)
    assert saved.json()["settings"]["password_set"] is kept


@pytest.mark.parametrize(
    "change",
    [
        {"broker_host": ""},
        {"broker_host": "mqtt://broker.lan"},
        {"broker_host": "broker lan"},
        {"broker_port": 0},
        {"broker_port": 70000},
        {"transport": "carrier-pigeon"},
        {"topic_prefix": "mesh/+/x"},
        {"topic_prefix": "#"},
        {"topic_prefix": "/"},
        {"history_days": 0},
        {"unknown": 1},
    ],
)
async def test_bad_settings_are_refused(api, change):
    response = await api.put("/api/lan-observers/settings", json=SETTINGS | change)
    assert response.status_code == 422
    assert "s3cret-pw" not in response.text


async def test_observers_over_the_api(api):
    new = {"public_key": OTHER.upper(), "name": "Shed", "color": "#22aa55"}
    created = await api.post("/api/lan-observers/observers", json=new)
    assert created.status_code == 200
    assert created.json()["public_key"] == OTHER
    again = await api.post("/api/lan-observers/observers", json=new)
    assert (again.status_code, again.json()["code"]) == (409, "already_listed")
    own = await api.post("/api/lan-observers/observers", json=new | {"public_key": OWN})
    assert (own.status_code, own.json()["code"]) == (400, "own_radio")
    for bad in ({"public_key": "xyz"}, {"name": ""}, {"name": "x" * 200}, {"color": "red"}):
        response = await api.post("/api/lan-observers/observers", json=new | bad)
        assert response.status_code == 422

    path = f"/api/lan-observers/observers/{OTHER}"
    renamed = await api.patch(path, json={"name": "Garage", "color": None})
    assert (renamed.json()["name"], renamed.json()["color"]) == ("Garage", None)
    assert renamed.json()["enabled"] is True
    assert (await api.patch(path, json={"name": None})).status_code == 422
    assert (await api.get(f"{path}/history")).json() == []
    assert (await api.delete(path)).status_code == 200
    for method in ("patch", "delete"):
        kwargs = {"json": {"name": "x"}} if method == "patch" else {}
        assert (await getattr(api, method)(path, **kwargs)).status_code == 404
    assert (await api.get(f"{path}/history")).status_code == 404


async def test_the_list_is_capped(service, monkeypatch):
    monkeypatch.setattr(service_module, "MAX_OBSERVERS", 1)
    with pytest.raises(service_module.ObserverRefused) as refused:
        await service.add_observer(OTHER, name="Shed", color=None, enabled=True)
    assert refused.value.code == "too_many"


def test_the_app_uses_one_service():
    from app.routers import lan_observers

    assert lan_observers.lan_observer_service is lan_observer_service
