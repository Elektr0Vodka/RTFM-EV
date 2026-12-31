"""What LAN observers report and how they are set up (see the package docstring).

``LanStatus`` and ``LanConfig`` are the fields kept from a message, checked
strictly: another type or an absurd value refuses the message. Fields that are
not listed are dropped, on purpose for the owner text, the owner key and the
position in the settings report. The names are those of the DMC observer firmware
(``MQTTPayloadBuilder.cpp``, ``MQTTMessageBuilder.cpp``).
"""

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationInfo, computed_field, field_validator

from app.outbound_guard import DataSource

Text = Annotated[str, Field(max_length=100)]
Count = Annotated[int, Field(ge=0, le=2**32)]
Byte = Annotated[int, Field(ge=0, le=255)]
Small = Annotated[int, Field(ge=0, le=65535)]
Name = Annotated[str, Field(min_length=1, max_length=64)]
PublicKey = Annotated[str, Field(pattern=r"^[0-9a-f]{64}$")]
Color = Annotated[str, Field(pattern=r"^#[0-9a-f]{6}$")]

# ── reported by a node ──────────────────────────────────────────────────


class _Reported(BaseModel):
    model_config = ConfigDict(strict=True, extra="ignore")

    # For ``check_outbound``, also in what ``model_dump`` gives. A message cannot say it.
    @computed_field
    @property
    def data_source(self) -> Literal[DataSource.LAN_OBSERVER]:
        return DataSource.LAN_OBSERVER


class LanStatus(_Reported):
    status: Text | None = None
    model: Text | None = None
    firmware_version: Text | None = None
    client_version: Text | None = None
    radio: Text | None = None
    role: Text | None = None
    repeat: Text | None = None
    battery_mv: Count | None = None
    uptime_secs: Count | None = None
    noise_floor: Annotated[int, Field(ge=-200, le=50)] | None = None
    tx_air_secs: Count | None = None
    rx_air_secs: Count | None = None
    packets_sent: Count | None = None
    packets_received: Count | None = None
    recv_errors: Count | None = None
    errors: Count | None = None
    queue_len: Count | None = None
    mqtt_slots_up: Count | None = None
    mqtt_slots_total: Count | None = None


class LanConfigRadio(_Reported):
    freq: Annotated[float, Field(ge=0, le=10_000)] | None = None
    bw: Annotated[float, Field(ge=0, le=10_000)] | None = None
    sf: Byte | None = None
    cr: Byte | None = None
    tx_power: Annotated[int, Field(ge=-128, le=127)] | None = None


class LanConfigRepeat(_Reported):
    disable_fwd: Byte | None = None
    flood_max: Byte | None = None


class LanConfigMqtt(_Reported):
    status: Byte | None = None
    packets: Byte | None = None
    raw: Byte | None = None
    # 0 off, 1 on, 2 only the node's own adverts
    tx: Byte | None = None
    rx: Byte | None = None
    status_interval: Count | None = None  # ms
    filter_interval: Count | None = None  # ms, also the interval of this report
    iata: Annotated[str, Field(max_length=16)] | None = None
    slot_presets: Annotated[list[Annotated[str, Field(max_length=64)]], Field(max_length=16)] = []
    # bit mask of packet types per slot, 0xFFFF = all
    slot_filters: Annotated[list[Count], Field(max_length=16)] = []


class LanConfig(_Reported):
    node_name: Text | None = None
    advert_interval: Count | None = None  # minutes
    flood_advert_interval: Count | None = None  # hours
    radio: LanConfigRadio = LanConfigRadio()
    repeat: LanConfigRepeat = LanConfigRepeat()
    mqtt: LanConfigMqtt = LanConfigMqtt()


class LanNeighbour(_Reported):
    """A repeater the observer hears directly, as its own table has it."""

    pubkey: PublicKey
    snr: Annotated[float, Field(ge=-100, le=100)] | None = None
    heard_secs_ago: Count | None = None  # None: the observer does not know

    @field_validator("pubkey", mode="before")
    @classmethod
    def _lower(cls, value: object) -> object:
        return value.lower() if isinstance(value, str) else value


class LanNeighbours(_Reported):
    neighbors: Annotated[list[LanNeighbour], Field(max_length=255)]


