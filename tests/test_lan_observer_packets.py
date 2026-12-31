"""LAN observers phase C: the packets they report.

Messages are built like the DMC observer firmware does
(``MQTTPayloadBuilder::buildPacketMessage``), with invented keys and packets, and
fed straight into the handler. No broker, no radio.
"""

import asyncio
import json
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest

from app import outbound_guard
from app.lan_observer import messages, repository
from app.lan_observer import service as service_module
from app.lan_observer.messages import Rejected
from app.lan_observer.models import LanObserverSettingsUpdate
from app.lan_observer.service import LanObserverService
from app.repository import RawPacketRepository
from app.repository.raw_packets import payload_hash_for

FIXTURES = Path(__file__).parent / "fixtures" / "lan_observer"
KEY = "a1" * 32
OTHER = "d4" * 32
OWN = "e5" * 32
NOW = 1_800_000_000
PATH = ["b1", "b2"]


def raw_packet(n: int = 0, path: list[str] = PATH, payload_type: int = 5) -> bytes:
    header = (payload_type << 2) | 1  # flood
    return bytes([header, len(path)]) + bytes.fromhex("".join(path)) + b"\xc3" + n.to_bytes(8)


def packet_message(raw: bytes, key: str = KEY, direction: str = "rx", **changes) -> dict:
    message = {
        "origin": "Attic Observer",
        "origin_id": key.upper(),
        "timestamp": "2026-12-24T10:15:32.000000",
        "type": "PACKET",
        "direction": direction,
        "raw": raw.hex().upper(),
        "hash": payload_hash_for(raw)[:8].hex().upper(),
    }
    if direction == "rx":
        message |= {"SNR": "7.5", "RSSI": "-88", "score": "900"}
    return message | changes


def encoded(message: dict) -> bytes:
    return json.dumps({k: v for k, v in message.items() if v is not None}).encode()


def topic(key: str = KEY) -> str:
    return f"meshcore/XYZ/{key.upper()}/packets"


@pytest.fixture(autouse=True)
def _fresh_counters():
    outbound_guard.reset_refusals()
    yield
    outbound_guard.reset_refusals()


@pytest.fixture
def events(monkeypatch):
    sent: list[tuple[str, dict]] = []

    async def broadcast(event_type, data):
        sent.append((event_type, data))

    monkeypatch.setattr(service_module.ws_manager, "broadcast", broadcast)
    return sent


@pytest.fixture
async def service(test_db, events, monkeypatch):
    """Reads packets, without a broker: the connection task does nothing."""

    async def no_reader(self, settings):
        await asyncio.Event().wait()

    monkeypatch.setattr(LanObserverService, "_read", no_reader)
    clock = SimpleNamespace(now=NOW)
    calls = SimpleNamespace(own_keys=0, own={OWN})

    async def own_keys():
        calls.own_keys += 1
        return calls.own

    service = LanObserverService(clock=lambda: clock.now)
    service.test_clock, service.test_calls = clock, calls
    await service.start(own_keys)
    await service.add_observer(KEY, name="Attic", color=None, enabled=True)
    await configure(service)
    events.clear()
    yield service
    await service.stop()


async def configure(service, **changes):
    fields = {"enabled": True, "broker_host": "broker.lan", "read_packets": True} | changes
    await service.save_settings(LanObserverSettingsUpdate(**fields))


async def send(service, raw: bytes, key: str = KEY, direction: str = "rx", **changes) -> str:
    return await service.handle(topic(key), encoded(packet_message(raw, key, direction, **changes)))


async def flush(service) -> None:
    """Write the batch, and let the event it starts go out."""
    await service.flush()
    await asyncio.sleep(0.01)


async def stored(service) -> list:
    return (await service.packets()).packets


async def observer(service, key: str = KEY):
    return next(o for o in (await service.overview()).observers if o.public_key == key)


async def count(test_db, table: str) -> int:
    async with test_db.readonly() as conn:
        async with conn.execute(f"SELECT COUNT(*) FROM {table}") as cursor:
            return (await cursor.fetchone())[0]


# ── reading a message ───────────────────────────────────────────────────


def test_a_received_packet():
    raw = raw_packet(1)
    report = messages.read_packet(encoded(packet_message(raw)), KEY)
    assert (report.direction, report.snr, report.rssi, report.score) == ("rx", 7.5, -88, 900)
    assert report.packet_hash == payload_hash_for(raw)
    assert report.head + report.payload == raw
    assert report.payload_type == 5
    assert report.reported_at == 1798107332


