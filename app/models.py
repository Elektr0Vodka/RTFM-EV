from __future__ import annotations

import base64
import json
import re
from typing import Annotated, Any, Literal

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    computed_field,
    field_serializer,
    field_validator,
    model_validator,
)

from app import mcoimg
from app.path_utils import normalize_contact_route, normalize_route_override
from app.snmp.address import normalize_host

# Valid MeshCore contact types: 0=unknown, 1=client, 2=repeater, 3=room, 4=sensor.
# Corrupted radio data can produce values outside this range.
_VALID_CONTACT_TYPES = frozenset({0, 1, 2, 3, 4})

# Firmware TELEM_PERM_* bits (SensorManager.h): 0x01 base/battery, 0x02 location,
# 0x04 environment. Companion firmware reads them from contact.flags >> 1, since
# flags bit 0 is the radio favourite bit (companion_radio MyMesh.cpp).
TELEMETRY_PERM_BASE = 0x01
TELEMETRY_PERM_LOCATION = 0x02
TELEMETRY_PERM_ENVIRONMENT = 0x04
TELEMETRY_PERM_MASK = 0x07


def apply_telemetry_perms(flags: int, perms: int) -> int:
    """Return radio contact flags with the telemetry permission bits set to ``perms``."""
    return (flags & ~(TELEMETRY_PERM_MASK << 1)) | ((perms & TELEMETRY_PERM_MASK) << 1)


# Companion firmware 1.18 ContactInfo::isRemoteCLIAllowed(): this contact may
# run commands on our radio over the mesh (reboot, radio settings, WiFi password).
REMOTE_CLI_FLAG = 0x10


def apply_remote_cli(flags: int, enabled: bool) -> int:
    """Return radio contact flags with the Remote CLI bit set or cleared."""
    return (flags | REMOTE_CLI_FLAG) if enabled else (flags & ~REMOTE_CLI_FLAG)


class RadioStamp(BaseModel):
    """LoRa settings something was heard or sent on (migration _160)."""

    freq: float = Field(description="Frequency in MHz")
    bw: float = Field(description="Bandwidth in kHz")
    sf: int = Field(description="Spreading factor")
    cr: int = Field(description="Coding rate")


class RadioStampInput(RadioStamp):
    """User-entered LoRa settings, limited to what the companion firmware accepts."""

    freq: float = Field(ge=150.0, le=2500.0, description="Frequency in MHz")
    bw: float = Field(ge=7.0, le=500.0, description="Bandwidth in kHz")
    sf: int = Field(ge=5, le=12, description="Spreading factor")
    cr: int = Field(ge=5, le=8, description="Coding rate")


class TempRadioOptIns(BaseModel):
    """What keeps running while the companion is on temporary settings (all off by default)."""

    adverts: bool = False
    team_beacon: bool = False
    telemetry: bool = False
    client_repeat: bool = False
    polls: bool = Field(
        default=False,
        description="Sensor push renewals and host repeater neighbour polls",
    )
    fanout_ids: list[str] = Field(
        default_factory=list, description="Integration config ids that keep forwarding"
    )


class TempRadioSource(BaseModel):
    """What started a temporary session."""

    kind: Literal["manual", "contact", "scan"] = "manual"
    contact_key: str | None = None


class TempRadioScanProgress(BaseModel):
    """Where a running scan list is (spec 4.7)."""

    list_id: int
    list_name: str
    entry_index: int
    round: int
    entry_ends_at: float
    on_normal: bool = False


class TempRadioState(BaseModel):
    """The temporary radio settings session (spec 5.1); ``active=False`` = none."""

    active: bool = False
    companion_key: str | None = None
    original: RadioStamp | None = None
    temp: RadioStamp | None = None
    region: str | None = Field(
        default=None, description="Session region: None = untouched, '*' = unscoped"
    )
    original_repeat: bool | None = None
    prev_temp: RadioStamp | None = Field(
        default=None,
        description="Temporary settings before the last switch in this session; also ours",
    )
    opt_ins: TempRadioOptIns = Field(default_factory=TempRadioOptIns)
    source: TempRadioSource = Field(default_factory=TempRadioSource)
    started_at: float | None = None
    expires_at: float | None = None
    restore_pending: bool = False
    scan: TempRadioScanProgress | None = None


class TempRadioStartRequest(BaseModel):
    radio: RadioStampInput
    duration_secs: int = Field(gt=0)
    region: str | None = Field(
        default=None, description="Blank = leave as is, '*' = unscoped, else a region name"
    )
    opt_ins: TempRadioOptIns = Field(default_factory=TempRadioOptIns)
    source: TempRadioSource = Field(default_factory=TempRadioSource)


class RadioScanEntry(BaseModel):
    """One step of a scan list (spec 4.7)."""

    radio: RadioStampInput
    region: str | None = Field(
        default=None, description="Blank = leave as is, '*' = unscoped, else a region name"
    )
    dwell_secs: int = Field(gt=0, description="Seconds to stay on these settings")


