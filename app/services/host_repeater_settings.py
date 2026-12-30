"""Host repeater settings model (plan 29, Phases 1-4).

RTFM-EV can act as the repeater for its companion radio (firmware client repeat
stays off): every received frame is judged by a server-side policy and, once a
later phase arms it, re-sent with the raw-packet command. This module holds the
typed, strictly validated settings document for that policy. It has no I/O.

Where the defaults come from:
- Delay factors, the 5 s delay cap, the 60 s duty-cycle window and
  ``max_airtime_per_minute`` 3600 ms, and the seen-table TTL follow OpenHop
  (``openhop_repeater/repeater/engine.py``, ``airtime.py``).
- ``flood_max*`` and ``loop_detect`` follow the stock repeater firmware
  (MeshCore ``examples/simple_repeater/MyMesh.cpp``, ``src/helpers/RoutingPolicy.h``).
- The ``filter_*`` block ports the DMC ``dmc-dev`` repeater RF packet filter at
  acfe4539 (``examples/simple_repeater/Filter.{h,cpp}``, ``Limiter.h``,
  ``AdvertLimiter.h``, ``AdvertTime.h``, ``ChannelBudget.h``, ``FilterChecks.h``,
  ``PathBlock.h``, ``PathLoop.h``, ``SenderRules.h``, ``MessageAge.h``,
  ``MessageContent.h``, ``ChannelKey.h``, ``ForgedHops.h``, ``AirMeter.h``,
  ``KeyRules.h``, ``FlowGuard.h``, ``FlowLimiter.h``).
- ``neighbor_poll_*`` follows the DMC observer's periodic neighbours table
  (``MyMesh::sendNodeDiscoverReq`` / ``startNeighborDiscover``, 12-336 h, default 24 h).
- ``policy`` uses the OpenHop policy-engine rule format (``repeater/policy_engine.py``).
- ``regions``, ``home_region`` and ``dc_gate*`` follow the DMC ``dmc-dev`` repeater
  region map and duty-cycle region gating (``src/helpers/RegionMap.{h,cpp}``,
  ``examples/simple_repeater/MyMesh.cpp``).
- ``rx_delay_base`` is the repeater's ``rxdelay`` (``MyMesh::calcRxDelay``,
  ``Dispatcher::checkRecv``); ``use_score_for_tx`` and the ``advert_*`` token bucket
  follow OpenHop (``engine.py`` ``_calculate_tx_delay``, ``handler_helpers/advert.py``).
"""

from __future__ import annotations

import math
import re
from typing import Any, Literal

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    ValidationInfo,
    field_validator,
    model_validator,
)
from pydantic_core import PydanticCustomError

from app.pattern_guard import slow_pattern_reason
from app.services.host_repeater_patterns import valid_pattern

# MeshCore payload types (src/Packet.h), keyed by the names the DMC filter uses.
PAYLOAD_TYPE_NAMES: dict[int, str] = {
    0x00: "REQ",
    0x01: "RESPONSE",
    0x02: "TXT_MSG",
    0x03: "ACK",
    0x04: "ADVERT",
    0x05: "GRP_TXT",
    0x06: "GRP_DATA",
    0x07: "ANON_REQ",
    0x08: "PATH",
    0x09: "TRACE",
    0x0A: "MULTIPART",
    0x0B: "CONTROL",
}
PAYLOAD_TYPE_BY_NAME: dict[str, int] = {name: code for code, name in PAYLOAD_TYPE_NAMES.items()}

LoopDetectMode = Literal["off", "minimal", "moderate", "strict"]
PolicyAction = Literal["allow", "drop", "log_only"]
# Which matched stream shares a rule's ``throttle_seconds`` budget: the whole rule
# (the jhuebert repeater filter), or one budget per sender / channel / first path hop.
ThrottleKey = Literal["rule", "sender", "channel", "path_first"]
AclBypass = Literal["off", "contacts", "favorites"]

