"""The automatic sources. Each reads this install's own data and returns events.

No source reads message text into an event, and none reads the LAN observer
tables: what LAN observers heard stays on their own screens.
"""

import asyncio
import re
from typing import Any

from app.database import db
from app.decoder import parse_packet
from app.event_sources import spam_site, waves
from app.event_sources.model import Candidate, Level, RunContext, Source
from app.event_sources.texts import text
from app.radio import radio_manager
from app.services.host_repeater_tx import host_repeater_tx
from app.services.spam_guard import spam_guard
from app.services.spam_site_fetch import fetch as fetch_spam_site
from app.version_info import get_app_build_info

HOUR = waves.HOUR
# Changes of one subject this close together are one event.
CHANGE_GAP = 900
_TITLE_MAX = 120
# The CLI ``ver`` reply adds the build date; the owner request does not.
_BUILD_SUFFIX = re.compile(r"\s*\(build\b[^)]*\)\s*$", re.IGNORECASE)
# Field of the radio's self info, its name in the state, and how a value reads.
_RADIO_FIELDS = (
    ("radio_freq", "freq", "{} MHz"),
    ("radio_bw", "bw", "BW {}"),
    ("radio_sf", "sf", "SF {}"),
    ("radio_cr", "cr", "CR {}"),
)


async def _rows(query: str, params: tuple = ()) -> list[Any]:
    async with db.readonly() as conn:
        async with conn.execute(query, params) as cursor:
            return list(await cursor.fetchall())


def _own_radio() -> tuple[str | None, dict[str, Any]]:
    """The connected radio's key and what it reports about itself."""
    mc = radio_manager.meshcore
    info = getattr(mc, "self_info", None) if radio_manager.is_connected else None
    if not isinstance(info, dict) or not info.get("public_key"):
        return None, {}
    return str(info["public_key"]).lower(), info


def _change(ctx: RunContext, key: str, value: Any) -> Any:
    """The value this subject had at the last run, when it differs from ``value``."""
    seen = ctx.state.setdefault("seen", {})
    old = seen.get(key)
    seen[key] = value
    return old if old is not None and old != value else None


def _merged_from(ctx: RunContext, key: str, old: Any) -> tuple[str, Any]:
    """Ref and first value of this subject's change: the previous one's when that
    was less than ``CHANGE_GAP`` ago."""
    open_changes = ctx.state.setdefault("open", {})
    last = open_changes.get(key)
    if last and ctx.now - last["at"] <= CHANGE_GAP:
        last["at"] = ctx.now
        return last["ref"], last["from"]
    ref = f"{key[:16]}:{ctx.now}"
    open_changes[key] = {"ref": ref, "at": ctx.now, "from": old, "start": ctx.now}
    return ref, old


def _ended(ctx: RunContext, key: str) -> tuple[int, int | None]:
    """Start and, when more than one change merged, end of the open change."""
    start = ctx.state["open"][key]["start"]
    return start, (ctx.now if ctx.now > start else None)


async def _own_firmware(ctx: RunContext) -> list[Candidate]:
    """Version of the connected radio, with the commit when its firmware reports one."""
    own, _ = _own_radio()
    version = radio_manager.firmware_version if own else None
    version = _BUILD_SUFFIX.sub("", version).strip() if version else None
    old = _change(ctx, own, version) if own and version else None
    if old is None:
        return []
    return [
        Candidate(
            ref=f"own:{ctx.now}",
            category="firmware",
            title=text("firmware", ctx.lang, old=old, new=version)[:_TITLE_MAX],
            note=text("seen_at", ctx.lang),
            starts_at=ctx.now,
            subject_type="radio",
            subject_key=own,
        )
    ]


async def _firmware(ctx: RunContext) -> list[Candidate]:
    """Versions of nodes, from their stored pane reads."""
    # Only the nodes with a read since the last run; a run after switching on, and
    # the preview, have no mark yet and read them all.
    newest = (await _rows("SELECT COALESCE(MAX(id), 0) AS id FROM device_config_history"))[0]["id"]
    rows = await _rows(
        "SELECT public_key, timestamp, json_extract(data, '$.firmware_version') AS version "
        "FROM device_config_history WHERE kind IN ('owner_info', 'radio_settings') "
        "AND version IS NOT NULL AND public_key IN "
        "(SELECT public_key FROM device_config_history WHERE id > ?) "
        "ORDER BY public_key, timestamp, id",
        (ctx.state.get("history_id", 0),),
    )
    ctx.state["history_id"] = newest
    found: list[Candidate] = []
    last: dict[str, str] = {}
    for row in rows:
        key, version = row["public_key"], _BUILD_SUFFIX.sub("", str(row["version"])).strip()
        if not version:
            continue
        old = last.get(key)
        last[key] = version
        if old is not None and old != version:
            found.append(
                Candidate(
                    ref=f"{key[:16]}:{row['timestamp']}",
                    category="firmware",
                    title=text("firmware", ctx.lang, old=old, new=version)[:_TITLE_MAX],
                    note=text("seen_at", ctx.lang),
                    starts_at=row["timestamp"],
                    subject_type="contact",
                    subject_key=key,
                )
            )
    return found