class RadioScanListRequest(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    entries: list[RadioScanEntry] = Field(min_length=1)
    rounds: int = Field(default=0, ge=0, description="0 = repeat until stopped")
    normal_between_secs: int = Field(
        default=0, ge=0, description="Seconds back on normal settings between entries"
    )
    hold_on_activity_secs: int = Field(
        default=0, ge=0, description="Extend an entry by this long when a packet arrives"
    )
    opt_ins: TempRadioOptIns = Field(default_factory=TempRadioOptIns)


class RadioScanList(RadioScanListRequest):
    id: int
    created_at: int
    updated_at: int


class RadioScanState(BaseModel):
    """What the scanner is doing; broadcast as ``radio_scan_state``."""

    running: bool = False
    list_id: int | None = None
    list_name: str | None = None
    entry_index: int | None = None
    entry_count: int | None = None
    round: int | None = None
    rounds: int | None = None
    entry_ends_at: float | None = None
    on_normal: bool = False


class ContactRadioProfile(BaseModel):
    """Saved radio settings for one contact (spec 4.6, migration _160)."""

    public_key: str
    radio: RadioStamp
    region: str | None = None
    duration_secs: int
    auto_switch: bool = False
    updated_at: int


class ContactRadioProfileRequest(BaseModel):
    radio: RadioStampInput
    region: str | None = Field(
        default=None, description="Blank = leave as is, '*' = unscoped, else a region name"
    )
    duration_secs: int = Field(gt=0)
    auto_switch: bool = False


class ContactRoute(BaseModel):
    """A normalized contact route."""

    path: str = Field(description="Hex-encoded path bytes (empty string for direct/flood)")
    path_len: int = Field(description="Hop count (-1=flood, 0=direct, >0=explicit route)")
    path_hash_mode: int = Field(
        description="Path hash mode (-1=flood, 0=1-byte, 1=2-byte, 2=3-byte hop identifiers)"
    )


class ContactUpsert(BaseModel):
    """Typed write contract for contacts persisted to SQLite."""

    public_key: str = Field(description="Public key (64-char hex)")
    name: str | None = None
    type: int = 0
    # None = keep the stored flags (they carry per-contact telemetry permissions)
    flags: int | None = None
    direct_path: str | None = None
    direct_path_len: int | None = None
    direct_path_hash_mode: int | None = None
    direct_path_updated_at: int | None = None
    route_override_path: str | None = None
    route_override_len: int | None = None
    route_override_hash_mode: int | None = None
    last_advert: int | None = None
    lat: float | None = None
    lon: float | None = None
    last_seen: int | None = None
    on_radio: bool | None = None
    last_contacted: int | None = None
    first_seen: int | None = None
    notes: str | None = None
    owner_info: str | None = None
    owner_key: str | None = None
    manual_lat: float | None = None
    manual_lon: float | None = None

    @classmethod
    def from_contact(cls, contact: Contact, **changes) -> ContactUpsert:
        return cls.model_validate(
            {
                **contact.model_dump(exclude={"last_read_at"}),
                **changes,
            }
        )

    @classmethod
    def from_radio_dict(
        cls, public_key: str, radio_data: dict, on_radio: bool = False
    ) -> ContactUpsert:
        """Convert radio contact data to the contact-row write shape."""
        direct_path, direct_path_len, direct_path_hash_mode = normalize_contact_route(
            radio_data.get("out_path"),
            radio_data.get("out_path_len", -1),
            radio_data.get(
                "out_path_hash_mode",
                -1 if radio_data.get("out_path_len", -1) == -1 else 0,
            ),
        )
        # Clamp invalid contact types to 0 (unknown) - corrupted radio data
        # can produce values like 111 or 240 that break downstream branching.
        raw_type = radio_data.get("type", 0)
        contact_type = raw_type if raw_type in _VALID_CONTACT_TYPES else 0

        # Null out impossible coordinates - the contact is still ingested,
        # but garbage lat/lon (e.g. 1953.7) is discarded rather than stored.
        lat = radio_data.get("adv_lat")
        lon = radio_data.get("adv_lon")
        if lat is not None and not (-90 <= lat <= 90):
            lat = None
        if lon is not None and not (-180 <= lon <= 180):
            lon = None

        return cls(
            public_key=public_key,
            name=radio_data.get("adv_name"),
            type=contact_type,
            flags=radio_data.get("flags", 0),
            direct_path=direct_path,
            direct_path_len=direct_path_len,
            direct_path_hash_mode=direct_path_hash_mode,
            lat=lat,
            lon=lon,
            last_advert=radio_data.get("last_advert"),
            on_radio=on_radio,
        )


# Vessel types a contact can be given by hand. A MeshCore TEAM / signalk-meshcore
# beacon carries no vessel or AIS type, so this is never detected.
VesselType = Literal["sailing", "motor", "fishing", "cargo", "passenger", "tug", "sar", "other"]


class Contact(BaseModel):
    public_key: str = Field(description="Public key (64-char hex)")
    name: str | None = None
    type: int = 0  # 0=unknown, 1=client, 2=repeater, 3=room, 4=sensor
    flags: int = 0
    direct_path: str | None = None
    direct_path_len: int = -1
    direct_path_hash_mode: int = -1
    direct_path_updated_at: int | None = None
    route_override_path: str | None = None
    route_override_len: int | None = None
    route_override_hash_mode: int | None = None
    route_keep: bool = Field(
        default=False,
        description="Write the routing override back when the radio replaced it",
    )
    route_override_set_at: int | None = None
    # When the radio last had another route than the override, and when it was written back.
    route_replaced_at: int | None = None
    route_written_back_at: int | None = None
    # Where direct_path came from; None = not known (for example read from the radio).
    direct_path_source: Literal["reply", "discovery"] | None = None
    last_advert: int | None = None
    lat: float | None = None
    lon: float | None = None
    last_seen: int | None = None
    on_radio: bool = False
    favorite: bool = False
    radio_policy: Literal["auto", "pinned", "excluded"] = "auto"
    # App-set TELEM_PERM_* bits; None = never set in the app (radio flags rule)
    telemetry_perms: int | None = None
    # App-set Remote CLI permission (flags bit 0x10); None = never set in the app.
    remote_cli: bool | None = None
    # Per-node battery chemistry override; None = use the global app_settings default.
    battery_chemistry: Literal["lipo", "lifepo4", "lipo_hv", "nmc"] | None = None
    # Per-node power source override; None = auto (frontend detects it from the name).
    power_source: Literal["mains", "battery", "solar", "solar_battery", "unknown"] | None = None
    # Hand-set vessel type; picks the icon of this contact's MeshCore TEAM beacons on the map.
    vessel_type: VesselType | None = None
    last_contacted: int | None = None  # Last time we sent/received a message
    last_read_at: int | None = None  # Server-side read state tracking
    first_seen: int | None = None
    # The node's own clock in the newest advert taken from it. An advert that is
    # not newer than this changes nothing. None = the next advert is taken.
    advert_timestamp: int | None = None
    # Adverts left out because their clock was older than ``advert_timestamp``:
    # when the last one came in, its clock, and how many since the last advert
    # that was taken. None / 0 when none.
    advert_stale_at: int | None = None
    advert_stale_timestamp: int | None = None
    advert_stale_count: int = 0
    flood_scope_override: str | None = Field(
        default=None,
        description=(
            "Per-contact outbound flood scope override for direct messages, tri-state: "
            "null = inherit the global app setting; '*' = force unscoped/plain flood even "
            "over a scoped global; a region name (e.g. '#nl') = scope DMs to this contact. "
            "Only affects flood-routed DMs."
        ),
    )
    # Local name set in this app; never sent over the air. None = use ``name``.
    nickname: str | None = None
    notes: str | None = None
    owner_info: str | None = None
    owner_key: str | None = None
    manual_lat: float | None = None
    manual_lon: float | None = None
    effective_route: ContactRoute | None = None
    effective_route_source: Literal["override", "direct", "flood"] = "flood"
    direct_route: ContactRoute | None = None
    route_override: ContactRoute | None = None

    def model_post_init(self, __context) -> None:
        direct_path, direct_path_len, direct_path_hash_mode = normalize_contact_route(
            self.direct_path,
            self.direct_path_len,
            self.direct_path_hash_mode,
        )
        self.direct_path = direct_path or None
        self.direct_path_len = direct_path_len
        self.direct_path_hash_mode = direct_path_hash_mode

        route_override_path, route_override_len, route_override_hash_mode = (
            normalize_route_override(
                self.route_override_path,
                self.route_override_len,
                self.route_override_hash_mode,
            )
        )
        self.route_override_path = route_override_path or None
        self.route_override_len = route_override_len
        self.route_override_hash_mode = route_override_hash_mode
        if (
            route_override_path is not None
            and route_override_len is not None
            and route_override_hash_mode is not None
        ):
            self.route_override = ContactRoute(
                path=route_override_path,
                path_len=route_override_len,
                path_hash_mode=route_override_hash_mode,
            )
        else:
            self.route_override = None

        if direct_path_len >= 0:
            self.direct_route = ContactRoute(
                path=direct_path,
                path_len=direct_path_len,
                path_hash_mode=direct_path_hash_mode,
            )
        else:
            self.direct_route = None

        path, path_len, path_hash_mode = self.effective_route_tuple()
        if self.has_route_override():
            self.effective_route_source = "override"
        elif self.direct_route is not None:
            self.effective_route_source = "direct"
        else:
            self.effective_route_source = "flood"
        self.effective_route = ContactRoute(
            path=path,
            path_len=path_len,
            path_hash_mode=path_hash_mode,
        )

    def has_route_override(self) -> bool:
        return self.route_override_len is not None

    def effective_route_tuple(self) -> tuple[str, int, int]:
        if self.has_route_override():
            return normalize_contact_route(
                self.route_override_path,
                self.route_override_len,
                self.route_override_hash_mode,
            )
        if self.direct_path_len >= 0:
            return normalize_contact_route(
                self.direct_path,
                self.direct_path_len,
                self.direct_path_hash_mode,
            )
        return "", -1, -1

    def to_radio_dict(self) -> dict:
        """Convert to the dict format expected by meshcore radio commands.

        The radio API uses different field names (adv_name, out_path, etc.)
        than our database schema (name, direct_path, etc.).
        """
        effective_path, effective_path_len, effective_path_hash_mode = self.effective_route_tuple()
        flags = self.flags
        if self.telemetry_perms is not None:
            flags = apply_telemetry_perms(flags, self.telemetry_perms)
        if self.remote_cli is not None:
            flags = apply_remote_cli(flags, self.remote_cli)
        return {
            "public_key": self.public_key,
            "adv_name": self.name or "",
            "type": self.type,
            "flags": flags,
            "out_path": effective_path,
            "out_path_len": effective_path_len,
            "out_path_hash_mode": effective_path_hash_mode,
            "adv_lat": self.lat if self.lat is not None else 0.0,
            "adv_lon": self.lon if self.lon is not None else 0.0,
            "last_advert": self.last_advert if self.last_advert is not None else 0,
        }

    def to_upsert(self, **changes) -> ContactUpsert:
        """Convert the stored contact to the repository's write contract."""
        return ContactUpsert.from_contact(self, **changes)


class CreateContactRequest(BaseModel):
    """Request to create a new contact."""

    public_key: str = Field(min_length=64, max_length=64, description="Public key (64-char hex)")
    name: str | None = Field(default=None, description="Display name for the contact")
    type: int = Field(
        default=0, ge=0, le=3, description="Contact type (0=unknown, 1=client, 2=repeater, 3=room)"
    )
    try_historical: bool = Field(
        default=False,
        description="Attempt to decrypt historical DM packets for this contact",
    )
    manual_lat: float | None = Field(
        default=None,
        ge=-90,
        le=90,
        allow_inf_nan=False,
        description="Hand-entered latitude; give both or neither, 0,0 counts as neither",
    )
    manual_lon: float | None = Field(default=None, ge=-180, le=180, allow_inf_nan=False)

    @model_validator(mode="after")
    def _location_pair(self) -> CreateContactRequest:
        if (self.manual_lat is None) != (self.manual_lon is None):
            raise ValueError("manual_lat and manual_lon must be given together")
        if self.manual_lat == 0 and self.manual_lon == 0:
            self.manual_lat = self.manual_lon = None
        return self


class ContactUriResponse(BaseModel):
    """A meshcore:// contact link exported from the radio."""

    uri: str = Field(description="meshcore:// + lowercase hex of the raw advert packet")
    public_key: str = Field(description="Public key of the node the link describes")


class ContactUriImportRequest(BaseModel):
    """Request to import a contact from a meshcore:// link."""

    uri: str = Field(max_length=600, description="meshcore:// contact link")


class ContactUriBatchRequest(BaseModel):
    """Request to look up meshcore:// links for several contacts at once."""

    public_keys: list[str] = Field(description="Contacts to look up a stored advert for")


class ContactUriBatchResponse(BaseModel):
    """meshcore:// links built from stored raw adverts, not the radio.

    Read-only: sourced from the most recent retained advert transmission per
    contact (``advert_events`` joined to ``raw_packets``). A key is omitted
    when no raw advert is still stored for it (never heard, or pruned by
    retention), so this never issues a per-node radio command.
    """

    links: dict[str, str] = Field(
        description="Lowercase public_key -> meshcore:// link, only for keys that resolved"
    )


class ContactAnnotationsUpdate(BaseModel):
    """Partial update of user-editable contact annotations.

    Every field is optional. A field left unset is unchanged; a field explicitly
    set to ``null`` clears it. Use ``model_fields_set`` to tell the two apart.
    """

    nickname: str | None = Field(
        default=None,
        max_length=64,
        description=(
            "Local name shown in this app instead of the advertised name; never sent "
            "over the air and never overwritten by adverts. Blank or null clears it."
        ),
    )
    notes: str | None = Field(default=None, max_length=2000)
    owner_info: str | None = Field(default=None, max_length=2000)
    owner_key: str | None = Field(default=None, description="64-char hex of an existing contact")
    manual_lat: float | None = Field(default=None, ge=-90, le=90)
    manual_lon: float | None = Field(default=None, ge=-180, le=180)
    battery_chemistry: Literal["lipo", "lifepo4", "lipo_hv", "nmc"] | None = Field(
        default=None,
        description="Per-node battery chemistry override; null uses the global default",
    )
    power_source: Literal["mains", "battery", "solar", "solar_battery", "unknown"] | None = Field(
        default=None,
        description="Per-node power source override; null detects it from the node name",
    )
    vessel_type: VesselType | None = Field(
        default=None,
        description="Hand-set vessel type for the map's beacon icon; null clears it",
    )


class ContactFloodScopeOverrideRequest(BaseModel):
    flood_scope_override: str = Field(
        description=(
            "Tri-state contact override. Blank clears the override (inherit the global "
            "scope); '*' forces unscoped/plain flood even when a global region is set; "
            "any other value scopes direct messages to that region."
        )
    )


class ContactRoutingOverrideRequest(BaseModel):
    """Request to set, force, or clear a contact routing override."""

    route: str = Field(
        description=(
            "Blank clears the override, "
            '"-1" forces flood, "0" forces direct, and explicit routes are '
            "comma-separated 1/2/3-byte hop hex values"
        )
    )


class ContactKeepRouteRequest(BaseModel):
    keep: bool = Field(
        description="Write the routing override back when the radio replaced it with another route"
    )


class ContactTelemetryPermissionsRequest(BaseModel):
    """Per-contact telemetry sharing permissions.

    Only takes effect for a category whose radio-wide telemetry mode is
    per-contact (Settings > Radio).
    """

    base: bool = Field(description="Share base telemetry (battery)")
    location: bool = Field(description="Share location")
    environment: bool = Field(description="Share environment sensor readings")

    def to_perms(self) -> int:
        return (
            (TELEMETRY_PERM_BASE if self.base else 0)
            | (TELEMETRY_PERM_LOCATION if self.location else 0)
            | (TELEMETRY_PERM_ENVIRONMENT if self.environment else 0)
        )


class ContactRemoteCliRequest(BaseModel):
    """Let this contact run commands on our radio (companion firmware 1.18+)."""

    enabled: bool = Field(description="Allow the contact to send Remote CLI commands")


class ContactRadioPolicyRequest(BaseModel):
    """Request to set a contact's radio residency policy.

    ``auto`` keeps the automatic recency-based selection, ``pinned`` always
    loads the contact onto the radio (up to capacity), and ``excluded`` keeps
    the contact app-only and never syncs it to the radio.
    """

    policy: Literal["auto", "pinned", "excluded"] = Field(
        description="Radio residency policy: 'auto', 'pinned', or 'excluded'"
    )


class ContactBulkFavoriteRequest(BaseModel):
    """Set (not toggle) the favorite flag on many contacts at once."""

    public_keys: list[str] = Field(max_length=5000, description="Full public keys")
    favorite: bool = Field(description="True marks them favorite, false clears it")


class ContactBulkRadioPolicyRequest(BaseModel):
    """Set the radio residency policy on many contacts at once."""

    public_keys: list[str] = Field(max_length=5000, description="Full public keys")
    policy: Literal["auto", "pinned", "excluded"] = Field(
        description="Radio residency policy: 'auto', 'pinned', or 'excluded'"
    )


class ContactBulkFailure(BaseModel):
    public_key: str
    error: str


class ContactBulkResult(BaseModel):
    """Outcome of a bulk contact update: the keys changed and the ones that were not."""

    updated: list[str] = Field(default_factory=list)
    failed: list[ContactBulkFailure] = Field(default_factory=list)


class ContactRadioResidency(BaseModel):
    """One contact currently selected to occupy the radio, with the reason."""

    public_key: str = Field(description="Contact public key (64-char hex)")
    reason: Literal["pinned", "loadout", "favorite", "outbox", "recent-dm", "recent-advert"] = (
        Field(description="Why this contact is selected for the radio")
    )


class RadioContactOccupancy(BaseModel):
    """Capacity/occupancy snapshot for the radio contact working set."""

    configured: int = Field(description="Configured max_radio_contacts baseline")
    hardware_limit: int | None = Field(
        description="Radio-reported hardware contact limit, if known"
    )
    effective_capacity: int = Field(description="Lower of configured and hardware limit")
    refill_target: int = Field(description="Non-favorite refill ceiling (~80% of capacity)")
    full_sync_trigger: int = Field(description="Occupancy that triggers offload/reload (~95%)")
    selected_count: int = Field(description="Size of the app-managed working set (derived)")


# Contact type constants
CONTACT_TYPE_CLIENT = 1
CONTACT_TYPE_REPEATER = 2
CONTACT_TYPE_ROOM = 3
CONTACT_TYPE_SENSOR = 4


class ContactAdvertPath(BaseModel):
    """A unique advert path observed for a contact."""

    path: str = Field(description="Hex-encoded routing path (empty string for direct)")
    path_len: int = Field(description="Number of hops in the path")
    next_hop: str | None = Field(
        default=None,
        description="First hop toward us as a full hop identifier, or null for direct",
    )
    first_seen: int = Field(description="Unix timestamp of first observation")
    last_seen: int = Field(description="Unix timestamp of most recent observation")
    heard_count: int = Field(description="Number of times this unique path was heard")


class ContactAdvertPathSummary(BaseModel):
    """Recent unique advertisement paths for a single contact."""

    public_key: str = Field(description="Contact public key (64-char hex)")
    paths: list[ContactAdvertPath] = Field(
        default_factory=list, description="Most recent unique advert paths"
    )


class ContactPathOutcome(BaseModel):
    """Outcomes of direct messages sent to a contact on one route (plan 28 item 1.15)."""

    path: str = Field(description="Hex-encoded route (empty for direct or flood)")
    path_len: int = Field(description="Hop count: -1 = flood, 0 = direct neighbour")
    next_hop: str | None = Field(default=None, description="First hop identifier, or null")
    attempt_count: int = 0
    success_count: int = 0
    failure_count: int = 0
    route_weight: float = Field(default=1.0, description="meshcore-open route weight (0.1-5)")
    last_trip_ms: int | None = Field(
        default=None, description="Send-to-ACK time of the last success"
    )
    best_trip_ms: int | None = None
    first_used: int
    last_used: int
    last_success: int | None = None


class ContactPathScore(ContactPathOutcome):
    """A path outcome row with its meshcore-open score (0-1) and the four terms."""

    score: float
    reliability: float
    latency: float
    freshness: float
    weight: float


class ContactRouteValidation(BaseModel):
    """What an analyzer's observed link graph says about one suggested route."""

    status: Literal["confirmed", "partial", "unconfirmed", "not_checked"]
    chain: Literal["observed", "speculative", "unknown", "not_checked"] = Field(
        description="Whether the analyzer has seen every hop-to-hop link of the route"
    )
    last_hop: Literal[
        "two_way", "contact_hears_hop", "hop_hears_contact", "not_seen", "not_checked"
    ] = Field(description="Link between the contact and the hop next to it, per direction")
    hop_names: list[str] = Field(
        default_factory=list, description="Analyzer's best guess at the hop names, in route order"
    )
    ambiguous_hops: int = Field(
        default=0, description="Hops whose prefix matches more than one analyzer node"
    )


class ContactRouteSuggestion(BaseModel):
    """A route for direct messages to a contact, built from a path it was heard on."""

    path: str = Field(description="Hex-encoded route in send order (empty for direct)")
    path_len: int = Field(description="Hop count (0 = direct neighbour)")
    path_hash_mode: int = Field(description="0=1-byte, 1=2-byte, 2=3-byte hop identifiers")
    route: str = Field(description="The same route as routing-override text")
    sources: list[Literal["advert", "dm"]] = Field(
        description="Traffic the path was heard on: adverts, incoming direct messages"
    )
    heard_count: int
    last_seen: int
    attempt_count: int = 0
    success_count: int = 0
    failure_count: int = 0
    score: float
    freshness: float
    heard: float
    hops: float
    delivery: float
    is_current: bool = Field(default=False, description="Already the contact's effective route")
    validation: ContactRouteValidation | None = None


class ContactRouteSuggestions(BaseModel):
    """Ranked route suggestions for one contact (suggest only, nothing is applied)."""

    public_key: str
    suggestions: list[ContactRouteSuggestion] = Field(default_factory=list)
    analyzer_url: str = Field(description="Analyzer host a validation request goes to")
    validated: bool = False
    validation_error: str | None = None


class ContactNameHistory(BaseModel):
    """A historical name used by a contact."""

    name: str
    first_seen: int
    last_seen: int


class ContactLocationHistory(BaseModel):
    """A position a contact has advertised (rounded to 4 decimals, plan 14)."""

    lat: float
    lon: float
    first_seen: int
    last_seen: int


class ContactActiveRoom(BaseModel):
    """A channel where a contact has been active."""

    channel_key: str
    channel_name: str
    message_count: int


class NearestRepeater(BaseModel):
    """A repeater that has relayed a contact's advertisements."""

    public_key: str
    name: str | None = None
    path_len: int
    last_seen: int
    heard_count: int


class ContactAnalyticsHourlyBucket(BaseModel):
    """A single hourly activity bucket for contact analytics."""

    bucket_start: int = Field(description="Unix timestamp for the start of the hour bucket")
    last_24h_count: int = 0
    last_week_average: float = 0
    all_time_average: float = 0


class ContactAnalyticsWeeklyBucket(BaseModel):
    """A single weekly activity bucket for contact analytics."""

    bucket_start: int = Field(description="Unix timestamp for the start of the 7-day bucket")
    message_count: int = 0


class ContactClockReading(BaseModel):
    """A node's clock offset, read from the newest advert that kept its timestamp."""

    offset_seconds: int = Field(
        description="Advert timestamp minus our receive time; positive = the node runs ahead"
    )
    measured_at: int = Field(description="When that advert was first heard (Unix seconds)")
    state: Literal["in_sync", "ahead", "behind"]


class ContactAnalytics(BaseModel):
    """Unified contact analytics payload for keyed and name-only lookups."""

    lookup_type: Literal["contact", "name"]
    name: str
    contact: Contact | None = None
    name_first_seen_at: int | None = None
    name_history: list[ContactNameHistory] = Field(default_factory=list)
    dm_message_count: int = 0
    channel_message_count: int = 0
    includes_direct_messages: bool = False
    most_active_rooms: list[ContactActiveRoom] = Field(default_factory=list)
    advert_paths: list[ContactAdvertPath] = Field(default_factory=list)
    advert_frequency: float | None = Field(
        default=None,
        description="Advert observations per hour (includes multi-path arrivals of same advert)",
    )
    clock: ContactClockReading | None = Field(
        default=None,
        description=(
            "The node's clock offset from its newest advert; None until an advert from "
            "it is heard after migration 139"
        ),
    )
    nearest_repeaters: list[NearestRepeater] = Field(default_factory=list)
    path_scores: list[ContactPathScore] = Field(
        default_factory=list,
        description="Routes our direct messages used, ranked by the meshcore-open path score",
    )
    hourly_activity: list[ContactAnalyticsHourlyBucket] = Field(default_factory=list)
    weekly_activity: list[ContactAnalyticsWeeklyBucket] = Field(default_factory=list)


class Channel(BaseModel):
    key: str = Field(description="Channel key (32-char hex)")
    name: str
    is_hashtag: bool = False
    on_radio: bool = False
    flood_scope_override: str | None = Field(
        default=None,
        description=(
            "Per-channel outbound flood scope override, tri-state: null = inherit the "
            "global app setting; '*' (UNSCOPED_OVERRIDE_MARKER) = force unscoped/plain "
            "flood even over a scoped global; a region name (e.g. '#Esperance') = scope "
            "this channel."
        ),
    )
    path_hash_mode_override: int | None = Field(
        default=None,
        description="Per-channel path hash mode override (0=1-byte, 1=2-byte, 2=3-byte, null = use radio default)",
    )
    last_read_at: int | None = None  # Server-side read state tracking
    favorite: bool = False
    muted: bool = False


class ChannelMessageCounts(BaseModel):
    """Time-windowed message counts for a channel."""

    last_1h: int = 0
    last_24h: int = 0
    last_48h: int = 0
    last_7d: int = 0
    all_time: int = 0


class ChannelTopSender(BaseModel):
    """A top sender in a channel over the last 24 hours."""

    sender_name: str
    sender_key: str | None = None
    message_count: int


class PathHashWidthStats(BaseModel):
    """Hop byte width distribution for parsed raw packets."""

    total_packets: int = 0
    single_byte: int = 0
    double_byte: int = 0
    triple_byte: int = 0
    single_byte_pct: float = 0.0
    double_byte_pct: float = 0.0
    triple_byte_pct: float = 0.0


class ChannelUnreadSummaryResponse(BaseModel):
    summary: str | None = Field(
        default=None, description="The generated summary, or null when none was produced"
    )
    message_count: int = Field(default=0, description="Number of unread messages summarized")
    reason: str | None = Field(
        default=None, description="Why no summary was produced, when summary is null"
    )
    error_code: str | None = Field(
        default=None,
        description=(
            "Stable code of a failed call to a provider other than Ollama "
            "(LlmErrorCode in services/llm_client.py)"
        ),
    )


class DisplayMessage(BaseModel):
    """A channel message as the display feed shows it."""

    id: int
    channel: str = Field(description="Channel name")
    sender: str | None = None
    text: str = Field(description="Plain text without the sender prefix, cut to 200 characters")
    outgoing: bool = False
    received_at: int


class DisplayChannelActivity(BaseModel):
    channel: str
    count: int


class DisplayContact(BaseModel):
    public_key: str
    name: str | None = None
    type: int = Field(description="0=unknown, 1=client, 2=repeater, 3=room, 4=sensor")
    last_seen: int


class DisplayFeed(BaseModel):
    """Everything a wall display needs, from ``GET /api/display/feed``."""

    generated_at: int
    radio_connected: bool
    window_minutes: int
    messages: list[DisplayMessage]
    channel_message_total: int = Field(description="Channel messages in the window")
    channel_activity: list[DisplayChannelActivity] = Field(
        description="Messages per channel in the window, busiest 20 first"
    )
    contacts: list[DisplayContact]


class ChannelDetail(BaseModel):
    """Comprehensive channel profile data."""

    channel: Channel
    message_counts: ChannelMessageCounts = Field(default_factory=ChannelMessageCounts)
    first_message_at: int | None = None
    unique_sender_count: int = 0
    top_senders_24h: list[ChannelTopSender] = Field(default_factory=list)
    path_hash_width_24h: PathHashWidthStats = Field(default_factory=PathHashWidthStats)


class MessagePath(BaseModel):
    """A single path that a message took to reach us."""

    path: str = Field(description="Hex-encoded routing path")
    received_at: int = Field(description="Unix timestamp when this path was received")
    path_len: int | None = Field(
        default=None,
        description="Hop count. None = legacy (infer as len(path)//2, i.e. 1-byte hops)",
    )
    rssi: int | None = Field(default=None, description="Last-hop RSSI in dBm")
    snr: float | None = Field(default=None, description="Last-hop SNR in dB")


class MessageImage(BaseModel):
    """A picture carried by a chat message (MCOimg v3 #391, MCOimg v4)."""

    format: Literal["mcoimg_v3", "mcoimg_v4"] = "mcoimg_v3"
    source: Literal["datagram", "text"] = Field(
        description="datagram: GRP_DATA 0x0120 subtype 0x13/0x14; text: an im3: or im4: message"
    )
    ok: bool = Field(description="False when the payload did not decode")
    width: int | None = None
    height: int | None = None
    profile: str | None = Field(default=None, description="MCOimg palette profile name")
    algorithm: str | None = None
    container: str | None = None
    byte_length: int = Field(default=0, description="Body length in bytes")
    image_id: str | None = Field(
        default=None, description="MD5 of 0x13|body with the nonce zeroed (same picture, same id)"
    )
    png_base64: str | None = Field(
        default=None, description="MCOimg v3: rendered RGBA PNG, native size"
    )
    svg_base64: str | None = Field(
        default=None, description="MCOimg v4: rendered SVG (text escaped, no script)"
    )
    reply_to: str | None = Field(default=None, description="MCOimg v4: name the picture replies to")


class Message(BaseModel):
    id: int
    type: str = Field(description="PRIV or CHAN")
    conversation_key: str = Field(description="User pubkey for PRIV, channel key for CHAN")
    text: str
    sender_timestamp: int | None = None
    received_at: int
    paths: list[MessagePath] | None = Field(
        default=None, description="List of routing paths this message arrived via"
    )
    txt_type: int = 0
    signature: str | None = None
    sender_key: str | None = None
    outgoing: bool = False
    acked: int = 0
    send_status: Literal["pending", "confirmed", "unknown"] = Field(
        default="confirmed",
        description=(
            "Outcome of the radio send command for an outgoing message: 'pending' until "
            "the radio answers, 'confirmed' once it accepted the command, 'unknown' when "
            "it never answered (the message may or may not be on air)."
        ),
    )
    sender_name: str | None = None
    channel_name: str | None = None
    packet_id: int | None = Field(
        default=None,
        description="Representative raw packet row ID when archival raw bytes exist",
    )
    transport_code: int | None = Field(
        default=None,
        description=(
            "Region scope transport code (uint16) when the message arrived via a "
            "TransportFlood/TransportDirect packet; None for unscoped (plain flood) messages"
        ),
    )
    region: str | None = Field(
        default=None,
        description="Resolved region name for the transport code, if it matched a known region",
    )
    failed_at: int | None = Field(
        default=None,
        description=(
            "Unix time an outgoing direct message was marked failed (all retries ran out "
            "without an ACK). None when not failed; a late ACK clears it."
        ),
    )
    malformed: bool = Field(
        default=False,
        description=(
            "True when an incoming channel message was flagged as malformed at ingest "
            "(gibberish mixed-script text, or a sender clock still at the firmware default). "
            "Hidden by the chat 'Hide malformed messages' filter."
        ),
    )
    name_filtered: bool = Field(
        default=False,
        description=(
            "True when the sender of an incoming channel message matches a name pattern "
            "('name_filter_patterns'). Hidden by the chat 'Hide by name pattern' filter."
        ),
    )
    smaz: bool = Field(
        default=False,
        description=(
            "True when the message body travelled SMAZ-compressed ('s:<base64>'): decoded at "
            "ingest, or compressed when we sent it. 'text' is always the readable text. "
            "False for plain text and rows stored before migration 171."
        ),
    )
    spam: bool = Field(
        default=False,
        description=(
            "True when RichGuard flagged an incoming channel message as spam, at ingest "
            "or afterwards (earlier copies of a campaign). Hidden by the chat 'Hide spam' "
            "filter."
        ),
    )
    cli_permitted: bool | None = Field(
        default=None,
        description=(
            "For an incoming CLI command (txt_type 3): True when our radio had given the "
            "sender Remote CLI permission, so it ran the command and replied; False when it "
            "ignored it. None for every other message."
        ),
    )
    duplicate: bool = Field(
        default=False,
        description=(
            "True when RichGuard's duplicate suppression caught an incoming channel "
            "message (a repeat of a message seen shortly before). A marker only: it "
            "hides nothing."
        ),
    )
    radio_stamp: RadioStamp | None = Field(
        default=None,
        description=(
            "LoRa settings the radio was on when this message was heard or sent "
            "(migration _160). None for older rows or when the radio was not connected."
        ),
    )
    app_payload: bytes | None = Field(
        default=None,
        exclude=True,
        description="Stored MCO Advanced app payload (subtypeVersion|body, migration _172); input only",
    )
    mcoimg: MessageImage | None = Field(
        default=None,
        description=(
            "MCOimg picture decoded from the stored datagram payload or im3:/im4: text; "
            "None when the message is not a picture"
        ),
    )
    bookmarked: bool = Field(
        default=False,
        description="True when the operator bookmarked this message (migration _173)",
    )
    bookmark_note: str | None = Field(
        default=None, description="Optional note on the bookmark; None when unset"
    )
    reply_to_id: int | None = Field(
        default=None,
        description=(
            "Id of the message this one replies to, resolved at ingest from an MCMP v3 "
            "reply anchor (author + timestamp, migration _176). None when the message is "
            "not such a reply or no single stored message matched. May point at a message "
            "that retention or a delete has since removed: see reply_to_text."
        ),
    )
    reply_to_text: str | None = Field(
        default=None,
        description=(
            "Stored text of the message reply_to_id points at (channel rows keep their "
            "'Sender: ' prefix), read with the reply. None when reply_to_id is None or "
            "the replied message no longer exists."
        ),
    )
    signature_status: Literal["unsigned", "valid", "invalid", "unverifiable"] | None = Field(
        default=None,
        description=(
            "MCMP v3 signature check of an incoming channel message, made at ingest "
            "(migration _179): 'unsigned' (no signature), 'valid' (the key of a known "
            "contact with exactly this sender name verified it), 'invalid' (no such key "
            "verified it, or the signed name differs from the shown one), 'unverifiable' "
            "(signed, but no known contact with this name has a full key). None for every "
            "other message. A signature proves a key, not a name."
        ),
    )
    signer_key: str | None = Field(
        default=None,
        description=(
            "Full public key (lowercase hex) that verified the signature; set only when "
            "signature_status is 'valid'."
        ),
    )

    @model_validator(mode="after")
    def _attach_mcoimg(self) -> Message:
        if self.mcoimg is None:
            info = mcoimg.describe_for_message(self.text, self.app_payload)
            if info is not None:
                self.mcoimg = MessageImage(**info)
        return self


BOOKMARK_NOTE_MAX_LENGTH = 500


class BookmarkRequest(BaseModel):
    """Create or update a message bookmark."""

    note: str | None = Field(
        default=None,
        max_length=BOOKMARK_NOTE_MAX_LENGTH,
        description="Optional note; empty or whitespace-only clears it",
    )


class BookmarkEntry(BaseModel):
    """A bookmarked message with its note and the conversation it belongs to."""

    message: Message
    note: str | None = None
    created_at: int = Field(description="Unix time the bookmark was made")
    conversation_name: str | None = Field(
        default=None, description="Channel name or contact name, when known"
    )


MESHDECK_MAX_COLUMNS = 24
MESHDECK_KEYWORD_MAX_LENGTH = 100
MESHDECK_SENDER_MAX_LENGTH = 64
_HEX_CHARS = frozenset("0123456789abcdefABCDEF")


def _is_hex(value: str, length: int) -> bool:
    return len(value) == length and all(ch in _HEX_CHARS for ch in value)


class MeshDeckFilter(BaseModel):
    """Per-column view filter: a sender name match and the chat's hide filters to apply."""

    sender: str = Field(
        default="",
        max_length=MESHDECK_SENDER_MAX_LENGTH,
        description="Show only senders whose name contains this text (case-insensitive)",
    )
    hide: list[Literal["spam", "duplicates", "malformed", "name_filtered", "bots", "unscoped"]] = (
        Field(default_factory=list, max_length=6, description="Message kinds this column hides")
    )

    @field_validator("sender")
    @classmethod
    def _strip_sender(cls, value: str) -> str:
        return value.strip()

    @field_validator("hide")
    @classmethod
    def _dedupe_hide(cls, value: list[str]) -> list[str]:
        return list(dict.fromkeys(value))


class MeshDeckColumn(BaseModel):
    """One MeshDeck column.

    ``channel``: ``key`` is a channel key (32 hex). ``contact``: ``key`` is the
    contact's public key (64 hex), a DM or a room. ``keyword``: ``keyword`` is
    the text to follow; ``key`` is an optional channel key that narrows it to
    one channel (none = every conversation). ``sort`` is the card order; a
    column stored before it existed reads as ``newest``.
    """

    id: str = Field(min_length=1, max_length=40, pattern=r"^[A-Za-z0-9_-]+$")
    kind: Literal["channel", "contact", "keyword"]
    key: str | None = Field(default=None, max_length=64)
    keyword: str | None = Field(default=None, max_length=MESHDECK_KEYWORD_MAX_LENGTH)
    filter: MeshDeckFilter = Field(default_factory=MeshDeckFilter)
    sort: Literal["newest", "oldest", "heard", "hops"] = Field(
        default="newest",
        description="Card order: newest or oldest first, most heard first, or fewest hops first",
    )

    @model_validator(mode="after")
    def _check_target(self) -> MeshDeckColumn:
        key = (self.key or "").strip() or None
        if self.kind == "channel":
            if key is None or not _is_hex(key, 32):
                raise ValueError("a channel column needs a 32-hex channel key")
            self.key = key.upper()
            self.keyword = None
        elif self.kind == "contact":
            if key is None or not _is_hex(key, 64):
                raise ValueError("a contact column needs a 64-hex public key")
            self.key = key.lower()
            self.keyword = None
        else:
            keyword = (self.keyword or "").strip()
            if not keyword:
                raise ValueError("a keyword column needs a keyword")
            if key is not None and not _is_hex(key, 32):
                raise ValueError("a keyword column's channel key must be 32 hex")
            self.keyword = keyword
            self.key = key.upper() if key else None
        return self


class MeshDeckState(BaseModel):
    """The stored MeshDeck column set, left to right."""

    columns: list[MeshDeckColumn] = Field(default_factory=list, max_length=MESHDECK_MAX_COLUMNS)

    @model_validator(mode="after")
    def _unique_ids(self) -> MeshDeckState:
        ids = [column.id for column in self.columns]
        if len(ids) != len(set(ids)):
            raise ValueError("column ids must be unique")
        return self


# ---------------------------------------------------------------------------
# Event log (migration _203)
# ---------------------------------------------------------------------------

EVENT_TITLE_MAX_LENGTH = 120
EVENT_NOTE_MAX_LENGTH = 10_000
EVENT_CATEGORY_NAME_MAX_LENGTH = 40
# The built-in categories count too.
EVENT_CATEGORY_MAX = 50
# 2000-01-01 and 2100-01-01: catches milliseconds and typing mistakes.
EVENT_TIME_MIN = 946_684_800
EVENT_TIME_MAX = 4_102_444_800

# Names of the category colour tokens (``--cat-<name>`` in the frontend).
EVENT_COLOUR_TOKENS = (
    "red", "orange", "amber", "yellow", "lime", "green", "emerald", "teal", "cyan",
    "sky", "blue", "indigo", "violet", "purple", "fuchsia", "pink", "rose", "slate",
)  # fmt: skip
EventColour = Annotated[
    str, StringConstraints(pattern=rf"^(?:{'|'.join(EVENT_COLOUR_TOKENS)}|#[0-9a-f]{{6}})$")
]
EventShape = Literal[
    "flag", "circle", "square", "diamond", "triangle", "arrow", "star", "cross", "hexagon"
]
EventTime = Annotated[int, Field(ge=EVENT_TIME_MIN, le=EVENT_TIME_MAX)]
# What an SQLite INTEGER holds; a larger number fails when it is bound to a query.
SqliteInt = Annotated[int, Field(ge=-(2**63), le=2**63 - 1)]
EventSubjectType = Literal["install", "contact", "channel", "radio", "region"]

# ``region`` is stored for later; the API takes no new one yet.
_EVENT_SUBJECT_KEYS = {
    "contact": re.compile(r"[0-9a-f]{64}"),
    "channel": re.compile(r"[0-9A-F]{32}"),
    "radio": re.compile(r"[0-9a-f]{64}"),
    "region": re.compile(r"[a-z0-9][a-z0-9-]{0,31}"),
}


def _event_text(value: str) -> str:
    """One line of plain text: line breaks and runs of spaces become one space."""
    return " ".join(value.split())


class EventMarkInput(BaseModel):
    """An event as the user gives it: a moment, or a period when ``ends_at`` is set."""

    category_id: SqliteInt
    title: str
    note: str | None = Field(default=None, max_length=EVENT_NOTE_MAX_LENGTH)
    starts_at: EventTime = Field(description="Unix seconds")
    ends_at: EventTime | None = Field(default=None, description="Unix seconds; null for a moment")
    subject_type: EventSubjectType = Field(
        default="install", description="'region' is reserved and refused"
    )
    subject_key: str | None = Field(
        default=None,
        description="Public key of the contact or radio, key of the channel; null for install",
    )
    hidden: bool = Field(default=False, description="Listed, but drawn on no graph")

    @field_validator("title")
    @classmethod
    def _check_title(cls, value: str) -> str:
        value = _event_text(value)
        if not value:
            raise ValueError("title must not be empty")
        if len(value) > EVENT_TITLE_MAX_LENGTH:
            raise ValueError(f"title must be at most {EVENT_TITLE_MAX_LENGTH} characters")
        return value

    @field_validator("note")
    @classmethod
    def _check_note(cls, value: str | None) -> str | None:
        # Blank lines around the note go; the indentation of a table stays.
        text = (value or "").rstrip()
        return text.lstrip("\r\n") or None

    @model_validator(mode="after")
    def _check_time_and_subject(self) -> EventMarkInput:
        if self.ends_at is not None and self.ends_at <= self.starts_at:
            raise ValueError("ends_at must be after starts_at")
        if self.subject_type == "install":
            self.subject_key = None
            return self
        key = self.subject_key or ""
        key = key.upper() if self.subject_type == "channel" else key.lower()
        if not _EVENT_SUBJECT_KEYS[self.subject_type].fullmatch(key):
            raise ValueError(f"subject_key is not a {self.subject_type} key")
        self.subject_key = key
        return self


class EventMarkUpdate(BaseModel):
    """Only the fields given change; the result is checked like a new event."""

    model_config = ConfigDict(extra="forbid")

    category_id: int | None = None
    title: str | None = None
    note: str | None = None
    starts_at: int | None = None
    ends_at: int | None = None
    subject_type: str | None = None
    subject_key: str | None = None
    hidden: bool | None = None


EventSourceId = Literal[
    "own_firmware",
    "firmware",
    "radio_settings",
    "app_update",
    "radio_identity",
    "spam_new_nodes",
    "spam_packet_flood",
    "spam_direct_flood",
    "spam_copies",
    "spam_chatter",
    "spam_forged_path",
    "spam_lockdown",
    "host_repeater",
    "spam_site",
]

SpamSiteKind = Literal["packet_flood", "direct_flood", "copies", "chatter", "new_nodes"]


class EventSourceLevel(BaseModel):
    """When an hour counts for a spam wave source."""

    multiple: float = Field(ge=1, le=1000, description="Times the median hour")
    minimum: int = Field(ge=1, le=1_000_000, description="And at least this many")


class SpamSiteChoice(BaseModel):
    """What the spam site importer takes, and from where."""

    url: str
    kinds: list[SpamSiteKind]
    from_day: str | None = None


class EventSource(BaseModel):
    """An automatic source of the Event log."""

    id: str
    enabled: bool
    history: bool = Field(description="It can look back through stored data")
    level: EventSourceLevel | None = Field(default=None, description="Spam wave sources only")
    events: int = Field(description="Events of this source in the log")
    standard_category: str = Field(description="Key of its built-in category")
    category_id: int | None = Field(
        default=None, description="The category of the user it writes into; None for the standard"
    )
    events_in_category: int = Field(
        default=0, description="Its events that are in the category it writes into now"
    )
    last_run_at: int | None = None
    last_error: str | None = None
    last_error_at: int | None = None
    capped: bool = Field(default=False, description="The daily limit left events out today")
    full: bool = Field(
        default=False, description="Holds as many events as it may; new ones are left out"
    )
    site: SpamSiteChoice | None = Field(default=None, description="The spam site importer only")


class EventSourceUpdate(BaseModel):
    """A change to a source; only the fields given."""

    enabled: bool | None = None
    look_back: bool = Field(default=False, description="When switching on: read stored data too")
    lang: Literal["en", "nl", "de"] | None = Field(default=None, description="Language of titles")
    multiple: float | None = Field(default=None, ge=1, le=1000)
    minimum: int | None = Field(default=None, ge=1, le=1_000_000)
    url: str | None = Field(default=None, max_length=2048, description="Spam site importer only")
    kinds: list[SpamSiteKind] | None = Field(default=None, max_length=5)
    from_day: str | None = Field(
        default=None,
        pattern=r"^$|^20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$",
        description="Leave out waves that ended before this day; empty for all",
    )


class EventSourceCategoryChoice(BaseModel):
    """Where a source writes its events."""

    category_id: int | None = Field(
        ge=1, le=2**63 - 1, description="A category of the user, or None for the standard one"
    )
    move: bool = Field(
        default=True, description="Also move its events that are still in the previous category"
    )


class SpamSiteImportResult(BaseModel):
    added: int
    updated: int
    unchanged: int
    refused: int = Field(description="Left out by a limit")


class EventSourceRemoved(BaseModel):
    removed: int


class EventSourcePreviewRequest(BaseModel):
    look_back: bool = True
    multiple: float | None = Field(default=None, ge=1, le=1000)
    minimum: int | None = Field(default=None, ge=1, le=1_000_000)


class EventSourceFound(BaseModel):
    title: str
    starts_at: int
    ends_at: int | None = None


class EventSourcePreview(BaseModel):
    """What switching a source on would add."""

    count: int
    items: list[EventSourceFound] = Field(description="The latest of them")


EVENT_LOCATION_MAX_LENGTH = 2000
EVENT_ATTACHMENTS_MAX = 100


def _event_location(value: str) -> str:
    value = value.strip()
    if not value or len(value) > EVENT_LOCATION_MAX_LENGTH:
        raise ValueError(f"a location has 1 to {EVENT_LOCATION_MAX_LENGTH} characters")
    if not value.isprintable():
        raise ValueError("a location is one line of text")
    return value


EventLocation = Annotated[str, AfterValidator(_event_location)]


class EventLocationInput(BaseModel):
    location: EventLocation = Field(description="A web address or a path; it is never opened")


class EventAttachmentSettings(BaseModel):
    """For the whole install (migration _217)."""

    max_file_mb: int = Field(default=25, ge=1, le=1000)
    max_per_event: int = Field(default=20, ge=1, le=EVENT_ATTACHMENTS_MAX)
    delete_files: bool = Field(default=True, description="A file goes with its event or attachment")


class EventAttachmentStatus(EventAttachmentSettings):
    files: int = Field(description="Uploaded files that belong to an event")
    bytes: int = Field(description="Their size together")
    folder: str = Field(description="Where the server keeps them")


class EventAttachment(BaseModel):
    """An uploaded file, or a location the user typed."""

    id: int
    kind: Literal["file", "location"]
    name: str = Field(description="Name of the file, or the location itself")
    size: int | None = Field(default=None, description="Bytes; null for a location")
    missing: bool = Field(default=False, description="The file is not on the server's disk")


class EventMark(BaseModel):
    """A stored event."""

    id: int
    category_id: int
    title: str
    note: str | None = None
    starts_at: int
    ends_at: int | None = None
    ongoing: bool = Field(default=False, description="A period that is still going on")
    subject_type: EventSubjectType
    subject_key: str | None = None
    subject_name: str | None = Field(
        default=None, description="Name of the contact, channel or radio as known now"
    )
    kind: str | None = Field(default=None, description="Tag inside a category")
    source: str = Field(
        description="'manual', 'import:<id>' for an event from a file, or 'auto:<source>' "
        "for an event the app found"
    )
    edited: bool = Field(description="Found by the app and changed by the user since")
    note_truncated: bool = Field(default=False, description="The note was cut (note_max)")
    hidden: bool
    created_at: int
    updated_at: int
    attachments: list[EventAttachment] = []


class EventMarkPage(BaseModel):
    items: list[EventMark]
    total: int = Field(description="Events that match, also the ones not on this page")


class TimelineEvent(BaseModel):
    """An event as the overview chart of the Event log draws it."""

    id: int
    category_id: int
    title: str
    starts_at: int
    ends_at: int | None = None
    ongoing: bool = Field(description="A period that is still going on")
    hidden: bool = Field(description="Drawn on no graph; the overview shows it all the same")
    subject_type: EventSubjectType
    subject_key: str | None = None
    subject_name: str | None = None


class EventTimeline(BaseModel):
    events: list[TimelineEvent] = Field(description="Oldest first, hidden ones included")


class EventDay(BaseModel):
    """One local day with events."""

    first_at: int = Field(description="Start of the day's earliest event (unix seconds)")
    count: int


class EventDaysResponse(BaseModel):
    days: list[EventDay] = Field(description="Oldest first; days without events are left out")


ImpactSource = Literal["own", "channel", "link", "repeater_telemetry", "contact_telemetry", "snmp"]


class ImpactMetric(BaseModel):
    """A value that is stored for what an event is about, in its windows."""

    id: str
    source: ImpactSource
    key: str
    channel: int | None = Field(default=None, description="LPP channel of a sensor value")
    kind: Literal["hour", "reading", "rate"] = Field(
        description=(
            "What one point is: an hour, a stored reading, or the rate between two "
            "stored counter readings"
        )
    )


class ImpactSide(BaseModel):
    """One window of one metric."""

    start: int
    end: int
    count: int = Field(description="Number of points")
    median: float | None = None
    q1: float | None = Field(default=None, description="25th percentile")
    q3: float | None = Field(default=None, description="75th percentile")
    points: list[tuple[int, float]] = Field(description="For a graph; at most 750")


class ImpactResult(BaseModel):
    metric: str
    min_points: int = Field(description="Points each side needs for a difference")
    before: ImpactSide | None = None
    during: ImpactSide | None = Field(
        default=None, description="The event's own period, in neither side"
    )
    after: ImpactSide | None = None
    difference: float | None = Field(
        default=None, description="Median after minus median before; None: no comparison"
    )
    reason: Literal["running", "not_over", "no_window", "too_few"] | None = None
    cut: list[Literal["future", "retention"]] = Field(
        default_factory=list, description="Why a window is shorter than asked"
    )


class EventImpact(BaseModel):
    """Before and after an event. A difference, never a cause."""

    event: EventMark
    days: int
    now: int
    metrics: list[ImpactMetric]
    results: list[ImpactResult]
    other_events: list[EventMark] = Field(
        description="Other events that touch the windows, oldest first, at most 50"
    )
    other_total: int
    radios_differ: bool = Field(
        default=False, description="The own radio's two sides come from different radios"
    )


class EventImportRequest(BaseModel):
    """A file of the event log export, as text."""

    format: Literal["json", "csv"]
    content: str = Field(description="The file as text; its size is checked by the route")
    tz: str = Field(
        default="UTC",
        description="Zone of the times without an offset: an IANA name or +hh:mm",
    )


class EventImportResult(BaseModel):
    added: int
    skipped: int = Field(description="Events that were already there")
    categories_added: int
    moved_to_note: int = Field(
        description="Rows whose category could not be created, imported as Note"
    )
    moved_categories: list[str] = Field(description="Those category names, at most 20")
    errors: list[str] = Field(description="Rows that were not imported, at most 20")
    errors_total: int = Field(description="Rows that were not imported, all of them")
    zone_unused: int = Field(
        description="Readable rows with a time that has its own offset or, in CSV, is in "
        "Unix seconds; `tz` was not used for those times"
    )


class EventImport(BaseModel):
    """One import of a file that still has events in the log."""

    id: int
    imported_at: int
    events: int = Field(description="Events of it in the log, also the ones changed since")


class EventImportRemoved(BaseModel):
    removed: int


class EventCategoryInput(BaseModel):
    """A category of the user."""

    name: str
    colour: EventColour = Field(description="A colour token name, or #rrggbb")
    shape: EventShape
    shown_by_default: bool = True
    hidden: bool = Field(default=False, description="Drawn on no graph and not offered")

    @field_validator("name")
    @classmethod
    def _check_name(cls, value: str) -> str:
        value = _event_text(value)
        if not value:
            raise ValueError("name must not be empty")
        if len(value) > EVENT_CATEGORY_NAME_MAX_LENGTH:
            raise ValueError(f"name must be at most {EVENT_CATEGORY_NAME_MAX_LENGTH} characters")
        return value

    @field_validator("colour", mode="before")
    @classmethod
    def _lower_colour(cls, value: Any) -> Any:
        return value.lower() if isinstance(value, str) else value


class EventCategoryUpdate(BaseModel):
    """Only the fields given change."""

    model_config = ConfigDict(extra="forbid")

    name: str | None = None
    colour: str | None = None
    shape: str | None = None
    shown_by_default: bool | None = None
    hidden: bool | None = None


class EventCategory(BaseModel):
    id: int
    builtin: str | None = Field(
        default=None, description="Key of a built-in category; the UI translates its name"
    )
    name: str
    colour: str
    shape: str
    shown_by_default: bool
    hidden: bool
    sort: int
    event_count: int = 0


DASHBOARD_FORMAT = "rtfm-ev-dashboard"
DASHBOARD_FORMAT_VERSION = 1
DASHBOARD_GRID_COLUMNS = 12
DASHBOARD_MAX_CARDS = 60
DASHBOARD_MAX = 50
DASHBOARD_CONFIG_MAX_BYTES = 8192
DASHBOARD_NAME_MAX = 60
DASHBOARD_NEWER_VERSION_MESSAGE = "This dashboard was made by a newer version of RTFM-EV"


def _dashboard_name(value: str) -> str:
    name = value.strip()
    if not name:
        raise ValueError("name must not be empty")
    if len(name) > DASHBOARD_NAME_MAX:
        raise ValueError(f"name must be at most {DASHBOARD_NAME_MAX} characters")
    return name


class DashboardCard(BaseModel):
    """One card on a dashboard: its type, grid position and its own settings.

    ``config`` is opaque to the server (only its size is checked), so card
    types this version does not know pass through unchanged.
    """

    id: str = Field(pattern=r"^[A-Za-z0-9_-]{1,40}$")
    type: str = Field(pattern=r"^[a-z][a-z0-9_]*\.[a-z0-9_.]{1,60}$")
    x: int = Field(ge=0, lt=DASHBOARD_GRID_COLUMNS)
    y: int = Field(ge=0, le=10000)
    w: int = Field(ge=1, le=DASHBOARD_GRID_COLUMNS)
    h: int = Field(ge=1, le=40)
    config: dict[str, Any] = Field(default_factory=dict)

    @field_validator("config")
    @classmethod
    def _check_config_size(cls, value: dict[str, Any]) -> dict[str, Any]:
        try:
            encoded = json.dumps(
                value, separators=(",", ":"), ensure_ascii=False, allow_nan=False
            ).encode()
        except ValueError as exc:
            raise ValueError("card config must be plain JSON") from exc
        if len(encoded) > DASHBOARD_CONFIG_MAX_BYTES:
            raise ValueError(f"card config must be at most {DASHBOARD_CONFIG_MAX_BYTES} bytes")
        return value

    @model_validator(mode="after")
    def _check_bounds(self) -> DashboardCard:
        if self.x + self.w > DASHBOARD_GRID_COLUMNS:
            raise ValueError(f"card must fit in {DASHBOARD_GRID_COLUMNS} columns (x + w)")
        return self


class DashboardTimeRange(BaseModel):
    """The dashboard-wide time range: a window like ``1h``, or a custom start/end."""

    window: str = Field(default="1h", min_length=1, max_length=32)
    start: int | None = None
    end: int | None = None


class DashboardDoc(BaseModel):
    """A dashboard document: the stored and shared layout. Unknown fields are dropped."""

    model_config = ConfigDict(extra="ignore")

    format: Literal["rtfm-ev-dashboard"]
    version: int
    time_range: DashboardTimeRange = Field(default_factory=DashboardTimeRange)
    cards: list[DashboardCard] = Field(default_factory=list, max_length=DASHBOARD_MAX_CARDS)

    @field_validator("version")
    @classmethod
    def _check_version(cls, value: int) -> int:
        if value > DASHBOARD_FORMAT_VERSION:
            raise ValueError(DASHBOARD_NEWER_VERSION_MESSAGE)
        if value < 1:
            raise ValueError("version must be at least 1")
        return value

    @model_validator(mode="after")
    def _unique_ids(self) -> DashboardDoc:
        ids = [card.id for card in self.cards]
        if len(ids) != len(set(ids)):
            raise ValueError("card ids must be unique")
        return self

    @classmethod
    def empty(cls) -> DashboardDoc:
        """A document with no cards and the default ``1h`` window."""
        return cls(format=DASHBOARD_FORMAT, version=DASHBOARD_FORMAT_VERSION)


class DashboardSummary(BaseModel):
    """A dashboard without its document, as listed in the sidebar."""

    id: str
    name: str
    position: int
    builtin: Literal["my_node"] | None = None
    updated_at: int


class Dashboard(DashboardSummary):
    """A dashboard with its document. ``doc`` null means "use the frontend default layout"."""

    doc: DashboardDoc | None = None


class DashboardCreate(BaseModel):
    """Create a dashboard. A null or absent ``doc`` starts it empty."""

    name: str
    doc: DashboardDoc | None = None

    @field_validator("name")
    @classmethod
    def _check_name(cls, value: str) -> str:
        return _dashboard_name(value)


class DashboardUpdate(BaseModel):
    """Replace a dashboard's name and document. The built-in dashboard keeps its name."""

    name: str
    doc: DashboardDoc

    @field_validator("name")
    @classmethod
    def _check_name(cls, value: str) -> str:
        return _dashboard_name(value)


class DashboardOrder(BaseModel):
    """The new sidebar order: every dashboard id, exactly once."""

    ids: list[str]


class MessageTranslateRequest(BaseModel):
    """Translate a stored message into one of the UI languages."""

    target: Literal["en", "nl", "de"] = Field(description="UI language to translate into")


class MessageTranslation(BaseModel):
    """A machine translation of one message, from the Translate cache or just made."""

    message_id: int
    target: str = Field(description="Language code the text was translated into")
    model: str = Field(description="Model that made the translation")
    text: str = Field(description="The translation; empty when same_language is true")
    same_language: bool = Field(
        default=False, description="The model found the message already in the target language"
    )
    created_at: int = Field(description="Unix time the translation was made")
    cached: bool = Field(default=False, description="Served from the cache, not asked again")


class DistressEvent(BaseModel):
    """A received message recognised as a distress call (migration _178)."""

    id: int
    message_id: int | None = Field(
        default=None, description="Stored message; None once retention removed it"
    )
    msg_type: Literal["PRIV", "CHAN"]
    conversation_key: str
    conversation_name: str | None = None
    sender_key: str | None = None
    sender_name: str | None = None
    kind: Literal["mecp", "fieldmesh", "keyword"]
    severity: int | None = Field(
        default=None, description="MECP severity: 0 MAYDAY, 1 URGENT, 2 SAFETY, 3 ROUTINE"
    )
    codes: list[str] = Field(default_factory=list, description="MECP codes, as sent")
    drill: bool = False
    alarm: bool = Field(description="Raises an alarm (sound, push, banner)")
    throttled: bool = Field(
        default=False, description="Stored without sound or push: too many alerts at once"
    )
    lat: float | None = None
    lon: float | None = None
    battery: int | None = None
    text: str = Field(description="Message body without the channel 'Sender: ' prefix")
    received_at: int
    acknowledged_at: int | None = None


class DistressSettingsModel(BaseModel):
    """Which distress detectors run, the keyword and the push switch."""

    mecp: bool = Field(default=True, description="MECP: alarm on MAYDAY and URGENT, not drills")
    fieldmesh: bool = Field(
        default=True, description="FieldMesh '!SOS' in a channel whose name contains 'sos'"
    )
    keyword: bool = Field(default=False, description="MCLite-style keyword at the start")
    keyword_text: str = Field(default="SOS", max_length=32)
    push: bool = Field(default=True, description="Send a Web Push for each alarm")


NodeWatchKind = Literal["silent", "battery", "snr"]


class NodeWatchRules(BaseModel):
    """Per-node Node watch rules (migration _184). Each rule has its own switch."""

    silent: bool = Field(default=True, description="Alert when the node is not heard")
    silent_hours: int | None = Field(
        default=None,
        ge=1,
        le=8760,
        description="Hours without hearing the node; None = 24 for repeaters and "
        "room servers, 72 for other types",
    )
    battery: bool = Field(default=True, description="Alert on a low stored battery reading")
    battery_pct: int | None = Field(
        default=20, ge=1, le=99, description="At or under this percent; None = not used"
    )
    battery_volts: float | None = Field(
        default=3.5, ge=0.5, le=60, description="At or under this voltage; None = not used"
    )
    snr: bool = Field(
        default=True, description="Alert when the SNR we hear the node relay with drops"
    )
    snr_drop_db: float = Field(
        default=6.0, ge=1, le=40, description="Drop of the 24 h median against the 7-day median"
    )
    snr_min_samples: int = Field(
        default=20, ge=5, le=100000, description="Receptions both windows need"
    )


class NodeWatchEvent(BaseModel):
    """A condition Node watch raised for a watched node."""

    id: int
    public_key: str
    name: str | None = None
    kind: NodeWatchKind
    value: float | None = Field(
        default=None, description="silent: hours since heard; battery: volts; snr: drop in dB"
    )
    detail: dict[str, Any] = Field(default_factory=dict, description="Measurements at the raise")
    notified: bool = Field(description="Push and Buddy went out (False: raised again too soon)")
    fired_at: int
    cleared_at: int | None = None
    clear_value: float | None = None


class NodeWatchStatus(BaseModel):
    """What Node watch measures for a node now (stored data only)."""

    last_heard: int | None = None
    battery_volts: float | None = None
    battery_pct: int | None = None
    battery_at: int | None = None
    snr_recent: float | None = None
    snr_baseline: float | None = None
    snr_recent_samples: int = 0
    snr_baseline_samples: int = 0
    snr_available: bool = Field(
        default=False, description="The node relays (repeater or room server) with a known prefix"
    )


class NodeWatch(BaseModel):
    """A watched node with its rules, current measurements and open events."""

    public_key: str
    name: str | None = None
    type: int = 0
    rules: NodeWatchRules
    silent_hours: int = Field(description="Effective silent threshold (rules or type default)")
    created_at: int
    status: NodeWatchStatus
    open_events: list[NodeWatchEvent] = Field(default_factory=list)


class NodeWatchSettingsModel(BaseModel):
    """Server-wide Node watch switches."""

    push: bool = Field(default=True, description="Send a Web Push for each alert and return")


RouteWatchState = Literal["healthy", "unhealthy", "no_coverage"]
RouteWatchQuality = Literal["clear", "marginal", "failing", "unknown"]


class RouteWatchInput(BaseModel):
    """A route to watch (plan 46): two or more relays in order, and the knobs."""

    name: str = Field(default="", max_length=80, description="Empty: built from the node names")
    nodes: list[str] = Field(
        min_length=2,
        max_length=16,
        description="Full public keys or hex prefixes (whole bytes), in route order",
    )
    match_width: int = Field(
        default=2, ge=1, le=3, description="Paths with narrower hop hashes (bytes) are ignored"
    )
    window_hours: int = Field(default=6, ge=1, le=24, description="Hours the judgement looks back")
    threshold: int = Field(default=5, ge=1, le=10000, description="Packets needed for healthy")
    clear_threshold: int = Field(
        default=15, ge=1, le=100000, description="Packets needed for quality clear"
    )
    max_hop_span: int = Field(
        default=8, ge=1, le=64, description="Most hops from the first to the last route node"
    )
    max_path_length: int | None = Field(
        default=None, ge=1, le=64, description="Longest path that counts; None = no cap"
    )
    reversible: bool = Field(default=True, description="The reverse order counts too")
    enabled: bool = True


class RouteWatchNode(BaseModel):
    """A route node with the contact it stands for, when that is known."""

    hex: str
    name: str | None = None
    public_key: str | None = Field(
        default=None, description="The one repeater or room server the hex matches, if unique"
    )
    candidates: int = Field(default=0, description="Known repeaters and room servers it matches")
    heard: bool = Field(default=False, description="Seen as a hop in the window")


class RouteWatchMatch(BaseModel):
    """One packet (all its copies) that followed the route."""

    payload_hash: str
    first_seen: int
    last_seen: int
    copies: int
    raw_packet_id: int | None = None
    payload_type: str | None = None
    hops: list[str]
    hash_size: int
    start: int = Field(description="Index of the first route node in hops")
    end: int = Field(description="Index of the last route node in hops")
    reversed: bool
    best_snr: float | None = None


class RouteWatchStatus(BaseModel):
    """What the stored receptions say about a route now (read only)."""

    state: RouteWatchState
    quality: RouteWatchQuality
    matched: int
    receptions_in_window: int
    window_complete: bool = Field(
        description="The radio listened for the whole window (a bad state is only judged then)"
    )
    nodes: list[RouteWatchNode]
    recent: list[RouteWatchMatch] = Field(default_factory=list)


class RouteWatchEvent(BaseModel):
    """An alert: the route turned unhealthy or lost coverage after being healthy."""

    id: int
    route_id: int
    name: str | None = None
    state: RouteWatchState
    matched: int | None = None
    detail: dict[str, Any] = Field(default_factory=dict)
    notified: bool = Field(description="Push and Buddy went out (False: raised again too soon)")
    fired_at: int
    cleared_at: int | None = None
    clear_matched: int | None = None


class RouteWatchDay(BaseModel):
    day: str = Field(description="UTC day, YYYY-MM-DD")
    matched: int
    state: RouteWatchState | None = None
    quality: RouteWatchQuality | None = None


class RouteWatch(RouteWatchInput):
    """A watched route with its last judged state and what it measures now."""

    id: int
    created_at: int
    judged_state: RouteWatchState | None = Field(
        default=None, description="Last judged state (alerts compare against it)"
    )
    judged_at: int | None = None
    status: RouteWatchStatus | None = Field(default=None, description="None when disabled")
    open_event: RouteWatchEvent | None = None
    days: list[RouteWatchDay] = Field(default_factory=list)


class RouteWatchPreview(BaseModel):
    status: RouteWatchStatus
    days: list[RouteWatchDay] = Field(default_factory=list)


class RouteWatchSettingsModel(BaseModel):
    """Server-wide Route watch switches."""

    push: bool = Field(default=True, description="Send a Web Push for each alert and recovery")


class MessagesAroundResponse(BaseModel):
    messages: list[Message]
    has_older: bool
    has_newer: bool


class MessageDay(BaseModel):
    """One local day of a conversation that has messages."""

    first_id: int = Field(description="The first message of the day")
    first_at: int = Field(description="When that message was received (unix seconds)")
    count: int


class MessageDaysResponse(BaseModel):
    days: list[MessageDay] = Field(description="Oldest first; days without messages are left out")
    last_id: int = Field(description="Highest message id counted; a later message has a higher one")


class ReactRequest(BaseModel):
    """React to a stored message with one emoji."""

    emoji: str = Field(min_length=1, max_length=16, description="A single emoji")


class ReactionTargetResponse(BaseModel):
    """The message an emoji reaction points at."""

    dialect: Literal["hash", "open_v3", "open_v1"] = Field(
        description="hash: @[Name]emoji + 8-char hash line; open_v3/open_v1: meshcore-open r: forms"
    )
    emoji: str | None = Field(
        default=None, description="Reaction emoji; None for open_v3 (the client decodes the index)"
    )
    target_hash: str | None = Field(
        default=None, description="Hash naming the target (None for open_v1, which hashes fields)"
    )
    target_sender: str | None = Field(
        default=None, description="Sender name the channel reaction names"
    )
    target: Message | None = Field(
        default=None, description="Matched message, or None when it was never received"
    )


class SharedLocation(BaseModel):
    """A location shared in a chat message (map shared-locations layer)."""

    message_id: int
    type: str = Field(description="PRIV or CHAN")
    conversation_key: str = Field(description="Contact pubkey for PRIV, channel key for CHAN")
    conversation_name: str | None = Field(
        default=None, description="Channel name or contact name, when known"
    )
    sender_key: str | None = None
    sender_name: str | None = Field(
        default=None, description="Channel sender name (from the text), or the stored sender name"
    )
    outgoing: bool = False
    received_at: int
    sender_timestamp: int | None = None
    lat: float
    lon: float
    format: Literal["marker", "mgrs", "decimal", "sar"] = Field(
        description=(
            "marker: meshcore-open m: payload; mgrs: MGRS reference; decimal: lat, lon pair; "
            "sar: MeshCore SAR S: marker"
        )
    )
    raw: str = Field(description="The matched text")
    label: str = Field(default="", description="Marker label (marker format only)")
    flags: str = Field(default="", description="Marker flags, e.g. poi (marker format only)")
    precision_m: float | None = Field(
        default=None, description="MGRS grid-square size in metres; None for exact points"
    )
    paths: list[MessagePath] | None = None


class SharedLocationsResponse(BaseModel):
    locations: list[SharedLocation] = Field(description="Newest first")
    scanned: int = Field(description="Messages examined in the window")
    truncated: bool = Field(
        description="True when the window held more messages than the scan limit (oldest skipped)"
    )


class TeamBeaconPoint(BaseModel):
    """A MeshCore TEAM position beacon (``#TEL:`` / ``#T:``) from a channel message."""

    message_id: int
    conversation_key: str = Field(description="Channel key")
    conversation_name: str | None = Field(default=None, description="Channel name, when known")
    sender_key: str | None = None
    sender_name: str | None = Field(default=None, description="Channel sender name")
    outgoing: bool = False
    received_at: int
    sender_timestamp: int | None = None
    kind: Literal["tel", "topology"] = Field(description="tel: #TEL: beacon; topology: #T: beacon")
    source: Literal["team", "signalk"] = Field(
        description="signalk: a #TEL: with forwarding status 0, as signalk-meshcore sends"
    )
    lat: float
    lon: float
    radio_battery_mv: int | None = None
    phone_battery_mv: int | None = None
    phone_battery_pct: int | None = Field(default=None, description="signalk-meshcore only")
    autonomous: bool = Field(default=False, description="Radio tracking without a phone")
    needs_forwarding: bool | None = Field(default=None, description="TEAM #TEL: only")
    max_path_observed: int | None = Field(default=None, description="TEAM #TEL: only")
    node_count: int | None = Field(default=None, description="#T: only: sender's known nodes")
    neighbor_count: int | None = Field(
        default=None, description="#T: only: nodes the sender hears directly"
    )
    paths: list[MessagePath] | None = None


class TeamWaypointPin(BaseModel):
    """A MeshCore TEAM waypoint or route (``#WAY:``) from a channel message."""

    message_id: int
    conversation_key: str = Field(description="Channel key")
    conversation_name: str | None = Field(default=None, description="Channel name, when known")
    sender_key: str | None = None
    sender_name: str | None = Field(default=None, description="Channel sender name")
    outgoing: bool = False
    received_at: int
    sender_timestamp: int | None = None
    mesh_id: str | None = None
    name: str
    description: str = ""
    waypoint_type: str = Field(description="As sent, e.g. CAMP, WATER, ROUTE")
    color: str | None = Field(default=None, description="Route colour as #rrggbb")
    lat: float
    lon: float
    route: list[tuple[float, float]] = Field(
        default_factory=list, description="(lat, lon) points; empty unless every part arrived"
    )
    route_complete: bool = Field(
        default=True, description="False when a multi-part route is missing parts"
    )
    paths: list[MessagePath] | None = None


class TeamBeaconsResponse(BaseModel):
    beacons: list[TeamBeaconPoint] = Field(description="Newest first")
    waypoints: list[TeamWaypointPin] = Field(description="Newest first, one per waypoint")
    scanned: int = Field(description="Candidate messages examined in the window")
    truncated: bool = Field(
        description="True when the window held more candidates than the scan limit (oldest skipped)"
    )


TrackerSource = Literal["atak", "sar_fast_gps", "meshcoreng"]


class TrackerPosition(BaseModel):
    """A position fix: an ATAK user (TAK-MESHCORE), a SAR fast-GPS beacon or a MeshCoreNG tracker."""

    id: int | None = None
    source: TrackerSource
    identity: str = Field(
        description="ATAK callsign, SAR sender's 6-byte key prefix or MeshCoreNG node id (hex)"
    )
    display_name: str | None = None
    team: str | None = Field(default=None, description="ATAK team colour name")
    lat: float
    lon: float
    alt_m: float | None = None
    speed_mps: float | None = None
    course_deg: float | None = None
    battery_pct: int | None = None
    cot_uid: str | None = Field(
        default=None,
        description="The uid ATAK knows this user by, when it was heard (full callsign or CoT)",
    )
    channel_key: str | None = None
    packet_id: int | None = None
    path_len: int | None = None
    received_at: int


class TrackerObject(BaseModel):
    """A map object (CoT event) shared by an ATAK user, newest version per uid."""

    uid: str
    cot_type: str
    callsign: str | None = None
    lat: float
    lon: float
    remarks: str | None = None
    stale_at: int | None = None
    sender: str | None = None
    channel_key: str | None = None
    received_at: int


class TrackersResponse(BaseModel):
    positions: list[TrackerPosition] = Field(description="Newest first")
    objects: list[TrackerObject] = Field(description="Not yet stale, newest first")
    truncated: bool = Field(description="True when the window held more positions than the limit")
    counts: dict[str, int] = Field(
        default_factory=dict,
        description=(
            "ATAK frames recognised but not stored since the server started, per kind "
            "(encrypted, ping, chat_ack, cot_ack, net_config, raw, unknown)"
        ),
    )


class ResendChannelMessageResponse(BaseModel):
    status: str
    message_id: int
    message: Message | None = None


class ResendDirectMessageResponse(BaseModel):
    status: str
    message_id: int = Field(description="ID of the new message row that was sent")
    message: Message
    replaced_message_id: int = Field(description="ID of the failed message row that was removed")


class RawPacketDecryptedInfo(BaseModel):
    """Decryption info for a raw packet (when successfully decrypted)."""

    channel_name: str | None = None
    sender: str | None = None
    channel_key: str | None = None
    contact_key: str | None = None
    sender_timestamp: int | None = None
    message: str | None = None


class RawPacketPolicyVerdict(BaseModel):
    """The OpenHop policy rule that decides a packet, worked out here (indication)."""

    action: Literal["allow", "drop", "log_only"]
    rule: str | None = Field(
        default=None, description="Name of the deciding rule; null for the default action"
    )


class RxBadFrameBroadcast(BaseModel):
    """A damaged frame from Full capture (meshcomod), WebSocket only."""

    id: int
    observation_id: int
    timestamp: int
    data: str = Field(description="Hex-encoded frame bytes as received")
    status: int = Field(description="1 CRC error, 2 header damaged, 3 other read error")
    snr: float | None = None
    rssi: int | None = None


class RawPacketBroadcast(BaseModel):
    """Raw packet payload broadcast via WebSocket.

    This extends the database model with runtime-computed fields
    like payload_type, snr, rssi, and decryption info.
    """

    id: int
    observation_id: int = Field(
        description=(
            "Monotonic per-process ID for this RF observation (distinct from the DB packet row ID)"
        )
    )
    timestamp: int
    data: str = Field(description="Hex-encoded packet data")
    payload_type: str = Field(description="Packet type name (e.g., GROUP_TEXT, ADVERT)")
    snr: float | None = Field(default=None, description="Signal-to-noise ratio in dB")
    rssi: int | None = Field(default=None, description="Received signal strength in dBm")
    freq_error: int | None = Field(
        default=None,
        description=(
            "Our own frequency minus that of the last transmitter, in Hz. Null: not measured"
        ),
    )
    decrypted: bool = False
    decrypted_info: RawPacketDecryptedInfo | None = None
    transport_code: int | None = Field(
        default=None,
        description="Region scope transport code (uint16) for TransportFlood/TransportDirect packets",
    )
    region: str | None = Field(
        default=None,
        description="Resolved region name for the transport code, if it matched a known region",
    )
    relay_reception: bool = Field(
        default=False,
        description=(
            "True when this copy was stored in packet_receptions (flood-routed; plan 21 "
            "S1), so the Mesh Health Relay reception view can refresh on arrival"
        ),
    )
    last_hop_hex: str | None = Field(
        default=None,
        description=(
            "Relay that delivered this copy (last path hop) when relay_reception is true; "
            "None = heard straight from the origin, or not a recorded flood copy"
        ),
    )
    malformed: bool = Field(
        default=False,
        description=(
            "True when the decrypted channel message is malformed by the chat filter's rule "
            "(random-character text, or a sender clock that was never set)"
        ),
    )
    policy: RawPacketPolicyVerdict | None = Field(
        default=None,
        description=(
            "On an OpenHop node: the policy rule that decides this packet, evaluated here "
            "against a copy of the node's policy. An indication, not the node's own verdict"
        ),
    )
    radio_stamp: RadioStamp | None = Field(
        default=None,
        description="LoRa settings the radio was on when this copy was heard (migration _160)",
    )


class RawPacketDetail(BaseModel):
    """Stored raw-packet detail returned by the packet API."""

    id: int
    timestamp: int
    data: str = Field(description="Hex-encoded packet data")
    payload_type: str = Field(description="Packet type name (e.g. GROUP_TEXT, ADVERT)")
    snr: float | None = Field(default=None, description="Signal-to-noise ratio in dB if available")
    rssi: int | None = Field(
        default=None, description="Received signal strength in dBm if available"
    )
    decrypted: bool = False
    decrypted_info: RawPacketDecryptedInfo | None = None
    transport_code: int | None = Field(
        default=None,
        description="Region scope transport code (uint16) for TransportFlood/TransportDirect packets",
    )
    region: str | None = Field(
        default=None,
        description="Resolved region name for the transport code, if it matched a known region",
    )


class SendMessageRequest(BaseModel):
    text: str = Field(min_length=1)
    smaz: bool = Field(
        default=False,
        description=(
            "Send the text SMAZ-compressed ('s:<base64>', as MeshCore Open does) when that "
            "takes fewer bytes. Pictures, locations, reactions and other bodies with their "
            "own format, and texts to a repeater or sensor, always go out as written. "
            "The returned message's 'smaz' tells which it was."
        ),
    )


class SendDirectMessageRequest(SendMessageRequest):
    destination: str = Field(
        description="Recipient public key (64-char hex preferred; prefix must resolve uniquely)"
    )


class SendChannelMessageRequest(SendMessageRequest):
    channel_key: str = Field(description="Channel key (32-char hex)")
    flood_scope_override: str | None = Field(
        default=None,
        description=(
            "Per-send regional flood-scope override. None = use the channel's persisted "
            "override (or none); empty string = force unscoped/plain flood; a region name "
            "scopes this single send to that region. Takes precedence over the channel's "
            "persisted flood_scope_override for this send only."
        ),
    )


class SendChannelDataRequest(BaseModel):
    """Flood a binary datagram (GRP_DATA) to a channel."""

    channel_key: str = Field(description="Channel key (32-char hex)")
    data_type: int = Field(
        ge=1,
        le=0xFFFF,
        description="Application id of the datagram; 0xFF00-0xFFFF are free for testing",
    )
    payload_hex: str = Field(description="Payload as hex, at most 165 bytes")


class SendPictureRequest(BaseModel):
    """Send an MCOimg v3 picture to a channel or a contact."""

    target: Literal["channel", "dm"] = Field(description="'channel' or 'dm'")
    key: str = Field(description="Channel key (32-char hex) or contact public key (64-char hex)")
    body_b64: str = Field(
        description="Base64 of the bare v3 body (packetNonce | image), without the 0x13 byte",
        max_length=1024,
    )


class RepeaterLoginRequest(BaseModel):
    """Request to log in to a repeater."""

    password: str = Field(
        default="", description="Repeater password (empty string for guest login)"
    )


class RoomClockStatus(BaseModel):
    """Whether a room server's clock is behind its own posts (stored data only)."""

    behind: bool
    newest_post_timestamp: int | None = None
    advert_timestamp: int | None = None
    advert_heard_at: int | None = None


class RoomLoginRequest(RepeaterLoginRequest):
    """Request to log in to a room server."""

    resync_history: bool = Field(
        default=False,
        description=(
            "Remove the room from the radio before logging in, so the login adds it "
            "fresh. That zeroes the radio's per-room sync cursor, and the room server "
            "sends every post it still holds (up to 32) again. Posts already stored "
            "are not duplicated. Use it to recover posts the radio acknowledged but "
            "the app never received."
        ),
    )


class RepeaterLoginResponse(BaseModel):
    """Response from repeater login."""

    status: str = Field(description="Login result status")
    authenticated: bool = Field(description="Whether repeater authentication was confirmed")
    message: str | None = Field(
        default=None,
        description="Optional warning or error message when authentication was not confirmed",
    )


class RepeaterStatusResponse(BaseModel):
    """Status telemetry from a repeater (single attempt, no retries)."""

    battery_volts: float = Field(description="Battery voltage in volts")
    tx_queue_len: int = Field(description="Transmit queue length")
    noise_floor_dbm: int = Field(description="Noise floor in dBm")
    last_rssi_dbm: int = Field(description="Last RSSI in dBm")
    last_snr_db: float = Field(description="Last SNR in dB")
    packets_received: int = Field(description="Total packets received")
    packets_sent: int = Field(description="Total packets sent")
    airtime_seconds: int = Field(description="TX airtime in seconds")
    rx_airtime_seconds: int | None = Field(
        description="RX airtime in seconds (None for room firmware, which does not report it)"
    )
    uptime_seconds: int = Field(description="Uptime in seconds")
    sent_flood: int = Field(description="Flood packets sent")
    sent_direct: int = Field(description="Direct packets sent")
    recv_flood: int = Field(description="Flood packets received")
    recv_direct: int = Field(description="Direct packets received")
    flood_dups: int = Field(description="Duplicate flood packets")
    direct_dups: int = Field(description="Duplicate direct packets")
    full_events: int = Field(description="Full event queue count")
    recv_errors: int | None = Field(default=None, description="Radio-level RX packet errors")
    room_posted: int | None = Field(
        default=None, description="Room server: messages posted (room firmware only)"
    )
    room_post_pushes: int | None = Field(
        default=None, description="Room server: posts pushed to members (room firmware only)"
    )
    telemetry_history: list[TelemetryHistoryEntry] = Field(
        default_factory=list, description="Recent telemetry history snapshots"
    )


class RepeaterNodeInfoResponse(BaseModel):
    """Identity/location info from a repeater (small CLI batch)."""

    name: str | None = Field(default=None, description="Repeater name")
    lat: str | None = Field(default=None, description="Latitude")
    lon: str | None = Field(default=None, description="Longitude")
    clock_utc: str | None = Field(default=None, description="Repeater clock in UTC")
    power: str | None = Field(default=None, description="Raw reply to `power` (firmware 1.18+)")
    power_info: dict[str, str] | None = Field(
        default=None,
        description="Parsed `power` reply: batt_mv, usb, solar_chg, ext, charger (yes/no/n/a)",
    )


class SensorMmaEntry(BaseModel):
    """Min/max/average of one sensor channel over the requested window."""

    channel: int
    type_name: str
    min: float | list[float]
    max: float | list[float]
    avg: float | list[float]


class SensorMmaResponse(BaseModel):
    hours: int
    entries: list[SensorMmaEntry]


class SensorPushThreshold(BaseModel):
    """One watched channel for MeshCore telemetry push (sensors 1.18+, repeaters 1.19+)."""

    channel: int = Field(ge=0, le=255)
    type_name: str = Field(description="meshcore LPP type name, e.g. 'temperature'")
    min_delta: float = Field(
        gt=0,
        description=(
            "Push when the value moves more than this; for type 'gps' (sensor 1.19+) "
            "a distance in metres"
        ),
    )


class SensorPushConfigRequest(BaseModel):
    thresholds: list[SensorPushThreshold]


class SensorPushStateResponse(BaseModel):
    public_key: str
    enabled: bool = False
    thresholds: list[SensorPushThreshold] = Field(default_factory=list)
    threshold_bytes: int = 0
    max_threshold_bytes: int = 14
    movement_supported: bool = Field(
        default=False, description="Movement (gps distance) thresholds: sensors only"
    )
    supported_types: dict[str, int] = Field(
        default_factory=dict, description="Type name to bytes one threshold of that type takes"
    )
    granted_until: int | None = None
    scope_name: str | None = None
    last_push_at: int | None = None
    last_error: str | None = None


class RepeaterRadioSettingsResponse(BaseModel):
    """Radio settings from a repeater (radio/config CLI batch)."""

    firmware_version: str | None = Field(default=None, description="Firmware version string")
    radio: str | None = Field(default=None, description="Radio settings (freq,bw,sf,cr)")
    tx_power: str | None = Field(default=None, description="TX power in dBm")
    airtime_factor: str | None = Field(default=None, description="Airtime factor")
    duty_cycle_limit: str | None = Field(
        default=None,
        description=(
            "Configured duty-cycle limit as a percentage string (e.g. '25.0%'), derived "
            "by firmware from airtime_factor (100/(af+1)). This is the configured ceiling, "
            "not the current measured duty cycle. Only available on firmware >= 1.15; None "
            "on older nodes that don't support 'get dutycycle'."
        ),
    )
    repeat_enabled: str | None = Field(default=None, description="Repeat mode enabled")
    flood_max: str | None = Field(default=None, description="Max flood hops")


class RepeaterSettingSetRequest(BaseModel):
    """One structured ``set`` for the repeater settings editor (allow-listed)."""

    setting: str = Field(description="Allow-listed setting key, e.g. 'tx' or 'radio'")
    value: str = Field(description="New value as text; validated server-side")


class RepeaterSettingSetResponse(BaseModel):
    """Result of one ``set`` followed by a ``get`` read-back."""

    setting: str = Field(description="Setting key")
    value: str = Field(description="Normalized value that was sent")
    set_reply: str | None = Field(
        default=None, description="Firmware reply to the set (None when no reply was heard)"
    )
    readback: str | None = Field(
        default=None, description="Reply to the get read-back (None when no reply was heard)"
    )
    status: Literal["ok", "mismatch", "rejected", "unverified"] = Field(
        description=(
            "ok: read-back matches; mismatch: read-back differs; rejected: firmware "
            "answered the set with an error; unverified: no read-back heard"
        )
    )
    reboot_required: bool = Field(
        default=False, description="True when the firmware only applies it after a reboot"
    )


class RepeaterSettingsReadRequest(BaseModel):
    """Which allow-listed settings to read; omit for every non-observer setting."""

    settings: list[str] | None = Field(default=None, description="Setting keys to read")


class RepeaterSettingsReadResponse(BaseModel):
    """Current values of allow-listed settings (None when not heard or unsupported)."""

    values: dict[str, str | None] = Field(default_factory=dict)


class ContactSnmpConfigUpdate(BaseModel):
    """SNMP polling settings for one contact (observer firmware, LAN only)."""

    host: str = Field(min_length=1, max_length=253, description="IP address or hostname")
    port: int = Field(default=161, ge=1, le=65535, description="UDP port of the SNMP agent")
    community: str | None = Field(
        default=None,
        max_length=64,
        description="SNMP community. Omit or null to keep the stored one ('public' when new)",
    )
    poll_enabled: bool = Field(default=False, description="Include in scheduled polling")
    poll_interval_minutes: int = Field(
        default=5, ge=1, le=1440, description="Minutes between scheduled polls"
    )
    use_as_telemetry: bool = Field(
        default=False,
        description="Count this node's SNMP polls as telemetry; RF telemetry becomes a fallback",
    )

    @field_validator("host")
    @classmethod
    def _valid_host(cls, value: str) -> str:
        return normalize_host(value)

    @field_validator("community")
    @classmethod
    def _valid_community(cls, value: str | None) -> str | None:
        if value is None or value == "":
            return None
        if not value.isascii() or not value.isprintable():
            raise ValueError("community must be printable ASCII")
        return value


class ContactSnmpConfig(BaseModel):
    """Stored SNMP polling settings. The community itself is never returned."""

    public_key: str
    host: str
    port: int
    community_is_default: bool = Field(
        description="True when the stored community is the firmware default 'public'"
    )
    poll_enabled: bool
    poll_interval_minutes: int = Field(description="Minutes between scheduled polls")
    use_as_telemetry: bool = Field(
        default=False, description="SNMP polls count as telemetry (RF only as fallback)"
    )
    last_ok_at: int | None = Field(default=None, description="Unix time of the last good poll")
    last_error: str | None = Field(default=None, description="Error of the last failed poll")
    last_error_at: int | None = Field(default=None, description="Unix time of that failure")
    ntp_synced: bool | None = Field(
        default=None,
        description="Newest stored poll's ntp_synced (node clock set by NTP); null when not served",
    )
    clock_sync_listed: bool = Field(
        default=False, description="The node is on the RF clock sync list"
    )


class SnmpPollResponse(BaseModel):
    """Outcome of one SNMP poll of a contact."""

    ok: bool
    timestamp: int = Field(description="Unix time the poll finished")
    host: str
    port: int
    error: str | None = Field(default=None, description="Why the poll failed (ok = false)")
    values: dict[str, int | float | str | None] | None = Field(
        default=None, description="MeshCore OID table by key (see app/snmp/mib.py)"
    )


class SnmpHistoryEntry(BaseModel):
    """One stored SNMP poll (a row of ``snmp_history``)."""

    timestamp: int
    values: dict[str, int | float | str | None]


class SnmpNodeOverview(BaseModel):
    """One contact with SNMP set up, for the SNMP overview page.

    The stored settings and poll outcome plus the newest stored poll. The
    community itself is never returned.
    """

    public_key: str
    name: str | None = Field(default=None, description="Contact name")
    type: int | None = Field(default=None, description="Contact type (2 repeater, 3 room)")
    host: str
    port: int
    community_is_default: bool = Field(
        description="True when the stored community is the firmware default 'public'"
    )
    poll_enabled: bool
    poll_interval_minutes: int = Field(description="Minutes between scheduled polls")
    use_as_telemetry: bool = Field(
        default=False, description="SNMP polls count as telemetry (RF only as fallback)"
    )
    last_ok_at: int | None = Field(default=None, description="Unix time of the last good poll")
    last_error: str | None = Field(default=None, description="Error of the last failed poll")
    last_error_at: int | None = Field(default=None, description="Unix time of that failure")
    latest: SnmpHistoryEntry | None = Field(
        default=None, description="Newest stored poll, or null when none is stored"
    )


class SnmpAgentSettings(BaseModel):
    """Settings of RTFM-EV's own SNMP agent (read-only SNMPv2c, off by default)."""

    enabled: bool = False
    port: int = Field(default=161, ge=1, le=65535, description="UDP port to listen on")
    community: str = Field(
        default="public", min_length=1, max_length=64, description="Community a manager must send"
    )

    @field_validator("community")
    @classmethod
    def _printable_community(cls, value: str) -> str:
        if not value.isascii() or not value.isprintable():
            raise ValueError("community must be printable ASCII")
        return value


class SnmpAgentState(BaseModel):
    """The agent's stored settings and what the listener is doing right now."""

    settings: SnmpAgentSettings
    running: bool = Field(description="True while the UDP listener is bound")
    error: str | None = Field(default=None, description="Why the listener is not running")
    requests: int = Field(default=0, description="Requests answered since the listener started")
    bad_community: int = Field(
        default=0, description="Requests dropped for a wrong community since the listener started"
    )


class SnmpDiscoverAddressResponse(BaseModel):
    """Result of asking a node for its WiFi address with ``get wifi.status`` (RF)."""

    status: Literal["ok", "no_address", "unsupported", "no_reply"]
    ip: str | None = Field(default=None, description="IP address the node reported")
    reply: str | None = Field(default=None, description="The node's reply text, if any")


class LanScanRequest(BaseModel):
    """Start a LAN discovery scan (UDP SNMP and, opt-in, TCP companion protocol)."""

    targets: str = Field(
        min_length=1,
        max_length=2000,
        description="IPv4 addresses and networks, e.g. '192.168.1.0/24, 10.0.0.5'",
    )
    snmp: bool = Field(default=True, description="Ask every address for the MeshCore SNMP values")
    snmp_port: int = Field(default=161, ge=1, le=65535)
    community: str | None = Field(
        default=None, max_length=64, description="SNMP community; null means 'public'"
    )
    companion: bool = Field(
        default=False,
        description=(
            "Also connect to the companion protocol port. Stock MeshCore WiFi companions "
            "drop their connected app when this happens"
        ),
    )
    companion_port: int = Field(default=5000, ge=1, le=65535)
    webconfig: bool = Field(
        default=False,
        description="Also GET a DMC observer's web config status (HTTP, read-only)",
    )
    webconfig_port: int = Field(default=80, ge=1, le=65535)

    @field_validator("community")
    @classmethod
    def _printable_community(cls, value: str | None) -> str | None:
        if value is not None and (not value.isascii() or not value.isprintable()):
            raise ValueError("community must be printable ASCII")
        return value


class LanScanSnmpResult(BaseModel):
    """What an SNMP agent answered. ``kind`` 'other' = an agent without the MeshCore values."""

    kind: Literal["meshcore", "other"]
    node_name: str | None = None
    firmware_version: str | None = None
    uptime_secs: int | float | None = None
    sys_name: str | None = None
    sys_descr: str | None = None
    error: str | None = Field(default=None, description="Agent error, e.g. authorizationError")


class LanScanCompanionResult(BaseModel):
    """What the companion protocol port answered. ``found`` false = port open, no MeshCore reply."""

    found: bool
    adv_type: int | None = Field(
        default=None, description="1 companion, 2 repeater, 3 room server, 4 sensor"
    )
    public_key: str | None = None
    name: str | None = None
    lat: float | None = None
    lon: float | None = None
    model: str | None = None
    firmware_version: str | None = None
    build_date: str | None = None
    protocol_version: int | None = None
    error: str | None = None


class LanScanWebconfigResult(BaseModel):
    """A DMC observer's web config status (``GET /api/status``, no login)."""

    node_id: str = Field(description="First 8 bytes of the public key, 16 hex")
    name: str | None = None
    role: Literal["repeater", "room_server"]
    adv_type: int = Field(description="2 repeater, 3 room server")
    firmware_version: str | None = None
    build_date: str | None = None
    board: str | None = None
    mode: Literal["setup", "lan"]
    needs_setup: bool = False
    uptime_secs: int | None = None


class LanScanContactMatch(BaseModel):
    """The contact a found device belongs to."""

    public_key: str
    name: str | None = None
    type: int | None = None
    matched_by: Literal["public_key", "node_id", "name"]
    snmp_host: str | None = Field(default=None, description="SNMP address already set up, if any")
    snmp_port: int | None = None


class LanScanHost(BaseModel):
    ip: str
    snmp: LanScanSnmpResult | None = None
    companion: LanScanCompanionResult | None = None
    webconfig: LanScanWebconfigResult | None = None
    contact: LanScanContactMatch | None = None


class LanScanStatus(BaseModel):
    """The current or last LAN discovery scan. The community is never returned."""

    id: str
    running: bool
    cancelled: bool
    error: str | None = None
    started_at: int
    finished_at: int | None = None
    total: int = Field(description="Addresses in the scan")
    done: int = Field(description="Addresses checked so far")
    snmp: bool
    snmp_port: int
    companion: bool
    companion_port: int
    webconfig: bool = False
    webconfig_port: int = 80
    skipped: list[str] = Field(
        default_factory=list,
        description="Addresses left out of the companion check (this instance's own radio)",
    )
    hosts: list[LanScanHost] = Field(description="Addresses that answered, in address order")


class LanScanSuggestions(BaseModel):
    """Networks worth scanning, from addresses RTFM-EV already knows."""

    networks: list[str]
    own_radio: list[str] = Field(
        default_factory=list, description="Address of the radio this instance uses over TCP"
    )


class RepeaterAdvertIntervalsResponse(BaseModel):
    """Advertisement intervals from a repeater."""

    advert_interval: str | None = Field(default=None, description="Local advert interval")
    flood_advert_interval: str | None = Field(default=None, description="Flood advert interval")


class RepeaterOwnerInfoResponse(BaseModel):
    """Owner info, firmware, and guest password from a repeater.

    ``owner_info``, ``firmware_version``, and ``name`` come from the
    guest-accessible binary owner-info request (REQ_TYPE_GET_OWNER_INFO / 0x07).
    ``guest_password`` is admin-only and still comes from the CLI, so guests see
    ``None`` for it.
    """

    owner_info: str | None = Field(default=None, description="Owner info string")
    firmware_version: str | None = Field(
        default=None, description="Firmware version string (from binary owner-info request)"
    )
    name: str | None = Field(
        default=None, description="Repeater name (from binary owner-info request)"
    )
    guest_password: str | None = Field(default=None, description="Guest password (admin only)")
    stored_owner_info: str | None = Field(
        default=None, description="Contact's persisted owner_info after this call"
    )
    owner_info_updated: bool = Field(
        default=False, description="True iff this call auto-filled an empty stored owner_info"
    )


class RepeaterRegionEntry(BaseModel):
    """One region from a repeater's region hierarchy dump."""

    name: str = Field(description="Region name ('*' is the wildcard/global root)")
    depth: int = Field(description="Indentation depth in the hierarchy (0 = root)")
    flood_allowed: bool = Field(description="True if flood is allowed for this region")
    is_home: bool = Field(description="True if this is the repeater's home region")


class RepeaterRegionsResponse(BaseModel):
    """Region hierarchy and flood permissions from a repeater.

    Primary source is the admin `region` CLI dump - an indented tree capped at
    ~160 chars, so large region sets can be truncated (``truncated`` flags this).
    When the CLI is unavailable (e.g. guest access), ``source`` is ``"anon"`` and
    ``regions`` is the guest-accessible anon request's flat list of flood-allowed
    region names only - no hierarchy, no blocked regions, no home marker. See
    issue #309.
    """

    regions: list[RepeaterRegionEntry] = Field(default_factory=list)
    raw: str | None = Field(default=None, description="Raw CLI dump text as received")
    truncated: bool = Field(default=False, description="True if the dump was likely truncated")
    source: Literal["cli", "anon"] | None = Field(
        default=None,
        description="'cli' = full admin hierarchy; 'anon' = guest flood-allowed names only",
    )


class LppSensor(BaseModel):
    """A single CayenneLPP sensor reading from req_telemetry_sync."""

    channel: int = Field(description="LPP channel number")
    type_name: str = Field(description="Sensor type name (e.g. temperature, humidity)")
    value: float | dict = Field(
        description="Scalar value or dict for multi-value sensors (GPS, accel)"
    )


class RepeaterLppTelemetryResponse(BaseModel):
    """CayenneLPP sensor telemetry from a repeater."""

    sensors: list[LppSensor] = Field(default_factory=list, description="List of sensor readings")


class ContactTelemetryResponse(BaseModel):
    """On-demand CayenneLPP telemetry snapshot from any contact."""

    sensors: list[LppSensor] = Field(default_factory=list, description="List of sensor readings")
    fetched_at: int = Field(description="Unix timestamp when this telemetry was fetched")
    telemetry_history: list[TelemetryHistoryEntry] = Field(
        default_factory=list, description="Recent telemetry history entries"
    )


class NeighborInfo(BaseModel):
    """Information about a neighbor seen by a repeater."""

    pubkey_prefix: str = Field(description="Public key prefix (4-12 chars)")
    name: str | None = Field(default=None, description="Resolved contact name if known")
    snr: float = Field(description="Signal-to-noise ratio in dB")
    last_heard_seconds: int = Field(description="Seconds since last heard")


class AclEntry(BaseModel):
    """Access control list entry for a repeater."""

    pubkey_prefix: str = Field(description="Public key prefix (12 chars)")
    name: str | None = Field(default=None, description="Resolved contact name if known")
    permission: int = Field(
        description="Permission level: 0=Guest, 1=Read-only, 2=Read-write, 3=Admin"
    )
    permission_name: str = Field(description="Human-readable permission name")


class RepeaterNeighborsResponse(BaseModel):
    """Neighbors list from a repeater."""

    neighbors: list[NeighborInfo] = Field(
        default_factory=list, description="List of neighbors seen by repeater"
    )
    reported_count: int | None = Field(
        default=None,
        description=(
            "Total neighbor count reported by the repeater firmware, independent of "
            "how many entries were actually returned. May exceed len(neighbors) when a "
            "multi-chunk fetch is incomplete (dropped follow-up query / duty-cycle throttle)."
        ),
    )


class RepeaterSignalSample(BaseModel):
    """One SNR sample measured by a repeater for a neighbour."""

    observed_at: int = Field(description="Unix epoch seconds (UTC) of capture")
    snr: float = Field(description="Per-link SNR in dB")
    secs_ago: int | None = Field(
        default=None, description="Repeater's 'heard N secs ago' at sample time"
    )


class SelfSignalSample(BaseModel):
    """One SNR/RSSI sample our own node measured on a 0-hop advert."""

    observed_at: int = Field(description="Unix epoch seconds (UTC) of capture")
    snr: float = Field(description="Per-link SNR in dB")
    rssi: int | None = Field(default=None, description="RSSI in dBm if available")


class NeighborHistoryEntry(BaseModel):
    """Per-neighbour signal history from both perspectives."""

    neighbor_pubkey: str = Field(description="Neighbour pubkey prefix (hex)")
    repeater_samples: list[RepeaterSignalSample] = Field(default_factory=list)
    self_samples: list[SelfSignalSample] = Field(default_factory=list)


class RepeaterNeighborHistoryResponse(BaseModel):
    """Signal history for a repeater's neighbours."""

    neighbors: list[NeighborHistoryEntry] = Field(default_factory=list)


class RepeaterAclResponse(BaseModel):
    """ACL list from a repeater."""

    acl: list[AclEntry] = Field(default_factory=list, description="Access control list")


class TraceResponse(BaseModel):
    """Result of a direct (zero-hop) trace to a contact."""

    remote_snr: float | None = Field(
        default=None, description="SNR at which the target heard us (dB)"
    )
    local_snr: float | None = Field(
        default=None, description="SNR at which we heard the target on the bounce-back (dB)"
    )
    path_len: int = Field(description="Number of hops in the trace path")


class RadioTraceHopRequest(BaseModel):
    """One requested hop in a radio trace path."""

    public_key: str | None = Field(
        default=None,
        description="Full repeater public key when this hop maps to a known repeater",
    )
    hop_hex: str | None = Field(
        default=None,
        description="Raw hop hash hex when using a custom repeater prefix",
    )


class RadioTraceRequest(BaseModel):
    """Ordered trace path for a radio trace loop."""

    hop_hash_bytes: Literal[1, 2, 4] = Field(
        default=4,
        description="Hash width in bytes for every hop in this trace path",
    )
    hops: list[RadioTraceHopRequest] = Field(
        min_length=1,
        description="Ordered repeater hops, using either known repeater keys or custom hop hex",
    )


class RadioTraceNode(BaseModel):
    """One resolved node in a radio trace result."""

    role: Literal["repeater", "custom", "local"] = Field(description="Node role in the trace")
    public_key: str | None = Field(
        default=None,
        description="Resolved full public key for this node when known",
    )
    name: str | None = Field(default=None, description="Display name for this node when known")
    observed_hash: str | None = Field(
        default=None,
        description="Observed 4-byte trace hash for this node as hex",
    )
    snr: float | None = Field(default=None, description="Reported SNR for this node in dB")


class RadioTraceResponse(BaseModel):
    """Resolved multi-hop radio trace result."""

    path_len: int = Field(description="Number of hashed nodes returned by the trace response")
    timeout_seconds: float = Field(description="Timeout window used while waiting for the trace")
    nodes: list[RadioTraceNode] = Field(
        default_factory=list,
        description="Ordered trace nodes: repeater hops followed by the terminal local radio",
    )


class PathDiscoveryRoute(BaseModel):
    """One resolved route returned by contact path discovery."""

    path: str = Field(description="Hex-encoded path bytes")
    path_len: int = Field(description="Hop count for this route")
    path_hash_mode: int = Field(
        description="Path hash mode (0=1-byte, 1=2-byte, 2=3-byte hop identifiers)"
    )


class PathDiscoveryResponse(BaseModel):
    """Round-trip routing data for a contact path discovery request."""

    contact: Contact = Field(
        description="Updated contact row after saving the learned forward path"
    )
    forward_path: PathDiscoveryRoute = Field(
        description="Route used from the local radio to the target contact"
    )
    return_path: PathDiscoveryRoute = Field(
        description="Route used from the target contact back to the local radio"
    )


class CommandRequest(BaseModel):
    """Request to send a CLI command to a repeater."""

    command: str = Field(
        description=(
            "CLI command to send, exactly as typed. An empty command is allowed: "
            "a blank line ends an interactive `region load`."
        )
    )


class CommandResponse(BaseModel):
    """Response from a repeater CLI command."""

    command: str = Field(description="The command that was sent")
    response: str = Field(description="Response from the repeater")
    sender_timestamp: int | None = Field(
        default=None, description="Timestamp from the repeater's response"
    )


class RadioDiscoveryRequest(BaseModel):
    """Request to discover nearby mesh nodes from the local radio."""

    target: Literal["repeaters", "sensors", "all"] = Field(
        default="all",
        description="Which node classes to discover over the mesh",
    )


class RadioDiscoveryResult(BaseModel):
    """One mesh node heard during a discovery sweep."""

    public_key: str = Field(description="Discovered node public key as hex")
    name: str | None = Field(
        default=None,
        description="Known name for this node from contacts DB, if any",
    )
    node_type: Literal["repeater", "sensor"] = Field(description="Discovered node class")
    heard_count: int = Field(default=1, description="How many responses were heard from this node")
    local_snr: float | None = Field(
        default=None,
        description="SNR at which the local radio heard the response (dB)",
    )
    local_rssi: int | None = Field(
        default=None,
        description="RSSI at which the local radio heard the response (dBm)",
    )
    remote_snr: float | None = Field(
        default=None,
        description="SNR reported by the remote node while hearing our discovery request (dB)",
    )


class RadioDiscoveryResponse(BaseModel):
    """Response payload for a mesh discovery sweep."""

    target: Literal["repeaters", "sensors", "all"] = Field(
        description="Which node classes were requested"
    )
    duration_seconds: float = Field(description="How long the sweep listened for responses")
    results: list[RadioDiscoveryResult] = Field(
        default_factory=list,
        description="Deduplicated discovery responses heard during the sweep",
    )


class RadioRegionDiscoveryRequest(BaseModel):
    """Request to sweep nearby repeaters for their flood-allowed region names.

    Uses the guest-accessible anon regions request (direct-routed, so only
    repeaters in range answer). When ``public_keys`` is omitted, the sweep
    targets the most recently seen repeater contacts.
    """

    public_keys: list[str] | None = Field(
        default=None,
        description="Specific repeater public keys to query; None = most recent repeater contacts",
    )
    max_repeaters: int = Field(
        default=8,
        ge=1,
        le=40,
        description="Maximum number of repeaters to query in one sweep",
    )


class RadioRegionDiscoveryRepeater(BaseModel):
    """One repeater's result from a region discovery sweep."""

    public_key: str = Field(description="Repeater public key")
    name: str | None = Field(default=None, description="Known contact name, if any")
    answered: bool = Field(description="True if the repeater answered the anon regions request")
    regions: list[str] = Field(
        default_factory=list,
        description="Flood-allowed region names reported by this repeater (wildcard excluded)",
    )


class RadioRegionDiscoveryResponse(BaseModel):
    """Aggregated result of a region discovery sweep across nearby repeaters.

    ``regions`` is the deduplicated union of every repeater's flood-allowed
    region names - the list an operator can merge into ``known_regions``. The
    anon request only reports flood-allowed names, so blocked regions and the
    hierarchy are not visible here (use the per-repeater admin regions pane for
    the full picture). See issue #309.
    """

    repeaters_queried: int = Field(description="How many repeaters were contacted")
    repeaters_answered: int = Field(description="How many repeaters answered the request")
    regions: list[str] = Field(
        default_factory=list,
        description="Deduplicated union of flood-allowed region names across all repeaters",
    )
    results: list[RadioRegionDiscoveryRepeater] = Field(
        default_factory=list,
        description="Per-repeater region results",
    )


class RadioPresetEntry(BaseModel):
    """One LoRa region preset in RTFM-EV's native numeric shape.

    Mirrors the fields the radio settings ``Preset`` dropdown applies. The
    official api.meshcore.nz payload delivers these as strings; the sync
    service parses them into numbers before they reach this model.
    """

    name: str = Field(description="Human-readable preset name shown in the dropdown")
    freq: float = Field(description="Frequency in MHz")
    bw: float = Field(description="Bandwidth in kHz")
    sf: int = Field(description="Spreading factor")
    cr: int = Field(description="Coding rate denominator (the 5..8 in 4/N)")


class RadioPresetsStore(BaseModel):
    """The persisted, synced preset list served to the frontend.

    ``synced_at`` is ``None`` until the operator runs a sync; the frontend
    treats that as "never synced" and keeps its built-in list.
    """

    entries: list[RadioPresetEntry] = Field(
        default_factory=list, description="Synced official presets"
    )
    info_message: str = Field(
        default="", description="Free-text note from the upstream config, if any"
    )
    synced_at: int | None = Field(
        default=None, description="Unix seconds of the last successful sync, or None"
    )
    source_url: str = Field(default="", description="Upstream URL the presets came from")


class ChannelSetEntry(BaseModel):
    """One channel in a channel set: its key and the name it had when saved."""

    key: str = Field(description="Channel key (32-char hex, upper case)")
    name: str = Field(description="Channel name; the apply uses the current DB name if any")


class ChannelSetContact(BaseModel):
    """One contact in a channel set: its full public key and the name it had when saved."""

    public_key: str = Field(description="Full 64-char public key (lower case)")
    name: str | None = Field(default=None, description="Display name when saved")


class ChannelSet(BaseModel):
    """A named set of channels and contacts loaded onto the radio in one action (plan 08).

    Shown as a "loadout" in the UI.
    """

    id: str
    name: str
    channels: list[ChannelSetEntry] = Field(default_factory=list)
    contacts: list[ChannelSetContact] = Field(default_factory=list)
    created_at: int
    updated_at: int


class ChannelSetApplyItem(BaseModel):
    """Per-channel outcome of loading a channel set onto the radio."""

    key: str
    name: str
    status: Literal["loaded", "already_loaded", "failed"]
    slot: int | None = Field(default=None, description="Radio channel slot, when on the radio")
    error: Literal["no_free_slot", "radio_error"] | None = None


class ChannelSetContactApplyItem(BaseModel):
    """Per-contact outcome of loading a channel set onto the radio."""

    public_key: str
    name: str | None = None
    status: Literal["loaded", "already_loaded", "failed"]
    error: Literal["table_full", "unknown_contact", "excluded", "radio_error"] | None = None


class ChannelSetApplyResult(BaseModel):
    set_id: str
    items: list[ChannelSetApplyItem]
    contact_items: list[ChannelSetContactApplyItem] = Field(default_factory=list)
    loaded: int = Field(description="Channels plus contacts loaded")
    already_loaded: int = Field(description="Channels plus contacts already on the radio")
    failed: int = Field(description="Channels plus contacts that failed")


class ChannelPutBackFailure(BaseModel):
    """A channel that did not get back on the radio at a disconnect; it stays saved."""

    name: str
    reason: Literal["no_free_slot", "radio_error", "no_answer", "no_time"]


class ChannelPutBackResult(BaseModel):
    """What putting the channels back on the radio before a disconnect did."""

    restored: int = Field(description="Channels that are on the radio again")
    failed: list[ChannelPutBackFailure] = Field(default_factory=list)
    timed_out: bool = Field(default=False, description="The step ran out of time")


class MarkUnreadRequest(BaseModel):
    """Request to mark a conversation unread from a specific message onward."""

    message_id: int = Field(description="ID of the incoming message to mark unread, inclusive")


class UnreadCounts(BaseModel):
    """Aggregated unread counts, mention flags, and last message times for all conversations."""

    counts: dict[str, int] = Field(
        default_factory=dict, description="Map of stateKey -> unread count"
    )
    mentions: dict[str, bool] = Field(
        default_factory=dict, description="Map of stateKey -> has mention"
    )
    last_message_times: dict[str, int] = Field(
        default_factory=dict, description="Map of stateKey -> last message timestamp"
    )
    first_unread_ids: dict[str, int | None] = Field(
        default_factory=dict,
        description=(
            "Map of stateKey -> id of the oldest unread message. Lets the client place "
            "the unread divider (and jump to it) without paging back through history."
        ),
    )
    last_read_ats: dict[str, int | None] = Field(
        default_factory=dict, description="Map of stateKey -> server-side last_read_at boundary"
    )


class ConversationPreview(BaseModel):
    """The newest shown message of one conversation, for the chat list."""

    message_id: int
    text: str = Field(description="Message text, cut to 100 characters, as stored")
    sender_name: str | None = None
    outgoing: bool = False
    received_at: int


class ConversationPreviews(BaseModel):
    """Newest shown message per conversation (stateKey -> preview)."""

    previews: dict[str, ConversationPreview] = Field(default_factory=dict)


class AnalyzerSite(BaseModel):
    """A user-configured external MeshCore analyzer site for node/packet lookup.

    Client-side deep-link only: RTFM-EV never fetches these URLs server-side.
    The frontend substitutes the placeholder and opens the result in a new tab.
    """

    name: str = Field(description="Display name, e.g. 'mc-radar'")
    node_url_template: str = Field(
        description=(
            "URL template with a {pubkey} placeholder, e.g. "
            "'https://mc-radar.woodwar.com/node/{pubkey}'"
        )
    )
    packet_url_template: str | None = Field(
        default=None,
        description=(
            "Optional URL template with a {hash} placeholder for packet lookups. "
            "Best-effort: not every analyzer's packet hash matches RTFM-EV's raw-packet id."
        ),
    )
    channel_url_template: str | None = Field(
        default=None,
        description=(
            "Optional URL template for channel lookups. Supports a {name} placeholder "
            "(channel display name, incl. leading # for hashtag channels) and/or a "
            "{channel} placeholder (channel key)."
        ),
    )
    node_api_url_template: str | None = Field(
        default=None,
        description=(
            "Optional JSON node endpoint with a {pubkey} placeholder, e.g. "
            "'https://cornmeister.nl/api/nodes/{pubkey}/detail'. Read server-side by "
            "analyzer name resolution (plan 16 case (a)) when resolution_enabled is set."
        ),
    )
    resolution_enabled: bool = Field(
        default=False,
        description=(
            "Opt-in: allow RTFM-EV to ask this site's node API for the name of a "
            "contact whose full public key it knows but has no name for. Off by default; "
            "each request sends that one public key to the site."
        ),
    )


class HandyInfoOverride(BaseModel):
    """User customization layered on top of a built-in Handy Info entry.

    Keyed by the built-in entry's stable id. Only the changed fields are stored;
    ``hidden`` removes the built-in from the effective list. Cleared entirely by
    "Reset to defaults".
    """

    hidden: bool = Field(default=False, description="Hide this built-in entry")
    label: str | None = Field(default=None, description="Override display label")
    url: str | None = Field(default=None, description="Override site/open URL")
    category: str | None = Field(default=None, description="Override link category")
    node_url_template: str | None = Field(
        default=None, description="Override analyzer node URL template ({pubkey})"
    )
    packet_url_template: str | None = Field(
        default=None, description="Override analyzer packet URL template ({hash})"
    )
    channel_url_template: str | None = Field(
        default=None, description="Override analyzer channel URL template ({name}/{channel})"
    )
    node_api_url_template: str | None = Field(
        default=None, description="Override analyzer node API URL template ({pubkey})"
    )
    kb: bool | None = Field(
        default=None, description="Show this link in Tools > Knowledge base (None = default off)"
    )


class HandyInfoCustomEntry(BaseModel):
    """A user-created Handy Info entry (link or apply-capable preset)."""

    id: str = Field(description="Client-generated stable id (uuid)")
    group: str = Field(description="'analyzers' | 'sync' | 'links'")
    category: str | None = Field(
        default=None, description="Link category, required when group == 'links'"
    )
    label: str = Field(description="Display label")
    url: str = Field(description="Site/open URL; also the value applied for *_sync entries")
    apply_kind: str | None = Field(
        default=None,
        description="'analyzer' | 'region_sync' | 'registry_sync' | None (None => open-only link)",
    )
    node_url_template: str | None = Field(
        default=None, description="Analyzer node URL template ({pubkey})"
    )
    packet_url_template: str | None = Field(
        default=None, description="Optional analyzer packet URL template ({hash})"
    )
    channel_url_template: str | None = Field(
        default=None, description="Optional analyzer channel URL template ({name}/{channel})"
    )
    node_api_url_template: str | None = Field(
        default=None, description="Optional analyzer node API URL template ({pubkey})"
    )
    kb: bool = Field(
        default=False, description="Show this link in Tools > Knowledge base (links only)"
    )


class HandyInfoSettings(BaseModel):
    """Persisted overlay for the Handy Info settings section.

    Built-in entries live in frontend code; this stores per-user edits to them
    (``overrides``) plus fully user-created entries (``custom``).
    """

    overrides: dict[str, HandyInfoOverride] = Field(
        default_factory=dict, description="Overrides keyed by built-in entry id"
    )
    custom: list[HandyInfoCustomEntry] = Field(
        default_factory=list, description="User-created entries"
    )


class MentionSoundMeta(BaseModel):
    """Metadata for the user-uploaded custom mention sound (blob stored separately)."""

    filename: str
    content_type: str
    size_bytes: int
    updated_at: int


class SoundEventSetting(BaseModel):
    """The sound switch of one event."""

    enabled: bool = False
    choice: str = Field(default="beep", description="A preset id or the literal 'custom'.")


class MentionSoundSetting(SoundEventSetting):
    mode: Literal["always", "on", "as_channel"] = Field(
        default="on",
        description=(
            "'always' also sounds on muted channels, 'on' does not, 'as_channel' "
            "treats a mention like any other channel message."
        ),
    )


class TickSoundSetting(SoundEventSetting):
    choice: str = Field(default="tick", description="'tick', a preset id or 'custom'.")


class SoundEvents(BaseModel):
    """Which events make a sound in the browser, and with which sound."""

    dm: SoundEventSetting = Field(default_factory=SoundEventSetting)
    mention: MentionSoundSetting = Field(default_factory=MentionSoundSetting)
    channel: SoundEventSetting = Field(default_factory=SoundEventSetting)
    room: SoundEventSetting = Field(default_factory=SoundEventSetting)
    battery: SoundEventSetting = Field(default_factory=SoundEventSetting)
    tick: TickSoundSetting = Field(default_factory=TickSoundSetting)


# A theme or buddy id. Any plain string is kept, also one this version does not
# know: a theme or buddy made by the user has an id of its own.
InterfaceId = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9][A-Za-z0-9:._-]{0,63}$")]