# OpenHop policy fields a companion host can evaluate. OpenHop's rx_radio_id,
# local_transmission and mode have no meaning here and are left out.
POLICY_FIELDS: tuple[str, ...] = (
    "route_type",
    "payload_type",
    "payload_length",
    "path_hash_size",
    "hop_count",
    "rssi",
    "snr",
    "channel_hash",
    "channel_sender",
    "channel_message_body",
    "channel_decryptable",
    "path_hashes",
    "transport_code_0",
    "transport_code_1",
    "payload_hex",
    # Host additions (jhuebert repeater filter parity): the decrypted channel's name,
    # the resolved flood region (``unscoped`` for plain floods), and the flood path as
    # first hop, last hop and ``"10>a1>b2"`` string for position matching.
    "channel_name",
    "region",
    "path_first",
    "path_last",
    "path_string",
)
# Canonical OpenHop operator names (policy_engine._compare also accepts short aliases;
# the stored document only uses these). ``matches`` is a host addition: a Python
# regular expression searched in the field (anchor with ``^``/``$``, ``(?i)`` for
# case-insensitive), replacing the repeater filter's TinyRegex.
POLICY_OPERATORS: tuple[str, ...] = (
    "equals",
    "not_equals",
    "greater_than",
    "greater_or_equal",
    "less_than",
    "less_or_equal",
    "contains",
    "in",
    "intersects",
    "starts_with",
    "ends_with",
    "matches",
)
MAX_REGEX_LENGTH = 128
POLICY_OBJECT_GROUPS: tuple[str, ...] = ("channel_hash_groups", "pubkey_groups")
MAX_POLICY_RULES = 100
MAX_CONDITION_DEPTH = 4
MAX_FILTER_CHANNELS = 16  # DMC FILTER_CHANNEL_COUNT
MAX_FILTER_WHITELIST = 16  # DMC FILTER_WHITELIST_COUNT
MAX_WHITELIST_LIMIT = 9999  # DMC BUDGET_LIMIT_MAX
MAX_FILTER_PATHS = 16  # DMC FILTER_PATH_SLOTS
MAX_PATH_FIRST = 3  # DMC FILTER_PATH_FIRST_MAX
MAX_FILTER_HOPS = 64  # DMC FILTER_HOPS_MAX
MAX_FORGED_HOPS = 128  # DMC FILTER_FORGED_COUNT
MIN_FORGED_RUN = 2  # DMC FILTER_FORGED_RUN_MIN
MAX_FORGED_RUN = 8  # DMC FILTER_FORGED_RUN_MAX
MAX_AIR_LIMIT = 100  # DMC AIR_LIMIT_MAX
MAX_KEY_RULES = 16  # DMC FILTER_KEY_COUNT
MAX_FLOW_BURST = 255  # DMC FLOW_BURST_MAX
MAX_FLOW_SECS = 3600  # DMC FLOW_SECS_MAX
MAX_FLOW_ACL = 16  # DMC FLOW_ACL_MAX
MAX_SWEEP_TARGETS = 8  # DMC SWEEP_TARGETS_MAX
MAX_DEAD_REQUESTS = 50  # DMC DEAD_REQUESTS_MAX
MAX_GUARD_MINUTES = 1440  # DMC SWEEP_MINS_MAX / DEAD_MINS_MAX
MAX_RATE_SECS = 0xFFFFFFFF  # DMC PayloadPrefs rate_secs (uint32)
MAX_FILTER_RULES = 8  # DMC FILTER_RULE_COUNT (sender rules, and separately text rules)
MAX_FILTER_WATCH = 4  # DMC FILTER_WATCH_COUNT
MAX_FILTER_ALLOW = 8  # DMC FILTER_ALLOW_COUNT
FILTER_SNR_MIN_DB = -30.0  # DMC FILTER_SNR_MIN / FILTER_SNR_MAX, quarter dB there
FILTER_SNR_MAX_DB = 20.0
MAX_SENDER_PATTERN = 15  # SenderRule name[16] incl. NUL
MAX_TEXT_PATTERN = 23  # TextRule text[24] incl. NUL
MAX_ADVERT_WINDOW_HOURS = 720  # ADVERT_MAX_HOURS
MAX_AGE_MINUTES = 10080  # FILTER_AGE_MAX_MINS
MAX_ADVERT_SKEW_MINUTES = 10080  # ADVTIME_SKEW_MAX
MAX_REGIONS = 32  # RegionMap MAX_REGION_ENTRIES
MAX_REGION_NAME = 30  # RegionEntry name[31]

_HEX_BYTE = re.compile(r"^[0-9a-f]{2}$")
_HEX_PREFIX = re.compile(r"^(?:[0-9A-F]{2}){1,4}$")
_HEX_KEY_PREFIX = re.compile(r"^(?:[0-9A-F]{2}){4,8}$")
_HEX_HOP = re.compile(r"^(?:[0-9A-F]{2}){2,3}$")
_CHANNEL_KEY = re.compile(r"^(?:[0-9a-f]{32}|[0-9a-f]{64})$")
_OBJECT_REF = re.compile(r"^@([a-z_]+)\.(.+)$")


# Validation context of the stored document (``HostRepeaterRuntime.load``). The firmware
# checks pattern syntax when a rule is added, not when it loads its prefs: a rule saved
# before the extended syntax existed has to keep loading. A broken one never matches.
STORED_DOCUMENT = {"stored": True}


def _check_pattern(value: str, info: ValidationInfo) -> str:
    """One word, and (except in a stored document) well-formed pattern syntax."""
    if not value or any(c.isspace() for c in value):
        raise ValueError("pattern is one word without spaces")
    if not (info.context or {}).get("stored") and not valid_pattern(value):
        raise PydanticCustomError(
            "filter_pattern_syntax", "bad pattern syntax: {value}", {"value": value}
        )
    return value


class DmcTypeLimits(BaseModel):
    """Per-payload-type DMC limits: ``filter hops`` and ``filter rate``."""

    model_config = ConfigDict(extra="forbid")

    hops_max: int = Field(ge=0, le=64, description="Drop floods with hop count >= this")
    rate_limit: int = Field(ge=0, le=65535, description="Max forwards per window (0 = no limit)")
    rate_secs: int = Field(ge=0, le=MAX_RATE_SECS, description="Rate window in seconds")
    soft: int = Field(
        default=0,
        ge=0,
        le=65535,
        description="Soft cutoff: forward probability ramps down between soft and rate_limit",
    )


def default_filter_types() -> dict[str, DmcTypeLimits]:
    """DMC ``FilterPrefs`` defaults (Filter.h)."""
    custom = {
        "TXT_MSG": (8, 20),
        "ADVERT": (8, 10),
        "GRP_TXT": (32, 20),
    }
    result: dict[str, DmcTypeLimits] = {}
    for name in PAYLOAD_TYPE_BY_NAME:
        hops, rate = custom.get(name, (8, 5))
        result[name] = DmcTypeLimits(hops_max=hops, rate_limit=rate, rate_secs=60, soft=0)
    return result