async def _radio_settings(ctx: RunContext) -> list[Candidate]:
    own, info = _own_radio()
    values = {name: info.get(field) for field, name, _ in _RADIO_FIELDS}
    if own is None or any(value is None for value in values.values()):
        return []
    old = _change(ctx, own, values)
    if old is None:
        return []
    ref, first = _merged_from(ctx, own, old)
    changes = ", ".join(
        text(
            "change",
            ctx.lang,
            old=reads.format(f"{first[name]:.10g}"),
            new=reads.format(f"{values[name]:.10g}"),
        )
        for _, name, reads in _RADIO_FIELDS
        if first[name] != values[name]
    )
    start, end = _ended(ctx, own)
    if not changes:  # back where it started: the event keeps what it said, and ends here
        changes = ctx.state["open"][own].get("said", "")
    ctx.state["open"][own]["said"] = changes
    return [
        Candidate(
            ref=ref,
            category="radio",
            title=text("radio_settings", ctx.lang, changes=changes)[:_TITLE_MAX],
            note=text("seen_at", ctx.lang),
            starts_at=start,
            ends_at=end,
            subject_type="radio",
            subject_key=own,
        )
    ]


async def _app_update(ctx: RunContext) -> list[Candidate]:
    build = get_app_build_info()
    current = build.version
    if build.commit_hash:
        current = f"{current} ({build.commit_hash[:7]})"
    if _change(ctx, "app", current) is None:
        return []
    return [
        Candidate(
            ref=f"{current}:{ctx.now}",
            category="app",
            title=text("app_update", ctx.lang, new=current)[:_TITLE_MAX],
            note=text("seen_at", ctx.lang),
            starts_at=ctx.now,
        )
    ]


async def _radio_identity(ctx: RunContext) -> list[Candidate]:
    rows = await _rows(
        "SELECT r.id, r.public_key, r.name, r.first_connected, old.name AS old_name, "
        "old.public_key AS old_key FROM radio_identities r "
        "LEFT JOIN radio_identities old ON old.replaced_by = r.id "
        "WHERE r.first_connected >= ?",
        (ctx.since,),
    )
    found = []
    for row in rows:
        name = row["name"] or row["public_key"][:12]
        if row["old_key"]:
            old = row["old_name"] or row["old_key"][:12]
            title = text("radio_replaced", ctx.lang, old=old, name=name)
        else:
            title = text("radio_added", ctx.lang, name=name)
        found.append(
            Candidate(
                ref=str(row["id"]),
                category="hardware",
                title=title[:_TITLE_MAX],
                starts_at=row["first_connected"],
                subject_type="radio",
                subject_key=row["public_key"],
            )
        )
    return found


async def _lockdown(ctx: RunContext) -> list[Candidate]:
    """Automatic lockdowns of the last day, and one the user started that runs now."""
    detector = spam_guard.detector
    spans = [(start, end) for start, end in detector.lockdowns]
    manual = detector.blocks.get("lockdown")
    if manual is not None and manual.source == "lockdown":
        spans.append((manual.created, manual.expires))
    return [
        Candidate(
            ref=str(int(start)),
            category="spam",
            kind="lockdown",
            title=text("lockdown", ctx.lang),
            starts_at=int(start),
            ends_at=None if end > ctx.now else int(end),
            open=end > ctx.now,
            merge_gap=1800,
        )
        for start, end in sorted(spans)
        if start <= ctx.now
    ]


async def _host_repeater(ctx: RunContext) -> list[Candidate]:
    """One period per time the host repeater was armed."""
    if not host_repeater_tx.armed or host_repeater_tx.armed_since is None:
        return []
    start = max(int(host_repeater_tx.armed_since), ctx.since)
    return [
        Candidate(
            ref=str(start),
            category="radio",
            title=text("host_repeater", ctx.lang),
            starts_at=start,
            open=True,
            merge_gap=600,
        )
    ]


async def _level(ctx: RunContext, series: dict[int, int], first_data: str) -> int:
    """The count an hour must reach. The normal is the median of the hours scanned,
    from when the install has data of this kind (``first_data`` reads that time):
    an hour in which nothing happened counts, an hour before the install does not."""
    row = (await _rows(first_data))[0]
    start = max(ctx.scan_from, row[0] if row[0] is not None else ctx.now)
    return waves.level(
        waves.fill(series, start, ctx.now),
        multiple=ctx.settings["multiple"],
        minimum=ctx.settings["minimum"],
    )


