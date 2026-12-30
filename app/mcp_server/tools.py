"""The tools an AI client can call. All read stored data; none can send.

Imports of the radio (or of a router that pulls it in) are not allowed here:
``tests/test_mcp_access.py`` checks it.
"""

import hashlib
import re
import time
from collections.abc import Callable
from typing import Annotated, Literal

from mcp.server.mcpserver.exceptions import ToolError
from pydantic import Field

from app.channel_constants import is_public_channel_key
from app.mcp_server import queries
from app.mcp_server.views import (
    AlertList,
    AlertView,
    BatteryView,
    ChannelList,
    ChannelView,
    MeshHealthView,
    MessageList,
    MessageView,
    NodeDetail,
    NodeList,
    NodeView,
    NoisyNode,
    StatusView,
    TelemetryPoint,
    TelemetryView,
    channel_ref,
    clean_name,
    clean_text,
    iso,
    shown_channel_text,
)
from app.models import CONTACT_TYPE_REPEATER, Channel, Contact
from app.reaction_payloads import channel_sender
from app.repository import (
    AppSettingsRepository,
    ChannelRepository,
    ContactAdvertPathRepository,
    ContactRepository,
    MessageRepository,
    RepeaterTelemetryRepository,
)
from app.repository.contact_telemetry import ContactTelemetryRepository
from app.repository.node_watch import NodeWatchRepository
from app.repository.route_watch import RouteWatchRepository
from app.services.mesh_health import build_mesh_health
from app.version_info import get_app_build_info

MAX_POINTS = 200
MAX_CANDIDATES = 10
NOISY_NODES = 20
_KINDS = {0: "unknown", 1: "client", 2: "repeater", 3: "room", 4: "sensor"}
_KIND_TYPES = {name: number for number, name in _KINDS.items()}

Kind = Literal["client", "repeater", "room", "sensor", "unknown"]
Limit = Annotated[int, Field(ge=1, le=100)]
Hours = Annotated[int, Field(ge=1, le=168)]
QuietHours = Annotated[int, Field(ge=1, le=2160)]
SeenDays = Annotated[int, Field(ge=1, le=90)]
Query = Annotated[str, Field(max_length=200)]


# --- Channels ---------------------------------------------------------------


def is_open_channel(channel: Channel) -> bool:
    """Public, or a hashtag channel anyone can join.

    ``is_hashtag`` is not enough: it only says the name starts with '#', which a
    private channel with its own secret can have too. The key must follow from
    the name.
    """
    if is_public_channel_key(channel.key):
        return True
    if not channel.name.startswith("#"):
        return False
    return any(
        hashlib.sha256(name.encode()).hexdigest()[:32] == channel.key.lower()
        for name in (channel.name, channel.name.lower())
    )


async def allowed_channels(include_private: bool) -> list[Channel]:
    channels = await ChannelRepository.get_all()
    return [c for c in channels if include_private or is_open_channel(c)]


def resolve_channel(ref_or_name: str, allowed: list[Channel]) -> Channel:
    wanted = ref_or_name.strip()
    by_ref = [c for c in allowed if channel_ref(c.key) == wanted.lower()]
    if len(by_ref) == 1:
        return by_ref[0]
    # "#Test" and "#test" are different channels: the exact name goes first.
    for name in (wanted, f"#{wanted}"):
        same = [c for c in allowed if c.name == name]
        if len(same) == 1:
            return same[0]
    names = {wanted.casefold(), f"#{wanted}".casefold()}
    exact = [c for c in allowed if c.name.casefold() == wanted.casefold()]
    found = exact or [c for c in allowed if c.name.casefold() in names]
    if len(found) == 1:
        return found[0]
    if found:
        refs = ", ".join(channel_ref(c.key) for c in found)
        raise ToolError(f"Several channels have that name. Use one of these channel_refs: {refs}")
    raise ToolError("Unknown channel. list_channels shows the channels you can search.")


async def list_channels(include_private: bool) -> ChannelList:
    channels = await allowed_channels(include_private)
    times = await queries.channel_message_times([c.key for c in channels])
    return ChannelList(
        channels=[
            ChannelView(
                name=clean_text(c.name, 100),
                channel_ref=channel_ref(c.key),
                is_private=not is_open_channel(c),
                last_message_at=iso(times[c.key][1]) if c.key in times else None,
            )
            for c in channels
        ]
    )


