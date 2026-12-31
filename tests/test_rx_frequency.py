"""The frequency error of own packets: the frames, the question on connect, and where it goes.

The frames in the fixture are made by the header of the companion firmware itself.
"""

import ast
import asyncio
import json
from pathlib import Path
from types import SimpleNamespace

import pytest
from meshcore import EventType, MeshCore

from app.companion_bridge import commands as bridge_commands
from app.companion_bridge import frames as bridge_frames
from app.companion_bridge.server import CompanionBridge
from app.event_handlers import on_rx_log_data
from app.fanout.mqtt_community import _prepare_community_packet
from app.radio import radio_manager
from app.rx_log_frames import ASK, STOP, PacketParts, granted
from app.services import rx_frequency
from app.services.radio_commands import refresh_self_info
from app.services.relay_reception import RelayFrequency, relay_frequency
from tests.source_scan import app_modules, last_name

FIRMWARE = json.loads(
    (Path(__file__).parent / "fixtures" / "rx_log_frames.json").read_text(encoding="utf-8")
)
ANSWERS = {name: bytes.fromhex(frame) for name, frame in FIRMWARE["answers"].items()}
SELF_INFO = bytes([5, 1, 22, 22]) + b"\xaa" * 32 + bytes(8) + bytes(4) + bytes(10) + b"Node"


def frames_of(packet: dict, kind: str) -> list[bytes]:
    return [bytes.fromhex(frame) for frame in packet[kind]]


# ── the frames ──────────────────────────────────────────────────────────────