_FIRST_NODE = "SELECT MIN(first_seen) FROM contacts WHERE first_seen > 0"
_FIRST_PACKET = "SELECT MIN(minute_ts) FROM packet_type_minutes"
_FIRST_MESSAGE = "SELECT MIN(received_at) FROM messages WHERE type = 'CHAN'"


def _wave_events(
    ctx: RunContext, source_id: str, series: dict[int, int], needed: int, note: str
) -> list[Candidate]:
    def note_for(peak: int, level: int) -> str:
        return text(note, ctx.lang, peak=peak, level=level)

    return [
        Candidate(
            ref=str(wave.start),
            category="spam",
            kind=source_id.removeprefix("spam_"),
            title=text(source_id, ctx.lang),
            starts_at=wave.start,
            # A wave that reaches the running hour is still going on.
            ends_at=None if wave.end >= ctx.now else wave.end,
            open=wave.end >= ctx.now,
            peak=wave.peak,
            level=needed,
            note_for=note_for,
            merge_gap=waves.QUIET_HOURS * HOUR,
        )
        for wave in waves.periods(series, level=needed, now=ctx.now)
    ]


async def _series(query: str, params: tuple) -> dict[int, int]:
    """A query that returns ``hour`` and ``n``."""
    return {int(row["hour"]): int(row["n"]) for row in await _rows(query, params)}


def _from_hour(ctx: RunContext) -> int:
    return ctx.scan_from - ctx.scan_from % HOUR


async def _new_nodes(ctx: RunContext) -> list[Candidate]:
    series = await _series(
        "SELECT first_seen - first_seen % 3600 AS hour, COUNT(*) AS n FROM contacts "
        "WHERE first_seen >= ? AND length(public_key) = 64 GROUP BY hour",
        (_from_hour(ctx),),
    )
    needed = await _level(ctx, series, _FIRST_NODE)
    return _wave_events(ctx, "spam_new_nodes", series, needed, "peak_nodes")


async def _packet_flood(ctx: RunContext) -> list[Candidate]:
    series = await _series(
        "SELECT minute_ts - minute_ts % 3600 AS hour, SUM(count) AS n FROM packet_type_minutes "
        "WHERE minute_ts >= ? AND payload_type IN ('TEXT_MESSAGE', 'REQUEST', 'GROUP_DATA') "
        "GROUP BY hour",
        (_from_hour(ctx),),
    )
    needed = await _level(ctx, series, _FIRST_PACKET)
    return _wave_events(ctx, "spam_packet_flood", series, needed, "peak_spike")


# A flood "hits nearly every destination": at least this many of the 256 bytes.
_MANY_DESTINATIONS = 100
_PACKET_BATCH = 5_000


def _add_destinations(seen: set[int], packets: list[bytes]) -> None:
    for data in packets:
        packet = parse_packet(data)
        if packet is not None and packet.payload:
            seen.add(packet.payload[0])


async def _many_destinations(hour: int) -> bool:
    """Read the hour's flood packets in batches, parsed off the event loop."""
    seen: set[int] = set()
    async with db.readonly() as conn:
        async with conn.execute(
            "SELECT data FROM raw_packets WHERE timestamp >= ? AND timestamp < ? "
            "AND payload_type IN ('TEXT_MESSAGE', 'REQUEST') "
            "AND route_type IN ('Flood', 'TransportFlood')",
            (hour, hour + HOUR),
        ) as cursor:
            while rows := await cursor.fetchmany(_PACKET_BATCH):
                await asyncio.to_thread(
                    _add_destinations, seen, [bytes(row["data"]) for row in rows]
                )
                if len(seen) >= _MANY_DESTINATIONS:
                    return True
    return False


async def _direct_flood(ctx: RunContext) -> list[Candidate]:
    series = await _series(
        "SELECT minute_ts - minute_ts % 3600 AS hour, SUM(count) AS n FROM packet_type_minutes "
        "WHERE minute_ts >= ? AND payload_type IN ('TEXT_MESSAGE', 'REQUEST') "
        "AND route_type IN ('Flood', 'TransportFlood') GROUP BY hour",
        (_from_hour(ctx),),
    )
    needed = await _level(ctx, series, _FIRST_PACKET)
    # Reading packets is the dear part: only for hours over the level, once each.
    # The running hour's "no" can still change, so it is not remembered.
    known: dict[str, bool] = ctx.state.get("hours", {})
    kept: dict[str, bool] = {}
    for hour, count in series.items():
        if count < needed:
            series[hour] = 0
            continue
        many = ctx.cache.get(hour, known.get(str(hour)))
        if many is None:
            many = await _many_destinations(hour)
        if many or hour + HOUR <= ctx.now:
            ctx.cache[hour] = kept[str(hour)] = many
        if not many:
            series[hour] = 0
    ctx.state["hours"] = kept
    return _wave_events(ctx, "spam_direct_flood", series, needed, "peak_packets")