def _hops(paths_json: str | None) -> int | None:
    paths = MessageRepository._parse_paths(paths_json) or []
    counts = [p.path_len if p.path_len is not None else len(p.path) // 2 for p in paths]
    return min(counts) if counts else None


async def search_messages(
    include_private: bool,
    channel: str | None,
    text: str | None,
    sender: str | None,
    hours: int,
    limit: int,
) -> MessageList:
    allowed = await allowed_channels(include_private)
    chosen = [resolve_channel(channel, allowed)] if channel else allowed
    by_key = {c.key.upper(): c for c in chosen}
    rows = await queries.search_channel_messages(
        channel_keys=list(by_key),
        text=text,
        sender=sender,
        since=int(time.time()) - hours * 3600,
        limit=limit + 1,
    )
    return MessageList(
        messages=[
            MessageView(
                id=row["id"],
                channel=clean_text(by_key[row["conversation_key"].upper()].name, 100),
                channel_ref=channel_ref(row["conversation_key"]),
                sender=clean_name(row["sender_name"] or channel_sender(row["text"])),
                text=shown_channel_text(row["text"]),
                received_at=iso(row["received_at"]) or "",
                outgoing=bool(row["outgoing"]),
                hops=None if row["outgoing"] else _hops(row["paths"]),
            )
            for row in rows[:limit]
        ],
        more=len(rows) > limit,
    )


async def get_status(include_private: bool, radio_connected: Callable[[], bool]) -> StatusView:
    channels = await allowed_channels(include_private)
    times = (await queries.channel_message_times([c.key for c in channels])).values()
    return StatusView(
        radio_connected=radio_connected(),
        server_time=iso(int(time.time())) or "",
        app_version=get_app_build_info().version,
        contacts=await queries.count_contacts(),
        searchable_channels=len(channels),
        oldest_channel_message_at=iso(min((t[0] for t in times), default=None)),
        newest_channel_message_at=iso(max((t[1] for t in times), default=None)),
    )


# --- Nodes ------------------------------------------------------------------


def _node_fields(contact: Contact) -> dict:
    # No position is stored as 0,0 by some firmware.
    placed = bool(contact.lat or contact.lon)
    return {
        "public_key": contact.public_key,
        # Not the nickname: that is the owner's own note.
        "name": clean_name(contact.name),
        "kind": _KINDS.get(contact.type, "unknown"),
        # The same value Node watch uses: this server's receive time. The
        # advert's own time can come from a wrong clock.
        "last_heard": iso(contact.last_seen),
        "latitude": contact.lat if placed else None,
        "longitude": contact.lon if placed else None,
    }


async def resolve_node(ref: str) -> Contact:
    """By full key, key prefix (8 or more digits) or exact name."""
    wanted = ref.strip()
    found: list[Contact] = []
    if re.fullmatch(r"[0-9a-fA-F]{8,64}", wanted):
        exact = await ContactRepository.get_by_key(wanted.lower())
        found = (
            [exact] if exact else await queries.contacts_by_key_prefix(wanted, MAX_CANDIDATES + 1)
        )
    if not found and wanted:
        found, _ = await queries.find_contacts(query=wanted, exact=True, limit=MAX_CANDIDATES + 1)
    if len(found) == 1:
        return found[0]
    if found:
        listed = "; ".join(
            f"{clean_name(c.name) or 'no name'} ({c.public_key[:12]})"
            for c in found[:MAX_CANDIDATES]
        )
        raise ToolError(f"Several nodes match. Call again with one of these key prefixes: {listed}")
    raise ToolError("Unknown node. find_nodes searches by part of a name.")


async def find_nodes(query: str | None, kind: str | None, limit: int) -> NodeList:
    contacts, total = await queries.find_contacts(
        query=(query or "").strip() or None,
        kind=_KIND_TYPES[kind] if kind else None,
        limit=limit,
    )
    return NodeList(nodes=[NodeView(**_node_fields(c)) for c in contacts], total=total)


def _format_path(path: str, hops: int) -> str:
    if not path or hops <= 0:
        return "direct"
    size = max(2, len(path) // hops)
    return " > ".join(path[i : i + size] for i in range(0, len(path), size))


def _telemetry_values(data: dict) -> dict[str, float]:
    """The plain numbers of a stored reading. A GPS reading is not a number and stays out."""
    out = {
        key: float(value)
        for key, value in data.items()
        if isinstance(value, int | float) and not isinstance(value, bool)
    }
    for sensor in data.get("lpp_sensors") or []:
        value = sensor.get("value")
        if isinstance(value, int | float) and not isinstance(value, bool):
            channel = sensor.get("channel")
            name = str(sensor.get("type_name") or "sensor")
            out[f"{name}_{channel}" if channel is not None else name] = float(value)
            if name == "voltage" and "battery_volts" not in out:
                out["battery_volts"] = float(value)
    return out


async def _telemetry(public_key: str, since: int) -> list[tuple[int, dict[str, float]]]:
    rows = await RepeaterTelemetryRepository.get_history(public_key, since)
    rows += await ContactTelemetryRepository.get_history(public_key, since)
    points = [(int(r["timestamp"]), _telemetry_values(r["data"])) for r in rows]
    return sorted((p for p in points if p[1]), key=lambda p: p[0])


def thin_points(
    points: list[tuple[int, dict[str, float]]], most: int = MAX_POINTS
) -> list[tuple[int, dict[str, float]]]:
    """At most ``most`` points, with the first, last, lowest and highest battery kept."""
    if len(points) <= most:
        return points
    keep = {0, len(points) - 1}
    volts = [(p[1]["battery_volts"], i) for i, p in enumerate(points) if "battery_volts" in p[1]]
    if volts:
        keep |= {min(volts)[1], max(volts)[1]}
    room = most - len(keep)
    keep |= {i * len(points) // room for i in range(room)}
    return [points[i] for i in sorted(keep)]


async def get_node(node: str) -> NodeDetail:
    contact = await resolve_node(node)
    key = contact.public_key
    settings = await AppSettingsRepository.get()
    paths = await ContactAdvertPathRepository.get_recent_for_contact(key, limit=5)
    readings = []
    for repository in (RepeaterTelemetryRepository, ContactTelemetryRepository):
        latest = await repository.get_latest(key)
        volts = _telemetry_values(latest["data"]).get("battery_volts") if latest else None
        if latest and volts is not None:
            readings.append((int(latest["timestamp"]), volts))
    battery = max(readings, default=None)
    route = contact.effective_route
    flood = contact.effective_route_source == "flood" or route is None or route.path_len < 0
    return NodeDetail(
        **_node_fields(contact),
        route_source=contact.effective_route_source,
        route_hops=None if flood or route is None else route.path_len,
        recent_paths=[_format_path(p.path, p.path_len) for p in paths],
        battery=BatteryView(volts=battery[1], at=iso(battery[0]) or "") if battery else None,
        tracked=key in settings.tracked_telemetry_repeaters
        or key in settings.tracked_telemetry_contacts,
    )


async def get_node_telemetry(node: str, hours: int) -> TelemetryView:
    contact = await resolve_node(node)
    points = await _telemetry(contact.public_key, int(time.time()) - hours * 3600)
    return TelemetryView(
        public_key=contact.public_key,
        name=_node_fields(contact)["name"],
        points=[TelemetryPoint(at=iso(at) or "", values=v) for at, v in thin_points(points)],
        stored_points=len(points),
    )


async def list_quiet_repeaters(quiet_hours: int, seen_within_days: int) -> NodeList:
    if quiet_hours >= seen_within_days * 24:
        raise ToolError("seen_within_days must cover more time than quiet_hours.")
    now = int(time.time())
    contacts, total = await queries.find_contacts(
        kind=CONTACT_TYPE_REPEATER,
        heard_from=now - seen_within_days * 86400,
        heard_before=now - quiet_hours * 3600,
        limit=100,
    )
    return NodeList(nodes=[NodeView(**_node_fields(c)) for c in contacts], total=total)


# --- Health and alerts ------------------------------------------------------


async def get_mesh_health(hours: int) -> MeshHealthView:
    end = int(time.time())
    health = await build_mesh_health(end - hours * 3600, end)
    levels = {a.public_key: a.level for a in health.alerts}
    noisy = sorted(health.contacts, key=lambda c: c.flood_count, reverse=True)[:NOISY_NODES]
    return MeshHealthView(
        start=iso(health.start_ts) or "",
        end=iso(health.end_ts) or "",
        total_contacts=health.total_contacts,
        high_alert_count=health.high_alert_count,
        medium_alert_count=health.medium_alert_count,
        high_above=health.high_advert_threshold,
        medium_above=health.medium_advert_threshold,
        most_flood_adverts=[
            NoisyNode(
                public_key=c.public_key,
                name=clean_name(c.name),
                flood_adverts=c.flood_count,
                direct_adverts=c.direct_count,
                level=levels.get(c.public_key),
            )
            for c in noisy
        ],
    )


async def list_alerts(limit: int) -> AlertList:
    nodes = await NodeWatchRepository.list_events(limit=limit)
    routes = await RouteWatchRepository.list_events(limit=limit)
    events = [(e, f"node_{e.kind}") for e in nodes] + [(e, f"route_{e.state}") for e in routes]
    events.sort(key=lambda pair: pair[0].fired_at, reverse=True)
    return AlertList(
        alerts=[
            AlertView(
                kind=kind,
                name=clean_name(event.name),
                fired_at=iso(event.fired_at) or "",
                cleared_at=iso(event.cleared_at),
            )
            for event, kind in events[:limit]
        ]
    )