class InterfaceCrtEffects(BaseModel):
    """CRT screen effects; null = not chosen, so the theme decides."""

    scanlines: bool | None = None
    glow: bool | None = None
    curvature: bool | None = None
    flicker: bool | None = None


class InterfaceWinter(BaseModel):
    """The choices of the winter layer; null = not chosen (season and defaults decide).

    Scores, won tools and the built snowman stay in the browser.
    """

    winter: bool | None = None
    fall: bool | None = None
    pile: bool | None = None
    snowman: bool | None = None
    intensity: Literal["light", "normal", "heavy"] | None = None
    buildup: Literal["off", "slow", "normal", "fast"] | None = None
    frost: Literal["off", "slow", "normal", "fast"] | None = None
    pace: Literal["calm", "normal", "busy"] | None = None
    talk: bool | None = None
    passers: bool | None = None
    swearing: bool | None = None
    gentle: bool | None = None
    sound: bool | None = None


# How a graph with event marks is named in the settings, for example "node-rssi".
GraphKind = Annotated[str, StringConstraints(pattern=r"^[a-z0-9][a-z0-9-]{0,39}$")]


class GraphMarksChoice(BaseModel):
    """Event marks on one kind of graph; null = not chosen."""

    on: bool | None = None
    show: Annotated[list[int], Field(max_length=50)] | None = Field(
        default=None, description="Category ids drawn here although not shown by default"
    )
    hide: Annotated[list[int], Field(max_length=50)] | None = Field(
        default=None, description="Category ids not drawn here although shown by default"
    )