class LanFilterTotals(_Reported):
    """Packets per rule of the packet filter, since the observer started or its statistics
    were cleared. None: it did not report this one, which is not the same as 0."""

    hops: Count | None = None
    rate: Count | None = None
    channel: Count | None = None
    hash: Count | None = None
    malformed: Count | None = None
    advert: Count | None = None
    path: Count | None = None
    sender: Count | None = None
    text: Count | None = None
    age: Count | None = None
    snr: Count | None = None
    # Kept from the sender and text rules by an exception: relayed, so not a drop.
    allow: Count | None = None
    loop: Count | None = None
    whitelist: Count | None = None
    unscoped: Count | None = None
    multipart: Count | None = None
    advert_time: Count | None = None
    flow: Count | None = None
    key: Count | None = None
    sweep: Count | None = None
    dead: Count | None = None
    forged: Count | None = None  # channel traffic only
    air_gate: Count | None = None
    forged_dm: Count | None = None  # direct messages, by the same rule

    def dropped(self) -> int | None:
        """All drops that were reported, together."""
        counts = [getattr(self, name) for name in type(self).model_fields if name != "allow"]
        drops = [count for count in counts if count is not None]
        return sum(drops) if drops else None

    def reported(self) -> int:
        """Which counters ``dropped`` adds up, a bit each: totals of other counters do not
        compare. The bits are stored, so a new counter goes at the end of the fields."""
        return sum(
            1 << bit
            for bit, name in enumerate(type(self).model_fields)
            if name != "allow" and getattr(self, name) is not None
        )


class LanFilterForged(_Reported):
    """The rule for made-up hops. The hashes on its list are never published."""

    listed: Small | None = None  # 0: the rule does nothing
    run: Small | None = None  # how many of the first hops must all be listed
    dm: bool | None = None  # direct messages too; None: firmware without the option


class LanFilterRules(_Reported):
    """How many sender and text rules there are. All None: firmware that does not say."""

    senders: Small | None = None
    senders_max: Small | None = None  # as many as that board holds
    texts: Small | None = None
    texts_max: Small | None = None
    cut: Count | None = None  # messages for which not every pattern could be tried


class LanFilterAirGate(_Reported):
    enabled: bool | None = None
    limit: Annotated[float, Field(ge=0, le=100)] | None = None  # percent of an hour
    # Ours (``messages.read_filter``): True when the observer said it has no limit, None
    # when it said nothing about one.
    no_limit: bool | None = None
    over: Small | None = None  # neighbours at the limit now, counted with the gate off too


class LanFilter(_Reported):
    """The packet filter of a repeater. Its patterns, names, channels, paths and keys are in
    the message too; they are dropped here, on purpose."""

    enabled: bool | None = None
    # The counters then say what would have been dropped, and nothing was.
    dryrun: bool | None = None
    uptime_secs: Count | None = None
    boot_id: Count | None = None  # another one: the observer restarted
    air_ms: Count | None = None  # estimated send time the drops saved
    totals: LanFilterTotals
    forged: LanFilterForged = LanFilterForged()
    rules: LanFilterRules = LanFilterRules()
    air_gate: LanFilterAirGate = LanFilterAirGate()


# ── API ─────────────────────────────────────────────────────────────────


class LanItem(BaseModel):
    """Anything that comes from an observer names its source, also in the browser.

    The field is the one ``app.outbound_guard`` checks at every way out.
    """

    data_source: Literal[DataSource.LAN_OBSERVER] = DataSource.LAN_OBSERVER


class _BrokerFields(BaseModel):
    enabled: bool = False
    broker_host: Annotated[str, Field(max_length=253)] = ""
    broker_port: Annotated[int, Field(ge=1, le=65535)] = 1883
    transport: Literal["tcp", "websockets"] = "tcp"
    websocket_path: Annotated[str, Field(max_length=200)] = "/mqtt"
    username: Annotated[str, Field(max_length=200)] = ""
    use_tls: bool = False
    tls_insecure: bool = False
    topic_prefix: Annotated[str, Field(max_length=100)] = "meshcore"
    history_days: Annotated[int, Field(ge=1, le=90)] = 7
    # The packet filter statistics of the observers; on its own, without ``read_packets``.
    read_filter: bool = False
    read_packets: bool = False
    packet_days: Annotated[int, Field(ge=1, le=30)] = 3
    packet_max_rows: Annotated[int, Field(ge=1000, le=1_000_000)] = 100_000
    # Pages can look through an observer; needs ``read_packets``.
    viewpoints: bool = False
    # What a user may do with something only an observer heard, each asking once more.
    # The app itself never does any of it.
    add_contacts: bool = False
    reply: bool = False