def test_a_sent_packet_has_no_signal():
    message = packet_message(raw_packet(), direction="tx", SNR="1.0", RSSI="-1", score="1")
    report = messages.read_packet(encoded(message), KEY)
    assert (report.direction, report.snr, report.rssi, report.score) == ("tx", None, None, None)


@pytest.mark.parametrize("name", ["packets_rx", "packets_tx"])
def test_the_fixtures(name):
    report = messages.read_packet((FIXTURES / f"{name}.json").read_bytes(), KEY)
    assert name.endswith(report.direction)


@pytest.mark.parametrize("text, value", [("-112", -112), ("0", 0), ("31250", 31250), (None, None)])
def test_the_frequency_error(text, value):
    message = packet_message(raw_packet(), freq_error=text)
    assert messages.read_packet(encoded(message), KEY).freq_error == value
    assert messages.read_packet(encoded(message | {"direction": "tx"}), KEY).freq_error is None


async def test_the_frequency_error_is_kept_and_unknown_is_not_zero(service):
    for n, value in enumerate(["-112", "0", None]):
        await send(service, raw_packet(n), freq_error=value)
    await flush(service)
    assert [packet.freq_error for packet in await stored(service)] == [None, 0, -112]


def test_missing_signal_values_stay_unknown():
    message = packet_message(raw_packet(), SNR=None, RSSI=None, score=None)
    report = messages.read_packet(encoded(message), KEY)
    assert (report.snr, report.rssi, report.score) == (None, None, None)


@pytest.mark.parametrize("payload_type", range(16))
def test_the_hash_is_the_one_our_own_packets_have(payload_type):
    """A trace also hashes its path byte; every type must match ``raw_packets``."""
    raw = raw_packet(7, payload_type=payload_type)
    report = messages.read_packet(encoded(packet_message(raw)), KEY)
    assert report.packet_hash == payload_hash_for(raw)


@pytest.mark.parametrize(
    ("changes", "reason"),
    [
        ({"hash": "00" * 8}, "wrong_hash"),
        ({"hash": None}, "wrong_hash"),
        ({"hash": 5}, "wrong_hash"),
        ({"raw": "zz"}, "bad_packet"),
        ({"raw": ""}, "bad_packet"),
        ({"raw": None}, "bad_packet"),
        ({"raw": 17}, "bad_packet"),
        ({"raw": "15 01 b1 c3"}, "bad_packet"),
        ({"raw": "15c0c3"}, "bad_packet"),  # reserved path mode
        ({"raw": "1505b1"}, "bad_packet"),  # shorter than its path
        ({"raw": "1500" + "c3" * 254}, "bad_packet"),  # longer than a radio frame
        ({"direction": "both"}, "wrong_field"),
        ({"direction": None}, "wrong_field"),
        ({"type": "RAW"}, "wrong_field"),
        ({"SNR": "loud"}, "wrong_field"),
        ({"SNR": "nan"}, "wrong_field"),
        ({"RSSI": "-9999"}, "wrong_field"),
        ({"RSSI": "-88.5"}, "wrong_field"),
        ({"RSSI": ["-88"]}, "wrong_field"),
        ({"freq_error": -112}, "wrong_field"),
        ({"freq_error": "-112.5"}, "wrong_field"),
        ({"freq_error": "-2147483648"}, "wrong_field"),
        ({"freq_error": "250001"}, "wrong_field"),
        ({"origin_id": OTHER}, "wrong_origin"),
        ({"padding": "x" * 5000}, "too_large"),
    ],
)
def test_a_broken_message_is_refused(changes, reason):
    with pytest.raises(Rejected) as refused:
        messages.read_packet(encoded(packet_message(raw_packet()) | changes), KEY)
    assert refused.value.reason == reason


def test_packets_are_only_subscribed_when_asked():
    assert not any("packets" in t for t in messages.subscriptions("meshcore", packets=False))
    assert messages.subscriptions("meshcore", packets=True)[-2:] == [
        "meshcore/+/packets",
        "meshcore/+/+/packets",
    ]


# ── storing ─────────────────────────────────────────────────────────────