class InterfaceEventMarks(BaseModel):
    """Event marks on graphs; null = not chosen (offered, but off on every graph)."""

    enabled: bool | None = Field(default=None, description="False: no marks and no switch on any")
    all_graphs: bool | None = Field(
        default=None, description="On for every graph without a choice of its own"
    )
    graphs: Annotated[dict[GraphKind, GraphMarksChoice], Field(max_length=100)] | None = None


class InterfaceSettings(BaseModel):
    """Look settings that every browser of this install follows.

    Null means nobody chose one: the browser then uses the app's default. A
    browser may keep its own value instead; the server does not know about that.
    """

    theme: InterfaceId | None = None
    crt: InterfaceCrtEffects = Field(default_factory=InterfaceCrtEffects)
    map_tint: bool | None = Field(
        default=None, description="Tint the Nova Dark map to the CRT colour"
    )
    winter: InterfaceWinter = Field(default_factory=InterfaceWinter)
    buddy: InterfaceId | None = Field(default=None, description="A buddy id, or 'off'")
    event_marks: InterfaceEventMarks = Field(default_factory=InterfaceEventMarks)


class SidebarHidden(BaseModel):
    """Customize-sidebar entries the user has hidden from the sidebar.

    Each list holds the keys of entries hidden from that Customize list; the
    entries still appear in the Customize panel so they can be re-shown.
    """

    sections: list[str] = Field(default_factory=list)
    tools: list[str] = Field(default_factory=list)
    favorites: list[str] = Field(default_factory=list)