class KeyRule(BaseModel):
    """One DMC ``filter key`` rule: block or slow down one node by its public key."""

    model_config = ConfigDict(extra="forbid")

    prefix: str = Field(description="Start of the public key, 8-16 upper-case hex digits")
    secs: int = Field(default=0, ge=0, le=65535, description="0 = block, else one packet per N s")

    @field_validator("prefix")
    @classmethod
    def _check_prefix(cls, value: str) -> str:
        prefix = value.strip().upper()
        if not _HEX_KEY_PREFIX.match(prefix):
            raise ValueError(f"key prefix '{value}' must be 8-16 hex digits (4-8 bytes)")
        return prefix


class FlowLimits(BaseModel):
    """One DMC ``filter flow`` class: a token bucket per conversation."""

    model_config = ConfigDict(extra="forbid")

    burst: int = Field(ge=0, le=MAX_FLOW_BURST, description="Packets in a row (0 = no limit)")
    secs: int = Field(ge=1, le=MAX_FLOW_SECS, description="Seconds for an empty bucket to refill")


def default_flow_classes() -> dict[str, FlowLimits]:
    """DMC ``FlowPrefs`` defaults (FlowLimiter.h)."""
    return {
        "req": FlowLimits(burst=3, secs=60),
        "conv": FlowLimits(burst=6, secs=20),
        "group": FlowLimits(burst=10, secs=12),
        "anon": FlowLimits(burst=4, secs=150),
    }


def _is_region_name(name: str) -> bool:
    """Firmware ``RegionMap::is_name_char`` for every character (``-``, ``$``, digits, >= 'A')."""
    return bool(name) and all(c in "-$0123456789" or ord(c) >= 0x41 for c in name)


class RegionConfig(BaseModel):
    """One entry of the host repeater region map (firmware ``RegionEntry``).

    The name is stored without the leading ``#`` (the firmware hashes ``"#" + name``
    either way). ``parent`` None means a child of the wildcard ``*``.
    """

    model_config = ConfigDict(extra="forbid")

    name: str
    parent: str | None = None
    deny_flood: bool = False

    @field_validator("name", "parent")
    @classmethod
    def _check_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.strip().removeprefix("#")
        if not _is_region_name(value) or len(value) > MAX_REGION_NAME:
            raise ValueError(
                f"region names are 1-{MAX_REGION_NAME} characters: letters, digits, '-' or '$'"
            )
        return value


def is_hashtag_name(name: str) -> bool:
    """``ChannelKey::isHashtagName`` for a one-word name: ``#`` plus at least one byte."""
    return len(name) > 1 and name.startswith("#") and not any(c.isspace() for c in name)


class BlockedChannel(BaseModel):
    """One entry of the DMC channel block list or whitelist: a name or a hash byte.

    A name (``#name`` or ``Public``) covers that channel only: the packet must also
    verify with the channel's key, unless ``hash_only`` is set. A hash byte covers every
    channel that shares it, about 1 in 256.
    """

    model_config = ConfigDict(extra="forbid")

    hash: str = Field(default="", description="Channel hash byte, 2 lowercase hex chars")
    label: str = Field(default="", max_length=64)
    name: str = Field(default="", description="#name or Public; empty for a hash entry")
    hash_only: bool = Field(
        default=False, description="Match a name on its hash byte alone, without the key"
    )

    @field_validator("hash")
    @classmethod
    def _check_hash(cls, value: str) -> str:
        value = value.strip().lower()
        if value and not _HEX_BYTE.match(value):
            raise ValueError("channel hash must be one byte as 2 hex characters")
        return value

    @field_validator("name")
    @classmethod
    def _check_name(cls, value: str) -> str:
        name = value.strip()
        if name in ("", "Public"):
            return name
        if not name.startswith("#") or len(name) < 2 or any(c.isspace() for c in name):
            raise ValueError(f"channel '{name}' must be Public or a #name channel")
        if len(name.encode("utf-8")) > 31:
            raise ValueError(f"channel '{name}' is longer than 31 bytes")
        return name

    @model_validator(mode="after")
    def _check_one_of(self) -> BlockedChannel:
        if bool(self.hash) == bool(self.name):
            raise ValueError("a channel entry needs either a name or a hash byte")
        if self.hash:
            self.hash_only = False  # says nothing extra about a hash byte
        return self


class FilterRule(BaseModel):
    """One DMC sender or text rule (``SenderRules.h``).

    ``secs`` 0 blocks every match; 1-65535 throttles (one match per window slips
    past, the excess is dropped). ``prob`` is the share of matches the rule decides;
    a rule that steps aside leaves the packet to the next rule.
    """

    model_config = ConfigDict(extra="forbid")

    pattern: str = Field(min_length=1)
    secs: int = Field(default=0, ge=0, le=65535)
    prob: int = Field(default=100, ge=1, le=100)

    @field_validator("pattern")
    @classmethod
    def _check_syntax(cls, value: str, info: ValidationInfo) -> str:
        return _check_pattern(value, info)


class FilterAllow(BaseModel):
    """One DMC allow exception: a sender the sender / text rules let through.

    ``channel`` is empty for every channel the rules read, else ``Public``, a watched
    channel or any ``#name``. The rate, age and channel block checks still apply.
    """

    model_config = ConfigDict(extra="forbid")

    pattern: str = Field(min_length=1)
    channel: str = ""

    @field_validator("pattern")
    @classmethod
    def _check_syntax(cls, value: str, info: ValidationInfo) -> str:
        if len(value.encode("utf-8")) > MAX_SENDER_PATTERN:
            raise ValueError(f"allow pattern '{value}' is longer than {MAX_SENDER_PATTERN} bytes")
        return _check_pattern(value, info)

    @field_validator("channel")
    @classmethod
    def _check_channel(cls, value: str) -> str:
        name = value.strip()
        return "" if name == "any" else name