async def test_a_packet_is_stored_with_the_bytes_as_reported(service, events):
    raw = raw_packet(1)
    assert await send(service, raw) == "accepted"
    await flush(service)
    [row] = await stored(service)
    assert row.data == raw.hex()
    assert row.hash == payload_hash_for(raw).hex()
    assert (row.public_key, row.direction, row.snr, row.rssi) == (KEY, "rx", 7.5, -88)
    assert (row.received_at, row.reported_at) == (NOW, 1798107332)
    [(event, data)] = events
    assert event == "lan_packets"
    assert data == {"receptions": [row.model_dump(mode="json")], "more": 0}
    seen = await observer(service)
    assert (seen.last_seen, seen.accepted, seen.packets) == (NOW, 1, 1)


async def test_one_packet_reported_by_two_observers_over_two_paths(service, test_db):
    await service.add_observer(OTHER, name="Shed", color=None, enabled=True)
    first, second = raw_packet(1, ["b1"]), raw_packet(1, ["b1", "b2", "b3"])
    await send(service, first)
    await send(service, second, OTHER)
    await send(service, second, OTHER, direction="tx")
    await flush(service)
    assert [(r.public_key, r.direction, r.data) for r in await stored(service)] == [
        (OTHER, "tx", second.hex()),
        (OTHER, "rx", second.hex()),
        (KEY, "rx", first.hex()),
    ]
    assert await count(test_db, "lan_packets") == 1


async def test_a_repeated_report_is_stored_and_shown_once(service, events):
    for _ in range(2):  # within one batch, and again in a later one
        await send(service, raw_packet(1))
        await send(service, raw_packet(1))
        await flush(service)
    assert len(await stored(service)) == 1
    assert [len(data["receptions"]) for _, data in events] == [1]


async def test_packets_are_not_read_unless_turned_on(service):
    await configure(service, read_packets=False)
    assert await send(service, raw_packet()) == "other_topic"
    await flush(service)
    assert await stored(service) == []


async def test_a_wrong_hash_is_counted(service):
    assert await send(service, raw_packet(), hash="00" * 8) == "wrong_hash"
    assert (await observer(service)).rejected == {"wrong_hash": 1}


async def test_packets_have_their_own_rate_limit(service):
    burst = service_module.PACKET_RATE_BURST
    outcomes = [await send(service, raw_packet(n)) for n in range(burst + 5)]
    assert outcomes == ["accepted"] * burst + ["rate_limited"] * 5
    status = (FIXTURES / "status.json").read_bytes()
    assert await service.handle(f"meshcore/{KEY}/status", status) == "accepted"
    service.test_clock.now += 1
    outcomes = [await send(service, raw_packet(1000 + n)) for n in range(20)]
    assert outcomes.count("accepted") == service_module.PACKET_RATE_PER_SECOND


async def test_our_own_radio_is_looked_up_once_in_a_while(service):
    service.test_calls.own_keys = 0
    for n in range(20):
        await send(service, raw_packet(n))
    assert service.test_calls.own_keys == 1
    service.test_calls.own = {KEY}
    service.test_clock.now += service_module.OWN_KEYS_SECONDS
    assert await send(service, raw_packet(50)) == "own_radio"


async def test_a_full_buffer_drops_and_counts(service, monkeypatch):
    monkeypatch.setattr(service_module, "MAX_PENDING", 3)
    monkeypatch.setattr(service_module, "WRITE_ROWS", 1000)
    outcomes = [await send(service, raw_packet(n)) for n in range(5)]
    assert outcomes == ["accepted"] * 3 + ["buffer_full"] * 2
    await flush(service)
    assert len(await stored(service)) == 3
    assert (await observer(service)).rejected == {"buffer_full": 2}


async def test_the_writer_writes_by_itself(service, events, monkeypatch):
    monkeypatch.setattr(service_module, "WRITE_SECONDS", 0.01)
    await send(service, raw_packet())
    for _ in range(200):
        if events:
            break
        await asyncio.sleep(0.01)
    assert len(await stored(service)) == 1


async def test_enough_rows_are_written_at_once(service, events, monkeypatch):
    monkeypatch.setattr(service_module, "WRITE_SECONDS", 60)
    monkeypatch.setattr(service_module, "WRITE_ROWS", 5)
    for n in range(5):
        await send(service, raw_packet(n))
    for _ in range(200):
        if events:
            break
        await asyncio.sleep(0.01)
    assert len(await stored(service)) == 5


