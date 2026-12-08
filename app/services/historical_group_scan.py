"""Channel finder historical scan: pick stored group messages for the browser finder.

The browser channel finder cracks GROUP_TEXT packets on the GPU. Normally it
only sees packets that arrive while the page is open; the historical scan
feeds it undecrypted GROUP_TEXT packets already stored in ``raw_packets``.

Cracking every stored packet would take hours, so the scan samples: packets
are grouped by their 1-byte channel hash and at most ``per_hash`` of the newest
are taken from each group. A found key decrypts the rest of that channel on
the server (``POST /packets/decrypt/historical``). Samples are ordered so the
busiest channel hashes come first and every hash gets its first try before any
gets a second.

Read only: reader connections, one batch at a time, never the write lock.
Nothing is sent on the radio.
"""

from __future__ import annotations

import time
from dataclasses import dataclass, field

from app.decoder import extract_payload
from app.repository.raw_packets import RawPacketRepository

MAX_SAMPLE_LIMIT = 5000
MAX_PER_HASH = 50
DEFAULT_PER_HASH = 8
# One full round: every one of the 256 channel hashes with its default share.
DEFAULT_ROUND_LIMIT = DEFAULT_PER_HASH * 256
MAX_EXCLUDE_IDS = 200_000


@dataclass
class GroupSample:
    id: int
    timestamp: int
    data: str
    channel_hash: str


@dataclass
class HashGroup:
    channel_hash: str
    packets: int = 0
    newest: int = 0
    oldest: int = 0
    samples: list[GroupSample] = field(default_factory=list)


@dataclass
class SampleResult:
    samples: list[GroupSample]
    total_packets: int
    groups: list[HashGroup]
    remaining: int = 0


async def sample_undecrypted_group_text(
    *,
    hours: int | None,
    per_hash: int,
    limit: int,
    exclude_ids: set[int] | None = None,
    now: int | None = None,
) -> SampleResult:
    """Sample stored undecrypted GROUP_TEXT packets per channel hash.

    ``hours`` None reads everything stored. ``exclude_ids`` are packets an
    earlier round of the same scan already handed out: they are not sampled
    again, so round after round reaches further back. ``total_packets`` and the
    groups count every matching packet; ``remaining`` those not excluded.
    Copies of one payload count once.
    """
    excluded = exclude_ids or set()
    per_hash = max(1, min(per_hash, MAX_PER_HASH))
    limit = max(1, min(limit, MAX_SAMPLE_LIMIT))
    since = (now or int(time.time())) - hours * 3600 if hours else None

    groups: dict[str, HashGroup] = {}
    seen_payloads: set[bytes] = set()
    total = 0
    remaining = 0
    async for (
        packet_id,
        data,
        timestamp,
    ) in RawPacketRepository.stream_undecrypted_group_text_newest_first(since):
        payload = extract_payload(data)
        if not payload or payload in seen_payloads:
            continue
        seen_payloads.add(payload)
        total += 1
        channel_hash = f"{payload[0]:02x}"
        group = groups.get(channel_hash)
        if group is None:
            group = HashGroup(channel_hash=channel_hash, newest=timestamp, oldest=timestamp)
            groups[channel_hash] = group
        group.packets += 1
        group.newest = max(group.newest, timestamp)
        group.oldest = min(group.oldest, timestamp)
        if packet_id in excluded:
            continue
        remaining += 1
        if len(group.samples) < per_hash:
            group.samples.append(GroupSample(packet_id, timestamp, data.hex(), channel_hash))

    ordered_groups = sorted(groups.values(), key=lambda g: (-g.packets, -g.newest))
    samples: list[GroupSample] = []
    for round_index in range(per_hash):
        for group in ordered_groups:
            if round_index < len(group.samples):
                samples.append(group.samples[round_index])
                if len(samples) >= limit:
                    break
        if len(samples) >= limit:
            break
    return SampleResult(
        samples=samples, total_packets=total, groups=ordered_groups, remaining=remaining
    )