def _check_rules(rules: list[FilterRule], max_len: int, kind: str) -> list[FilterRule]:
    seen: set[str] = set()
    for rule in rules:
        if len(rule.pattern.encode("utf-8")) > max_len:
            raise ValueError(f"{kind} pattern '{rule.pattern}' is longer than {max_len} bytes")
        if rule.pattern in seen:
            raise ValueError(f"duplicate {kind} rule '{rule.pattern}'")
        seen.add(rule.pattern)
    return rules


class PolicyObjects(BaseModel):
    """Named value groups a rule can reference as ``@<group>.<name>``."""

    model_config = ConfigDict(extra="forbid")

    channel_hash_groups: dict[str, list[str]] = Field(default_factory=dict)
    pubkey_groups: dict[str, list[str]] = Field(default_factory=dict)


class PolicyRuleThen(BaseModel):
    """Rule outcome. ``prob`` and ``throttle_seconds`` follow the jhuebert repeater
    filter: a rule with ``prob`` decides only that percentage of its matches
    (deterministic per packet); a rule with ``throttle_seconds`` lets one match per
    window slip past untouched and decides the excess. A rule that steps aside
    behaves as if it had not matched, so the next rule is consulted.
    """

    model_config = ConfigDict(extra="forbid")

    action: PolicyAction
    prob: int | None = Field(default=None, ge=1, le=100)
    throttle_seconds: int | None = Field(default=None, ge=1, le=65535)
    throttle_key: ThrottleKey = "rule"

    @model_validator(mode="after")
    def _check_throttle_key(self) -> PolicyRuleThen:
        if self.throttle_key != "rule" and self.throttle_seconds is None:
            raise ValueError("throttle_key needs throttle_seconds")
        return self


class PolicyRule(BaseModel):
    """OpenHop rule: ``{id, name, enabled, if: <condition>, then: {action}}``."""

    model_config = ConfigDict(extra="forbid", populate_by_name=True)

    id: str = Field(min_length=1, max_length=64)
    name: str = Field(default="", max_length=128)
    enabled: bool = True
    condition: dict[str, Any] = Field(alias="if")
    then: PolicyRuleThen


class PolicyConfig(BaseModel):
    model_config = ConfigDict(extra="forbid")

    enabled: bool = False
    default_action: PolicyAction = "allow"
    rules: list[PolicyRule] = Field(default_factory=list, max_length=MAX_POLICY_RULES)
    objects: PolicyObjects = Field(default_factory=PolicyObjects)

    @model_validator(mode="after")
    def _check_rules(self, info: ValidationInfo) -> PolicyConfig:
        # A stored rule keeps loading; a new one that could take very long is refused.
        saving = not (info.context or {}).get("stored")
        seen_ids: set[str] = set()
        for index, rule in enumerate(self.rules):
            if rule.id in seen_ids:
                raise ValueError(f"rules[{index}]: duplicate rule id '{rule.id}'")
            seen_ids.add(rule.id)
            if rule.condition == {}:
                continue  # no condition yet: never matches (OpenHop behaviour)
            _validate_condition(
                rule.condition, self.objects, f"rules[{index}].if", 1, saving=saving
            )
        return self


def _validate_condition(
    cond: Any, objects: PolicyObjects, where: str, depth: int, *, saving: bool
) -> None:
    if depth > MAX_CONDITION_DEPTH:
        raise ValueError(f"{where}: conditions nested deeper than {MAX_CONDITION_DEPTH}")
    if not isinstance(cond, dict):
        raise ValueError(f"{where}: condition must be an object")
    keys = set(cond)
    if keys in ({"all"}, {"any"}):
        (key,) = keys
        children = cond[key]
        if not isinstance(children, list) or not children:
            raise ValueError(f"{where}.{key}: must be a non-empty list")
        for i, child in enumerate(children):
            _validate_condition(child, objects, f"{where}.{key}[{i}]", depth + 1, saving=saving)
        return
    if keys != {"field", "op", "value"}:
        raise ValueError(
            f"{where}: expected {{field, op, value}} or {{all: [...]}} or {{any: [...]}}"
        )
    if cond["field"] not in POLICY_FIELDS:
        raise ValueError(f"{where}.field: unknown field '{cond['field']}'")
    if cond["op"] not in POLICY_OPERATORS:
        raise ValueError(f"{where}.op: unknown operator '{cond['op']}'")
    value = cond["value"]
    if cond["op"] == "matches":
        if not isinstance(value, str) or not value:
            raise ValueError(f"{where}.value: regex must be a non-empty string")
        if len(value) > MAX_REGEX_LENGTH:
            raise ValueError(f"{where}.value: regex longer than {MAX_REGEX_LENGTH} characters")
        try:
            re.compile(value)
        except re.error as exc:
            raise ValueError(f"{where}.value: invalid regex ({exc})") from exc
        if saving and (reason := slow_pattern_reason(value)):
            raise ValueError(f"{where}.value: regex could take very long to check: {reason}")
        return
    if isinstance(value, str):
        match = _OBJECT_REF.match(value)
        if match:
            group, name = match.groups()
            if group not in POLICY_OBJECT_GROUPS:
                raise ValueError(f"{where}.value: unknown object group '{group}'")
            if name not in getattr(objects, group):
                raise ValueError(f"{where}.value: '{value}' does not exist")
    elif isinstance(value, list):
        if not all(isinstance(v, (str, int, float, bool)) for v in value):
            raise ValueError(f"{where}.value: list items must be scalars")
    elif value is not None and not isinstance(value, (int, float, bool)):
        raise ValueError(f"{where}.value: must be a scalar, a list of scalars or @group.name")


