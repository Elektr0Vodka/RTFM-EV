"""Host repeater forwarding engine (plan 29, Phase 2): decisions only, no I/O.

``ForwardingEngine.decide`` takes one received frame (exactly the bytes of a
``PUSH_CODE_LOG_RX_DATA`` push) plus facts the host pipeline already knows, and
returns what a repeater would do with it: forward (with the exact bytes, TX
priority, retransmit delay and airtime) or drop (with a reason).

RF safety: this module never talks to the radio. It must not import the radio
manager, radio command services or the meshcore library; a test enforces that.

Order of checks:
1. Frame parse (firmware ``tryParsePacket``).
2. OpenHop policy rules (evaluated before every other gate, like OpenHop).
3. Firmware forwarding rules from MeshCore ``src/Mesh.cpp`` ``onRecvPacket`` /
   ``routeRecvPacket``: direct next-hop handling (TRACE, CONTROL, routed ACK,
   multipart ACK), flood payload-type switch, dedup (seen table), packets for us.
4. Repeater firmware gates for floods (``simple_repeater`` ``allowPacketForward``):
   region map (with DMC duty-cycle region gating) / unscoped, flood.max*, loop detect.
5. DMC RF packet filter for floods (last, like DMC's hook); in dry-run a filter hit is
   counted and the flood carries on. Its key rules, and with ``filter_flow_direct`` its
   conversation limits and login sweep, also judge direct packets we are the next hop of,
   ahead of the dedup like the firmware.
6. Per-source advert token bucket (OpenHop ``advert_rate_limit``), adverts only.
7. Raw-send size limit, the OpenHop duty-cycle window and the hourly share of the
   sub-band's duty-cycle limit.

TX priority follows MeshCore: direct forwards 0, TRACE 5, floods the new hop count.

Score-based delays (Phase 4): ``packet_score`` ports the firmware's
``RadioLibWrapper::packetScoreInt``. ``rx_delay_ms`` is the repeater's ``rxdelay``
(``MyMesh::calcRxDelay``): the host holds a weak flood back before judging it, so a
copy relayed by a neighbour with better reception is judged first and the held copy
becomes a duplicate, exactly like the firmware's delayed inbound queue. With
``use_score_for_tx`` (OpenHop) a strong reception gets a shorter random delay.

Region gating follows DMC ``dmc-dev``: the gate reads the share of the last 60 s spent
transmitting (``Dispatcher::getTxDutyCyclePercent``, ``TxDutyWindow.h``), and every 10 s
closes one more layer of the region tree above ``dc_gate_duty_threshold`` or re-opens one
below threshold minus hysteresis (``MyMesh::loop``, ``RegionMap::applyDutyGate``). The
engine has no loop of its own, so pending 10 s checks are replayed in order whenever it
is called. The airtime comes from the runtime through ``add_tx``: the firmware times every
transmission itself, the host cannot (see ``HostRepeaterRuntime.on_stats_sample``).
"""

from __future__ import annotations

import hashlib
import hmac
import math
import random
from collections import OrderedDict, deque
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field, replace
from datetime import datetime
from typing import Any

from Crypto.Cipher import AES

from app.channel_constants import PUBLIC_CHANNEL_KEY
from app.decoder import verify_advert_signature
from app.path_utils import MAX_PATH_SIZE, ParsedPacketEnvelope, is_scoped, parse_packet_envelope
from app.region_resolver import compute_transport_code
from app.services.host_repeater_checks import (
    DMC_ADVERT_CACHE_SIZE,
    AdvertTimes,
    AirMeter,
    ChannelBudget,
    dmc_clock_set,
    dmc_forged_start,
    dmc_last_hop,
    dmc_path_match,
    dmc_path_repeats,
)
from app.services.host_repeater_flows import (
    Claim,
    FlowGuard,
    FlowLimiter,
    KeyThrottle,
    flow_of,
    packet_key,
    reply_of,
    request_of,
    to_ms,
)
from app.services.host_repeater_patterns import match_name, match_text
from app.services.host_repeater_policy import PolicyDecision, PolicyState, evaluate_layers
from app.services.host_repeater_settings import (
    PAYLOAD_TYPE_NAMES,
    BlockedChannel,
    FilterRule,
    HostRepeaterSettings,
    PolicyRule,
    sub_band_duty_limit,
)

# Route types (src/Packet.h)
ROUTE_TRANSPORT_FLOOD = 0
ROUTE_FLOOD = 1
ROUTE_DIRECT = 2
ROUTE_TRANSPORT_DIRECT = 3

# Payload types (src/Packet.h)
PT_REQ = 0x00
PT_RESPONSE = 0x01
PT_TXT_MSG = 0x02
PT_ACK = 0x03
PT_ADVERT = 0x04
PT_GRP_TXT = 0x05
PT_GRP_DATA = 0x06
PT_ANON_REQ = 0x07
PT_PATH = 0x08
PT_TRACE = 0x09
PT_MULTIPART = 0x0A
PT_CONTROL = 0x0B

# Payload types Mesh::onRecvPacket flood-routes (RAW_CUSTOM, MULTIPART, CONTROL,
# TRACE-as-flood and unknown types are never flood-forwarded).
FLOOD_FORWARDED_TYPES = frozenset(
    {
        PT_ACK,
        PT_PATH,
        PT_REQ,
        PT_RESPONSE,
        PT_TXT_MSG,
        PT_ANON_REQ,
        PT_GRP_TXT,
        PT_GRP_DATA,
        PT_ADVERT,
    }
)
# Types whose payload starts with dest hash, src hash (Mesh.cpp PATH/REQ/RESPONSE/TXT_MSG case).
PEER_TYPES = frozenset({PT_PATH, PT_REQ, PT_RESPONSE, PT_TXT_MSG})

# CMD_SEND_RAW_PACKET frame is [65][priority][packet] in cmd_frame[MAX_FRAME_SIZE + 1]
# (companion MyMesh.h, MAX_FRAME_SIZE 176), so the largest raw packet is 174 bytes.
MAX_RAW_SEND_LEN = 174
PAYLOAD_VER_1 = 0  # header bits 6-7; tryParsePacket rejects anything newer
CIPHER_MAC_SIZE = 2
PUB_KEY_SIZE = 32
SIGNATURE_SIZE = 64
MULTIPART_ACK_SPACING_MS = 300

# OpenHop seen table: max 1000 entries (engine.py max_cache_size).
SEEN_TABLE_MAX = 1000
DUTY_WINDOW_SECONDS = 60.0
# Forwards stop at this share of the airtime the sub-band allows per hour. The rest is for
# the radio's own sends and for what the airtime model gets wrong; armed mode disarms when
# the radio's counter passes the limit itself.
HOUR_WINDOW_SECONDS = 3600.0
HOUR_BUDGET_SHARE = 0.9

# DMC region gating (simple_repeater MyMesh.cpp DC_GATE_*, Dispatcher duty window).
DC_GATE_INTERVAL_SECONDS = 10.0
DC_GATE_RECOVER_JITTER_SECONDS = 30.0

# Loop detect thresholds by path hash size (simple_repeater MyMesh.cpp max_loop_*).
LOOP_MAX_COUNTERS = {
    "minimal": {1: 4, 2: 2, 3: 1},
    "moderate": {1: 2, 2: 1, 3: 1},
    "strict": {1: 1, 2: 1, 3: 1},
}

# Score-based delays: RadioLibWrappers.cpp snr_threshold[] (SF7..SF12) and
# Dispatcher.cpp checkRecv (delays under 50 ms are not queued, cap MAX_RX_DELAY_MILLIS).
SNR_THRESHOLD_BY_SF = {7: -7.5, 8: -10.0, 9: -12.5, 10: -15.0, 11: -17.5, 12: -20.0}
SCORE_DELAY_MIN_MS = 50.0
MAX_RX_DELAY_MS = 32_000.0
# OpenHop advert limiter: inactive keys are forgotten after 7 days, at most 10000 kept.
ADVERT_LIMITER_MAX_KEYS = 10_000
ADVERT_LIMITER_RETENTION_SECONDS = 7 * 24 * 3600.0

# DMC Filter.h
DMC_PUBLIC_CHANNEL_HASH = 0x11
DMC_INVALID_TIMESTAMP_WINDOW = 7 * 24 * 60 * 60
DMC_ACL_TYPES = frozenset({PT_REQ, PT_RESPONSE, PT_TXT_MSG, PT_ANON_REQ, PT_PATH})
GROUP_TYPES = frozenset({PT_GRP_TXT, PT_GRP_DATA})
AIR_TENTH_MS = AirMeter.HOUR_MS // 1000  # a tenth of a percent of an hour
# FilterStats.h malformed reasons, in check order.
MALFORMED_REASONS = ("short", "time", "empty", "utf8")
TOP_SOURCES = 8
MAX_UNLISTED_ROWS = 32  # unlisted channels shown with their daily count
# DMC filter reasons (drop reasons, and dry-run hits).
FILTER_REASONS = (
    "filter_key",
    "filter_sweep",
    "filter_dead",
    "filter_flow",
    "filter_snr",
    "filter_hash",
    "filter_loop",
    "filter_path",
    "filter_forged",
    "filter_forged_dm",
    "filter_air",
    "filter_hops",
    "filter_unscoped",
    "filter_advert_time",
    "filter_advert",
    "filter_channel",
    "filter_whitelist",
    "filter_malformed",
    "filter_age",
    "filter_sender",
    "filter_text",
    "filter_rate",
)

FORWARD_KINDS = ("flood", "direct", "trace", "ack", "multipart_ack")
DROP_REASONS = (
    "malformed",
    "unsupported_version",
    "no_identity",
    "no_radio",
    "policy_drop",
    "type_not_forwarded",
    "zero_hop",
    "not_next_hop",
    "trace_end",
    "control_zero_hop",
    "multipart_unsupported",
    "duplicate",
    "own_origin",
    "bad_signature",
    "for_us",
    "unscoped_denied",
    "unknown_region",
    "region_denied",
    "region_gated",
    "flood_max",
    "loop",
    "path_full",
    *FILTER_REASONS,
    "advert_rate",
    "too_large",
    "duty_cycle",
    "too_late",
)


@dataclass(frozen=True)
class RadioParams:
    """Current modulation, from the radio's self info."""

    freq_mhz: float | None
    bw_khz: float
    sf: int
    cr: int