class SidebarFavoriteSortOrders(BaseModel):
    """Per-favorite-group sort order in the sidebar.

    Each favorite type sub-group (channels/companions/repeaters/rooms/sensors)
    keeps its own sort order (``recent`` or ``alpha``). The frontend constrains
    values to those two; unknown values are reconciled to ``recent`` there.
    """

    channels: str = Field(default="recent")
    companions: str = Field(default="recent")
    repeaters: str = Field(default="recent")
    rooms: str = Field(default="recent")
    sensors: str = Field(default="recent")


# Battery chemistries recognised by mvToPercent on the frontend (migration _108).
# 'lipo' keeps the existing real discharge curve; the others are meshcore-open's
# linear min-max ranges (utils/battery_utils.dart). See frontend/src/utils/
# batteryDisplay.ts for the per-chemistry math and sources.
BATTERY_CHEMISTRIES: tuple[str, ...] = ("lipo", "lifepo4", "lipo_hv", "nmc")


# Longest contact group name, in characters; the frontend inputs use the same.
CONTACT_GROUP_NAME_MAX_LENGTH = 64


class ContactGroup(BaseModel):
    """A user-defined group of contacts and/or channels.

    Rendered as its own collapsible sidebar section, alongside the built-in
    Favorites/Channels/Contacts sections (see ``SidebarHidden``/section order).
    A contact or channel can belong to any number of groups. Membership removes
    the item from its normal Channels/Contacts/Rooms/Repeaters section, the
    same way marking something a favorite does (see the ``favorite`` flag on
    Contact/Channel) - the group section becomes the item's only "leftover"
    section unless it is also a favorite. Local-only: nothing about groups is
    sent over RF.
    """

    id: str = Field(description="Stable client-generated identifier for this group")
    name: str = Field(description="Display name shown as the section header")
    contact_keys: list[str] = Field(
        default_factory=list, description="Member contact public keys (lowercase hex)"
    )
    channel_keys: list[str] = Field(default_factory=list, description="Member channel keys")
    sort_order: Literal["alpha", "recent"] = Field(
        default="alpha",
        description=(
            "Order of the group's members in its sidebar section: 'alpha' (channels "
            "then contacts, each A-Z) or 'recent' (most recent activity first)"
        ),
    )


