"""Plan 21 S1: per-relay reception of the same flooded packet.

Capture (:func:`record_packet_reception`) runs on every reception of a
flood-routed packet, including copies ``raw_packets`` deduplicates, and stores
which relay delivered the copy (the last path hop) with the signal our radio
measured. Aggregation (:func:`aggregate_relay_receptions`) is pure: it groups
the rows by payload hash into packets x relays with SNR/RSSI per cell, plus a
per-relay summary, so the endpoint and tests share one implementation.

Direct-routed packets are skipped: the firmware pops the path as it forwards
them, so the last chunk is not the delivering relay (plan 21 Q3).
"""

from __future__ import annotations

import logging
from collections.abc import Callable, Iterable, Sequence
from dataclasses import dataclass, field

from app.decoder import PacketInfo, RouteType
from app.path_utils import last_hop_hex
from app.repository.packet_receptions import (
    PacketReceptionRepository,
    PacketReceptionRow,
    RelayStatsRow,
)
from app.repository.raw_packets import payload_hash_for
from app.repository.relay_history import RelayHistoryRepository
from app.services import rx_frequency
from app.services.packet_decoded_fields import route_label

logger = logging.getLogger(__name__)

RELAY_ROUTE_TYPES = frozenset({RouteType.FLOOD, RouteType.TRANSPORT_FLOOD})


@dataclass(frozen=True)
class RelayCapture:
    """What :func:`record_packet_reception` stored. ``last_hop_hex`` None = heard from the origin."""

    last_hop_hex: str | None


async def record_packet_reception(
    packet_id: int,
    ts: int,
    packet_info: PacketInfo | None,
    snr: float | None,
    rssi: int | None,
    raw_bytes: bytes,
    freq_error: int | None = None,
) -> RelayCapture | None:
    """Store one reception row for a flood-routed packet copy. Never raises.

    Returns the capture (for the live ``raw_packet`` broadcast), or None when
    nothing was stored (not flood-routed, undecodable, or the insert failed).
    """
    try:
        if packet_info is None or packet_info.route_type not in RELAY_ROUTE_TYPES:
            return None
        hops = packet_info.path_length or 0
        path_hex = packet_info.path.hex() if (hops > 0 and packet_info.path) else ""
        width = packet_info.path_hash_size if hops > 0 else 0
        hop = last_hop_hex(path_hex, hops)
        await PacketReceptionRepository.insert(
            raw_packet_id=packet_id,
            payload_hash=payload_hash_for(raw_bytes),
            observed_at=ts,
            snr=snr,
            rssi=rssi,
            freq_error=freq_error,
            freq_radio=None if freq_error is None else rx_frequency.receiver(),
            payload_type=packet_info.payload_type.name,
            route_type=route_label(packet_info.route_type),
            hop_count=hops,
            hash_size=width,
            last_hop_hex=hop,
            path_hex=path_hex or None,
        )
        return RelayCapture(last_hop_hex=hop)
    except Exception:
        logger.warning("Packet reception recording failed for packet %s", packet_id, exc_info=True)
        return None


@dataclass
class RelayCell:
    """One relay's deliveries of one packet. ``last_hop_hex`` None = heard from the origin."""

    last_hop_hex: str | None
    count: int = 0
    best_snr: float | None = None
    last_snr: float | None = None
    best_rssi: int | None = None
    last_rssi: int | None = None
    last_seen: int = 0

    def add(self, row: PacketReceptionRow) -> None:
        """Fold one reception in. Rows arrive newest first, so the first one is the latest."""
        if self.count == 0:
            self.last_snr = row.snr
            self.last_rssi = row.rssi
        self.count += 1
        if row.snr is not None:
            self.best_snr = row.snr if self.best_snr is None else max(self.best_snr, row.snr)
        if row.rssi is not None:
            self.best_rssi = row.rssi if self.best_rssi is None else max(self.best_rssi, row.rssi)
        self.last_seen = max(self.last_seen, row.observed_at)


@dataclass
class PacketGroup:
    payload_hash: bytes
    payload_type: str
    route_type: str
    first_seen: int
    last_seen: int
    copies: int = 0
    raw_packet_id: int | None = None
    relays: dict[str | None, RelayCell] = field(default_factory=dict)