async def test_stopping_writes_what_is_waiting(service):
    await send(service, raw_packet())
    await service.stop()
    assert len(await stored(service)) == 1


async def test_a_batch_is_written_inside_the_marker_the_writer_itself_is_not(service, monkeypatch):
    seen = []
    save = repository.LanObserverRepository.save_packets

    async def spy(*args, **kwargs):
        seen.append(outbound_guard.is_handling_lan_data())
        return await save(*args, **kwargs)

    monkeypatch.setattr(repository.LanObserverRepository, "save_packets", staticmethod(spy))
    await send(service, raw_packet())
    await flush(service)
    assert seen == [True]
    assert not outbound_guard.is_handling_lan_data()


async def test_a_failed_batch_is_counted_and_the_next_one_works(service, monkeypatch, caplog):
    async def broken(*args, **kwargs):
        raise RuntimeError("SECRET packet bytes")

    with monkeypatch.context() as patch:
        patch.setattr(repository.LanObserverRepository, "save_packets", staticmethod(broken))
        await send(service, raw_packet(1))
        await flush(service)
    assert (await observer(service)).rejected == {"error": 1}
    assert "SECRET" not in caplog.text
    await send(service, raw_packet(2))
    await flush(service)
    assert len(await stored(service)) == 1


async def test_a_busy_batch_sends_a_limited_event(service, events, monkeypatch):
    monkeypatch.setattr(service_module, "MAX_EVENT_ROWS", 4)
    for n in range(10):
        await send(service, raw_packet(n))
    await flush(service)
    [(_, data)] = events
    assert (len(data["receptions"]), data["more"]) == (4, 6)
    newest = [row.id for row in await stored(service)][:4]
    assert [row["id"] for row in data["receptions"]] == newest[::-1]


async def test_a_burst_is_written_in_pieces_with_one_event(service, events, monkeypatch):
    monkeypatch.setattr(service_module, "WRITE_ROWS", 4)
    sizes = []
    save = repository.LanObserverRepository.save_packets

    async def spy(batch, own):
        sizes.append(len(batch))
        return await save(batch, own)

    monkeypatch.setattr(repository.LanObserverRepository, "save_packets", staticmethod(spy))
    async with service._storing:  # the writer waits while the burst comes in
        for n in range(10):
            await send(service, raw_packet(n))
    await flush(service)
    assert sizes == [4, 4, 2]
    assert [len(data["receptions"]) for _, data in events] == [10]


async def test_deleting_an_observer_takes_its_packets_and_what_is_waiting(service, test_db):
    await service.add_observer(OTHER, name="Shed", color=None, enabled=True)
    await send(service, raw_packet(1))
    await send(service, raw_packet(1), OTHER)
    await send(service, raw_packet(2))
    await flush(service)
    await send(service, raw_packet(3))
    await service.delete_observer(KEY)
    await flush(service)
    assert [r.public_key for r in await stored(service)] == [OTHER]
    assert await count(test_db, "lan_packets") == 1


async def test_own_tables_stay_untouched(service, test_db):
    raw = raw_packet(1)
    own_id, _ = await RawPacketRepository.create(raw, NOW)
    tables = ("raw_packets", "packet_receptions", "messages", "contacts")
    before = [await count(test_db, table) for table in tables]
    await send(service, raw)
    await send(service, raw_packet(2))
    await flush(service)
    assert [await count(test_db, table) for table in tables] == before
    # An observer that was first does not make our own reception a duplicate.
    assert (await RawPacketRepository.create(raw_packet(2), NOW))[1] is True
    assert (await RawPacketRepository.create(raw, NOW)) == (own_id, False)


# ── how long it stays ───────────────────────────────────────────────────


async def test_old_packets_go(service, test_db):
    await configure(service, packet_days=2)
    await send(service, raw_packet(1))
    await flush(service)
    service.test_clock.now += 86400
    await send(service, raw_packet(1), direction="tx")
    await send(service, raw_packet(2))
    await flush(service)
    service.test_clock.now += 86400 + 1
    await service.prune()
    assert [(r.direction, r.data) for r in await stored(service)] == [
        ("rx", raw_packet(2).hex()),
        ("tx", raw_packet(1).hex()),
    ]
    assert await count(test_db, "lan_packets") == 2
    service.test_clock.now += 86400
    await service.prune()
    assert await count(test_db, "lan_packets") == await count(test_db, "lan_receptions") == 0