async def _caught(ctx: RunContext, what: str, blocks: str) -> dict[int, int]:
    """Per hour, the channel messages Spam Guard stopped or let through for these blocks."""
    return await _series(
        f"SELECT received_at - received_at % 3600 AS hour, {what} AS n FROM messages "
        "WHERE received_at >= ? AND type = 'CHAN' AND spam_outcome IN ('stopped', 'let_through') "
        f"AND {blocks} GROUP BY hour",
        (_from_hour(ctx),),
    )


async def _copies(ctx: RunContext) -> list[Candidate]:
    series = await _caught(ctx, "COUNT(*)", "spam_block = 'dedupe'")
    needed = await _level(ctx, series, _FIRST_MESSAGE)
    return _wave_events(ctx, "spam_copies", series, needed, "peak_messages")


async def _chatter(ctx: RunContext) -> list[Candidate]:
    series = await _caught(
        ctx,
        "COUNT(DISTINCT sender_name)",
        "COALESCE(spam_block, '') NOT IN ('dedupe', 'rotation')",
    )
    needed = await _level(ctx, series, _FIRST_MESSAGE)
    return _wave_events(ctx, "spam_chatter", series, needed, "peak_names")


async def _forged_path(ctx: RunContext) -> list[Candidate]:
    series = await _caught(ctx, "COUNT(*)", "spam_block = 'rotation'")
    needed = await _level(ctx, series, _FIRST_MESSAGE)
    return _wave_events(ctx, "spam_forged_path", series, needed, "peak_messages")


_WAVE_EVERY = 600


def spam_site_choice(settings: dict[str, Any]) -> dict[str, Any]:
    """The importer's address, kinds and first day as set, or their defaults."""
    return {
        "url": settings.get("url") or "",
        "kinds": list(settings.get("kinds", spam_site.KINDS)),
        "from_day": settings.get("from_day") or None,
    }


async def _load_spam_site(settings: dict[str, Any], fresh: bool) -> list[spam_site.Day]:
    return await fetch_spam_site(spam_site_choice(settings)["url"], fresh=fresh)


async def _spam_site(ctx: RunContext) -> list[Candidate]:
    """The waves the spam site at the user's address has published."""
    choice = spam_site_choice(ctx.settings)
    return await asyncio.to_thread(
        spam_site.events,
        ctx.data,
        kinds=choice["kinds"],
        lang=ctx.lang,
        from_day=choice["from_day"],
        periods=ctx.state.setdefault("periods", {}),
    )


# The built-in category each source writes into unless the user chose their own.
STANDARD_CATEGORY = {
    "own_firmware": "firmware",
    "firmware": "firmware",
    "radio_settings": "radio",
    "app_update": "app",
    "radio_identity": "hardware",
    "spam_new_nodes": "spam",
    "spam_packet_flood": "spam",
    "spam_direct_flood": "spam",
    "spam_copies": "spam",
    "spam_chatter": "spam",
    "spam_forged_path": "spam",
    "spam_lockdown": "spam",
    "host_repeater": "radio",
    "spam_site": spam_site.CATEGORY,
}

# The user's own radio and nodes. A change there is noticed once, so the limit
# over all sources together does not apply to them.
UNCAPPED = frozenset({"own_firmware", "firmware", "radio_settings", "app_update", "radio_identity"})

SOURCES: dict[str, Source] = {
    source.id: source
    for source in (
        Source("own_firmware", _own_firmware, 60),
        Source("firmware", _firmware, 60, history=True),
        Source("radio_settings", _radio_settings, 60),
        Source("app_update", _app_update, 60),
        Source("radio_identity", _radio_identity, 60, history=True),
        # The three that load the radio come first of the spam sources.
        Source("spam_new_nodes", _new_nodes, _WAVE_EVERY, True, Level(5, 30)),
        Source("spam_packet_flood", _packet_flood, _WAVE_EVERY, True, Level(10, 300)),
        Source("spam_direct_flood", _direct_flood, _WAVE_EVERY, True, Level(10, 200)),
        Source("spam_copies", _copies, _WAVE_EVERY, True, Level(5, 30)),
        Source("spam_chatter", _chatter, _WAVE_EVERY, True, Level(5, 10)),
        Source("spam_forged_path", _forged_path, _WAVE_EVERY, True, Level(5, 20)),
        Source("spam_lockdown", _lockdown, 60, history=True),
        Source("host_repeater", _host_repeater, 60),
        # Optional, from a site elsewhere; fetched once a day while it is on.
        Source("spam_site", _spam_site, 86_400, imports=True, load=_load_spam_site),
    )
}


def defaults(source: Source) -> dict[str, Any]:
    return dict(source.level._asdict()) if source.level else {}