@dataclass
class RelaySummary:
    last_hop_hex: str | None
    receptions: int = 0
    packets: int = 0
    best_snr: float | None = None
    snr_sum: float = 0.0
    snr_count: int = 0
    last_snr: float | None = None
    best_rssi: int | None = None
    last_seen: int = 0

    @property
    def avg_snr(self) -> float | None:
        return round(self.snr_sum / self.snr_count, 1) if self.snr_count else None


def aggregate_relay_receptions(
    rows: Sequence[PacketReceptionRow],
    *,
    limit_packets: int = 50,
    relay_identity: Callable[[str | None], str | None] | None = None,
) -> tuple[list[PacketGroup], list[RelaySummary]]:
    """Group reception rows (newest first) into packets x relays and per-relay totals.

    Packets are returned newest first, capped at ``limit_packets``; the relay
    summary covers every row in ``rows`` (not only the capped packets).

    ``relay_identity`` maps a last-hop hash to the key the summary groups by.
    The same relay shows up as ``6942`` and ``694203`` when packets use
    different path hash widths; mapping both to the relay's full key keeps it
    one summary row, labelled with the longest hash seen. Default: the hash.
    """
    identity = relay_identity or (lambda hop: hop)
    groups: dict[bytes, PacketGroup] = {}
    summaries: dict[str | None, RelaySummary] = {}
    packets_per_relay: dict[str | None, set[bytes]] = {}

    for row in rows:
        group = groups.get(row.payload_hash)
        if group is None:
            group = PacketGroup(
                payload_hash=row.payload_hash,
                payload_type=row.payload_type,
                route_type=row.route_type,
                first_seen=row.observed_at,
                last_seen=row.observed_at,
                raw_packet_id=row.raw_packet_id,
            )
            groups[row.payload_hash] = group
        group.copies += 1
        group.first_seen = min(group.first_seen, row.observed_at)
        group.last_seen = max(group.last_seen, row.observed_at)
        if group.raw_packet_id is None:
            group.raw_packet_id = row.raw_packet_id

        cell = group.relays.get(row.last_hop_hex)
        if cell is None:
            cell = RelayCell(last_hop_hex=row.last_hop_hex)
            group.relays[row.last_hop_hex] = cell
        cell.add(row)

        key = identity(row.last_hop_hex)
        summary = summaries.get(key)
        if summary is None:
            summary = RelaySummary(last_hop_hex=row.last_hop_hex)
            summaries[key] = summary
        elif row.last_hop_hex and len(row.last_hop_hex) > len(summary.last_hop_hex or ""):
            summary.last_hop_hex = row.last_hop_hex
        summary.receptions += 1
        if summary.receptions == 1:
            summary.last_snr = row.snr
        if row.snr is not None:
            summary.best_snr = (
                row.snr if summary.best_snr is None else max(summary.best_snr, row.snr)
            )
            summary.snr_sum += row.snr
            summary.snr_count += 1
        if row.rssi is not None:
            summary.best_rssi = (
                row.rssi if summary.best_rssi is None else max(summary.best_rssi, row.rssi)
            )
        summary.last_seen = max(summary.last_seen, row.observed_at)
        packets_per_relay.setdefault(key, set()).add(row.payload_hash)

    for key, summary in summaries.items():
        summary.packets = len(packets_per_relay.get(key, ()))

    ordered_groups = sorted(groups.values(), key=lambda g: g.last_seen, reverse=True)[
        :limit_packets
    ]
    ordered_summaries = sorted(
        summaries.values(), key=lambda s: (s.receptions, s.last_seen), reverse=True
    )
    return ordered_groups, ordered_summaries


def resolve_relay(
    last_hop_hex: str | None, identities: Iterable[tuple[str, str | None]]
) -> tuple[str | None, str | None, int]:
    """Match a last-hop hash prefix against full contact keys.

    Returns ``(pubkey, name, candidates)``: the contact only when exactly one
    key starts with the prefix; ``candidates`` > 1 flags a collision so the
    caller can show the raw hash instead of guessing.
    """
    if not last_hop_hex:
        return None, None, 0
    prefix = last_hop_hex.lower()
    matches = [(pk, name) for pk, name in identities if pk.lower().startswith(prefix)]
    if len(matches) == 1:
        pk, name = matches[0]
        return pk, name, 1
    return None, None, len(matches)