async def test_at_most_so_many_rows(service, test_db, monkeypatch):
    monkeypatch.setattr(repository, "PRUNE_CHUNK", 7)  # several rounds
    await configure(service, packet_max_rows=1000)
    service._settings = service_module.replace(service._settings, packet_max_rows=10)
    for n in range(40):
        await send(service, raw_packet(n))
    await flush(service)
    await service.prune()
    assert [r.data for r in await stored(service)] == [
        raw_packet(n).hex() for n in range(39, 29, -1)
    ]
    assert await count(test_db, "lan_packets") == 10


async def test_a_lower_limit_works_at_once_and_does_not_connect_again(service):
    for n in range(3):
        await send(service, raw_packet(n))
    await flush(service)
    task = service._task
    service.test_clock.now += 2 * 86400
    await configure(service, packet_days=1)
    assert await stored(service) == []
    assert service._task is task
    await configure(service, read_packets=False)
    assert service._task is not task  # another subscription


# ── the API ─────────────────────────────────────────────────────────────


@pytest.fixture
async def api(service, monkeypatch):
    from app.main import app
    from app.routers import lan_observers

    monkeypatch.setattr(lan_observers, "lan_observer_service", service)
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        yield client


async def test_paging_back(api, service):
    for n in range(5):
        service.test_clock.now += 10
        await send(service, raw_packet(n))
    await flush(service)
    url = "/api/lan-observers/packets"
    first = (await api.get(url, params={"limit": 2})).json()
    assert [p["data"] for p in first["packets"]] == [raw_packet(n).hex() for n in (4, 3)]
    rest = await api.get(url, params={"limit": 3, "before_id": first["next_cursor"]})
    assert [p["data"] for p in rest.json()["packets"]] == [raw_packet(n).hex() for n in (2, 1, 0)]
    window = {"after_ts": NOW + 20, "before_ts": NOW + 30}
    inside = (await api.get(url, params=window)).json()
    assert [p["data"] for p in inside["packets"]] == [raw_packet(n).hex() for n in (2, 1)]
    assert inside["next_cursor"] is None
    assert (await api.get(url, params={"limit": 5000})).status_code == 422


async def test_also_reported_by(api, service):
    await service.add_observer(OTHER, name="Shed", color=None, enabled=True)
    await send(service, raw_packet(1, ["b1"]))
    await send(service, raw_packet(1, ["b1", "b2"]), OTHER)
    await send(service, raw_packet(2))
    await flush(service)
    ours = raw_packet(1, [])  # the same packet, heard directly
    found = await api.post("/api/lan-observers/lookup", json={"data": ours.hex()})
    assert [(p["public_key"], p["data"]) for p in found.json()] == [
        (KEY, raw_packet(1, ["b1"]).hex()),
        (OTHER, raw_packet(1, ["b1", "b2"]).hex()),
    ]
    for unknown in (raw_packet(99).hex(), "15"):
        answer = await api.post("/api/lan-observers/lookup", json={"data": unknown})
        assert answer.json() == []
    for bad in ("zz", "", "15" * 300):
        answer = await api.post("/api/lan-observers/lookup", json={"data": bad})
        assert answer.status_code == 422


async def test_known_packets_answer_for_our_own_radio_only(api, service):
    ours, theirs = raw_packet(1), raw_packet(2)
    own_id, _ = await RawPacketRepository.create(ours, NOW)
    await send(service, theirs)
    await flush(service)
    hashes = [payload_hash_for(raw).hex() for raw in (ours, theirs)]
    answer = await api.post("/api/packets/known", json={"hashes": hashes})
    assert answer.json() == {"known": {hashes[0]: own_id}}
    assert (await api.post("/api/packets/known", json={"hashes": []})).json() == {"known": {}}


async def test_known_packets_is_capped_and_wants_whole_hashes(api):
    from app.routers.packets import KNOWN_HASHES_MAX

    many = [f"{n:064x}" for n in range(KNOWN_HASHES_MAX + 1)]
    assert (await api.post("/api/packets/known", json={"hashes": many})).status_code == 422
    assert (await api.post("/api/packets/known", json={"hashes": many[:-1]})).status_code == 200
    for bad in ("ab", "z" * 64, "%" * 64):
        answer = await api.post("/api/packets/known", json={"hashes": [bad]})
        assert answer.status_code == 422