@dataclass(frozen=True)
class RxFacts:
    """What the host pipeline knows about a frame besides its bytes."""

    snr: float | None = None
    rssi: int | None = None
    # Host equivalent of the firmware's markDoNotRetransmit(): a MAC check
    # against our identity succeeded, or the ACK code is one we wait for.
    for_us: bool = False
    # Our own traffic heard back (the firmware has it in its seen table).
    own_origin: bool = False
    # Region name the host pipeline resolved from known_regions (display only; the
    # engine matches transport codes against its own region list).
    region: str | None = None
    # 1-byte identity hashes that bypass the DMC filter (its "ACL client" check).
    acl_hashes: frozenset[int] = frozenset()
    # Full public keys of those same contacts, for the checks that see a full key.
    acl_keys: frozenset[bytes] = frozenset()
    channel_decryptable: bool = False
    channel_sender: str | None = None
    channel_message_body: str | None = None
    # Name of the channel the pipeline decrypted the packet with (group traffic only).
    channel_name: str | None = None


# Drop reasons that mean "traffic you explicitly targeted" (rule and rate-limiter
# drops, the fork's ``air:`` accounting); their airtime counts as saved.
SAVED_AIRTIME_REASONS = frozenset({"policy_drop", *FILTER_REASONS, "advert_rate"})


@dataclass(frozen=True)
class Decision:
    forward: bool
    reason: str
    packet_hash: str
    payload_type: int | None
    route_type: int | None
    hop_count: int | None
    rx_len: int
    forwarded: bytes | None = None
    priority: int | None = None
    delay_ms: float | None = None
    airtime_ms: float | None = None
    policy_action: str | None = None
    policy_rule_id: str | None = None
    # Throttled rules that matched but let this packet slip within their budget.
    policy_passes: tuple[str, ...] = ()
    # For rule / rate-limiter drops: estimated airtime the retransmit would have used.
    saved_airtime_ms: float | None = None
    # Reception score used for the delays (None when SNR or SF is unknown).
    score: float | None = None
    # Filter dry-run: the DMC filter reason this forwarded flood would have been dropped for.
    filter_dryrun: str | None = None
    # What it used up of the filter rules on one node, see ``ForwardingEngine.give_back``.
    claim: Claim | None = None

    @property
    def payload_type_name(self) -> str:
        if self.payload_type is None:
            return "UNKNOWN"
        return PAYLOAD_TYPE_NAMES.get(self.payload_type, f"TYPE_{self.payload_type}")


def coding_rate_denominator(cr: int) -> int:
    """Accept 5..8 (denominator) or 1..4 (index) like OpenHop's estimator."""
    cr = int(cr)
    if 1 <= cr <= 4:
        return cr + 4
    return max(5, min(8, cr))


def lora_airtime_ms(length: int, radio: RadioParams, preamble_symbols: int = 16) -> float:
    """LoRa time on air in ms (Semtech AN1200.13 as used by RadioLib getTimeOnAir).

    Explicit header and CRC on, low data rate optimisation when the symbol time is
    at least 16 ms (RadioLib's auto rule, which MeshCore leaves in place).
    """
    sf = max(5, min(12, int(radio.sf)))
    bw_hz = float(radio.bw_khz) * 1000.0 or 250000.0
    cr_denom = coding_rate_denominator(radio.cr)
    symbol_s = (1 << sf) / bw_hz
    low_dr = symbol_s * 1000.0 >= 16.0
    sync_symbols = 6.25 if sf <= 6 else 4.25
    sf_coeff2 = 0 if sf <= 6 else 8
    bits = 8 * length + 16 - 4 * sf + sf_coeff2 + 20
    denom = 4 * (sf - 2) if low_dr else 4 * sf
    payload_symbols = 8 + math.ceil(max(bits, 0) / denom) * cr_denom
    return (preamble_symbols + sync_symbols + payload_symbols) * symbol_s * 1000.0


def packet_score(snr: float | None, sf: int, length: int) -> float | None:
    """Firmware ``RadioLibWrapper::packetScoreInt``: reception quality in [0, 1].

    0 below the spreading factor's SNR floor; otherwise (SNR - floor) / 10 dB scaled
    by a collision penalty ``1 - length / 256``. None when SNR or SF is unknown.
    """
    floor = SNR_THRESHOLD_BY_SF.get(sf)
    if snr is None or floor is None:
        return None
    if snr < floor:
        return 0.0
    success = (snr - floor) / 10.0
    penalty = 1.0 - length / 256.0
    return max(0.0, min(1.0, success * penalty))


def rx_delay_ms(score: float | None, airtime_ms: float, base: float) -> float:
    """Repeater ``rxdelay`` (``MyMesh::calcRxDelay`` + ``Dispatcher::checkRecv``).

    ``(base ^ (0.85 - score) - 1) * airtime``; 0 when the setting is off, the score is
    unknown or the result is under 50 ms (the firmware processes those at once);
    capped at 32 s.
    """
    if base <= 0.0 or score is None:
        return 0.0
    delay = (math.pow(base, 0.85 - score) - 1.0) * airtime_ms
    if delay < SCORE_DELAY_MIN_MS:
        return 0.0
    return min(delay, MAX_RX_DELAY_MS)


def packet_hash(payload_type: int, payload: bytes, path_byte: int | None = None) -> str:
    """Firmware Packet::calculatePacketHash: SHA256(type [+ path_len for TRACE] + payload)."""
    h = hashlib.sha256()
    h.update(bytes([payload_type]))
    if payload_type == PT_TRACE and path_byte is not None:
        h.update(bytes([path_byte]))
    h.update(payload)
    return h.hexdigest()[:16]


class DmcLimiter:
    """Port of DMC ``Limiter.h``: fixed window, optional linear soft cutoff."""

    def __init__(self, limit: int, secs: int, soft: int = 0) -> None:
        self.limit = limit
        self.secs = secs
        self.soft = soft
        self._start = 0.0
        self._count = 0

    def allow(self, now: float, rnd: int) -> bool:
        if not self.limit:
            return True
        # A clock stepped back opens a new window instead of holding the type back.
        if 0 <= now - self._start < self.secs:
            self._count += 1
        else:
            self._start = now
            self._count = 1
        count = self._count
        if self.soft == 0 or self.soft >= self.limit:
            return count <= self.limit
        if count <= self.soft:
            return True
        if count > self.limit:
            return False
        threshold = (256 * (self.limit - count)) // (self.limit - self.soft)
        return rnd < threshold


def _encode_path_byte(hash_size: int, hop_count: int) -> int:
    return ((hash_size - 1) << 6) | (hop_count & 0x3F)


def _header_and_codes(raw: bytes, env: ParsedPacketEnvelope) -> bytes:
    """Header byte plus the transport-code block when present, unchanged."""
    return raw[: 5 if env.transport_codes is not None else 1]


def _dmc_message_invalid(data: bytes, now: float) -> str | None:
    """DMC ``Filter::validMessageContent``: the malformed reason, or None when valid."""
    if len(data) <= 5:
        return "short"
    timestamp = int.from_bytes(data[0:4], "little")
    # MessageAge::implausible: zero is always bad; +-1 week only once the clock is set.
    if not timestamp or (
        dmc_clock_set(now) and abs(timestamp - int(now)) > DMC_INVALID_TIMESTAMP_WINDOW
    ):
        return "time"
    if (data[4] >> 2) != 0:  # not TXT_TYPE_PLAIN: not checked further
        return None
    text = data[5:].split(b"\x00", 1)[0]
    if not text:
        return "empty"
    return None if dmc_valid_utf8(text) else "utf8"


def dmc_valid_utf8(text: bytes) -> bool:
    """``MessageContent::isValidUTF8``: strict UTF-8 that also refuses non-characters."""
    try:
        decoded = text.decode("utf-8", errors="strict")
    except UnicodeDecodeError:
        return False
    return not any(
        0xFDD0 <= ord(c) <= 0xFDEF or (ord(c) & 0xFFFE) == 0xFFFE for c in decoded if c > "\u07ff"
    )


def dmc_channel_secret(name: str) -> bytes:
    """``Filter::getChannelHash`` secret: Public's key, else sha256(name)[:16] (``#name``)."""
    if name == "Public":
        return bytes.fromhex(PUBLIC_CHANNEL_KEY)
    return hashlib.sha256(name.encode("utf-8")).digest()[:16]


def dmc_channel_hash(secret: bytes) -> int:
    """First byte of sha256(secret): the channel hash a GRP_TXT carries."""
    return hashlib.sha256(secret).digest()[0]


def _dmc_decrypt(secret: bytes, payload: bytes) -> bytes:
    """``Utils::MACThenDecrypt`` over payload[1:]: the plaintext, or b"" on a MAC failure.

    ``secret`` is a 128 or 256 bit channel key. A GRP_TXT whose MAC does not verify with
    it (another channel on the same hash byte) decrypts to nothing.
    """
    mac = payload[1:3]
    ciphertext = payload[3:]
    if not ciphertext or len(ciphertext) % 16:
        return b""
    if hmac.new(secret.ljust(PUB_KEY_SIZE, b"\0"), ciphertext, hashlib.sha256).digest()[:2] != mac:
        return b""
    return AES.new(secret[:16], AES.MODE_ECB).decrypt(ciphertext)


def _channel_entry(entry: BlockedChannel) -> tuple[int, bytes | None, str]:
    """Hash byte, the key to verify with (None = hash byte alone), and a name for it."""
    if entry.name:
        secret = dmc_channel_secret(entry.name)
        return dmc_channel_hash(secret), None if entry.hash_only else secret, entry.name
    return int(entry.hash, 16), None, entry.hash


def _match_channel(entries: Sequence[tuple[int, bytes | None, str]], payload: bytes) -> str | None:
    """The first entry a group packet is on: its hash byte, then the MAC under the key."""
    for channel_hash, key, name in entries:
        if payload[0] == channel_hash and (key is None or _dmc_decrypt(key, payload)):
            return name
    return None


def _advert_stamp(payload: bytes) -> int:
    """The timestamp behind an advert's public key."""
    return int.from_bytes(payload[PUB_KEY_SIZE : PUB_KEY_SIZE + 4], "little")


def dmc_parse_group_text(data: bytes) -> tuple[bytes, bytes] | None:
    """``FilterRules::parseGroupText``: (sender, text) of a plain group text, else None."""
    if len(data) < 6 or (data[4] >> 2) != 0:
        return None
    body = data[5:].split(b"\x00", 1)[0]
    index = body.find(b": ")
    if index <= 0:
        return None
    return body[:index], body[index + 2 :]