class LanObserverSettings(_BrokerFields):
    """The stored settings as the API returns them: without the password."""

    password_set: bool = False


class LanObserverSettingsUpdate(_BrokerFields):
    # A blank address is checked too, against ``enabled``. Not in a model validator:
    # its error would carry the whole input, password included, into the answer.
    model_config = ConfigDict(extra="forbid", validate_default=True)

    password: Annotated[str, Field(max_length=500)] | None = Field(
        default=None,
        description=(
            "Left out or null keeps the stored password, but only for the same broker "
            "with no less protection. Empty removes it."
        ),
    )

    @field_validator("broker_host", "username")
    @classmethod
    def _trim(cls, value: str) -> str:
        return value.strip()

    @field_validator("broker_host")
    @classmethod
    def _plain_host(cls, value: str, info: ValidationInfo) -> str:
        if not value and info.data.get("enabled"):
            raise ValueError("a broker address is needed to turn this on")
        if any(c.isspace() or c in "/@?#" for c in value):
            raise ValueError("give the host name or address only, without mqtt:// or a path")
        return value

    @field_validator("topic_prefix")
    @classmethod
    def _prefix(cls, value: str) -> str:
        value = value.strip().strip("/")
        if not value or any(c in "+#" or ord(c) < 32 for c in value):
            raise ValueError("the topic prefix must not be empty or contain + or #")
        return value

    @field_validator("websocket_path")
    @classmethod
    def _path(cls, value: str) -> str:
        value = value.strip()
        if any(c.isspace() for c in value):
            raise ValueError("the WebSocket path must not contain spaces")
        return value if value.startswith("/") else f"/{value}"