# Retention settings added in migrations _105 and _107 (0 = keep forever / no cap).
# Defaults reproduce the pruning behavior from before that migration.
RETENTION_DEFAULTS: dict[str, int] = {
    "retention_prune_interval_hours": 24,
    "telemetry_retention_days": 30,
    "telemetry_max_rows_per_node": 1000,
    "link_signal_retention_days": 30,
    "advert_paths_per_contact": 10,
    "noise_floor_retention_days": 0,
    "battery_retention_days": 0,
    "airtime_retention_days": 0,
    "message_retention_days": 0,
    "link_edge_retention_days": 365,
    "packet_reception_retention_days": 2,
    "device_history_retention_days": 0,
    "relay_history_retention_days": 365,
    "wardrive_retention_days": 0,
}


class TeamBeaconSettings(BaseModel):
    """Periodic MeshCore TEAM ``#TEL:`` position beacon sent by this radio.

    Off by default. When enabled, the radio's own advertised position is sent
    on one private channel every ``interval_seconds``. TEAM treats a peer it has
    not heard for 5 minutes as stale, hence the default below that.
    """

    enabled: bool = False
    channel_key: str = Field(
        default="", description="Key (32 hex) of the private channel to send on"
    )
    interval_seconds: int = Field(default=240, ge=60, le=3600)