@dataclass(frozen=True)
class RelayFrequency:
    """How far one relay was beside our own frequency, in Hz."""

    measured: int
    median: float
    low: int
    high: int


def relay_frequency(counts: Iterable[tuple[int, int]]) -> RelayFrequency | None:
    """The middle and the edges of ``(frequency error, copies)`` pairs. None without any."""
    ordered = sorted(counts)
    total = sum(n for _error, n in ordered)
    if not total:
        return None

    def at(place: int) -> int:
        for error, n in ordered:
            place -= n
            if place < 0:
                return error
        return ordered[-1][0]

    return RelayFrequency(
        measured=total,
        median=(at((total - 1) // 2) + at(total // 2)) / 2,
        low=ordered[0][0],
        high=ordered[-1][0],
    )


# ─── Window statistics: raw rows + long-term hourly history ─────────────────

HOUR = 3600


def floor_hour(ts: int) -> int:
    return ts - ts % HOUR


def ceil_hour(ts: int) -> int:
    return ts if ts % HOUR == 0 else floor_hour(ts) + HOUR


async def rollup_relay_history(now: int) -> int:
    """Fold every complete hour not rolled up yet into ``relay_reception_hourly``.

    Runs before the retention prune (``retention_pruner.prune_once``). Resumes
    after the newest rolled-up hour with receptions; on the first run it
    starts at the oldest stored reception. Returns the rows written.
    """
    to_hour = floor_hour(now)
    latest = await RelayHistoryRepository.latest_hour()
    if latest is not None:
        from_hour = latest + HOUR
    else:
        oldest = await PacketReceptionRepository.oldest_observed_at()
        if oldest is None:
            return 0
        from_hour = floor_hour(oldest)
    if from_hour >= to_hour:
        return 0
    return await RelayHistoryRepository.rollup(from_hour, to_hour)


@dataclass(frozen=True)
class WindowSources:
    """Which store answers which part of ``[start_ts, end_ts]``.

    Raw rows cover ``[raw_start, end_ts]`` exactly (None = no raw part).
    Hours ``[rollup_from, rollup_to)`` come from the hourly history (empty
    when ``rollup_from >= rollup_to``); they start at the hour holding
    ``start_ts``, so the oldest part of a long window has hour resolution.
    """

    raw_start: int | None
    rollup_from: int
    rollup_to: int

    @property
    def uses_rollup(self) -> bool:
        return self.rollup_from < self.rollup_to


def split_window(
    start_ts: int, end_ts: int, raw_oldest: int | None, rolled_latest: int | None
) -> WindowSources:
    """Raw rows where they exist; the hourly history for the older part of the window.

    ``rolled_latest`` is the newest rolled-up hour with receptions. The raw
    table is pruned mid-hour, so once the hour holding its oldest row has been
    rolled up, that partial hour comes from the history and raw rows are used
    from the next full hour. Before that (no rollup ran yet) the raw rows are
    used from their oldest row.
    """
    raw_only = WindowSources(raw_start=start_ts, rollup_from=0, rollup_to=0)
    if raw_oldest is not None and start_ts >= raw_oldest:
        return raw_only
    if rolled_latest is None or rolled_latest < floor_hour(start_ts):
        return raw_only  # the history holds nothing for this window
    if raw_oldest is None:
        boundary = end_ts + 1
    elif rolled_latest is not None and rolled_latest >= floor_hour(raw_oldest):
        boundary = ceil_hour(raw_oldest)
    else:
        boundary = raw_oldest
    return WindowSources(
        raw_start=boundary if boundary <= end_ts else None,
        rollup_from=floor_hour(start_ts),
        rollup_to=min(boundary, end_ts + 1),
    )


async def window_sources(start_ts: int, end_ts: int) -> WindowSources:
    """:func:`split_window` against the current state of both stores."""
    return split_window(
        start_ts,
        end_ts,
        await PacketReceptionRepository.oldest_observed_at(),
        await RelayHistoryRepository.latest_hour(),
    )


@dataclass
class RelayTotals:
    """Merged statistics of one relay (and time bucket) across stores and hash widths.

    ``relay_hexes`` lists the last-hop hashes merged in (``''`` = heard from
    the origin); ``label_hex`` is the longest one.
    """

    relay_hexes: list[str]
    bucket_ts: int | None
    receptions: int = 0
    packets: int = 0
    first_arrivals: int = 0
    unique_packets: int = 0
    snr_sum: float = 0.0
    snr_count: int = 0
    best_snr: float | None = None
    rssi_sum: int = 0
    rssi_count: int = 0
    best_rssi: int | None = None
    last_seen: int = 0
    last_snr: float | None = None
    last_rssi: int | None = None
    _last_from: int = -1

    @property
    def label_hex(self) -> str:
        return max(self.relay_hexes, key=len)

    @property
    def avg_snr(self) -> float | None:
        return round(self.snr_sum / self.snr_count, 1) if self.snr_count else None

    @property
    def avg_rssi(self) -> float | None:
        return round(self.rssi_sum / self.rssi_count, 1) if self.rssi_count else None

    def add(self, row: RelayStatsRow) -> None:
        if row.relay_hex not in self.relay_hexes:
            self.relay_hexes.append(row.relay_hex)
        self.receptions += row.receptions
        self.packets += row.packets
        self.first_arrivals += row.first_arrivals
        self.unique_packets += row.unique_packets
        self.snr_sum += row.snr_sum
        self.snr_count += row.snr_count
        self.rssi_sum += row.rssi_sum
        self.rssi_count += row.rssi_count
        if row.snr_best is not None:
            self.best_snr = (
                row.snr_best if self.best_snr is None else max(self.best_snr, row.snr_best)
            )
        if row.rssi_best is not None:
            self.best_rssi = (
                row.rssi_best if self.best_rssi is None else max(self.best_rssi, row.rssi_best)
            )
        self.last_seen = max(self.last_seen, row.last_seen)
        # Only raw rows know their newest copy's signal; keep the newest one.
        if (row.last_snr is not None or row.last_rssi is not None) and (
            row.last_seen > self._last_from
        ):
            self._last_from = row.last_seen
            self.last_snr = row.last_snr
            self.last_rssi = row.last_rssi


def merge_relay_stats(
    rows: Iterable[RelayStatsRow],
    relay_identity: Callable[[str], str] | None = None,
) -> list[RelayTotals]:
    """Merge rows per (relay identity, bucket). Default identity: the hash itself."""
    identity = relay_identity or (lambda hop: hop)
    merged: dict[tuple[str, int | None], RelayTotals] = {}
    for row in rows:
        key = (identity(row.relay_hex), row.bucket_ts)
        totals = merged.get(key)
        if totals is None:
            totals = RelayTotals(relay_hexes=[], bucket_ts=row.bucket_ts)
            merged[key] = totals
        totals.add(row)
    return list(merged.values())


async def window_relay_stats(
    start_ts: int,
    end_ts: int,
    *,
    relay_hexes: list[str] | None = None,
    bucket_seconds: int | None = None,
) -> tuple[list[RelayStatsRow], WindowSources, int]:
    """Per-relay rows over the whole window from both stores (not merged yet).

    Returns the rows, the source split, and the bucket origin (the window
    start, or its hour when the hourly history is used so buckets align).
    """
    sources = await window_sources(start_ts, end_ts)
    origin = floor_hour(start_ts) if sources.uses_rollup else start_ts
    rows: list[RelayStatsRow] = []
    if sources.uses_rollup:
        rows += await RelayHistoryRepository.relay_stats(
            sources.rollup_from,
            sources.rollup_to,
            relay_hexes=relay_hexes,
            bucket_seconds=bucket_seconds,
            origin=origin,
        )
    if sources.raw_start is not None:
        rows += await PacketReceptionRepository.relay_stats(
            sources.raw_start,
            end_ts,
            relay_hexes=relay_hexes,
            bucket_seconds=bucket_seconds,
            origin=origin,
        )
    return rows, sources, origin
