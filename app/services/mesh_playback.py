"""Play back the mesh: the stored flood copies in the order they came in.

``packet_receptions`` has the time and the path of every flood copy, the link log
(``link_edge_events``) which links each packet proved when it came in. A copy gets the
links of the log that lie on its path, so playback and the stored mesh agree on what a
path proves and whose a code is. How sure a link is stays with ``links_since``.
"""

from __future__ import annotations

import time

from app.decoder import parse_packet
from app.models import PlaybackFlood, PlaybackFloods, PlaybackGap, PlaybackSpan
from app.repository.mesh_playback import MINUTE, FloodCopyRow, MeshPlaybackRepository
from app.repository.packet_receptions import PacketReceptionRepository
from app.services.link_edges import current_self_node
from app.services.traffic_links import advert_origin_pubkey, split_hops

# Statistics are stored every minute; a few may be missed by a busy radio.
MAX_SILENT_MINUTES = 3


def gaps_between(minutes: set[int], start: int, end: int) -> list[PlaybackGap]:
    """The stretches of ``[start, end)`` with more than MAX_SILENT_MINUTES minutes in a row
    without a sign of life."""
    gaps = []
    free_from = start // MINUTE
    for minute in [*sorted(minutes), -(-end // MINUTE)]:
        if minute - free_from > MAX_SILENT_MINUTES:
            gaps.append(
                PlaybackGap(start=max(start, free_from * MINUTE), end=min(end, minute * MINUTE))
            )
        free_from = max(free_from, minute + 1)
    return gaps


async def playback_span(hours: int, now: int | None = None) -> PlaybackSpan:
    end = int(now if now is not None else time.time()) + 1
    oldest = await PacketReceptionRepository.oldest_observed_at()
    if oldest is None or oldest >= end:
        return PlaybackSpan(start=end, end=end, oldest=None, sampled=False, gaps=[])
    start = max(end - hours * 3600, oldest)
    sampled = await MeshPlaybackRepository.sampled_minutes(start, end)
    heard = await MeshPlaybackRepository.heard_minutes(start, end)
    return PlaybackSpan(
        start=start,
        end=end,
        oldest=oldest,
        sampled=bool(sampled),
        gaps=gaps_between(sampled | heard, start, end),
    )


def links_on_path(
    hops: list[str], origin: str | None, me: str | None, logged: list[tuple[str, str]]
) -> list[tuple[str, str]]:
    """The logged links between neighbours on one path, from sender to receiver.

    ``hops`` are codes, ``origin`` and ``me`` public keys. Followed back from us, so that a
    code found once is that same node for the hop before it. A step without a logged link
    is left out: nobody knows whose the code is.
    """
    found: list[tuple[str, str]] = []
    steps = [origin, *hops, me]
    right = me
    for left in reversed(steps[:-1]):
        link = None
        if left is not None and right is not None:
            link = next(
                (
                    (x, y)
                    for a, b in logged
                    for x, y in ((a, b), (b, a))
                    if x.startswith(left) and y.startswith(right)
                ),
                None,
            )
        if link:
            found.append(link)
        right = link[0] if link else left
    return found[::-1]


def _origin(copy: FloodCopyRow) -> str | None:
    info = parse_packet(copy.data) if copy.data is not None else None
    return advert_origin_pubkey(info) if info is not None else None


async def playback_floods(start: int, end: int, limit: int) -> PlaybackFloods:
    """The copies of ``[start, end)`` that used a known link, oldest first, from at most
    ``limit`` rows. ``next`` is where to go on; a second is never split over two answers."""
    copies = await MeshPlaybackRepository.flood_copies(start, end, limit)
    following: int | None = None
    if len(copies) == limit:
        last = copies[-1].observed_at
        if copies[0].observed_at < last:
            copies = [copy for copy in copies if copy.observed_at < last]
            following = last
        elif last + 1 < end:
            # More copies in one second than the limit: no radio hears that many.
            following = last + 1
    logged = await MeshPlaybackRepository.logged_links([copy.raw_packet_id for copy in copies])
    node = current_self_node()
    me = node.pubkey if node is not None else None
    nodes: dict[str, int] = {}
    floods = []
    for copy in copies:
        links = logged.get(copy.raw_packet_id)
        if not links:
            continue
        hops = split_hops(copy.path_hex or "", copy.hash_size)
        used = links_on_path(hops, _origin(copy), me, links)
        if used:
            floods.append(
                PlaybackFlood(
                    at=copy.observed_at,
                    packet=copy.raw_packet_id,
                    type=copy.payload_type,
                    links=[
                        (nodes.setdefault(a, len(nodes)), nodes.setdefault(b, len(nodes)))
                        for a, b in used
                    ],
                )
            )
    return PlaybackFloods(nodes=list(nodes), floods=floods, next=following)