class LanObserverCreate(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    public_key: PublicKey
    name: Name
    color: Color | None = None
    enabled: bool = True

    @field_validator("public_key", "color", mode="before")
    @classmethod
    def _lower(cls, value: object) -> object:
        return value.strip().lower() if isinstance(value, str) else value


class LanObserverUpdate(BaseModel):
    """Only what is sent changes; ``color: null`` removes the colour."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    name: Name = ""
    color: Color | None = None
    enabled: bool = True

    @field_validator("color", mode="before")
    @classmethod
    def _lower(cls, value: object) -> object:
        return value.lower() if isinstance(value, str) else value


class LanStatusSnapshot(LanItem):
    received_at: int
    reported_at: int | None = None
    data: LanStatus


class LanConfigSnapshot(LanItem):
    received_at: int
    reported_at: int | None = None
    data: LanConfig


class LanFilterSnapshot(LanItem):
    received_at: int
    reported_at: int | None = None
    data: LanFilter


class LanObserver(LanItem):
    public_key: str
    name: str
    color: str | None = None
    enabled: bool = True
    # The key of the radio RTFM-EV itself uses: listed, but never read.
    own_radio: bool = False
    created_at: int
    last_seen: int | None = None
    reported_name: str | None = None
    status: LanStatusSnapshot | None = None
    config: LanConfigSnapshot | None = None
    filter: LanFilterSnapshot | None = None
    # Since RTFM-EV started.
    accepted: int = 0
    # The part of ``accepted`` that were packets, repeats included.
    packets: int = 0
    rejected: dict[str, int] = {}


class LanUnlistedNode(LanItem):
    """A node seen on the broker that is not on the list; only its key is read."""

    public_key: str
    last_seen: int


class LanObserverLink(BaseModel):
    state: Literal["off", "connecting", "connected", "error"] = "off"
    error: str | None = None
    # "event_loop": MQTT cannot run on this server's event loop (Windows).
    error_code: str | None = None
    since: int | None = None
    last_message_at: int | None = None


class LanObserverOverview(LanItem):
    settings: LanObserverSettings
    link: LanObserverLink
    observers: list[LanObserver]
    unlisted: list[LanUnlistedNode]
    # Of the radio RTFM-EV itself uses, also while it is not connected.
    own_keys: list[str]
    # Messages that belong to no listed observer, and those the queue had no room for.
    ignored: dict[str, int]
    # Attempts to send LAN data out that the guard stopped: always empty, or a bug.
    refusals: dict[str, int]


class LanStatusSample(LanItem):
    received_at: int
    battery_mv: int | None = None
    noise_floor: int | None = None
    tx_air_secs: int | None = None
    rx_air_secs: int | None = None


class LanFilterRate(LanItem):
    """Drops per hour in one stretch of time; null when not reported, never 0."""

    bucket: int = Field(description="Start of the bucket; ``after`` asks again from there on")
    start: int = Field(
        description="From here to ``time`` it counts; later than the ``time`` before it when "
        "something in between could not be compared"
    )
    time: int
    reset: int | None = Field(
        default=None,
        description="When the counters last started over, up to `time`, as far as this answer "
        "goes back: a restart or cleared statistics",
    )
    switched: int | None = Field(
        default=None,
        description="When the dry run was last seen to begin or end with drops around it, up to "
        "`time`, as far as this answer goes back: they are in no `dropped`, for they can be "
        "from either side",
    )
    dry_run: bool | None = Field(
        default=None, description="True: this would have been dropped, and nothing was"
    )
    dropped: float | None = Field(default=None, description="All rules together")
    forged: float | None = Field(default=None, description="Made-up hops, channel traffic only")
    forged_dm: float | None = Field(default=None, description="Made-up hops, direct messages")
    air_gate: float | None = None


class LanPacket(LanItem):
    """One packet as one observer reported it: heard (``rx``) or sent (``tx``)."""

    id: int
    public_key: str
    hash: str = Field(description="SHA-256 of the packet's identity, as for our own packets")
    direction: Literal["rx", "tx"]
    data: str = Field(description="The frame as this observer reported it, hex")
    snr: float | None = None
    rssi: int | None = None
    score: int | None = None
    freq_error: int | None = Field(
        default=None,
        description="Hz, the observer's own frequency minus that of the transmitter. Only "
        "values of the same observer compare; null when it did not measure it",
    )
    received_at: int = Field(description="When the report reached us")
    reported_at: int | None = Field(
        default=None, description="The observer's clock when it made the report"
    )


class LanPacketPage(LanItem):
    packets: list[LanPacket] = Field(description="Newest first")
    next_cursor: int | None = Field(description="``before_id`` for the next page; null at the end")


class LanPacketLookup(BaseModel):
    data: str = Field(pattern=r"^([0-9a-fA-F]{2}){1,255}$", description="A frame, hex")


class LanTrafficCell(LanItem):
    """Packets of one kind in one bucket; names as in ``GET /packets/type-traffic``."""

    bucket: int
    payload_type: str
    route_type: str
    hash_size: int
    # Not `count`, as in our own report: the two must not fit in each other's place.
    packets: int


class LanTraffic(LanItem):
    """Packets that observers heard, counted per hour. What they sent is not in it."""

    start_ts: int = Field(description="Start of the hour that holds the asked start")
    end_ts: int
    bucket_seconds: int
    bucket_count: int
    total_packets: int = Field(description="Different packets, however many observers heard them")
    receptions: dict[str, int] = Field(
        description="Reports per observer, repeats over another path included. Empty for ``extra``"
    )
    filling: bool = Field(description="Packets stored earlier are still being counted")
    counted_from: int | None = Field(
        description="The first hour these observers have counts for, also when before the start"
    )
    unknown: int = Field(
        description="Packets left out of ``extra``, because our own radio may have had them: "
        "its packets of those hours are no longer all stored"
    )
    known_from: int | None = Field(description="From here on ``extra`` leaves out none of those")
    cells: list[LanTrafficCell]


class LanNode(LanItem):
    """A node as one observer heard it, from its adverts. Not a contact, on purpose."""

    observer: str
    node_key: str
    name: str | None = None
    role: int
    lat: float | None = None
    lon: float | None = None
    advert_at: int = Field(description="The node's own clock in its last advert")
    clock_offset: int = Field(description="That clock minus ours when the advert came in")
    hops: int | None = Field(
        default=None, description="Fewest relays of the last advert; null for the observer itself"
    )
    snr: float | None = Field(default=None, description="Of the last relay, or of the node itself")
    rssi: int | None = None
    first_seen: int
    last_seen: int
    reports: int


class LanNodes(LanItem):
    nodes: list[LanNode]
    more: bool = Field(description="There are more than fit in one answer; the last heard are here")
    filling: bool = Field(description="Packets stored earlier are still being read")


class LanLink(LanItem):
    """One link in what one observer reported, in the direction it was used."""

    observer: str
    kind: Literal["path", "heard", "neighbour"] = Field(
        description="Two hops in a path, the last hop to the observer, or its neighbour report"
    )
    from_id: str = Field(description="A whole key, or the first 1 to 3 bytes of one")
    to_id: str
    snr: float | None = Field(default=None, description="As the observer measured it")
    rssi: int | None = None
    first_seen: int
    last_seen: int
    reports: int


class LanLinks(LanItem):
    links: list[LanLink]
    more: bool = Field(description="More than fit in one answer; the most reported are here")
    filling: bool


class LanMessageReport(LanItem):
    """One observer that heard a message."""

    observer: str
    received_at: int
    hops: int | None  # None: not a flood packet
    snr: float | None
    rssi: int | None


class LanMessage(LanItem):
    """A channel message. Everything in it is what a stranger typed: plain text only."""

    hash: str
    channel_key: str
    sender: str | None
    text: str
    sent_at: int  # by the sender's clock
    received_at: int  # the first report
    own_radio: bool
    reports: list[LanMessageReport]


class LanMessages(LanItem):
    messages: list[LanMessage]
    more: bool
    # Stored packets are still being read.
    filling: bool


class _FromPackets(LanItem):
    """An answer worked out from the stored packets, which go back less far than the rest."""

    since: int = Field(description="From here on every stored report is in it")


class LanAdvertCount(LanItem):
    """Adverts of one node, each counted once however many reports there are of it."""

    node_key: str
    observers: list[str] = Field(description="All that heard an advert of it, counted or not")
    adverts: int
    direct: int = Field(description="Of those, heard from the node itself")
    first_seen: int
    last_seen: int
    hops: int = Field(description="Fewest relays of any")
    hash_size: int | None = Field(description="Bytes per hop in the paths; null without one")


class LanAdvertHeard(LanItem):
    node_key: str
    observers: list[str]


class LanAdverts(_FromPackets):
    nodes: list[LanAdvertCount] = Field(description="The most adverts first")
    more: bool = Field(description="More nodes than fit in one answer")
    unknown: int = Field(
        description="Adverts left out of ``extra``, because our own radio may have had them"
    )
    also_heard: list[LanAdvertHeard] = Field(
        description="Who heard the nodes without a count here: our own radio had their adverts too"
    )
    filling: bool


class LanRelayFrequency(LanItem):
    """How far one relay was beside the frequency of one observer, in Hz, over all receptions
    that say so. The sign is that of ``LanPacket.freq_error``."""

    measured: int
    median: float
    low: int
    high: int


class LanRelay(LanItem):
    """What one relay delivered to one observer."""

    observer: str
    relay_id: str | None = Field(
        description="First bytes of the relay's key; null when the sender itself was heard"
    )
    receptions: int
    packets: int
    first_arrivals: int = Field(description="Packets of which this copy came first")
    only_way: int = Field(description="Packets this observer heard over this relay alone")
    measured: int = Field(description="Receptions with an SNR, the weight of the average")
    best_snr: float | None
    avg_snr: float | None
    best_rssi: int | None
    frequency: LanRelayFrequency | None = Field(
        description="Null when not measured, and for what came from the senders themselves: "
        "those are many transmitters together"
    )
    last_seen: int


class LanRelayCopy(LanItem):
    observer: str
    relay_id: str | None
    snr: float | None
    rssi: int | None
    received_at: int


class LanRelayPacket(LanItem):
    hash: str
    payload_type: str
    first_seen: int
    reports: int = Field(description="All of them; ``copies`` has the first ones")
    copies: list[LanRelayCopy] = Field(description="The first to arrive first")


class LanRelays(_FromPackets):
    relays: list[LanRelay] = Field(description="The most receptions first")
    packets: list[LanRelayPacket] = Field(
        description="The newest packets with more than one report"
    )


class LanLinkReport(LanItem):
    """One packet that went over a link, as one observer reported it."""

    observer: str
    hash: str
    payload_type: str
    kind: Literal["path", "heard"]
    from_id: str
    to_id: str
    snr: float | None
    rssi: int | None
    received_at: int


class LanLinkHistory(_FromPackets):
    links: list[LanLink] = Field(description="The totals, per observer, kind and direction")
    packets: list[LanLinkReport] = Field(description="The newest first")
    filling: bool