class HostRepeaterSettings(BaseModel):
    """The whole host repeater settings document (versioned as one unit)."""

    # hide_input_in_errors: the document can hold a channel key.
    model_config = ConfigDict(extra="forbid", hide_input_in_errors=True)

    # Server switch, admin half. Arming (a later phase) also needs the
    # MESHCORE_HOST_REPEATER_ENABLED env var. Both default off.
    admin_enabled: bool = False
    # Shadow mode: judge every received frame and keep statistics, never transmit.
    # Opt-in; it runs whenever the repeater is not armed.
    shadow_enabled: bool = False
    # Stored for the armed phase: re-arm after a radio reconnect (opt-in).
    auto_rearm_after_reconnect: bool = False

    # Timing (OpenHop defaults). Delay = random [0, 5 * airtime * factor], capped.
    tx_delay_factor: float = Field(default=1.0, ge=0.0, le=10.0)
    direct_tx_delay_factor: float = Field(default=0.5, ge=0.0, le=10.0)
    max_tx_delay_ms: int = Field(default=5000, ge=0, le=30000)
    # A forward whose receive-to-decision time is already past this is dropped as too late.
    max_forward_latency_ms: int = Field(default=5000, ge=100, le=60000)
    # LoRa preamble symbols for the airtime model (MeshCore radio init uses 16).
    preamble_symbols: int = Field(default=16, ge=6, le=65535)
    # Score-based delays (Phase 4). The reception score is the firmware's
    # packetScoreInt(SNR, SF, length): 0 at the SF's SNR floor, 1 for a strong short frame.
    # rx_delay_base: the repeater's ``rxdelay``: weak floods wait
    # (base ^ (0.85 - score) - 1) * airtime before they are judged, so that neighbours
    # with better reception forward first (delays under 50 ms are skipped, cap 32 s).
    # 0 = off, the stock repeater default.
    rx_delay_base: float = Field(default=0.0, ge=0.0, le=20.0)
    # OpenHop ``use_score_for_tx``: shrink the random retransmit delay of a strong
    # reception by max(0.2, 1 - score) once it is 50 ms or more.
    use_score_for_tx: bool = False

    # Duty cycle (OpenHop): rolling 60 s window.
    duty_cycle_enforced: bool = True
    max_airtime_per_minute_ms: int = Field(default=3600, ge=0, le=60000)

    # Repeater firmware parity (flood packets only).
    flood_max: int = Field(default=64, ge=0, le=64)
    flood_max_unscoped: int = Field(default=64, ge=0, le=64)
    flood_max_advert: int = Field(default=8, ge=0, le=64)
    loop_detect: LoopDetectMode = "minimal"
    unscoped_flood_allow: bool = True
    # Region map: only region-scoped floods matching a listed, non-denied region are
    # forwarded (firmware RegionMap::findMatch). The home region is never duty-gated.
    regions: list[RegionConfig] = Field(default_factory=list, max_length=MAX_REGIONS)
    home_region: str | None = None
    seen_ttl_seconds: int = Field(default=3600, ge=300, le=86400)

    # DMC RF packet filter (flood packets only, except the key rules and, with
    # ``filter_flow_direct``, the conversation limits and the login sweep).
    filter_enabled: bool = False
    filter_acl_bypass: AclBypass = "favorites"
    filter_min_hash_bytes: int = Field(default=1, ge=1, le=3)
    filter_malformed: bool = False
    filter_types: dict[str, DmcTypeLimits] = Field(default_factory=default_filter_types)
    filter_channels: list[BlockedChannel] = Field(
        default_factory=list, max_length=MAX_FILTER_CHANNELS
    )
    # Dry-run: every filter drop is counted but the packet
    # is still forwarded.
    filter_dryrun: bool = False
    # Per-origin advert window: each origin's flood advert passes at most once per N h.
    filter_advert_hours: int = Field(default=0, ge=0, le=MAX_ADVERT_WINDOW_HOURS)
    # Blocked path prefixes (1-4 bytes as upper-case hex), matched per path entry.
    filter_paths: list[str] = Field(default_factory=list, max_length=MAX_FILTER_PATHS)
    # Match those prefixes on the first N hops only, where the packet entered the mesh
    # (0 = on any hop).
    filter_path_first: int = Field(default=0, ge=0, le=MAX_PATH_FIRST)
    # Channel floods whose first ``run`` hops are all on this list of made-up hops (2 or 3
    # bytes as upper-case hex) are dropped. The hashes belong to real repeaters.
    filter_forged_hops: list[str] = Field(default_factory=list, max_length=MAX_FORGED_HOPS)
    filter_forged_run: int = Field(default=3, ge=MIN_FORGED_RUN, le=MAX_FORGED_RUN)
    # The same rule for flooded direct messages (``filter forged dm``). Those are encrypted,
    # so nothing but their path can be read.
    filter_forged_dm: bool = False
    # Stop relaying channel traffic and adverts heard from a neighbour that used up this
    # share (percent) of the past hour; 0 = the legal limit of the tuned frequency.
    filter_air_gate: bool = False
    filter_air_limit: int = Field(default=0, ge=0, le=MAX_AIR_LIMIT)
    # Block or slow down nodes by public key: adverts and logins only, the packets that
    # carry their sender's full key. Also for direct packets, and for contacts too.
    filter_keys: list[KeyRule] = Field(default_factory=list, max_length=MAX_KEY_RULES)
    # A packet budget per conversation, ahead of the shared rate limits. Conversations with
    # ``filter_acl_bypass`` contacts get ``filter_flow_acl`` times as much.
    filter_flow: bool = False
    filter_flow_direct: bool = False
    filter_flow_acl: int = Field(default=4, ge=1, le=MAX_FLOW_ACL)
    filter_flow_classes: dict[str, FlowLimits] = Field(default_factory=default_flow_classes)
    # One key may log in to this many nodes per window (0 = off).
    filter_sweep_targets: int = Field(default=0, ge=0, le=MAX_SWEEP_TARGETS)
    filter_sweep_minutes: int = Field(default=60, ge=1, le=MAX_GUARD_MINUTES)
    # After this many requests without an answer, one request per N minutes (0 = off).
    filter_dead_requests: int = Field(default=0, ge=0, le=MAX_DEAD_REQUESTS)
    filter_dead_minutes: int = Field(default=10, ge=1, le=MAX_GUARD_MINUTES)
    # Drop floods whose path holds the same 2- or 3-byte repeater hash twice.
    filter_loop_check: bool = False
    # Per payload type: hop limit for floods without a region (a missing type = off).
    filter_unscoped_hops: dict[str, int] = Field(default_factory=dict)
    # Drop adverts stamped not newer than the node's last relayed one, or further ahead
    # of our clock than the skew.
    filter_advert_time: bool = False
    filter_advert_skew_minutes: int = Field(default=60, ge=1, le=MAX_ADVERT_SKEW_MINUTES)
    # When on and not empty, only group packets on a listed channel are relayed. With a
    # limit an unlisted channel may still send that many group packets a day, counted per
    # hash byte and checked daily at the given UTC hour (0 = off: none).
    filter_whitelist_enabled: bool = False
    filter_whitelist: list[BlockedChannel] = Field(
        default_factory=list, max_length=MAX_FILTER_WHITELIST
    )
    filter_whitelist_limit: int = Field(default=0, ge=0, le=MAX_WHITELIST_LIMIT)
    filter_whitelist_limit_hour: int = Field(default=0, ge=0, le=23)
    # Group-text sender / text rules, evaluated in order on Public + watched channels.
    filter_sender_rules: list[FilterRule] = Field(default_factory=list, max_length=MAX_FILTER_RULES)
    filter_text_rules: list[FilterRule] = Field(default_factory=list, max_length=MAX_FILTER_RULES)
    # Senders the sender / text rules let through, on one channel or on all of them.
    filter_allow: list[FilterAllow] = Field(default_factory=list, max_length=MAX_FILTER_ALLOW)
    # Channels the content rules and the age limit may read: hashtag channels (``#name``)
    # and private channels, which need a key in ``filter_watch_keys``.
    filter_watch: list[str] = Field(default_factory=list, max_length=MAX_FILTER_WATCH)
    # SECRET. Watched channel name -> its key (32 or 64 hex digits). The API only ever
    # returns an empty value, "a key is set" (``without_keys``); an empty value in a save
    # keeps the stored key (``with_stored_keys``). Never log this field.
    filter_watch_keys: dict[str, str] = Field(default_factory=dict, repr=False)
    # Floods heard below this SNR are not relayed, in quarter dB steps (None = off).
    filter_snr_min: float | None = Field(default=None, allow_inf_nan=False)
    # Drop group texts stamped more than N minutes before or after now (0 = off).
    filter_age_minutes: int = Field(default=0, ge=0, le=MAX_AGE_MINUTES)

    # Neighbour poll (DMC observer neighbours table). TRANSMITS: one zero-hop repeater
    # discover, then one direct anon region request per neighbour, every N hours.
    # Opt-in; runs while the host repeater is shadow or armed.
    neighbor_poll_enabled: bool = False
    neighbor_poll_interval_hours: int = Field(default=24, ge=12, le=336)

    # Per-source advert limiter (OpenHop ``advert_rate_limit``): a token bucket per
    # advertising public key, refilled with ``advert_refill_tokens`` every
    # ``advert_refill_interval_seconds``, plus a minimum interval between two adverts
    # of the same node. Applies to flood adverts after every other gate.
    advert_limiter_enabled: bool = False
    advert_bucket_capacity: int = Field(default=2, ge=1, le=100)
    advert_refill_tokens: int = Field(default=1, ge=1, le=100)
    advert_refill_interval_seconds: int = Field(default=36000, ge=60, le=604800)
    advert_min_interval_seconds: int = Field(default=3600, ge=0, le=86400)

    # DMC duty-cycle region gating: above threshold % of the last 60 s spent
    # transmitting, shed flood regions from the outside in; recover below threshold -
    # hysteresis. With hysteresis >= threshold a closed region never re-opens.
    dc_gate_enabled: bool = False
    dc_gate_duty_threshold: int = Field(default=5, ge=1, le=100)
    dc_gate_duty_hysteresis: int = Field(default=2, ge=0, le=50)

    # Armed mode (Phase 3). Arming also needs the env switch, the admin switch and an
    # explicit confirmation; these bound what the scheduler may hold and send.
    # Refuse to arm when the sub-band duty-cycle limit is below this (0.1 % bands).
    arm_min_sub_band_percent: float = Field(default=1.0, ge=0.1, le=100.0)
    # Forwards held on the host waiting for their delay (oldest dropped past the cap).
    max_pending_forwards: int = Field(default=20, ge=1, le=200)
    # Forwards handed to the firmware and not yet assumed transmitted.
    max_in_flight: int = Field(default=2, ge=1, le=16)

    # OpenHop policy rules (all packets, evaluated first).
    policy: PolicyConfig = Field(default_factory=PolicyConfig)

    @model_validator(mode="before")
    @classmethod
    def _convert_legacy_region_rules(cls, data: Any) -> Any:
        """Documents saved before the region map stored ``region_rules`` (name -> allow/deny)."""
        if isinstance(data, dict) and "region_rules" in data:
            data = dict(data)
            rules = data.pop("region_rules") or {}
            if "regions" not in data and isinstance(rules, dict):
                data["regions"] = [
                    {"name": name, "deny_flood": action == "deny"} for name, action in rules.items()
                ]
        return data

    @model_validator(mode="before")
    @classmethod
    def _drop_budget_gate_values(cls, data: Any) -> Any:
        """``dc_gate_threshold`` / ``dc_gate_hysteresis`` held a % of the hourly airtime
        budget (70 / 10). They mean nothing for the 60 s measure, so they are left behind
        and the new defaults apply, like the firmware does with ``dc_gate_thr``."""
        if isinstance(data, dict):
            old = ("dc_gate_threshold", "dc_gate_hysteresis")
            return {k: v for k, v in data.items() if k not in old}
        return data

    @field_validator("filter_types")
    @classmethod
    def _check_filter_types(cls, value: dict[str, DmcTypeLimits]) -> dict[str, DmcTypeLimits]:
        unknown = sorted(set(value) - set(PAYLOAD_TYPE_BY_NAME))
        if unknown:
            raise ValueError(f"unknown payload type(s): {', '.join(unknown)}")
        merged = default_filter_types()
        merged.update(value)
        return merged

    @field_validator("filter_unscoped_hops")
    @classmethod
    def _check_unscoped_hops(cls, value: dict[str, int]) -> dict[str, int]:
        unknown = sorted(set(value) - set(PAYLOAD_TYPE_BY_NAME))
        if unknown:
            raise ValueError(f"unknown payload type(s): {', '.join(unknown)}")
        for name, hops in value.items():
            if not 0 <= hops <= MAX_FILTER_HOPS:
                raise ValueError(f"unscoped hop limit of {name} must be 0-{MAX_FILTER_HOPS}")
        return value

    @field_validator("filter_keys")
    @classmethod
    def _check_filter_keys(cls, value: list[KeyRule]) -> list[KeyRule]:
        seen: set[str] = set()
        for rule in value:
            if rule.prefix in seen:
                raise ValueError(f"duplicate key prefix '{rule.prefix}'")
            seen.add(rule.prefix)
        return value

    @field_validator("filter_flow_classes")
    @classmethod
    def _check_flow_classes(cls, value: dict[str, FlowLimits]) -> dict[str, FlowLimits]:
        merged = default_flow_classes()
        unknown = sorted(set(value) - set(merged))
        if unknown:
            raise ValueError(f"unknown conversation class(es): {', '.join(unknown)}")
        return {**merged, **value}

    @field_validator("filter_paths")
    @classmethod
    def _check_filter_paths(cls, value: list[str]) -> list[str]:
        out: list[str] = []
        for raw in value:
            prefix = raw.strip().upper()
            if not _HEX_PREFIX.match(prefix):
                raise ValueError(f"path prefix '{raw}' must be 2-8 hex digits (1-4 bytes)")
            if prefix in out:
                raise ValueError(f"duplicate path prefix '{prefix}'")
            out.append(prefix)
        return out

    @field_validator("filter_forged_hops")
    @classmethod
    def _check_forged_hops(cls, value: list[str]) -> list[str]:
        out: list[str] = []
        for raw in value:
            hop = raw.strip().upper()
            if not _HEX_HOP.match(hop):
                raise ValueError(f"made-up hop '{raw}' must be 4 or 6 hex digits (2 or 3 bytes)")
            if hop in out:
                raise ValueError(f"duplicate made-up hop '{hop}'")
            out.append(hop)
        return out

    @field_validator("filter_sender_rules")
    @classmethod
    def _check_sender_rules(cls, value: list[FilterRule]) -> list[FilterRule]:
        return _check_rules(value, MAX_SENDER_PATTERN, "sender")

    @field_validator("filter_text_rules")
    @classmethod
    def _check_text_rules(cls, value: list[FilterRule]) -> list[FilterRule]:
        for rule in value:
            if rule.pattern == "^":
                raise ValueError("text pattern '^' needs text after it")
        return _check_rules(value, MAX_TEXT_PATTERN, "text")

    @field_validator("filter_allow")
    @classmethod
    def _check_filter_allow(cls, value: list[FilterAllow]) -> list[FilterAllow]:
        seen: set[tuple[str, str]] = set()
        for rule in value:
            key = (rule.pattern, rule.channel)
            if key in seen:
                raise ValueError(f"duplicate allow exception '{rule.pattern}'")
            seen.add(key)
        return value

    @field_validator("filter_snr_min")
    @classmethod
    def _check_snr_min(cls, value: float | None) -> float | None:
        """``SnrGate::parse``: two decimals, rounded down to quarter dB, -30..20."""
        if value is None:
            return None
        snr = math.floor(round(value * 100) / 25) / 4
        if not FILTER_SNR_MIN_DB <= snr <= FILTER_SNR_MAX_DB:
            raise ValueError("minimum SNR must be -30 to 20 dB")
        return snr

    @field_validator("filter_watch")
    @classmethod
    def _check_filter_watch(cls, value: list[str]) -> list[str]:
        out: list[str] = []
        for raw in value:
            name = raw.strip()
            if not name or any(c.isspace() for c in name):
                raise ValueError(f"watch channel '{raw}' must be one word without spaces")
            if len(name.encode("utf-8")) > 31:
                raise ValueError(f"watch channel '{raw}' is longer than 31 bytes")
            if name == "Public":
                raise ValueError("Public is always watched")
            if name in out:
                raise ValueError(f"duplicate watch channel '{name}'")
            out.append(name)
        return out

    @field_validator("filter_watch_keys")
    @classmethod
    def _check_watch_keys(cls, value: dict[str, str]) -> dict[str, str]:
        out: dict[str, str] = {}
        for name, raw in value.items():
            key = raw.strip().lower()
            if key and not _CHANNEL_KEY.match(key):
                # Never the key itself in the message.
                raise PydanticCustomError(
                    "filter_watch_key",
                    "the key of watched channel {value} must be 32 or 64 hex digits",
                    {"value": name.strip()},
                )
            out[name.strip()] = key
        return out

    @model_validator(mode="after")
    def _check_watched_channels(self) -> HostRepeaterSettings:
        # A key goes with its channel: removing the channel wipes it.
        keys = {
            n: self.filter_watch_keys[n] for n in self.filter_watch if n in self.filter_watch_keys
        }
        self.filter_watch_keys = keys
        for name in self.filter_watch:
            if name not in keys and not is_hashtag_name(name):
                raise PydanticCustomError(
                    "filter_watch_name",
                    "watch channel {value} must be a #name hashtag channel or have a key",
                    {"value": name},
                )
        for rule in self.filter_allow:
            name = rule.channel
            if name not in ("", "Public", *self.filter_watch) and not is_hashtag_name(name):
                raise PydanticCustomError(
                    "filter_allow_channel",
                    "allow exception channel {value} must be Public, a #name or a watched channel",
                    {"value": name},
                )
        return self

    def without_keys(self) -> HostRepeaterSettings:
        """The document as the API may show it: every watch key blanked to "is set"."""
        blank = dict.fromkeys(self.filter_watch_keys, "")
        return self.model_copy(update={"filter_watch_keys": blank})

    def with_stored_keys(self, stored: HostRepeaterSettings) -> HostRepeaterSettings:
        """Fill blank watch keys from the stored document (see ``filter_watch_keys``)."""
        keys = {
            name: key or stored.filter_watch_keys.get(name, "")
            for name, key in self.filter_watch_keys.items()
        }
        return self.model_copy(update={"filter_watch_keys": keys})

    @property
    def missing_watch_keys(self) -> list[str]:
        return [name for name, key in self.filter_watch_keys.items() if not key]

    @field_validator("home_region")
    @classmethod
    def _check_home(cls, value: str | None) -> str | None:
        if value is None or not value.strip():
            return None
        return value.strip().removeprefix("#")

    @model_validator(mode="after")
    def _check_region_tree(self) -> HostRepeaterSettings:
        by_name: dict[str, RegionConfig] = {}
        for index, region in enumerate(self.regions):
            if region.name in by_name:
                raise ValueError(f"regions[{index}]: duplicate region '{region.name}'")
            by_name[region.name] = region
        for index, region in enumerate(self.regions):
            seen = {region.name}
            parent = region.parent
            while parent is not None:
                if parent not in by_name:
                    raise ValueError(f"regions[{index}]: parent '{parent}' is not in the list")
                if parent in seen:
                    raise ValueError(f"regions[{index}]: parent chain loops back")
                seen.add(parent)
                parent = by_name[parent].parent
        if self.home_region is not None and self.home_region not in by_name:
            raise ValueError(f"home_region '{self.home_region}' is not in the list")
        return self


# ETSI EN 300 220-2 sub-bands as encoded by DMC (origin/dmc-dev
# src/helpers/DutyCycleLimits.cpp): (low MHz, high MHz, duty-cycle percent).
EU_SUB_BANDS: tuple[tuple[float, float, float], ...] = (
    (863.0, 865.0, 0.1),
    (865.0, 868.0, 1.0),
    (868.0, 868.6, 1.0),
    (868.7, 869.2, 0.1),
    (869.4, 869.65, 10.0),
    (869.7, 870.0, 1.0),
)
EU_BAND = (863.0, 870.0)
EU_FALLBACK_DUTY_PERCENT = 0.1


def sub_band_duty_limit(freq_mhz: float | None) -> float | None:
    """Duty-cycle percent for a frequency in the EU 863-870 MHz band, else None."""
    if freq_mhz is None:
        return None
    for low, high, percent in EU_SUB_BANDS:
        if low <= freq_mhz <= high:
            return percent
    if EU_BAND[0] <= freq_mhz <= EU_BAND[1]:
        return EU_FALLBACK_DUTY_PERCENT
    return None