# Most wordlist sync URLs an operator may configure (AppSettings.wordlist_sync_urls).
# Each URL keeps its own entry cap (MAX_WORDLIST_ENTRIES in app/routers/registry.py).
MAX_WORDLIST_SYNC_URLS = 10


LlmProvider = Literal["ollama", "openai", "anthropic"]


class AppSettings(BaseModel):
    """Application settings stored in the database."""

    max_radio_contacts: int = Field(
        default=200,
        description=(
            "Configured radio contact capacity used for maintenance thresholds; "
            "favorites reload first, then background fill targets about 80% of this value"
        ),
    )
    auto_decrypt_dm_on_advert: bool = Field(
        default=True,
        description="Whether to attempt historical DM decryption on new contact advertisement",
    )
    advert_new_contacts_per_hour: int = Field(
        default=500,
        ge=0,
        description=(
            "Most new contacts made from received adverts per hour; further new nodes "
            "are added when a later advert of theirs arrives. 0 = no limit"
        ),
    )
    contact_cleanup_enabled: bool = Field(
        default=False,
        description=(
            "Remove contacts that were not heard for 30 days and that nobody used "
            "(no favourite, no messages, no notes or other settings)"
        ),
    )
    advert_retention_days: int = Field(
        default=30,
        description="Days of advert_events history to keep; 0 keeps forever",
    )
    raw_packet_retention_days: int = Field(
        default=0,
        ge=0,
        description="Days of raw_packets history to keep; 0 keeps forever",
    )
    retention_prune_interval_hours: int = Field(
        default=24,
        description="Hours between runs of the retention prune service",
    )
    telemetry_retention_days: int = Field(
        default=30,
        description="Days of repeater/contact telemetry history to keep; 0 keeps forever",
    )
    telemetry_max_rows_per_node: int = Field(
        default=1000,
        description="Telemetry history rows kept per node (newest first); 0 = no cap",
    )
    link_signal_retention_days: int = Field(
        default=30,
        description="Days of per-link signal history to keep; 0 keeps forever",
    )
    advert_paths_per_contact: int = Field(
        default=10,
        description="Most recent unique advert paths kept per contact",
    )
    noise_floor_retention_days: int = Field(
        default=0,
        description="Days of noise-floor samples to keep; 0 keeps forever",
    )
    battery_retention_days: int = Field(
        default=0,
        description="Days of local battery samples to keep; 0 keeps forever",
    )
    airtime_retention_days: int = Field(
        default=0,
        description="Days of local airtime samples to keep; 0 keeps forever",
    )
    message_retention_days: int = Field(
        default=0,
        description=("Days of messages to keep (with their linked raw packets); 0 keeps forever"),
    )
    link_edge_retention_days: int = Field(
        default=365,
        description="Days of per-packet map link history to keep; 0 keeps forever",
    )
    packet_reception_retention_days: int = Field(
        default=2,
        description=(
            "Days of per-copy relay reception rows (Mesh Health relay reception) to keep; "
            "0 keeps forever"
        ),
    )
    device_history_retention_days: int = Field(
        default=0,
        description=(
            "Days of device history to keep: repeater/room pane snapshots and contact "
            "positions (by last seen); 0 keeps forever"
        ),
    )
    wardrive_retention_days: int = Field(
        default=0,
        description=(
            "Days of wardrive receptions and listening intervals (the local copy of "
            "drivers' radios) to keep; 0 keeps forever"
        ),
    )
    relay_history_retention_days: int = Field(
        default=365,
        description=(
            "Days of hourly per-relay reception history (Mesh Health relay reception) "
            "to keep; 0 keeps forever"
        ),
    )
    last_message_times: dict[str, int] = Field(
        default_factory=dict,
        description="Map of conversation state keys to last message timestamps",
    )
    advert_interval: int = Field(
        default=0,
        description="Periodic advertisement interval in seconds (0 = disabled)",
    )
    last_advert_time: int = Field(
        default=0,
        description="Unix timestamp of last advertisement sent (0 = never)",
    )
    flood_scope: str = Field(
        default="",
        description="Outbound flood scope / region name (empty = disabled, no tagging)",
    )
    known_regions: list[str] = Field(
        default_factory=list,
        description=(
            "Region scope names used to resolve incoming TransportFlood/TransportDirect "
            "packets back to a readable region label (packet inspector + channel decoration)"
        ),
    )
    blocked_keys: list[str] = Field(
        default_factory=list,
        description="Public keys whose messages are hidden from the UI",
    )
    blocked_names: list[str] = Field(
        default_factory=list,
        description="Display names whose messages are hidden from the UI",
    )
    hidden_hop_widths: list[int] = Field(
        default_factory=list,
        description=(
            "Per-hop path byte widths (1/2/3) whose incoming messages are hidden in chat "
            "and excluded from unread counts, mentions and Web Push ('Hide by hop size')."
        ),
    )
    hidden_radio_sfs: list[int] = Field(
        default_factory=list,
        description=(
            "Spreading factors (5-12; 0 = no stored settings) whose incoming messages are "
            "hidden in chat and excluded from unread counts, mentions and Web Push."
        ),
    )
    hide_malformed: bool = Field(
        default=False,
        description=(
            "Hide incoming channel messages flagged as malformed in chat and exclude them "
            "from unread counts, mentions and Web Push ('Hide malformed messages')."
        ),
    )
    name_filter_patterns: list[str] = Field(
        default_factory=list,
        description=(
            "Regular expressions for sender names. A pattern has to match the whole name "
            "and ignores case; matching incoming channel messages are flagged 'name_filtered'."
        ),
    )
    hide_name_filtered: bool = Field(
        default=False,
        description=(
            "Hide incoming channel messages flagged 'name_filtered' in chat and exclude them "
            "from unread counts, mentions and Web Push ('Hide by name pattern')."
        ),
    )
    malformed_clock_ahead_minutes: int = Field(
        default=60,
        description=(
            "An incoming channel message stamped more than this many minutes after it was "
            "received is flagged malformed (a sender clock running fast). 0 = off."
        ),
    )
    malformed_strict_text: bool = Field(
        default=False,
        description=(
            "Also flag short incoming channel messages of random characters as malformed, "
            "which the normal text rule often lets through."
        ),
    )
    ollama_enabled: bool = Field(
        default=False,
        description=(
            "Master switch for unread summaries and Translate, whichever llm_provider is "
            "set. When enabled, opening a channel with unread messages sends the unread text "
            "to the configured provider for a catch-up summary."
        ),
    )
    ollama_base_url: str = Field(
        default="http://localhost:11434",
        description="Base URL of the Ollama server, as reached from the RTFM-EV server",
    )
    ollama_model: str = Field(
        default="",
        description="Ollama model used for unread channel summaries (e.g. phi3:mini)",
    )
    llm_provider: LlmProvider = Field(
        default="ollama",
        description=(
            "Who writes unread summaries and translations: 'ollama' (ollama_base_url and "
            "ollama_model), 'openai' (any OpenAI-compatible chat API) or 'anthropic'."
        ),
    )
    llm_base_url: str = Field(
        default="", description="Base URL of the 'openai' or 'anthropic' provider"
    )
    llm_model: str = Field(default="", description="Model of the 'openai' or 'anthropic' provider")
    llm_api_key: str = Field(
        default="",
        repr=False,
        description=(
            "API key of the 'openai' or 'anthropic' provider. Write-only: masked in all "
            "serialised output, see llm_api_key_set."
        ),
    )
    spam_guard_enabled: bool = Field(
        default=False,
        description=(
            "Master switch for RichGuard (channel spam detection). Off by default; "
            "while off no message is analysed and no forwarding rule is managed."
        ),
    )
    hide_spam: bool = Field(
        default=False,
        description=(
            "Hide incoming channel messages RichGuard flagged as spam in chat and exclude "
            "them from unread counts, mentions and Web Push ('Hide spam')."
        ),
    )
    hide_duplicates: bool = Field(
        default=False,
        description=(
            "Hide incoming messages RichGuard suppressed as a duplicate in chat "
            "('Hide duplicates'). Display only: unread counts are unchanged."
        ),
    )
    hide_bots: bool = Field(
        default=False,
        description=(
            "Hide incoming messages from senders on an enabled bot list in chat and "
            "exclude them from unread counts, mentions and Web Push ('Hide bots')."
        ),
    )
    sidebar_hidden: SidebarHidden = Field(
        default_factory=SidebarHidden,
        description="Customize-sidebar entries hidden from the sidebar (sections/tools/favorites).",
    )
    sidebar_section_order: list[str] = Field(
        default_factory=list,
        description="User's Customize-sidebar section drag order; empty = client default.",
    )
    sidebar_tool_order: list[str] = Field(
        default_factory=list,
        description="User's Customize-sidebar tool drag order; empty = client default.",
    )
    sidebar_favorites_order: list[str] = Field(
        default_factory=list,
        description=(
            "User's Favorites group drag order (empty = client default), then the "
            "favorite menu entries in their own order as 'tool:<menu key>'."
        ),
    )
    sidebar_favorite_sort_orders: SidebarFavoriteSortOrders = Field(
        default_factory=SidebarFavoriteSortOrders,
        description="Per-favorite-group sort order (recent/alpha) in the sidebar.",
    )
    contact_groups: list[ContactGroup] = Field(
        default_factory=list,
        description="User-defined contact/channel groups, each its own sidebar section.",
    )
    packet_feed_sort: Literal["oldest", "newest"] = Field(
        default="oldest",
        description=(
            "Raw Packet Feed time-sort direction: 'oldest' (oldest first, the "
            "historical default) or 'newest' (newest first)."
        ),
    )
    packet_history_sort: Literal["oldest", "newest"] = Field(
        default="oldest",
        description=(
            "Packet History view time-sort direction: 'oldest' (oldest first, "
            "the default) or 'newest' (newest first). Independent from the feed."
        ),
    )
    mesh_health_page_size: int = Field(
        default=50,
        description=(
            "Rows per page for the Mesh Health 'All Advertised Contacts Heard' "
            "table. 0 = show all (no pagination); otherwise 10/25/50/100."
        ),
    )
    date_time_format: Literal["auto", "12h_mdy", "24h_dmy"] = Field(
        default="auto",
        description=(
            "UI date/time format: 'auto' follows the UI language (EN -> 12h + "
            "mm/dd/yyyy, NL/DE -> 24h + dd/mm/yyyy), '12h_mdy' forces 12-hour + "
            "mm/dd/yyyy, '24h_dmy' forces 24-hour + dd/mm/yyyy."
        ),
    )
    packet_group_by_content: bool = Field(
        default=False,
        description=(
            "Last-selected 'Group repeats by content' packet-filter toggle, "
            "shared by the Raw Packet Feed and Packet History views."
        ),
    )
    battery_chemistry: Literal["lipo", "lifepo4", "lipo_hv", "nmc"] = Field(
        default="lipo",
        description=(
            "Global default battery chemistry used to convert millivolts to a "
            "percentage (status bar, My Node, telemetry map layer). A contact's "
            "own 'battery_chemistry' overrides this for that node. Stored "
            "server-side (not per-browser) so it stays consistent across "
            "browsers, matching most other radio-facing settings."
        ),
    )
    map_home_mode: Literal["auto", "home", "last"] = Field(
        default="auto",
        description=(
            "How the map picks its initial camera on load: 'auto' (geolocate "
            "then fit all nodes, the historical default), 'home' (fly to the "
            "saved home coordinates + zoom) or 'last' (restore the last camera "
            "the browser saved locally)."
        ),
    )
    map_home_lat: float | None = Field(
        default=None,
        ge=-90,
        le=90,
        description="Home latitude for map_home_mode='home' (null = unset).",
    )
    map_home_lon: float | None = Field(
        default=None,
        ge=-180,
        le=180,
        description="Home longitude for map_home_mode='home' (null = unset).",
    )
    map_home_zoom: float | None = Field(
        default=None,
        ge=0,
        le=22,
        description="Home zoom level for map_home_mode='home' (null = unset).",
    )
    manual_location_first: bool = Field(
        default=False,
        description=(
            "Use a contact's hand-set location (manual_lat/manual_lon) instead of the "
            "advertised one. Off: the hand-set one only fills in when none is advertised"
        ),
    )
    channels_kept: bool = Field(
        default=False,
        description=(
            "Leave the channels on the radio when connecting (they are still copied). Channel "
            "sends then use the channel's own slot or a free one"
        ),
    )
    channels_put_back: bool = Field(
        default=False,
        description=(
            "Remember the channels found on the radio before its slots are cleared, and put "
            "channels back on it before a planned disconnect"
        ),
    )
    channels_put_back_what: Literal["original", "loadout", "both"] = Field(
        default="original",
        description="What goes on the radio at a planned disconnect",
    )
    channels_put_back_set: str = Field(
        default="",
        description="Id of the default loadout for 'loadout' and 'both' ('' = none)",
    )
    keyless_tracker_reports: bool = Field(
        default=False,
        description=(
            "Store MeshCoreNG Location packets (payload type 0x0D) as tracker positions. "
            "They carry no key and no signature, so nothing says who sent one"
        ),
    )
    los_elevation_source: Literal["global", "ahn_dtm", "ahn_dsm", "ahn_dtm_3dbag", "custom"] = (
        Field(
            default="global",
            description=(
                "Where Line of sight reads the elevation profile: 'global' (AWS "
                "terrarium tiles, worldwide), 'ahn_dtm' / 'ahn_dsm' (AHN bare ground "
                "/ surface with buildings and trees, from PDOK, Netherlands only), "
                "'ahn_dtm_3dbag' (AHN bare ground plus 3D BAG roof heights) or "
                "'custom' (los_custom_tiles_url). The browser fetches the data."
            ),
        )
    )
    los_custom_tiles_url: str = Field(
        default="",
        description=(
            "Own elevation tile URL for los_elevation_source='custom', with {z}, {x} "
            "and {y} (256 px XYZ tiles). Empty = not set."
        ),
    )
    los_custom_tiles_encoding: Literal["terrarium", "mapbox"] = Field(
        default="terrarium",
        description="How the custom tiles store height: 'terrarium' or 'mapbox' (Terrain-RGB).",
    )
    los_custom_tiles_max_zoom: int = Field(
        default=14,
        ge=1,
        le=20,
        description="Highest zoom the custom tiles have; Line of sight reads them at most there.",
    )
    discovery_blocked_types: list[int] = Field(
        default_factory=list,
        description=(
            "Contact type codes (1=Client, 2=Repeater, 3=Room, 4=Sensor) whose "
            "advertisements should not create new contacts; existing contacts are still updated"
        ),
    )
    discovery_require_location_types: list[int] = Field(
        default_factory=list,
        description=(
            "Contact type codes (1=Client, 2=Repeater, 3=Room, 4=Sensor) whose new nodes "
            "are only added when their advert carries a location (0,0 counts as none); "
            "existing contacts are still updated"
        ),
    )
    tracked_telemetry_repeaters: list[str] = Field(
        default_factory=list,
        description="Public keys of repeaters opted into periodic telemetry collection (max 8)",
    )
    clock_sync_repeaters: list[str] = Field(
        default_factory=list,
        description=(
            "Public keys of tracked repeaters whose clock may be set during a telemetry "
            "cycle, when their adverts show it running behind. Subset of "
            "tracked_telemetry_repeaters; empty by default"
        ),
    )
    tracked_telemetry_contacts: list[str] = Field(
        default_factory=list,
        description="Public keys of contacts opted into periodic LPP telemetry collection (max 8)",
    )
    telemetry_interval_hours: int = Field(
        default=8,
        description=(
            "User-preferred telemetry collection interval in hours. The backend "
            "clamps this up to the shortest legal interval given the number of "
            "tracked repeaters and contacts so daily checks stay under a 24/day ceiling."
        ),
    )
    telemetry_routed_hourly: bool = Field(
        default=False,
        description=(
            "When enabled, tracked repeaters/contacts with a direct or routed (non-flood) "
            "path are polled every hour instead of on the normal scheduled interval."
        ),
    )
    telemetry_schedule_minute: int = Field(
        default=-1,
        description=(
            "Minute of the UTC hour at which scheduled telemetry collection runs. "
            "-1 = automatic (derived from the connected radio's public key); 0-59 = "
            "a fixed minute, so nodes near each other can be given different minutes."
        ),
    )
    send_gap_seconds: int = Field(
        default=5,
        description=(
            "Longest wait between two outgoing sends (DMs, channel messages, resends). "
            "The next send goes out 1 second after the previous one's first echo or ACK, "
            "or after this many seconds, whichever is sooner, once the air has been "
            "quiet briefly. 0 = no spacing."
        ),
    )
    auto_resend_channel: bool = Field(
        default=False,
        description=(
            "When enabled, outgoing channel messages that receive no echo within 6 seconds "
            "are automatically byte-perfect resent once (within the 30-second dedup window)"
        ),
    )
    show_mention_ticker: bool = Field(
        default=True,
        description=(
            "Show the scrolling mention ticker in the top bar when the user is "
            "@mentioned in a channel they are not currently viewing"
        ),
    )
    sound_events: SoundEvents = Field(
        default_factory=SoundEvents,
        description="Which events make a sound, and with which sound.",
    )
    mention_sound_volume: int = Field(
        default=80,
        description="Volume of all event sounds, 0..100.",
    )
    mention_sound_custom: MentionSoundMeta | None = Field(
        default=None,
        description="Metadata for the uploaded custom sound, or null when none is set.",
    )
    interface_settings: InterfaceSettings = Field(
        default_factory=InterfaceSettings,
        description="Theme, CRT effects, map tint, winter layer and buddy, shared by all browsers.",
    )
    auto_add_mentioned_channels: bool = Field(
        default=False,
        description=(
            "When enabled, #hashtag channels referenced in chat messages are "
            "automatically recorded in the Channel Registry (registry only; no "
            "followed radio channel is created)"
        ),
    )
    chat_parse_pubkeys: bool = Field(
        default=False,
        description="Parse 64-hex public keys in chat into contact/analyzer lookups",
    )
    chat_parse_coordinates: bool = Field(
        default=False,
        description="Parse GPS coordinates in chat text into location cards",
    )
    chat_url_previews: bool = Field(
        default=False,
        description="Fetch OpenGraph link previews for URLs in chat (server-side fetch)",
    )
    chat_linkify_urls: bool = Field(
        default=True,
        description="Render URLs in chat as clickable links",
    )
    registry_sync_url: str = Field(
        default="",
        description="URL of a remote {name: key} JSON channel list to sync into the registry",
    )
    region_sync_url: str = Field(
        default="",
        description=(
            "URL of a remote analyzer regions endpoint (bare JSON array of "
            "{code, name} objects) to sync region names into known_regions"
        ),
    )
    wordlist_sync_urls: list[str] = Field(
        default_factory=list,
        description=(
            "URLs of remote JSON arrays of candidate channel names; their words "
            "are merged (case-insensitive dedupe) into the browser channel "
            "finder's wordlist"
        ),
    )
    wordlist_sync_url: str = Field(
        default="",
        description=(
            "Deprecated, read-only mirror of the first entry of wordlist_sync_urls "
            "(empty when the list is empty). Kept for older clients."
        ),
    )
    analyzer_sites: list[AnalyzerSite] = Field(
        default_factory=list,
        description=(
            "User-configured external analyzer sites for client-side node/packet "
            "deep-link lookups (name + URL templates). Empty by default."
        ),
    )
    team_beacon: TeamBeaconSettings = Field(
        default_factory=TeamBeaconSettings,
        description="Periodic MeshCore TEAM #TEL: position beacon. Off by default.",
    )
    handy_info: HandyInfoSettings = Field(
        default_factory=HandyInfoSettings,
        description=(
            "User overlay for the Handy Info section: overrides of built-in "
            "entries plus user-created entries. Empty by default."
        ),
    )
    external_map_enabled: bool = Field(
        default=False,
        description=(
            "Show nodes synced from an external map/analyzer API as an overlay "
            "layer on the map, and (with an interval set) sync them periodically"
        ),
    )
    external_map_sync_url: str = Field(
        default="",
        description=(
            "URL of an analyzer node directory (bare JSON array of nodes with "
            "ID/Name/Role/Lat/Lon). Only used when external_map_source is "
            "'analyzer'; empty by default"
        ),
    )
    analyzer_url: str = Field(
        default="https://meshcore-analyzer.eu",
        description=(
            "MeshCore Analyzer asked for route checks and who-heard lookups (only "
            "scheme and host are used; empty means the default)"
        ),
    )
    external_map_source: Literal["meshcore_map", "analyzer"] = Field(
        default="meshcore_map",
        description=(
            "Where the external-map overlay gets its nodes: 'meshcore_map' "
            "(map.meshcore.io /api/v1/nodes, default) or 'analyzer' "
            "(external_map_sync_url)"
        ),
    )
    external_map_sync_interval_hours: int = Field(
        default=0,
        description=(
            "Background sync cadence for the external-map overlay, in hours. "
            "0 disables the periodic sync (manual sync only)."
        ),
    )
    backup_to_path_enabled: bool = Field(
        default=False,
        description="Allow writing database backups to a configured server-side directory",
    )
    backup_destination_path: str = Field(
        default="",
        description="Absolute directory backups are written to when backup_to_path_enabled is on",
    )
    backup_schedule_enabled: bool = Field(
        default=False,
        description=(
            "Write automatic database snapshots to the server-side backup directory "
            "(requires backup_to_path_enabled)"
        ),
    )
    backup_schedule_interval_hours: int = Field(
        default=24,
        ge=1,
        description="Hours between automatic database snapshots",
    )
    backup_schedule_keep: int = Field(
        default=7,
        ge=1,
        description="Number of automatic snapshots kept; older ones are deleted",
    )
    brand_name: str = Field(
        default="",
        description="Custom navbar wordmark; empty falls back to the built-in 'RTFM-EV'",
    )
    brand_hidden: bool = Field(
        default=False,
        description="Hide the navbar wordmark text (the icon still shows)",
    )
    brand_icon: str = Field(
        default="",
        description="Custom navbar icon as a data URL; empty falls back to the built-in SVG",
    )
    openhop_api_url: str | None = Field(
        default=None,
        description=(
            "Base URL of the connected OpenHop node's REST API (opt-in Surface B "
            "management). None when unset or the node is not OpenHop."
        ),
    )
    openhop_api_token: str | None = Field(
        default=None,
        description=(
            "OpenHop REST API token (sent as X-API-Key), created by the user on "
            "the node. None when unset. Write-only: masked in all serialised output."
        ),
    )

    @field_serializer("openhop_api_token")
    def _mask_openhop_api_token(self, value: str | None) -> None:
        """Write-only: never expose the token in any serialised output."""
        return None

    @field_serializer("llm_api_key")
    def _mask_llm_api_key(self, value: str) -> None:
        """Write-only: never expose the key in any serialised output."""
        return None

    @computed_field  # type: ignore[prop-decorator]
    @property
    def llm_api_key_set(self) -> bool:
        """Whether a model provider API key is stored (without exposing it)."""
        return bool(self.llm_api_key)

    @computed_field  # type: ignore[prop-decorator]
    @property
    def openhop_api_token_set(self) -> bool:
        """Whether an OpenHop API token is stored (without exposing it)."""
        return bool(self.openhop_api_token)