class AdvertOriginWindow:
    """DMC ``AdvertLimiter.h``: each origin's flood advert passes once per window.

    The firmware keeps eight time buckets of Bloom sets because it has no memory for the
    keys, which costs about 2 % false hits and up to one bucket span of extra hold. The
    host keeps the full public keys with the time they were relayed, so an origin is held
    for exactly the window and no other origin can stand in for it. In memory only.
    """

    def __init__(self, hours: int) -> None:
        self.hours = hours
        self._relayed: OrderedDict[bytes, float] = OrderedDict()  # oldest first

    def set_hours(self, hours: int) -> None:
        """``setWindowHours``: a changed window forgets every origin."""
        if hours != self.hours:
            self.hours = hours
            self.clear()

    def clear(self) -> None:
        self._relayed.clear()

    @property
    def count(self) -> int:
        return len(self._relayed)

    def check(self, key: bytes, now: float) -> bool:
        """May this origin's advert pass now? Records nothing."""
        if self.hours <= 0:
            return True
        window = self.hours * 3600.0
        while self._relayed and now - next(iter(self._relayed.values())) >= window:
            self._relayed.popitem(last=False)
        return key not in self._relayed

    def record(self, key: bytes, now: float) -> None:
        """Start the origin's window; call only once its advert is really relayed."""
        if self.hours <= 0:
            return
        self._relayed[key] = now
        self._relayed.move_to_end(key)
        while len(self._relayed) > DMC_ADVERT_CACHE_SIZE:
            self._relayed.popitem(last=False)

    def give_back(self, key: bytes, start: float) -> None:
        """The advert that started this window was not sent after all."""
        if self._relayed.get(key) == start:
            del self._relayed[key]


@dataclass
class FilterCounters:
    """DMC ``FilterStats.h`` counters, in memory (cleared with the shadow stats)."""

    hops: dict[str, int] = field(default_factory=dict)
    rate: dict[str, int] = field(default_factory=dict)
    channel: dict[str, int] = field(default_factory=dict)
    hash_size: list[int] = field(default_factory=lambda: [0, 0, 0, 0])
    hash_type: dict[str, int] = field(default_factory=dict)
    malformed: dict[str, int] = field(default_factory=lambda: dict.fromkeys(MALFORMED_REASONS, 0))
    advert: int = 0
    path: dict[str, int] = field(default_factory=dict)
    sender: dict[str, int] = field(default_factory=dict)
    sender_pass: dict[str, int] = field(default_factory=dict)
    text: dict[str, int] = field(default_factory=dict)
    text_pass: dict[str, int] = field(default_factory=dict)
    age: int = 0
    snr: int = 0
    # Group texts an allow exception kept from the sender / text rules, per
    # (pattern, channel). Not drops.
    allow: dict[tuple[str, str], int] = field(default_factory=dict)
    # Counts of entries removed since the last reset: out of the per-entry numbers (an
    # entry added again starts at zero), still in the totals.
    retired: dict[str, int] = field(default_factory=dict)
    sources: dict[int, int] = field(default_factory=dict)
    air_ms: float = 0.0
    dryrun_hits: int = 0
    loop: dict[str, int] = field(default_factory=dict)
    unscoped: dict[str, int] = field(default_factory=dict)
    whitelist: int = 0
    # Relayed by ``filter path first``: a blocked prefix, but only further on. Not drops.
    path_later: int = 0
    advert_replay: int = 0
    advert_future: int = 0
    # Whitelist daily limit: packets on unlisted channels within / over their budget (the
    # latter also count in ``whitelist``), and daily checks run.
    limit_passed: int = 0
    limit_over: int = 0
    limit_checks: int = 0
    forged: int = 0  # channel floods that start with listed made-up hops
    forged_dm: int = 0  # direct messages that do, with ``filter_forged_dm``
    air_gate: int = 0  # floods from a neighbour at its airtime limit
    key: dict[tuple[str, int], int] = field(default_factory=dict)  # per (prefix, secs) rule
    flow: dict[str, int] = field(default_factory=dict)  # per conversation class
    flow_direct: int = 0  # the ones in ``flow`` that were direct packets
    sweep: int = 0
    dead: int = 0
    revived: int = 0  # conversations on hold that an answer brought back. Not drops.

    def forget_removed(self, live: dict[str, set]) -> None:
        """Retire the counts of entries that left the settings, per counter name."""
        for name, keys in live.items():
            counter = getattr(self, name)
            for key in [k for k in counter if k not in keys]:
                _bump(self.retired, name, counter.pop(key))

    def totals(self) -> dict[str, int]:
        def entries(name: str) -> int:
            return sum(getattr(self, name).values()) + self.retired.get(name, 0)

        return {
            "hops": sum(self.hops.values()),
            "rate": sum(self.rate.values()),
            "channel": entries("channel"),
            "hash": sum(self.hash_size),
            "malformed": sum(self.malformed.values()),
            "advert": self.advert,
            "path": entries("path"),
            "sender": entries("sender"),
            "text": entries("text"),
            "age": self.age,
            "snr": self.snr,
            "allow": entries("allow"),
            "loop": sum(self.loop.values()),
            "whitelist": self.whitelist,
            "unscoped": sum(self.unscoped.values()),
            "advert_time": self.advert_replay + self.advert_future,
            "forged": self.forged,
            "forged_dm": self.forged_dm,
            "air_gate": self.air_gate,
            "key": entries("key"),
            "flow": sum(self.flow.values()),
            "sweep": self.sweep,
            "dead": self.dead,
        }


def _bump(counter: dict, key: Any, amount: int = 1) -> None:
    counter[key] = counter.get(key, 0) + amount


def _dmc_src_hash(ptype: int, payload: bytes) -> int | None:
    """``Filter::srcHash``: the originator's 1-byte hash where the payload carries one."""
    if ptype == PT_ADVERT:
        return payload[0] if payload else None
    if ptype in DMC_ACL_TYPES:
        return payload[1] if len(payload) >= 2 else None
    return None