@pytest.mark.parametrize("packet", FIRMWARE["packets"], ids=lambda p: str(len(p["raw"]) // 2))
@pytest.mark.parametrize("kind", ["measured", "timed"])
def test_a_packet_of_the_firmware(packet, kind):
    parts = PacketParts()
    *before, last = [parts.feed(frame) for frame in frames_of(packet, kind)]
    assert before == [None] * len(before)
    assert last is not None and last.data.hex() == packet["raw"]
    assert last.freq_error == (packet["freq_error"] if kind == "measured" else None)
    if packet["ordinary"]:  # what firmware that was not asked sends for it
        assert last.as_rx_log() == frames_of(packet, "ordinary")[0]


def test_the_answers():
    assert {name: granted(frame) for name, frame in ANSWERS.items()} == {
        "measures": 7,
        "cannot_measure": 3,
        "stopped": 0,
    }
    # An error, the ordinary stats, too short, and a layout of later.
    for other in ("0106", "1800" + "00" * 9, "18d101", "", "88"):
        assert granted(bytes.fromhex(other)) is None
    assert granted(bytes.fromhex("18d10207")) == 0


LONG = next(p for p in FIRMWARE["packets"] if len(p["measured"]) == 2)


def test_a_lost_part_loses_only_that_packet():
    first, second = frames_of(LONG, "measured")
    whole = next(p for p in FIRMWARE["packets"] if len(p["measured"]) == 1)
    parts = PacketParts()
    assert parts.feed(second) is None  # its start never came
    assert parts.feed(first) is None  # its end never comes
    assert parts.feed(frames_of(whole, "measured")[0]) is not None
    assert parts.feed(second) is None
    assert [parts.feed(first), parts.feed(second)][1] is not None


@pytest.mark.parametrize("size", [1, 5, 13, 14])
def test_a_frame_without_bytes_of_the_packet(size):
    assert PacketParts().feed(frames_of(LONG, "measured")[0][:size]) is None


# ── the question ────────────────────────────────────────────────────────────


class Radio:
    """A companion on the other end of the real meshcore library."""

    def __init__(self, measures: bool | None) -> None:
        self.measures = measures  # None: firmware without the question
        self.wants = 0
        self.asked: list[bytes] = []
        self.reader = None

    async def connect(self):
        return "radio"

    async def disconnect(self):
        pass

    def set_reader(self, reader) -> None:
        self.reader = reader

    def set_disconnect_callback(self, callback) -> None:
        pass

    async def push(self, frame: bytes) -> None:
        await self.reader.handle_rx(bytearray(frame))

    async def send(self, data) -> None:
        data = bytes(data)
        if data[0] == 1:  # CMD_APP_START
            self.wants = 0
            await self.push(SELF_INFO)
        elif data[:2] == b"\x38\xd1":
            self.asked.append(data)
            if self.measures is None:
                await self.push(b"\x01\x06")
                return
            self.wants = data[2] & (7 if self.measures else 3)
            name = {7: "measures", 3: "cannot_measure", 0: "stopped"}[self.wants]
            await self.push(ANSWERS[name])

    async def hears(self, packet: dict) -> None:
        kind = {7: "measured", 3: "timed", 0: "ordinary"}[self.wants]
        for frame in frames_of(packet, kind):
            await self.push(frame)


class Link:
    """The app's side: what ``on_rx_log_data`` hands to the packet processor."""

    def __init__(self, radio: Radio, monkeypatch) -> None:
        self.radio = radio
        self.mc = MeshCore(radio)
        self.got: list[tuple[str, int | None]] = []

        async def process(raw_bytes, snr, rssi, freq_error):
            self.got.append((raw_bytes.hex(), freq_error))
            return {}

        monkeypatch.setattr("app.event_handlers.process_raw_packet", process)

    async def __aenter__(self) -> "Link":
        rx_frequency._waiting.clear()
        await self.mc.dispatcher.start()
        self.mc.subscribe(EventType.RX_LOG_DATA, on_rx_log_data)
        await self.mc.commands.send_appstart()
        return self

    async def __aexit__(self, *_exc) -> None:
        await self.mc.dispatcher.stop()

    async def hears(self, packet: dict) -> list[tuple[str, int | None]]:
        self.got.clear()
        await self.radio.hears(packet)
        for _ in range(100):
            if self.got:
                break
            await asyncio.sleep(0.01)
        return list(self.got)


async def test_every_packet_arrives_once_with_its_frequency(monkeypatch):
    async with Link(Radio(measures=True), monkeypatch) as link:
        assert await rx_frequency.ask_on_connect(link.mc) is True
        for packet in FIRMWARE["packets"][2:]:  # one or two bytes are no packet to the library
            assert await link.hears(packet) == [(packet["raw"], packet["freq_error"])]
        assert not rx_frequency._waiting


@pytest.mark.parametrize("measures, asked", [(None, [ASK]), (False, [ASK, STOP])])
async def test_a_radio_that_does_not_measure_goes_on_as_before(monkeypatch, measures, asked):
    async with Link(Radio(measures), monkeypatch) as link:
        assert await rx_frequency.ask_on_connect(link.mc) is False
        assert link.radio.asked == asked and link.radio.wants == 0
        packet = FIRMWARE["packets"][2]
        assert await link.hears(packet) == [(packet["raw"], None)]


async def test_it_asks_again_after_the_app_started_again(monkeypatch):
    async with Link(Radio(measures=True), monkeypatch) as link:
        await rx_frequency.ask_on_connect(link.mc)
        await refresh_self_info(link.mc)  # before a change of the radio settings
        assert link.radio.asked == [ASK, ASK] and link.radio.wants == 7
        packet = FIRMWARE["packets"][3]
        assert await link.hears(packet) == [(packet["raw"], packet["freq_error"])]


@pytest.mark.parametrize("measures, asked", [(None, [ASK]), (False, [ASK, STOP])])
async def test_it_does_not_ask_again_when_the_radio_said_no(monkeypatch, measures, asked):
    async with Link(Radio(measures), monkeypatch) as link:
        await refresh_self_info(link.mc)  # not asked yet
        await rx_frequency.ask_on_connect(link.mc)
        await refresh_self_info(link.mc)
        assert link.radio.asked == asked


def test_every_app_start_is_followed_by_the_question():
    """The firmware forgets it. A new place that starts the app again belongs here."""
    places = [
        module.place(node)
        for module in app_modules()
        for node in module.nodes
        if isinstance(node, ast.Call) and last_name(node.func) == "send_appstart"
    ]
    assert sorted(places) == [
        "app/services/radio_commands.py::apply_radio_config_update",
        "app/services/radio_commands.py::refresh_self_info",
        "app/services/radio_lifecycle.py::identify_radio",  # setup asks after it
    ]


async def test_a_late_answer_does_not_end_another_command(monkeypatch):
    async with Link(Radio(measures=True), monkeypatch) as link:
        await rx_frequency.ask_on_connect(link.mc)
        waiting = asyncio.create_task(
            link.mc.commands.send(b"\x16", [EventType.OK, EventType.ERROR], timeout=0.2)
        )
        await asyncio.sleep(0.02)
        await link.radio.push(ANSWERS["measures"])
        assert (await waiting).payload == {"reason": "no_event_received"}


async def test_a_reconnect_does_not_wrap_the_reader_twice(monkeypatch):
    async with Link(Radio(measures=True), monkeypatch) as link:
        await rx_frequency.ask_on_connect(link.mc)
        wrapped = link.mc._reader.handle_rx
        await rx_frequency.ask_on_connect(link.mc)
        assert link.mc._reader.handle_rx == wrapped
        packet = FIRMWARE["packets"][2]
        assert len(await link.hears(packet)) == 1


def test_two_copies_with_the_same_bytes_keep_their_own_value():
    rx_frequency._waiting.clear()
    rx_frequency._waiting.extend([(b"a", 5), (b"b", 0), (b"a", -7)])
    assert [rx_frequency.take(raw) for raw in (b"a", b"a", b"b", b"a")] == [5, -7, 0, None]


# ── the phone apps ──────────────────────────────────────────────────────────


async def test_phone_apps_see_the_ordinary_frames(monkeypatch):
    async with Link(Radio(measures=True), monkeypatch) as link:
        bridge = CompanionBridge()
        sent: list[bytes] = []

        async def write(_session, data):
            sent.append(bytes(data))

        monkeypatch.setattr(bridge, "_write", write)
        monkeypatch.setattr(bridge, "_server", object())
        bridge._sessions.add(object())
        bridge.attach_radio(link.mc)
        await rx_frequency.ask_on_connect(link.mc)
        for packet in FIRMWARE["packets"][2:]:
            await link.hears(packet)
        await asyncio.sleep(0.05)
        # What does not fit is left out, as the firmware does.
        fits = [p for p in FIRMWARE["packets"][2:] if len(p["raw"]) // 2 + 3 <= 176]
        assert [f for f in sent if f[0] == 0x88] == [frames_of(p, "ordinary")[0] for p in fits]
        assert not [f for f in sent if f[0] in (0xD2, 0xD3)]


async def test_a_phone_app_cannot_change_what_our_connection_gets():
    calls: list[bytes] = []

    class Bridge:
        async def radio_call(self, _session, _name, body, _expect):
            calls.append(body)

    handler, _kind = bridge_commands._HANDLERS[bridge_frames.CMD_GET_STATS]
    await handler(Bridge(), None, STOP)
    assert calls == [STOP[:2]]  # too short to be the question


# ── stored, reported and passed on ──────────────────────────────────────────


def test_the_middle_of_a_relay():
    assert relay_frequency([]) is None
    assert relay_frequency([(-50, 3), (-65, 1), (-35, 1)]) == RelayFrequency(5, -50, -65, -35)
    assert relay_frequency([(10, 1), (0, 1)]) == RelayFrequency(2, 5, 0, 10)
    assert relay_frequency([(0, 1)]) == RelayFrequency(1, 0, 0, 0)


def flood(hop: str, n: int) -> bytes:
    path = bytes.fromhex(hop)
    return bytes([0x15, len(path)]) + path + b"\x42" + n.to_bytes(8)


async def test_stored_with_the_packet_and_in_the_reports(test_db, client):
    from app.packet_processor import process_raw_packet

    values = [("a757", -230), ("a757", None), ("a757", -245), ("a757", -222), ("be", 0), ("", 90)]
    for n, (hop, error) in enumerate(values):
        await process_raw_packet(flood(hop, n), timestamp=1000 + n, freq_error=error)

    stored = (await client.get("/api/packets/recent")).json()
    assert [p["freq_error"] for p in stored] == [e for _hop, e in values]
    history = (await client.get("/api/packets/history")).json()["packets"]
    assert [p["freq_error"] for p in history] == [e for _hop, e in reversed(values)]

    window = "start_ts=900&end_ts=2000"
    report = (await client.get(f"/api/packets/relay-reception?{window}")).json()
    assert {r["last_hop_hex"]: r["frequency"] for r in report["relays"]} == {
        "57": {"measured": 3, "median": -230, "low": -245, "high": -222},
        "be": {"measured": 1, "median": 0, "low": 0, "high": 0},
        None: None,  # the senders themselves: many of them together
    }
    detail = (await client.get(f"/api/packets/relay-reception/relay?{window}&relay=57")).json()
    assert detail["totals"]["frequency"]["median"] == -230
    assert [copy["freq_error"] for copy in detail["recent"]] == [-222, -245, None, -230]


async def test_a_report_never_mixes_two_radios(test_db, client, monkeypatch):
    from app.packet_processor import process_raw_packet

    # The same relay, heard by one radio, then another, and at last without a measurement.
    heard = [("aa" * 32, 300), ("aa" * 32, 310), ("BB" * 32, -50), ("BB" * 32, -60), (None, None)]
    for n, (key, error) in enumerate(heard):
        radio = SimpleNamespace(self_info={"public_key": key} if key else {})
        monkeypatch.setattr(radio_manager, "_meshcore", radio)
        await process_raw_packet(flood("a757", n), timestamp=1000 + n, freq_error=error)

    async def seen(end: int):
        window = f"start_ts=900&end_ts={end}"
        report = (await client.get(f"/api/packets/relay-reception?{window}")).json()
        detail = (await client.get(f"/api/packets/relay-reception/relay?{window}&relay=57")).json()
        assert detail["totals"]["frequency"] == report["relays"][0]["frequency"]
        f = report["relays"][0]["frequency"]
        return (f["measured"], f["low"], f["high"]), [c["freq_error"] for c in detail["recent"]]

    assert await seen(2000) == ((2, -60, -50), [None, -60, -50, None, None])
    assert await seen(1001) == ((2, 300, 310), [310, 300])  # before the change


@pytest.mark.parametrize(
    "host, takes",
    [
        ("collector1.dutchmeshcore.nl", True),
        ("COLLECTOR2.dutchmeshcore.nl ", True),
        ("mqtt.meshcore-analyzer.eu", True),
        ("mqtt-us-v1.letsmesh.net", False),
        ("notdutchmeshcore.nl", False),
        ("mqtt.meshcore-analyzer.eu.example.org", False),
        (None, False),
    ],
)
def test_only_the_brokers_that_the_firmware_sends_it_to(monkeypatch, host, takes):
    monkeypatch.setattr("app.keystore.get_public_key", lambda: b"\xaa" * 32)
    data = {"data": flood("a757", 1).hex(), "timestamp": 1000, "snr": 5.0, "rssi": -90}
    config = {"broker_host": host, "iata": "AMS"}

    def message(**more):
        _topic, packet = _prepare_community_packet(config, data | more)
        return packet

    assert message(freq_error=-112).get("freq_error") == ("-112" if takes else None)
    assert message(freq_error=0).get("freq_error") == ("0" if takes else None)
    assert "freq_error" not in message(freq_error=None)
    assert "freq_error" not in message()