class ExternalMapNode(BaseModel):
    """A located node cached from an external map/analyzer directory."""

    pubkey: str
    name: str = ""
    role: str = ""
    lat: float
    lon: float
    last_seen: int | None = None
    advert_count: int = 0
    mobile: bool = False


class AntennaRegisterTransmitter(BaseModel):
    """One system + frequency on an Antenneregister site, all sectors folded in."""

    system: str = ""  # SAT_CODE, e.g. "LTE", "5G NR", "GSM 900"
    band: str = ""  # "700", "800" or "900" (MHz band label)
    frequency: str = ""  # As registered, e.g. "816 MHz" or "925-934.8 MHz"
    sectors: int = 0  # Registered antennas with this system + frequency
    bearings_deg: list[float] = Field(default_factory=list)  # Main beam, directional only
    omni: bool = False  # At least one non-directional antenna
    height_m: float | None = None  # Highest antenna
    power_dbw: float | None = None  # Strongest antenna, dBW as registered


class AntennaRegisterSiteSummary(BaseModel):
    """Map marker for an antenna site: position, bands and strongest antenna."""

    id: int
    lat: float
    lon: float
    bands: list[str] = Field(default_factory=list)
    max_power_dbw: float | None = None
    max_height_m: float | None = None  # Highest antenna, metres above ground level


class AntennaRegisterSite(AntennaRegisterSiteSummary):
    """An antenna site (mast/rooftop) with antennas near the 868 MHz band."""

    municipality: str = ""
    postcode: str = ""
    place: str = ""
    kinds: str = ""  # HOOFDSOORT, e.g. "LTE, GSM, 5G NR"
    transmitters: list[AntennaRegisterTransmitter] = Field(default_factory=list)


class PartialNodeResolution(BaseModel):
    """A soft, reversible link from a pubkey prefix to a full pubkey.

    Matched from the external-map cache for a partial node (a prefix-only
    placeholder contact, or a hop hash seen in paths). Display-only enrichment; it
    never writes into the authoritative ``contacts`` table.
    """

    prefix_hex: str
    resolved_pubkey: str
    resolved_name: str | None = None
    source: str = "external_map"
    confidence: float = 0.0
    candidate_count: int = 0
    resolved_by: str = "user"
    created_at: str | None = None
    updated_at: str | None = None


class AdvertLinkNode(BaseModel):
    """A resolved GPS endpoint of an advert-truth map edge."""

    pubkey: str
    lat: float
    lon: float
    kind: Literal["self", "contact", "external"]


class AdvertLinkEdge(BaseModel):
    """One undirected RF link derived from stored advert paths (map truth)."""

    a: AdvertLinkNode
    b: AdvertLinkNode
    hop_width: int
    count: int
    last_seen: int
    ambiguous: bool


class TrafficLinkEdge(AdvertLinkEdge):
    """One undirected link from the per-packet edge log, aggregated over a window.

    ``count`` is distinct packets; ``ambiguous`` is True when every sample in
    the window was a distance-based (nearest) resolution.
    """

    first_seen: int


class LinkEndpoint(BaseModel):
    pubkey: str
    name: str | None = None
    kind: Literal["self", "contact", "external", "unknown"]
    lat: float | None = None
    lon: float | None = None


class LinkPair(BaseModel):
    """A link between two nodes, by their public keys (``a`` < ``b``)."""

    a: str
    b: str
    last_seen: int
    first_seen: int
    count: int = Field(description="Distinct packets that used the link in the window")
    confident: bool = Field(
        description="False when the link rests on a guess about whose a repeater code is"
    )


class PlaybackGap(BaseModel):
    start: int
    end: int


class PlaybackSpan(BaseModel):
    """What can be played back: ``start`` (inclusive) to ``end`` (exclusive), unix seconds."""

    start: int
    end: int
    oldest: int | None = Field(description="Oldest stored flood copy; null when there is none")
    sampled: bool = Field(
        description="False when the radio stored no statistics in this time: then a gap can "
        "also be a time in which nothing was heard"
    )
    gaps: list[PlaybackGap] = Field(description="Times without a sign that the app was listening")


class PlaybackFlood(BaseModel):
    at: int
    packet: int = Field(description="The same for every copy of one packet")
    type: str
    links: list[tuple[int, int]] = Field(
        description="Known links on the path in travel order, as positions in ``nodes``"
    )


class PlaybackFloods(BaseModel):
    nodes: list[str] = Field(description="Public keys")
    floods: list[PlaybackFlood]
    next: int | None = Field(description="Start of the next part; null when this was the last")


class LinkSummary(BaseModel):
    a: LinkEndpoint
    b: LinkEndpoint
    distance_km: float | None = None
    involves_self: bool
    total_packets: int
    first_seen: int | None = None
    last_seen: int | None = None
    by_hop_width: dict[str, int]
    by_confidence: dict[str, int]
    by_payload_type: dict[str, int]


LinkEvidenceKind = Literal["signal", "trace", "neighbours", "relay", "route"]


class LinkWalkNode(LinkEndpoint):
    is_prefix: bool = Field(
        default=False, description="pubkey is only a key prefix that fits no single contact"
    )
    type: int | None = Field(default=None, description="Contact type, when the node is a contact")


class LinkWalkEvidence(BaseModel):
    kind: LinkEvidenceKind
    count: int = Field(description="Packets, traces, table entries or routes behind this evidence")
    snr: float | None = Field(default=None, description="Mean SNR in dB, where the source has one")
    last_seen: int | None = None


class LinkWalkLink(BaseModel):
    peer: LinkWalkNode
    snr: float | None = Field(default=None, description="SNR of the best evidence that has one")
    distance_km: float | None = None
    last_seen: int | None = None
    evidence: list[LinkWalkEvidence]


class LinkWalk(BaseModel):
    node: LinkWalkNode
    days: int = Field(description="The window: evidence of the last this many days")
    since: int = Field(description="Start of the window (unix seconds)")
    links: list[LinkWalkLink] = Field(description="Strongest first, links without SNR last")


class LinkTrafficPoint(BaseModel):
    bucket: int
    payload_type: str
    count: int


class LinkSignalPoint(BaseModel):
    bucket: int
    samples: int
    snr_avg: float | None = None
    snr_min: float | None = None
    snr_max: float | None = None
    rssi_avg: float | None = None
    rssi_min: int | None = None
    rssi_max: int | None = None


class LinkTimeseries(BaseModel):
    bucket_seconds: int
    traffic: list[LinkTrafficPoint]
    signal: list[LinkSignalPoint]


class LinkPacketRow(BaseModel):
    raw_packet_id: int
    ts: int
    payload_type: str | None = None
    route_type: str | None = None
    hop_width: int
    confidence: str
    snr: float | None = None
    rssi: int | None = None


class BusyChannel(BaseModel):
    channel_key: str
    channel_name: str
    message_count: int


class ContactActivityCounts(BaseModel):
    last_hour: int
    last_24_hours: int
    last_week: int


class NoiseFloorSample(BaseModel):
    timestamp: int = Field(description="Unix timestamp of the sampled reading")
    noise_floor_dbm: int = Field(description="Noise floor in dBm")


class NoiseFloorHistoryStats(BaseModel):
    sample_interval_seconds: int = Field(description="Expected spacing between samples")
    coverage_seconds: int = Field(description="How much of the last 24 hours is represented")
    latest_noise_floor_dbm: int | None = Field(
        default=None, description="Most recent sampled noise floor in dBm"
    )
    latest_timestamp: int | None = Field(
        default=None, description="Unix timestamp of the most recent sample"
    )
    samples: list[NoiseFloorSample] = Field(default_factory=list)


class PacketsPerHourBucket(BaseModel):
    timestamp: int = Field(description="Unix timestamp at the start of the hour")
    count: int = Field(description="Number of packets received in that hour")


class RegionScopeStats(BaseModel):
    """Regional flood-scope adoption over the last 24 hours.

    Two independent views, deliberately not merged - they have different
    denominators and will not agree:

    - Traffic (``total_messages``/``scoped_messages``) counts flood-routed
      channel-message packets across all channels, including ones we cannot
      decrypt. Broad coverage, but corrupt RF captures contribute false
      positives, hence ``false_positive_floor``.
    - Senders (``total_senders``/``scoped_senders``) counts distinct message
      senders, which requires decryption and so only covers channels we hold
      keys for. Narrower, but noise-free and immune to one chatty node skewing
      the result.
    """

    total_messages: int = Field(
        description="Flood-routed channel-message packets heard in the last 24h (unique payloads)"
    )
    scoped_messages: int = Field(description="Of those, how many carried a regional transport code")
    scoped_pct: float
    false_positive_floor: float = Field(
        description=(
            "Estimated false positives in scoped_messages, measured from transport-routed "
            "packets claiming a payload type the protocol does not define. A scoped_messages "
            "value at or below this is not evidence of regional adoption."
        )
    )
    total_senders: int = Field(
        description="Distinct channel-message senders in the last 24h (decryptable channels only)"
    )
    scoped_senders: int = Field(description="Of those, how many sent at least one scoped message")
    scoped_senders_pct: float


NewNodesWindow = Literal["24h", "7d", "30d", "all"]


class NewNodeBucket(BaseModel):
    start: int = Field(description="Local start of the bucket (Unix seconds)")
    end: int = Field(description="Start of the next bucket (Unix seconds)")
    count: int


class NewNodePeak(BaseModel):
    start: int
    count: int
    names: list[str] = Field(description="The first few names in that bucket")


class NewNodesResponse(BaseModel):
    window: NewNodesWindow
    bucket: Literal["hour", "day", "week", "month"]
    timezone: str = Field(description="The zone used; UTC when the asked one is unknown")
    total: int
    buckets: list[NewNodeBucket]
    peak: NewNodePeak | None = None


class NewNode(BaseModel):
    public_key: str
    name: str | None = None
    type: int = 0
    first_seen: int


class MqttBrokerStats(BaseModel):
    config_id: str
    name: str
    type: str
    status: str = Field(description="connected | disconnected | error")
    last_error: str | None = None
    messages_published: int = 0
    publish_failures: int = 0
    reconnects: int = 0
    queued: int = Field(
        default=0, description="Packets waiting to be sent while the broker cannot be reached"
    )
    queue_dropped: int = Field(
        default=0, description="Oldest waiting packets dropped because the queue was full"
    )


class StatisticsResponse(BaseModel):
    busiest_channels_24h: list[BusyChannel]
    contact_count: int
    repeater_count: int
    channel_count: int
    total_packets: int
    decrypted_packets: int
    undecrypted_packets: int
    total_dms: int
    total_channel_messages: int
    total_outgoing: int
    contacts_heard: ContactActivityCounts
    repeaters_heard: ContactActivityCounts
    known_channels_active: ContactActivityCounts
    path_hash_width_24h: PathHashWidthStats
    region_scope_24h: RegionScopeStats
    packets_per_hour_72h: list[PacketsPerHourBucket]
    noise_floor_24h: NoiseFloorHistoryStats
    mqtt_brokers: list[MqttBrokerStats] = Field(default_factory=list)


class TelemetryHistoryEntry(BaseModel):
    timestamp: int
    data: dict


class DeviceConfigHistoryEntry(BaseModel):
    """One stored repeater or room pane snapshot (plan 14 ``device_config_history``)."""

    kind: Literal["node_info", "radio_settings", "advert_intervals", "owner_info", "regions", "acl"]
    timestamp: int
    data: dict


TelemetrySource = Literal["repeater", "contact", "snmp"]


class LatestTelemetryEntry(BaseModel):
    """Compact latest-telemetry snapshot for the map overlay (battery + temperature).

    Each field comes from the newest reading that has it. ``timestamp`` and
    ``source`` describe the battery reading when there is one, else the
    temperature reading, else the chip temperature.
    """

    timestamp: int = Field(description="Unix timestamp of the reading described by source")
    battery_volts: float | None = Field(default=None, description="Battery voltage in volts")
    temperature: float | None = Field(
        default=None, description="Temperature in degrees C from the LPP sensors, if present"
    )
    temperature_at: int | None = Field(default=None, description="Time of that LPP temperature")
    mcu_temperature: float | None = Field(
        default=None, description="Chip temperature in degrees C from SNMP (not an outside sensor)"
    )
    mcu_temperature_at: int | None = Field(default=None, description="Time of that chip reading")
    source: TelemetrySource = Field(
        description="Where that reading came from: RF repeater status, contact LPP, or SNMP"
    )


RadioIdentityStatus = Literal["pending", "confirmed"]
RadioIdentityPendingReason = Literal["new_key", "legacy_history"]


class RadioIdentity(BaseModel):
    """A radio that has fed this install (plan 18 ``radio_identities``)."""

    id: int
    public_key: str = Field(description="Full 64-hex public key, lowercase")
    name: str | None = Field(default=None, description="Radio name at its latest connect")
    notes: str | None = Field(default=None, description="User note")
    first_connected: int
    last_connected: int
    status: RadioIdentityStatus = Field(
        description="pending until the user answers the connect-time question"
    )
    pending_reason: RadioIdentityPendingReason | None = Field(
        default=None,
        description="new_key: unknown radio after an earlier one; "
        "legacy_history: history recorded before radio tracking may belong to it",
    )
    replaced_by: int | None = Field(
        default=None, description="Id of the radio that replaced this one"
    )
    carry_stats: bool = Field(
        default=False, description="The replacing radio's charts include this radio's samples"
    )
    carry_owned: bool = Field(
        default=False, description="Nodes owned by this radio count as owned by its replacement"
    )
    is_active: bool = Field(default=False, description="Most recently connected radio")


# ---- Buddies made in the character editor ---------------------------------

MADE_BUDDY_MAX = 24
MADE_BUDDY_NAME_MAX = 24
MADE_BUDDY_CODE_MAX = 2400
_MADE_BUDDY_CODE = re.compile(r"^ev1\.[A-Za-z0-9_-]+$")
_MADE_BUDDY_BASE = re.compile(r"^[a-z][a-z0-9-]{0,23}$")
_MADE_BUDDY_OPTION = re.compile(r"^[A-Za-z]{1,24}$")
_MADE_BUDDY_TEXT = re.compile(r"^[\x20-\x7e]*$")
MADE_BUDDY_OPTIONS_MAX = 40
MADE_BUDDY_VALUE_MAX = 16


def check_made_buddy_code(code: str) -> None:
    """Raise ValueError unless ``code`` is a buddy share code that holds typed values only.

    The code is ``ev1.`` plus base64url of a small JSON object: ``b`` (the
    character it starts from), ``n`` (name), ``o`` (option name to value) and
    optionally ``p`` (screen prompt) and ``w`` (large word). Every value must be
    a short plain text or a colour number. Anything else is refused: nested
    data, long text, text outside printable ASCII, unknown fields. So a stored
    buddy cannot carry script, markup of any size or an address worth fetching.
    Which option names and values exist is the frontend's knowledge: it replaces
    one it does not know by the base character's when it reads a code.
    """
    if len(code) > MADE_BUDDY_CODE_MAX or not _MADE_BUDDY_CODE.match(code):
        raise ValueError("code is not a buddy code")
    payload = code[4:]
    try:
        raw = base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4))
        data = json.loads(raw.decode("utf-8"))
    except (ValueError, UnicodeDecodeError) as exc:
        raise ValueError("code is not a buddy code") from exc
    if not isinstance(data, dict) or not set(data) <= {"b", "n", "o", "p", "w"}:
        raise ValueError("code has fields a buddy does not have")
    base = data.get("b")
    if not isinstance(base, str) or not _MADE_BUDDY_BASE.match(base):
        raise ValueError("code names no character to start from")
    name = data.get("n", "")
    if not isinstance(name, str) or len(name) > MADE_BUDDY_NAME_MAX or not name.isprintable():
        raise ValueError("code holds a name that is too long or not printable")
    for key, limit in (("p", 3), ("w", 7)):
        text = data.get(key, "")
        if not isinstance(text, str) or len(text) > limit or not _MADE_BUDDY_TEXT.match(text):
            raise ValueError(f"code field {key} must be plain text of at most {limit} characters")
    options = data.get("o", {})
    if not isinstance(options, dict) or len(options) > MADE_BUDDY_OPTIONS_MAX:
        raise ValueError("code options must be a small object")
    for key, value in options.items():
        if not _MADE_BUDDY_OPTION.match(key):
            raise ValueError("code has an option name that is not letters only")
        if isinstance(value, bool):
            raise ValueError(f"code option {key} must be text or a colour number")
        if isinstance(value, int):
            if not 0 <= value <= 0xFFFFFF:
                raise ValueError(f"code option {key} is not a colour number")
        elif isinstance(value, str):
            if len(value) > MADE_BUDDY_VALUE_MAX or not _MADE_BUDDY_TEXT.match(value):
                raise ValueError(f"code option {key} must be short plain text")
        else:
            raise ValueError(f"code option {key} must be text or a colour number")


class MadeBuddy(BaseModel):
    """A buddy made in the character editor: a name and the editor's share code."""

    id: str
    name: str
    code: str
    updated_at: int


class MadeCockpit(BaseModel):
    """A cockpit saved from the cockpit editor: the cockpit file, rebuilt from checked values.

    ``cockpit`` is None for a stored row that no longer reads as a cockpit
    file: it is listed so it can be deleted.
    """

    id: str
    cockpit: dict[str, Any] | None
    updated_at: int
    revision: int = Field(description="Goes up with every save; a save names the one it changes")


class MadeBuddyWrite(BaseModel):
    """Create or replace a made buddy.

    ``code`` is checked by ``check_made_buddy_code``: typed values only, with
    size limits.
    """

    name: str
    code: str

    @field_validator("name")
    @classmethod
    def _check_name(cls, value: str) -> str:
        name = "".join(ch for ch in value if ch.isprintable()).strip()
        if not name:
            raise ValueError("name must not be empty")
        if len(name) > MADE_BUDDY_NAME_MAX:
            raise ValueError(f"name must be at most {MADE_BUDDY_NAME_MAX} characters")
        return name

    @field_validator("code")
    @classmethod
    def _check_code(cls, value: str) -> str:
        code = value.strip()
        check_made_buddy_code(code)
        return code


# ---- Themes made in the theme editor ---------------------------------------

# How a theme choice names a made theme, next to the ids of the built-in ones.
MADE_THEME_PREFIX = "made:"


class MadeTheme(BaseModel):
    """A theme made in the theme editor or imported (checked by ``theme_documents``)."""

    id: str
    theme: dict[str, Any] | None = Field(
        description="The theme file; null when the stored one does not read as a theme"
    )
    updated_at: int
    revision: int = Field(description="Goes up with every save; a save names the one it changes")