class AdvertLimiter:
    """OpenHop ``AdvertHelper._allow_advert`` without the penalty box and adaptive tiers:
    one token bucket per advertising public key plus a minimum interval per key."""

    def __init__(
        self, capacity: int, refill_tokens: int, refill_seconds: int, min_interval: int
    ) -> None:
        self.capacity = float(capacity)
        self.refill_tokens = float(refill_tokens)
        self.refill_seconds = float(refill_seconds)
        self.min_interval = float(min_interval)
        # key -> [tokens, last_refill, last_seen (-1 = never)]
        self._state: OrderedDict[bytes, list[float]] = OrderedDict()
        self.allowed = 0
        self.dropped = 0
        self._last_cleanup = 0.0

    def allow(self, key: bytes, now: float) -> bool:
        self._cleanup(now)
        state = self._state.get(key)
        if state is None:
            state = [self.capacity, now, -1.0]
            self._state[key] = state
            while len(self._state) > ADVERT_LIMITER_MAX_KEYS:
                self._state.popitem(last=False)
        else:
            self._state.move_to_end(key)
            elapsed = now - state[1]
            if elapsed >= self.refill_seconds:
                intervals = int(elapsed // self.refill_seconds)
                state[0] = min(self.capacity, state[0] + intervals * self.refill_tokens)
                state[1] += intervals * self.refill_seconds
        if self.min_interval > 0 and state[2] >= 0 and now - state[2] < self.min_interval:
            self.dropped += 1
            return False
        if state[0] < 1.0:
            self.dropped += 1
            return False
        state[0] -= 1.0
        state[2] = now
        self.allowed += 1
        return True

    def _cleanup(self, now: float) -> None:
        if now - self._last_cleanup < 3600.0:
            return
        self._last_cleanup = now
        stale = [
            k
            for k, s in self._state.items()
            if now - max(s[1], s[2]) > ADVERT_LIMITER_RETENTION_SECONDS
        ]
        for key in stale:
            del self._state[key]

    @property
    def tracked(self) -> int:
        return len(self._state)


@dataclass
class _DutyWindow:
    seconds: float = DUTY_WINDOW_SECONDS
    entries: deque[tuple[float, float]] = field(default_factory=deque)

    def used(self, now: float) -> float:
        while self.entries and now - self.entries[0][0] >= self.seconds:
            self.entries.popleft()
        return sum(ms for _, ms in self.entries)


class TxDutyWindow:
    """DMC ``src/helpers/TxDutyWindow.h``: share of the last 60 s spent transmitting.

    Six slots of 10 s. Airtime goes to the current slot and leaves with it, so an idle
    radio falls back to 0. Right after the start the missing part of the minute counts
    as silence, like in the firmware. Not to be confused with ``_DutyWindow``, the
    ``max_airtime_per_minute_ms`` cap on forwards.
    """

    SLOTS = 6
    SLOT_SECONDS = 10.0
    WINDOW_MS = SLOTS * SLOT_SECONDS * 1000.0

    def __init__(self) -> None:
        self._slots = [0.0] * self.SLOTS
        self._current = 0
        self._slot_start: float | None = None

    def add(self, now: float, airtime_ms: float) -> None:
        self._advance(now)
        self._slots[self._current] += airtime_ms

    def percent(self, now: float) -> int:
        self._advance(now)
        return min(100, int((sum(self._slots) * 100.0 + self.WINDOW_MS / 2) // self.WINDOW_MS))

    def _advance(self, now: float) -> None:
        if self._slot_start is None:
            self._slot_start = now
        steps = int((now - self._slot_start) // self.SLOT_SECONDS)
        if steps <= 0:
            return
        if steps >= self.SLOTS:  # idle for the whole window
            self._slots = [0.0] * self.SLOTS
            self._current = 0
            self._slot_start = now
            return
        for _ in range(steps):
            self._current = (self._current + 1) % self.SLOTS
            self._slots[self._current] = 0.0
        self._slot_start += steps * self.SLOT_SECONDS


class ModeState:
    """What forwards use up. Armed mode and shadow mode each have their own, so a forward
    shadow mode only pretends takes nothing from armed mode and gives nothing back to it."""

    def __init__(self, settings: HostRepeaterSettings) -> None:
        self.minute = _DutyWindow()
        self.policy = PolicyState()
        self.advert_window = AdvertOriginWindow(settings.filter_advert_hours)
        # Throttle state per (rule list, pattern), monotonic like the firmware's millis.
        self.rule_last: dict[tuple[str, str], float] = {}
        self.budget = ChannelBudget()
        self.keys = KeyThrottle()
        self.guard = FlowGuard()
        self.flows = FlowLimiter(settings.filter_flow_classes)
        self.tx_duty = TxDutyWindow()
        self.gate_level = 0
        self.gate_next: float | None = None
        self.build_limiters(settings)

    def build_limiters(self, s: HostRepeaterSettings) -> None:
        by_code = {name: code for code, name in PAYLOAD_TYPE_NAMES.items()}
        self.limiters = {
            by_code[name]: DmcLimiter(limits.rate_limit, limits.rate_secs, limits.soft)
            for name, limits in s.filter_types.items()
        }
        self.adverts = AdvertLimiter(
            s.advert_bucket_capacity,
            s.advert_refill_tokens,
            s.advert_refill_interval_seconds,
            s.advert_min_interval_seconds,
        )

    def configure(self, s: HostRepeaterSettings) -> None:
        self.build_limiters(s)
        self.advert_window.set_hours(s.filter_advert_hours)
        # Conversations keep what they have left; switching a check off forgets them.
        self.flows.limits = s.filter_flow_classes
        if not s.filter_flow:
            self.flows.clear()
        if not s.filter_sweep_targets:
            self.guard.clear_sweep()
        if not s.filter_dead_requests:
            self.guard.clear_dead()


class ForwardingEngine:
    """Stateful decision engine: seen table, DMC limiters, duty-cycle window, region gate."""

    def __init__(
        self,
        settings: HostRepeaterSettings,
        public_key: bytes | None,
        radio: RadioParams | None,
        rng: random.Random | None = None,
    ) -> None:
        self._rng = rng or random.Random()
        self._seen: OrderedDict[str, float] = OrderedDict()
        # Airtime of the last hour: forwards decided while armed, forwards decided in
        # shadow (never sent, so they do not count once armed), the radio's own sends.
        self.armed = False
        self._hour_armed = _DutyWindow(HOUR_WINDOW_SECONDS)
        self._hour_shadow = _DutyWindow(HOUR_WINDOW_SECONDS)
        self._hour_own = _DutyWindow(HOUR_WINDOW_SECONDS)
        self.settings = settings
        self.public_key = public_key
        self.radio = radio
        self._for_armed = ModeState(settings)
        self._for_shadow = ModeState(settings)
        self._depths: dict[str, int] = {}
        self._max_depth = 0
        self._build_region_tree()
        # Rules generated at runtime (Spam Guard), evaluated around the user's
        # policy rules. Not part of the settings, so ``configure`` leaves them.
        self._managed_before: tuple[PolicyRule, ...] = ()
        self._managed_after: tuple[PolicyRule, ...] = ()
        self.filter_counters = FilterCounters()
        # (hash byte, key) of the watch list, in order; Public is always read first.
        self._watched: list[tuple[int, bytes]] = []
        self._allow: list[tuple[int | None, str, str]] = []
        self._path_prefixes: list[bytes] = []
        self._pending_dryrun: str | None = None
        # Origin of an advert the filter let through; its window starts on a forward.
        self._pending_advert: bytes | None = None
        # What the advert judged last started or changed, for ``undo_last``.
        self._undo_advert = Claim()
        self._advert_times = AdvertTimes()
        self._air = AirMeter()
        self._forged: frozenset[bytes] = frozenset()
        # (prefix, rule), longest prefix first: the first match is the one that counts.
        self._key_rules: list[tuple[bytes, tuple[str, int]]] = []
        self._build_filter_content()

    @property
    def _mode(self) -> ModeState:
        return self._for_armed if self.armed else self._for_shadow

    @property
    def _modes(self) -> tuple[ModeState, ModeState]:
        return self._for_armed, self._for_shadow

    # ── configuration ────────────────────────────────────────────────────

    def configure(
        self,
        *,
        settings: HostRepeaterSettings | None = None,
        public_key: bytes | None = None,
        radio: RadioParams | None = None,
    ) -> None:
        if settings is not None:
            if bool(settings.filter_whitelist_limit) != bool(self.settings.filter_whitelist_limit):
                # Nothing is carried over from before the limit was off.
                for mode in self._modes:
                    mode.budget.start()
            self.settings = settings
            for mode in self._modes:
                mode.configure(settings)
            self._build_region_tree()
            self._build_filter_content()
        if public_key is not None and public_key != self.public_key:
            self.public_key = public_key
            self._seen.clear()
        if radio is not None:
            self.radio = radio

    def set_managed_rules(self, before: Sequence[PolicyRule], after: Sequence[PolicyRule]) -> None:
        """Replace the runtime rule layers placed before and after the user's rules."""
        self._managed_before = tuple(before)
        self._managed_after = tuple(after)

    @property
    def managed_rule_count(self) -> int:
        return len(self._managed_before) + len(self._managed_after)

    def _build_region_tree(self) -> None:
        """Depth per region (wildcard children = 1), like ``RegionMap::depthOf``."""
        parents = {r.name: r.parent for r in self.settings.regions}
        depths: dict[str, int] = {}
        for name in parents:
            depth, parent = 1, parents[name]
            while parent is not None and parent in parents and depth <= len(parents):
                depth += 1
                parent = parents[parent]
            depths[name] = depth
        self._depths = depths
        self._max_depth = max(depths.values(), default=0)
        for mode in self._modes:
            if not self.settings.dc_gate_enabled:
                mode.gate_level = 0
                mode.gate_next = None
            mode.gate_level = min(mode.gate_level, self._max_depth)

    def start_shadow(self) -> None:
        """Shadow mode was switched on: its own allowances start full. What both modes share
        stays, or armed mode could forward a packet a second time."""
        self._for_shadow = ModeState(self.settings)

    def reset_whitelist_limit(self) -> None:
        """``filter whitelist limit reset``: every unlisted channel gets a fresh budget."""
        for mode in self._modes:
            mode.budget.clear_counts()

    def clear_advert_memory(self) -> None:
        """``filter advert clear``: every node may advertise again, whatever it sent before."""
        for mode in self._modes:
            mode.advert_window.clear()
        self._advert_times.clear()

    def clear_air_meter(self) -> None:
        """``filter air clear``: every neighbour starts at zero airtime."""
        self._air.clear()

    def record_heard(self, raw: bytes, now: float) -> None:
        """``Filter::recordHeard``: credit a received flood's airtime to its last hop.

        For every flood on the air, duplicates and dropped ones included, and also while
        the filter is off. Call it once per reception, before any decision.
        """
        env = parse_packet_envelope(raw)
        if (
            env is None
            or self.radio is None
            or env.route_type not in (ROUTE_FLOOD, ROUTE_TRANSPORT_FLOOD)
        ):
            return
        neighbour = dmc_last_hop(env.path, env.hash_size)
        if neighbour is None:
            return
        # Spam heard from the spammer itself: every hop is made up, so the last one names
        # a repeater that sent nothing.
        if (
            self._forged_type(env.payload_type)
            and env.hop_count >= self.settings.filter_forged_run
            and dmc_forged_start(env.path, env.hash_size, self._forged, env.hop_count)
        ):
            return
        airtime = lora_airtime_ms(len(raw), self.radio, self.settings.preamble_symbols)
        self._air.record(neighbour, int(airtime), now)

    def _forged_type(self, ptype: int) -> bool:
        """``Filter::forgedType``: the types the made-up hops rule looks at."""
        return ptype in GROUP_TYPES or (self.settings.filter_forged_dm and ptype == PT_TXT_MSG)

    def _air_limit(self) -> int:
        """``Filter::airLimit`` in tenths of a percent of an hour; 0 = no limit known."""
        if self.settings.filter_air_limit:
            return self.settings.filter_air_limit * 10
        legal = sub_band_duty_limit(self.radio.freq_mhz) if self.radio is not None else None
        return 0 if legal is None else int(legal * 10 + 0.5)

    def _air_snapshot(self, now: float | None) -> dict:
        limit = self._air_limit()
        rows = [
            {
                "hash": key.hex(),
                "used_ms": used,
                "over": limit > 0 and used >= limit * AIR_TENTH_MS,
            }
            for key, used in (self._air.rows(now) if now is not None else [])
        ]
        return {
            "enabled": self.settings.filter_air_gate,
            "limit": limit / 10 if limit else None,  # percent of an hour
            "over": sum(row["over"] for row in rows),
            "drops": self.filter_counters.air_gate,
            "neighbours": rows,
        }

    def _flow_snapshot(self, now: float | None) -> dict:
        s = self.settings
        c = self.filter_counters
        now_ms = None if now is None else to_ms(now)
        return {
            "enabled": s.filter_flow,
            "direct": s.filter_flow_direct,
            "acl_mult": s.filter_flow_acl,
            "classes": {
                name: {"burst": t.burst, "secs": t.secs, "drops": c.flow.get(name, 0)}
                for name, t in s.filter_flow_classes.items()
            },
            "direct_drops": c.flow_direct,
            "evicted": sum(mode.flows.evicted for mode in self._modes),
            "table": {
                "tracked": 0 if now_ms is None else self._mode.flows.tracked(now_ms),
                "slots": FlowLimiter.SLOTS,
                "machine": 0 if now_ms is None else self._mode.flows.machines(now_ms),
            },
            "sweep": {
                "targets": s.filter_sweep_targets,  # 0 = off
                "mins": s.filter_sweep_minutes,
                "drops": c.sweep,
                "tracked": 0
                if now_ms is None
                else self._mode.guard.sweep_tracked(s.filter_sweep_minutes, now_ms),
            },
            "dead": {
                "requests": s.filter_dead_requests,  # 0 = off
                "mins": s.filter_dead_minutes,
                "drops": c.dead,
                "revived": c.revived,
                "tracked": 0 if now_ms is None else self._mode.guard.dead_tracked(now_ms),
                "held": 0 if now_ms is None else self._mode.guard.dead_held(now_ms),
            },
        }

    def clear_flow_memory(self) -> None:
        """``filter flow clear``: every conversation, login key and waiting request."""
        for mode in self._modes:
            mode.flows.clear()
            mode.guard.clear()

    def reset_filter_counters(self) -> None:
        """``clear stats``: counters only; settings and the advert cache stay."""
        self.filter_counters = FilterCounters()
        for mode in self._modes:
            mode.flows.evicted = 0

    def _build_filter_content(self) -> None:
        """Keys the content checks may read, blocked channels, allow exceptions and path
        prefixes. Throttle state and per-entry counts of removed entries are dropped."""
        s = self.settings
        by_name: dict[str, int] = {"Public": DMC_PUBLIC_CHANNEL_HASH}
        self._watched = []
        for name in s.filter_watch:
            key = s.filter_watch_keys.get(name)
            secret = bytes.fromhex(key) if key else dmc_channel_secret(name)
            by_name[name] = dmc_channel_hash(secret)
            self._watched.append((by_name[name], secret))
        # Per entry: hash byte, the key to verify with (None = hash byte alone) and
        # the counter it reports under.
        self._blocked_channels = [_channel_entry(entry) for entry in s.filter_channels]
        self._whitelist = [_channel_entry(entry) for entry in s.filter_whitelist]
        # Scoped by hash byte like the firmware's AllowRule; None = every channel.
        self._allow = []
        for rule in s.filter_allow:
            scope = None
            if rule.channel:
                scope = by_name.get(rule.channel)
                if scope is None:
                    scope = dmc_channel_hash(dmc_channel_secret(rule.channel))
            self._allow.append((scope, rule.pattern, rule.channel))
        self._path_prefixes = [bytes.fromhex(p) for p in s.filter_paths]
        self._forged = frozenset(bytes.fromhex(h) for h in s.filter_forged_hops)
        rules = [(r.prefix, r.secs) for r in s.filter_keys]
        self._key_rules = sorted(
            ((bytes.fromhex(rule[0]), rule) for rule in rules), key=lambda r: -len(r[0])
        )
        senders = {r.pattern for r in s.filter_sender_rules}
        texts = {r.pattern for r in s.filter_text_rules}
        live = {("sender", p) for p in senders} | {("text", p) for p in texts}
        for mode in self._modes:
            mode.keys.keep_only(rules)
            mode.rule_last = {k: v for k, v in mode.rule_last.items() if k in live}
        self.filter_counters.forget_removed(
            {
                "channel": {key for _hash, _secret, key in self._blocked_channels},
                "path": set(s.filter_paths),
                "key": set(rules),
                "sender": senders,
                "sender_pass": senders,
                "text": texts,
                "text_pass": texts,
                "allow": {(pattern, channel) for _scope, pattern, channel in self._allow},
            }
        )

    def filter_snapshot(self, wall_now: float, now: float | None = None) -> dict:
        """Counters plus the configuration they are read against (DMC ``filter`` topic shape).

        With the monotonic ``now`` the daily whitelist check is brought up to date first.
        """
        s = self.settings
        c = self.filter_counters
        limit, hour = s.filter_whitelist_limit, s.filter_whitelist_limit_hour
        if now is not None:
            self._tick_budget(now, wall_now)
        unlisted = self._mode.budget.rows(limit) if limit else []
        top = sorted(c.sources.items(), key=lambda kv: (-kv[1], kv[0]))[:TOP_SOURCES]
        hash_top = sorted(c.hash_type.items(), key=lambda kv: (-kv[1], kv[0]))[:3]

        def rules(items: list, drops: dict[str, int], passes: dict[str, int]) -> list[dict]:
            return [
                {
                    "pattern": r.pattern,
                    "secs": r.secs,
                    "prob": r.prob,
                    "drops": drops.get(r.pattern, 0),
                    "pass": passes.get(r.pattern, 0),
                }
                for r in items
            ]

        return {
            "enabled": s.filter_enabled,
            "dryrun": s.filter_dryrun,
            "totals": c.totals(),
            "air_ms": round(c.air_ms, 1),
            "dryrun_hits": c.dryrun_hits,
            "hops": dict(c.hops),
            "rate": dict(c.rate),
            "hash": {
                "size": {f"{i + 1}B": n for i, n in enumerate(c.hash_size)},
                "top_types": dict(hash_top),
            },
            "malformed": dict(c.malformed),
            "channels": [
                {"hash": f"{h:02x}", "name": e.name or e.label, "drops": c.channel.get(key, 0)}
                for e, (h, _secret, key) in zip(
                    s.filter_channels, self._blocked_channels, strict=True
                )
            ],
            "top_sources": [{"hash": f"{h:02x}", "drops": n} for h, n in top],
            "advert": {
                "window_h": s.filter_advert_hours,
                "cache": self._mode.advert_window.count,
                "cache_size": DMC_ADVERT_CACHE_SIZE,
            },
            "advert_time": {
                "enabled": s.filter_advert_time,
                "skew_mins": s.filter_advert_skew_minutes,
                "replay": c.advert_replay,
                "future": c.advert_future,
            },
            "loop": {"enabled": s.filter_loop_check, "types": dict(c.loop)},
            "path_first": {"hops": s.filter_path_first, "later": c.path_later},
            "forged": {
                "listed": len(s.filter_forged_hops),  # 0 = inactive
                "run": s.filter_forged_run,
                "drops": c.forged,
                "dm": s.filter_forged_dm,
                "dm_drops": c.forged_dm,
            },
            "air": self._air_snapshot(now),
            "keys": [
                {"prefix": r.prefix, "secs": r.secs, "drops": c.key.get((r.prefix, r.secs), 0)}
                for r in s.filter_keys
            ],
            "flow": self._flow_snapshot(now),
            "unscoped": {"hops_max": dict(s.filter_unscoped_hops), "drops": dict(c.unscoped)},
            "whitelist": {
                "enabled": s.filter_whitelist_enabled,
                "channels": len(s.filter_whitelist),  # 0 = on but inactive
                "limit": {
                    "per_day": limit,
                    "hour": hour,
                    "passed": c.limit_passed,
                    "over": c.limit_over,
                    "checks": c.limit_checks,
                    "blocked": sum(1 for row in unlisted if row["state"] != "ok"),
                    "next_check_secs": self._mode.budget.secs_to_next_check(now, wall_now, hour)
                    if limit and now is not None
                    else None,
                    "unlisted": unlisted[:MAX_UNLISTED_ROWS],
                },
            },
            "age": {"max_mins": s.filter_age_minutes, "clock_set": dmc_clock_set(wall_now)},
            "paths": [{"prefix": p, "drops": c.path.get(p, 0)} for p in s.filter_paths],
            "senders": rules(s.filter_sender_rules, c.sender, c.sender_pass),
            "texts": rules(s.filter_text_rules, c.text, c.text_pass),
            "watch": list(s.filter_watch),
            "watch_private": [n for n in s.filter_watch if n in s.filter_watch_keys],
            "allow": [
                {
                    "pattern": pattern,
                    "channel": channel or "any",
                    **({} if scope is None else {"hash": f"{scope:02x}"}),
                    "hits": c.allow.get((pattern, channel), 0),
                }
                for scope, pattern, channel in self._allow
            ],
            "snr": {"min_db": s.filter_snr_min},
            "config": {
                name: {
                    "limit": t.rate_limit,
                    "secs": t.rate_secs,
                    "soft": t.soft,
                    "hops_max": t.hops_max,
                }
                for name, t in s.filter_types.items()
            },
        }

    def advert_limiter_snapshot(self) -> dict:
        return {
            "enabled": self.settings.advert_limiter_enabled,
            "tracked": self._mode.adverts.tracked,
            "allowed": sum(mode.adverts.allowed for mode in self._modes),
            "dropped": sum(mode.adverts.dropped for mode in self._modes),
        }

    def rx_delay_ms(self, raw: bytes, snr: float | None) -> float:
        """Score-based receive delay for a flood frame (0 = judge it now)."""
        if self.settings.rx_delay_base <= 0.0 or self.radio is None:
            return 0.0
        env = parse_packet_envelope(raw)
        if env is None or env.route_type not in (ROUTE_FLOOD, ROUTE_TRANSPORT_FLOOD):
            return 0.0
        score = packet_score(snr, self.radio.sf, len(raw))
        airtime = lora_airtime_ms(len(raw), self.radio, self.settings.preamble_symbols)
        return rx_delay_ms(score, airtime, self.settings.rx_delay_base)

    def airtime_used_ms(self, now: float) -> float:
        return self._mode.minute.used(now)

    def add_own_tx(self, now: float, airtime_ms: float) -> None:
        """Airtime of the radio's own sends, for the hourly budget."""
        self._hour_own.used(now)  # drops what is over an hour old
        if airtime_ms > 0:
            self._hour_own.entries.append((now, airtime_ms))

    def hour_used_ms(self, now: float) -> float:
        """Airtime counted against ``hour_budget_ms``: own sends plus forwards."""
        used = self._hour_own.used(now) + self._hour_armed.used(now)
        return used if self.armed else used + self._hour_shadow.used(now)

    def hour_budget_ms(self) -> float | None:
        """What the band in use leaves for one hour, less a margin (None = no known limit)."""
        limit = sub_band_duty_limit(self.radio.freq_mhz) if self.radio is not None else None
        if limit is None:
            return None
        return HOUR_WINDOW_SECONDS * 1000.0 * limit / 100.0 * HOUR_BUDGET_SHARE

    def _tick_budget(self, now: float, wall_now: float) -> None:
        """The whitelist limit's daily check. On every packet, so it never waits long."""
        s = self.settings
        limit, hour = s.filter_whitelist_limit, s.filter_whitelist_limit_hour
        if not s.filter_enabled or limit <= 0:
            return
        for mode in self._modes:
            if mode.budget.tick(now, wall_now, hour, limit) and mode is self._mode:
                self.filter_counters.limit_checks += 1

    # ── DMC duty-cycle region gating ─────────────────────────────────────

    def _gate_catch_up(self, mode: ModeState, now: float) -> None:
        """Replay the 10 s gate checks due up to ``now`` (``MyMesh::loop``)."""
        s = self.settings
        if not s.dc_gate_enabled:
            mode.gate_level = 0
            mode.gate_next = None
            return
        if mode.gate_next is None:
            mode.gate_next = now
        threshold = s.dc_gate_duty_threshold
        recover = max(0, threshold - s.dc_gate_duty_hysteresis)
        while mode.gate_next <= now:
            at = mode.gate_next
            duty = mode.tx_duty.percent(at)
            step = DC_GATE_INTERVAL_SECONDS
            if duty > threshold:
                if mode.gate_level < self._max_depth:
                    mode.gate_level += 1
            elif mode.gate_level > 0 and duty < recover:
                mode.gate_level -= 1
                step += self._rng.uniform(0.0, DC_GATE_RECOVER_JITTER_SECONDS)
            mode.gate_next = at + step
            if mode.gate_level == 0 and duty <= threshold:
                # Without new airtime the reading only falls, so nothing changes until now.
                if mode.gate_next <= now:
                    mode.gate_next = now + DC_GATE_INTERVAL_SECONDS
                break

    def _wildcard_gated(self) -> bool:
        return self._mode.gate_level >= 1 and self._max_depth > 0

    def _region_gated(self, name: str) -> bool:
        level = self._mode.gate_level
        depth = self._depths.get(name, 0)
        return (
            level >= 2
            and depth <= level - 1
            and depth < self._max_depth
            and name != self.settings.home_region
        )

    def add_tx(self, now: float, airtime_ms: float, *, pretended: bool = False) -> None:
        """Airtime the radio transmitted (``Dispatcher::loop`` at send complete), or
        ``pretended``: what shadow mode would have sent, which only shadow mode counts."""
        for mode in (self._for_shadow,) if pretended else self._modes:
            self._gate_catch_up(mode, now)
            if airtime_ms > 0:
                mode.tx_duty.add(now, airtime_ms)

    def gate_snapshot(self, now: float) -> dict:
        self._gate_catch_up(self._mode, now)
        gated = [r.name for r in self.settings.regions if self._region_gated(r.name)]
        return {
            "enabled": self.settings.dc_gate_enabled,
            "level": self._mode.gate_level,
            "max_level": self._max_depth,
            "duty_percent": self._mode.tx_duty.percent(now),
            "threshold": self.settings.dc_gate_duty_threshold,
            "hysteresis": self.settings.dc_gate_duty_hysteresis,
            "wildcard_gated": self._wildcard_gated(),
            "gated_regions": gated,
        }

    # ── seen table (OpenHop TTL + size cap) ──────────────────────────────

    def _was_seen(self, key: str, now: float) -> bool:
        ts = self._seen.get(key)
        if ts is None:
            return False
        if now - ts > self.settings.seen_ttl_seconds:
            del self._seen[key]
            return False
        return True

    def _mark_seen(self, key: str, now: float) -> None:
        self._seen[key] = now
        self._seen.move_to_end(key)
        while len(self._seen) > SEEN_TABLE_MAX:
            self._seen.popitem(last=False)

    # ── decision ─────────────────────────────────────────────────────────

    def decide(
        self, raw: bytes, facts: RxFacts, now: float, wall_now: float | None = None
    ) -> Decision:
        """Judge one received frame. ``now`` is a monotonic clock in seconds."""
        if wall_now is None:
            wall_now = datetime.now().timestamp()
        env = parse_packet_envelope(raw)
        if env is None:
            return Decision(False, "malformed", "", None, None, None, len(raw))

        ptype, route, hops, rx_len = env.payload_type, env.route_type, env.hop_count, len(raw)
        pkt_hash = packet_hash(
            env.payload_type, env.payload, env.path_byte if env.payload_type == PT_TRACE else None
        )

        score = packet_score(facts.snr, self.radio.sf, rx_len) if self.radio else None
        self._pending_dryrun = None
        self._pending_advert = None
        self._undo_advert = Claim()
        self._mode.keys.forget_undo()
        self._mode.guard.forget_undo()

        def drop(reason: str, policy: PolicyDecision | None = None) -> Decision:
            # Only a relayed packet uses up a key rule's period, a login target or counts as
            # a request. A repeated direct packet does, as in the firmware: it checks later.
            if reason != "duplicate":
                self.undo_last()
            saved = None
            if reason in SAVED_AIRTIME_REASONS and self.radio is not None:
                saved = self._relay_airtime_ms(env, rx_len)
                if reason in FILTER_REASONS:
                    self.filter_counters.air_ms += saved
            return Decision(
                False,
                reason,
                pkt_hash,
                policy_action=policy.action if policy and policy.matched else None,
                policy_rule_id=policy.rule_id if policy and policy.matched else None,
                policy_passes=policy.passes if policy else (),
                saved_airtime_ms=saved,
                score=score,
                payload_type=ptype,
                route_type=route,
                hop_count=hops,
                rx_len=rx_len,
            )

        if env.payload_version != PAYLOAD_VER_1:
            return drop("unsupported_version")
        if self.public_key is None or len(self.public_key) < 3:
            return drop("no_identity")
        if self.radio is None:
            return drop("no_radio")

        self._gate_catch_up(self._mode, now)
        self._tick_budget(now, wall_now)
        policy = evaluate_layers(
            self._managed_before,
            self.settings.policy,
            self._managed_after,
            self._policy_fields(env, facts),
            packet_hash=pkt_hash,
            now=now,
            state=self._mode.policy,
        )
        if policy.action == "drop":
            return drop("policy_drop", policy)

        if env.route_type in (ROUTE_DIRECT, ROUTE_TRANSPORT_DIRECT):
            result = self._decide_direct(raw, env, facts, pkt_hash, now)
        else:
            result = self._decide_flood(raw, env, facts, pkt_hash, now, wall_now)

        if isinstance(result, str):
            return drop(result, policy)
        forwarded, kind, priority, delay_ms = result
        dryrun = self._pending_dryrun

        if len(forwarded) > MAX_RAW_SEND_LEN:
            return drop("too_large", policy)

        airtime = lora_airtime_ms(len(forwarded), self.radio, self.settings.preamble_symbols)
        if delay_ms is None:
            factor = (
                self.settings.tx_delay_factor
                if kind == "flood"
                else self.settings.direct_tx_delay_factor
            )
            delay_ms = airtime * factor * (self._rng.randrange(5001) / 1000.0)
            if (
                self.settings.use_score_for_tx
                and score is not None
                and delay_ms >= SCORE_DELAY_MIN_MS
            ):
                # OpenHop: a strong reception forwards sooner, never below 20 %.
                delay_ms *= max(0.2, 1.0 - score)
        delay_ms = min(delay_ms, float(self.settings.max_tx_delay_ms))

        if (
            self.settings.duty_cycle_enforced
            and self._mode.minute.used(now) + airtime > self.settings.max_airtime_per_minute_ms
        ):
            return drop("duty_cycle", policy)
        hour_budget, hour_used = self.hour_budget_ms(), self.hour_used_ms(now)
        if hour_budget is not None and hour_used + airtime > hour_budget:
            return drop("duty_cycle", policy)
        self._mode.minute.entries.append((now, airtime))
        (self._hour_armed if self.armed else self._hour_shadow).entries.append((now, airtime))
        if self._pending_advert is not None:
            self._mode.advert_window.record(self._pending_advert, now)
            stamp = None
            if self.settings.filter_advert_time:
                stamp = self._advert_times.record(
                    self._pending_advert,
                    _advert_stamp(env.payload),
                    wall_now,
                    self.settings.filter_advert_skew_minutes,
                )
            window = (self._pending_advert, now) if self.settings.filter_advert_hours else None
            self._undo_advert = Claim(advert=window, stamp=stamp)

        return Decision(
            True,
            kind,
            pkt_hash,
            forwarded=forwarded,
            priority=priority,
            delay_ms=delay_ms,
            airtime_ms=airtime,
            policy_action=policy.action if policy.matched else None,
            policy_rule_id=policy.rule_id if policy.matched else None,
            policy_passes=policy.passes,
            score=score,
            payload_type=ptype,
            route_type=route,
            hop_count=hops,
            rx_len=rx_len,
            filter_dryrun=dryrun,
            claim=self._claim(),
        )

    def _claim(self) -> Claim | None:
        claim = replace(
            self._mode.guard.claimed(),
            key=self._mode.keys.claimed(),
            advert=self._undo_advert.advert,
            stamp=self._undo_advert.stamp,
        )
        return None if claim == Claim() else claim

    def undo_last(self) -> None:
        """The packet judged last is not relayed after all: its key rule period, login target,
        request, advert window and advert time do not count. Conversation budgets and rate
        limits stay used, as in the firmware."""
        self._mode.keys.undo()
        self._mode.guard.undo()
        self._give_back_advert(self._mode, self._undo_advert)
        self._undo_advert = Claim()

    def _give_back_advert(self, mode: ModeState, claim: Claim) -> None:
        if claim.advert is not None:
            mode.advert_window.give_back(*claim.advert)
        if claim.stamp is not None:
            self._advert_times.give_back(*claim.stamp)

    def give_back(self, claim: Claim | None) -> None:
        """``undo_last`` for a forward that was dropped later, with others judged since.
        Only armed mode hands forwards on, so they are its own, also after a disarm."""
        if claim is None:
            return
        if claim.key is not None:
            self._for_armed.keys.give_back(*claim.key)
        self._for_armed.guard.give_back(claim)
        self._give_back_advert(self._for_armed, claim)

    def _relay_airtime_ms(self, env: ParsedPacketEnvelope, rx_len: int) -> float:
        """Airtime of re-sending a packet: a flood grows by our hash, a direct one loses it."""
        assert self.radio is not None
        if env.route_type in (ROUTE_FLOOD, ROUTE_TRANSPORT_FLOOD):
            sent_len = rx_len + env.hash_size
        else:
            sent_len = max(1, rx_len - env.hash_size)
        return lora_airtime_ms(sent_len, self.radio, self.settings.preamble_symbols)

    def _filter_hit(self, reason: str, env: ParsedPacketEnvelope, rx_len: int) -> str | None:
        """``Filter::drop``: the reason, or None in dry-run, where a hit is counted and
        billed as "would have saved" and the packet is still forwarded."""
        if not self.settings.filter_dryrun:
            return reason
        self._pending_dryrun = reason
        self.filter_counters.dryrun_hits += 1
        self.filter_counters.air_ms += self._relay_airtime_ms(env, rx_len)
        return None

    def _our_hash(self, size: int) -> bytes:
        assert self.public_key is not None
        return self.public_key[:size]

    def _decide_direct(
        self, raw: bytes, env: ParsedPacketEnvelope, facts: RxFacts, pkt_hash: str, now: float
    ) -> tuple[bytes, str, int, float | None] | str:
        head = _header_and_codes(raw, env)

        if env.payload_type == PT_TRACE:
            # Mesh.cpp: our hash is matched in the payload at offset path_len << path_sz,
            # and the forward appends this reception's SNR (not a hash) to the path.
            if env.path_byte >= MAX_PATH_SIZE:
                return "path_full"
            if len(env.payload) < 9:
                return "malformed"
            path_sz = env.payload[8] & 0x03
            hashes = env.payload[9:]
            offset = env.path_byte << path_sz
            width = 1 << path_sz
            if offset >= len(hashes):
                return "trace_end"
            if hashes[offset : offset + width] != self._our_hash(width)[:width]:
                return "not_next_hop"
            if self._was_seen(pkt_hash, now):
                return "duplicate"
            self._mark_seen(pkt_hash, now)
            snr = facts.snr if facts.snr is not None else 0.0
            snr_byte = max(-128, min(127, int(snr * 4))) & 0xFF
            forwarded = (
                head + bytes([env.path_byte + 1]) + env.path + bytes([snr_byte]) + env.payload
            )
            return forwarded, "trace", 5, None

        if env.payload_type == PT_CONTROL and env.payload and env.payload[0] & 0x80:
            return "control_zero_hop"

        if env.hop_count == 0:
            # Zero-hop direct: delivered to whoever heard it; the firmware only marks it seen.
            self._mark_seen(pkt_hash, now)
            return "zero_hop"

        size = env.hash_size
        if env.path[:size] != self._our_hash(size):
            return "not_next_hop"

        if self.settings.filter_enabled:
            reason = self._dmc_node_checks(env, facts, now)
            if reason is not None and self._filter_hit(reason, env, len(raw)) is not None:
                return reason

        rest = env.path[size:]
        new_path_byte = _encode_path_byte(size, env.hop_count - 1)

        if env.payload_type == PT_MULTIPART:
            # forwardMultipartDirect: only a multipart ACK is relayed, regenerated as a
            # plain DIRECT ACK without the multipart byte, (remaining + 1) * 300 ms later.
            if len(env.payload) < 5 or (env.payload[0] & 0x0F) != PT_ACK:
                return "multipart_unsupported"
            inner = env.payload[1:]
            key = packet_hash(PT_MULTIPART, inner)
            if self._was_seen(key, now):
                return "duplicate"
            self._mark_seen(key, now)
            remaining = env.payload[0] >> 4
            header = (PT_ACK << 2) | ROUTE_DIRECT
            forwarded = bytes([header, new_path_byte]) + rest + inner
            return forwarded, "multipart_ack", 0, float((remaining + 1) * MULTIPART_ACK_SPACING_MS)

        if self._was_seen(pkt_hash, now):
            return "duplicate"
        self._mark_seen(pkt_hash, now)

        if env.payload_type == PT_ACK:
            # routeDirectRecvAcks: regenerated as a plain DIRECT ACK (transport codes
            # dropped), sent with no retransmit delay.
            header = (PT_ACK << 2) | ROUTE_DIRECT
            forwarded = bytes([header, new_path_byte]) + rest + env.payload
            return forwarded, "ack", 0, 0.0

        forwarded = head + bytes([new_path_byte]) + rest + env.payload
        return forwarded, "direct", 0, None

    def _decide_flood(
        self,
        raw: bytes,
        env: ParsedPacketEnvelope,
        facts: RxFacts,
        pkt_hash: str,
        now: float,
        wall_now: float,
    ) -> tuple[bytes, str, int, float | None] | str:
        ptype = env.payload_type
        payload = env.payload
        if ptype not in FLOOD_FORWARDED_TYPES:
            return "type_not_forwarded"

        # Minimum lengths from the Mesh.cpp switch ("incomplete ... packet").
        if ptype == PT_ACK and len(payload) < 4:
            return "malformed"
        if ptype in PEER_TYPES and len(payload) <= 2 + CIPHER_MAC_SIZE:
            return "malformed"
        if ptype == PT_ANON_REQ and len(payload) <= 1 + PUB_KEY_SIZE + 2:
            return "malformed"
        if ptype in (PT_GRP_TXT, PT_GRP_DATA) and len(payload) <= 3:
            return "malformed"
        if ptype == PT_ADVERT:
            if len(payload) < PUB_KEY_SIZE + 4 + SIGNATURE_SIZE:
                return "malformed"
            if payload[:PUB_KEY_SIZE] == (self.public_key or b"")[:PUB_KEY_SIZE]:
                return "own_origin"

        if self._was_seen(pkt_hash, now):
            return "duplicate"
        self._mark_seen(pkt_hash, now)

        if ptype == PT_ADVERT and not verify_advert_signature(payload):
            return "bad_signature"
        if facts.own_origin:
            return "own_origin"
        if facts.for_us:
            return "for_us"

        # Region map / unscoped (simple_repeater onRecvPacket + allowPacketForward).
        # Transport code 0 is the wildcard (RegionMap::findMatch, #3568) and obeys its
        # flags and gate like a plain flood (DMC MeshCore #22).
        unscoped = not is_scoped(env.transport_codes)
        if unscoped:
            if not self.settings.unscoped_flood_allow:
                return "unscoped_denied"
            if self._wildcard_gated():
                return "region_gated"
        else:
            reason = self._region_block_reason(env)
            if reason is not None:
                return reason

        hops = env.hop_count
        s = self.settings
        if (
            hops >= s.flood_max
            or (unscoped and hops >= s.flood_max_unscoped)
            or (ptype == PT_ADVERT and hops >= s.flood_max_advert)
        ):
            return "flood_max"

        if s.loop_detect != "off":
            size = env.hash_size
            ours = self._our_hash(size)
            count = sum(1 for i in range(hops) if env.path[i * size : (i + 1) * size] == ours)
            if count >= LOOP_MAX_COUNTERS[s.loop_detect][size]:
                return "loop"

        if hops >= 63 or (hops + 1) * env.hash_size > MAX_PATH_SIZE:
            return "path_full"

        if s.filter_enabled:
            reason = self._dmc_filter(env, facts, now, wall_now)
            if reason is not None and self._filter_hit(reason, env, len(raw)) is not None:
                return reason

        if (
            ptype == PT_ADVERT
            and s.advert_limiter_enabled
            and not self._mode.adverts.allow(bytes(payload[:PUB_KEY_SIZE]), now)
        ):
            return "advert_rate"

        forwarded = (
            _header_and_codes(raw, env)
            + bytes([_encode_path_byte(env.hash_size, hops + 1)])
            + env.path
            + self._our_hash(env.hash_size)
            + payload
        )
        # Mesh::routeRecvPacket: priority = new hop count (closer sources first).
        return forwarded, "flood", hops + 1, None

    def _region_block_reason(self, env: ParsedPacketEnvelope) -> str | None:
        """``RegionMap::findMatch``: the first listed region whose code matches and that
        is neither denied nor gated lets the flood through. Otherwise say why not.

        Only hashtag (auto-key) regions exist here; the firmware's stored private
        region keys have no host equivalent.
        """
        codes = env.transport_codes
        if not codes:
            return "unknown_region"
        blocked: str | None = None
        for region in self.settings.regions:
            if compute_transport_code(region.name, env.payload_type, env.payload) != codes[0]:
                continue
            if region.deny_flood:
                blocked = blocked or "region_denied"
            elif self._region_gated(region.name):
                blocked = blocked or "region_gated"
            else:
                return None
        return blocked or "unknown_region"

    def _dmc_node_checks(self, env: ParsedPacketEnvelope, facts: RxFacts, now: float) -> str | None:
        """The start of ``Filter::allowPacketForward``, the part direct packets go through
        too: key rules, login sweep, requests nobody answers, conversation limits.

        Ahead of the free pass for contacts: a key rule also stops a contact, the other
        checks leave contacts alone or give them more room.
        """
        s = self.settings
        c = self.filter_counters
        ptype = env.payload_type
        payload = env.payload
        direct = env.route_type in (ROUTE_DIRECT, ROUTE_TRANSPORT_DIRECT)
        now_ms = to_ms(now)

        def sourced(reason: str) -> str:
            src = _dmc_src_hash(ptype, payload)
            if src is not None:
                _bump(c.sources, src)
            return reason

        key = packet_key(ptype, payload) if self._key_rules or s.filter_sweep_targets else None
        if key is not None:
            rule = next((r for prefix, r in self._key_rules if key.startswith(prefix)), None)
            if rule is not None and not self._mode.keys.allow(rule, now_ms):
                _bump(c.key, rule)
                return sourced("filter_key")
        # A reply shows its sender is still there, also over a direct route and whatever
        # becomes of the reply itself.
        if s.filter_dead_requests and (reply := reply_of(ptype, payload)) is not None:
            # Both modes hear it, but it is one answer.
            lifted = [mode.guard.dead_reply(*reply) for mode in self._modes]
            c.revived += any(lifted)
        if direct and not s.filter_flow_direct:
            return None
        if (s.filter_sweep_targets or s.filter_dead_requests) and (
            request := request_of(ptype, payload)
        ) is not None:
            dst, src = request
            login = ptype == PT_ANON_REQ
            known = (
                bytes(payload[1 : 1 + PUB_KEY_SIZE]) in facts.acl_keys
                if login
                else src in facts.acl_hashes
            )
            if (
                s.filter_sweep_targets
                and login
                and key is not None
                and not known
                and not self._mode.guard.sweep_allow(
                    key, dst, s.filter_sweep_targets, s.filter_sweep_minutes, now_ms
                )
            ):
                c.sweep += 1
                return sourced("filter_sweep")
            # Floods only: a direct request is often answered by a bare ACK, which names nobody.
            if (
                s.filter_dead_requests
                and not direct
                and not known
                and dst not in facts.acl_hashes
                and not self._mode.guard.dead_allow(
                    dst, src, s.filter_dead_requests, s.filter_dead_minutes, now_ms
                )
            ):
                c.dead += 1
                return sourced("filter_dead")
        if s.filter_flow:
            flow = flow_of(ptype, payload, b"" if direct else env.path[: env.hash_size])
            if flow is not None and not self._mode.flows.allow(
                *flow, self._flow_mult(flow[0], payload, facts), now_ms
            ):
                _bump(c.flow, flow[0])
                c.flow_direct += direct
                return sourced("filter_flow")
        return None

    def _flow_mult(self, cls: str, payload: bytes, facts: RxFacts) -> int:
        """``Filter::flowMult``: more room for a conversation with one of our contacts."""
        if cls == "group":
            return 1  # a conversation here is a channel, not a node
        known = payload[0] in facts.acl_hashes or (
            bytes(payload[1 : 1 + PUB_KEY_SIZE]) in facts.acl_keys
            if cls == "anon"
            else payload[1] in facts.acl_hashes
        )
        return self.settings.filter_flow_acl if known else 1

    def _dmc_filter(
        self, env: ParsedPacketEnvelope, facts: RxFacts, now: float, wall_now: float
    ) -> str | None:
        """DMC ``Filter::allowPacketForward`` for a flood packet, or None to pass.

        Order follows dmc-dev: the checks on one node or conversation, contacts pass, minimum
        SNR, hash size, loop check, path prefixes,
        made-up hops, airtime gate, hops, unscoped hops, advert time, per-origin advert
        window, group checks, rate limiter.
        Group data only meets the channel lists, group text also the content checks. A
        packet one of those drops does not consume the rate budget its type shares: the
        limiter runs last. The firmware's multipart check is left out: MULTIPART floods are
        never forwarded, so it could not decide anything.
        Values are range-checked by the settings model.
        """
        s = self.settings
        c = self.filter_counters
        ptype = env.payload_type
        payload = env.payload
        name = PAYLOAD_TYPE_NAMES.get(ptype, f"TYPE_{ptype}")
        reason = self._dmc_node_checks(env, facts, now)
        if reason is not None:
            return reason
        if (
            ptype in DMC_ACL_TYPES
            and len(payload) >= 2
            and (payload[0] in facts.acl_hashes or payload[1] in facts.acl_hashes)
        ):
            return None
        # FilterStat::recordSrc: only these reasons attribute a source.
        src = _dmc_src_hash(ptype, payload)

        def sourced(reason: str) -> str:
            if src is not None:
                _bump(c.sources, src)
            return reason

        # SnrGate::tooWeak; a frame without a reading is not judged.
        if s.filter_snr_min is not None and facts.snr is not None and facts.snr < s.filter_snr_min:
            c.snr += 1
            return sourced("filter_snr")
        if env.hash_size < s.filter_min_hash_bytes:
            c.hash_size[min(env.hash_size, 4) - 1] += 1
            _bump(c.hash_type, name)
            return sourced("filter_hash")
        if s.filter_loop_check and dmc_path_repeats(env.path, env.hash_size):
            _bump(c.loop, name)
            return sourced("filter_loop")
        first = s.filter_path_first
        slot = dmc_path_match(env.path, env.hash_size, self._path_prefixes, first)
        if slot >= 0:
            _bump(c.path, s.filter_paths[slot])
            return sourced("filter_path")
        if first > 0:
            rest = env.path[first * env.hash_size :]
            if dmc_path_match(rest, env.hash_size, self._path_prefixes) >= 0:
                c.path_later += 1  # relayed: the blocked repeater only passed it on
        # Channel traffic, and direct messages when asked: other types over a real route of
        # listed repeaters are left alone.
        if self._forged_type(ptype) and dmc_forged_start(
            env.path, env.hash_size, self._forged, s.filter_forged_run
        ):
            if ptype == PT_TXT_MSG:
                c.forged_dm += 1
                return sourced("filter_forged_dm")
            c.forged += 1
            return "filter_forged"  # no source: who sent it is not in the packet
        if s.filter_air_gate and self._air_gate_drops(env, now):
            c.air_gate += 1
            return sourced("filter_air")
        limits = s.filter_types.get(name)
        if limits is not None and env.hop_count >= limits.hops_max:
            _bump(c.hops, name)
            return sourced("filter_hops")
        # A second, usually lower, hop limit for floods without a region.
        unscoped_max = s.filter_unscoped_hops.get(name)
        if (
            unscoped_max is not None
            and not is_scoped(env.transport_codes)
            and env.hop_count >= unscoped_max
        ):
            _bump(c.unscoped, name)
            return sourced("filter_unscoped")
        # Ahead of the advert window, so an old recording never starts or uses one.
        if s.filter_advert_time and ptype == PT_ADVERT:
            verdict = self._advert_times.check(
                bytes(payload[:PUB_KEY_SIZE]),
                _advert_stamp(payload),
                wall_now,
                s.filter_advert_skew_minutes,
            )
            if verdict is not None:
                if verdict == "replay":
                    c.advert_replay += 1
                else:
                    c.advert_future += 1
                return sourced("filter_advert_time")
        # Ahead of the per-type limiter, so a repeat advert never eats a legitimate one's budget.
        origin = bytes(payload[:PUB_KEY_SIZE]) if ptype == PT_ADVERT else None
        if origin is not None and not self._mode.advert_window.check(origin, now):
            c.advert += 1
            return sourced("filter_advert")
        if ptype == PT_GRP_TXT:
            reason = self._dmc_group_text(payload, now, wall_now)
        elif ptype == PT_GRP_DATA and len(payload) > 1 + CIPHER_MAC_SIZE:
            reason = self._dmc_channel_lists(payload)
        else:
            reason = None
        if reason is not None:
            return reason
        limiter = self._mode.limiters.get(ptype)
        if limiter is not None and not limiter.allow(now, self._rng.randrange(256)):
            _bump(c.rate, name)
            return sourced("filter_rate")
        # Only an advert that is really relayed starts its origin's window (``decide``).
        self._pending_advert = origin
        return None

    def _air_gate_drops(self, env: ParsedPacketEnvelope, now: float) -> bool:
        """``Filter::airGateDrops``: the neighbour this was heard from is at its limit.

        Channel traffic and adverts only, so nobody is locked out of a repeater behind a
        busy neighbour. Channels on an active whitelist still pass.
        """
        limit = self._air_limit()
        group = env.payload_type in GROUP_TYPES
        if limit == 0 or not (group or env.payload_type == PT_ADVERT):
            return False
        neighbour = dmc_last_hop(env.path, env.hash_size)
        if neighbour is None or self._air.used_ms(neighbour, now) < limit * AIR_TENTH_MS:
            return False
        return not (
            group
            and len(env.payload) > 1 + CIPHER_MAC_SIZE
            and self.settings.filter_whitelist_enabled
            and _match_channel(self._whitelist, env.payload) is not None
        )

    def _dmc_channel_lists(self, payload: bytes) -> str | None:
        """``Filter::channelListsDrop``: the channel block list, then the whitelist, for a
        GRP_TXT or GRP_DATA long enough to hold a hash byte and a MAC.

        With a daily limit an unlisted channel's hash byte may still send its budget; over
        it the drop counts as a whitelist drop like any other.
        """
        s = self.settings
        c = self.filter_counters
        blocked = _match_channel(self._blocked_channels, payload)
        if blocked is not None:
            _bump(c.channel, blocked)
            return "filter_channel"
        # On but empty has no effect.
        if not s.filter_whitelist_enabled or not self._whitelist:
            return None
        if _match_channel(self._whitelist, payload) is not None:
            return None
        if s.filter_whitelist_limit > 0:
            if self._mode.budget.allow(payload[0], s.filter_whitelist_limit):
                c.limit_passed += 1
                return None
            c.limit_over += 1
        c.whitelist += 1
        return "filter_whitelist"

    def _dmc_group_text(self, payload: bytes, now: float, wall_now: float) -> str | None:
        """GRP_TXT checks: channel block, malformed scan (Public), then age limit and
        sender / text rules on Public plus the watch list. Decrypts once."""
        s = self.settings
        c = self.filter_counters
        if len(payload) <= 1 + CIPHER_MAC_SIZE:
            c.malformed["short"] += 1
            return "filter_malformed"
        reason = self._dmc_channel_lists(payload)
        if reason is not None:
            return reason

        want_malformed = s.filter_malformed and payload[0] == DMC_PUBLIC_CHANNEL_HASH
        want_rules = bool(s.filter_sender_rules or s.filter_text_rules)
        want_content = want_rules or s.filter_age_minutes > 0
        if not want_malformed and not want_content:
            return None
        # About one channel in 256 shares a hash byte, so every key that has it is tried
        # until one's MAC checks out: Public's first, then the watch list's.
        data = b""
        if payload[0] == DMC_PUBLIC_CHANNEL_HASH:
            data = _dmc_decrypt(bytes.fromhex(PUBLIC_CHANNEL_KEY), payload)
        is_public = bool(data)
        if not data and want_content:
            data = self._decrypt_watched(payload)

        # Public only: a private channel sharing its hash byte is not scanned.
        if want_malformed and is_public:
            reason = _dmc_message_invalid(data, wall_now)
            if reason is not None:
                c.malformed[reason] += 1
                return "filter_malformed"

        # MessageAge::outsideLimit: a stamp more than the limit before or after now.
        if s.filter_age_minutes > 0 and len(data) >= 4:
            stamp = int.from_bytes(data[0:4], "little")
            if dmc_clock_set(wall_now) and abs(int(wall_now) - stamp) > s.filter_age_minutes * 60:
                c.age += 1
                return "filter_age"

        if want_rules and data:
            parsed = dmc_parse_group_text(data)
            if parsed is not None and not self._allowed(payload[0], parsed[0]):
                sender, text = parsed
                roll = self._rng.randrange(100)  # one roll for both lists, like the firmware
                pattern = self._evaluate_rules(
                    "sender", s.filter_sender_rules, lambda p: match_name(p, sender), now, roll
                )
                if pattern is not None:
                    _bump(c.sender, pattern)
                    return "filter_sender"
                pattern = self._evaluate_rules(
                    "text", s.filter_text_rules, lambda p: match_text(p, text), now, roll
                )
                if pattern is not None:
                    _bump(c.text, pattern)
                    return "filter_text"
        return None

    def _decrypt_watched(self, payload: bytes) -> bytes:
        """``decryptWatched``: plaintext under the first watched key that opens it."""
        for channel_hash, secret in self._watched:
            if channel_hash == payload[0] and (data := _dmc_decrypt(secret, payload)):
                return data
        return b""

    def _allowed(self, channel_hash: int, sender: bytes) -> bool:
        """``findAllow``: an exception covers this sender on this channel (counted)."""
        for scope, pattern, channel in self._allow:
            if (scope is None or scope == channel_hash) and match_name(pattern, sender):
                _bump(self.filter_counters.allow, (pattern, channel))
                return True
        return False

    def _evaluate_rules(
        self,
        kind: str,
        rules: list[FilterRule],
        match: Callable[[str], bool],
        now: float,
        roll: int,
    ) -> str | None:
        """``FilterRules::evaluate``: the pattern of the first rule that decides to drop.

        A failed roll or a within-budget throttle pass steps aside to the next rule;
        a throttle window is not extended by over-rate matches.
        """
        c = self.filter_counters
        passes = c.sender_pass if kind == "sender" else c.text_pass
        for rule in rules:
            if not match(rule.pattern):
                continue
            if rule.prob < 100 and roll >= rule.prob:
                continue
            if rule.secs > 0:
                key = (kind, rule.pattern)
                last = self._mode.rule_last.get(key)
                if last is None or now - last >= rule.secs:
                    self._mode.rule_last[key] = now
                    _bump(passes, rule.pattern)
                    continue
            return rule.pattern
        return None

    def _policy_fields(self, env: ParsedPacketEnvelope, facts: RxFacts) -> dict:
        """OpenHop policy context fields for one packet."""
        channel_hash = (
            f"{env.payload[0]:02x}"
            if env.payload_type in (PT_GRP_TXT, PT_GRP_DATA) and env.payload
            else None
        )
        path_hashes = (
            [env.path[i : i + env.hash_size].hex() for i in range(0, len(env.path), env.hash_size)]
            if env.payload_type != PT_TRACE
            else []
        )
        codes = env.transport_codes
        is_flood = env.route_type in (ROUTE_FLOOD, ROUTE_TRANSPORT_FLOOD)
        if not is_flood:
            region = None
        elif not is_scoped(codes):
            region = "unscoped"
        else:
            region = facts.region
        return {
            "route_type": env.route_type,
            "payload_type": env.payload_type,
            "payload_length": len(env.payload),
            "path_hash_size": env.hash_size,
            "hop_count": env.hop_count,
            "rssi": facts.rssi,
            "snr": facts.snr,
            "channel_hash": channel_hash,
            "channel_sender": facts.channel_sender,
            "channel_message_body": facts.channel_message_body,
            "channel_decryptable": facts.channel_decryptable,
            "path_hashes": path_hashes,
            "transport_code_0": codes[0] if codes else None,
            "transport_code_1": codes[1] if codes else None,
            "payload_hex": env.payload.hex(),
            "channel_name": facts.channel_name,
            "region": region,
            "path_first": path_hashes[0] if path_hashes else None,
            "path_last": path_hashes[-1] if path_hashes else None,
            "path_string": ">".join(path_hashes),
        }
