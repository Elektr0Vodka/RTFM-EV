"""Derive per-bin TX/RX airtime utilization % from cumulative airtime samples.

Input samples are cumulative-from-boot counters (seconds). Utilization for a
pair of consecutive samples is 100 * delta_airtime / delta_wallclock. Pairs
that straddle a counter reset (negative delta) or a long gap (radio was
disconnected) are dropped so they do not create false spikes. So is a pair whose
samples carry different ``radio_identity_id`` values (two radios, plan 18).

Samples may also carry ``recv_errors`` (the cumulative radio RX error counter,
firmware v1.12+). Each bin then gets ``rx_errors``: the sum of the counter
deltas of the pairs in it, with the same reset / gap rules; ``None`` when no
pair in the bin had the counter on both samples.
"""

from collections.abc import Iterator

# Drop a pair whose wall-clock gap exceeds this multiple of the sample interval.
GAP_SANITY_MULTIPLE = 5


def counter_pairs(
    samples: list[dict], max_gap: int, counters: tuple[str, ...]
) -> Iterator[tuple[dict, dict, int]]:
    """``(earlier, later, seconds)`` for each pair of consecutive samples whose
    cumulative counters can be subtracted.

    Left out: a pair further apart than ``max_gap``, one from two different
    radios (``radio_identity_id``, plan 18), and one where any of ``counters``
    went down (the counter started again).
    """
    for a, b in zip(samples, samples[1:], strict=False):
        dt = b["timestamp"] - a["timestamp"]
        if dt <= 0 or dt > max_gap:
            continue
        if a.get("radio_identity_id") != b.get("radio_identity_id"):
            continue  # counters from two different radios (plan 18)
        if any(b[key] < a[key] for key in counters):
            continue  # counter reset / reboot
        yield a, b, dt


def compute_airtime_utilization(
    samples: list[dict],
    start_ts: int,
    end_ts: int,
    bin_count: int,
    sample_interval: int,
) -> list[dict]:
    if bin_count < 1 or end_ts <= start_ts or len(samples) < 2:
        return []

    bin_width = (end_ts - start_ts) / bin_count
    max_gap = GAP_SANITY_MULTIPLE * sample_interval
    acc: dict[int, dict] = {}

    for a, b, dt in counter_pairs(samples, max_gap, ("tx_air_secs", "rx_air_secs")):
        d_tx = b["tx_air_secs"] - a["tx_air_secs"]
        d_rx = b["rx_air_secs"] - a["rx_air_secs"]
        tx_pct = min(100.0, 100.0 * d_tx / dt)
        rx_pct = min(100.0, 100.0 * d_rx / dt)
        # Bin each pair by its start timestamp: the interval (a, b] belongs to
        # the bin that a falls in.
        idx = int((a["timestamp"] - start_ts) / bin_width)
        if idx < 0:
            continue
        if idx >= bin_count:
            idx = bin_count - 1
        slot = acc.setdefault(idx, {"tx": 0.0, "rx": 0.0, "n": 0, "err": None})
        slot["tx"] += tx_pct
        slot["rx"] += rx_pct
        slot["n"] += 1
        err_a = a.get("recv_errors")
        err_b = b.get("recv_errors")
        if isinstance(err_a, int) and isinstance(err_b, int) and err_b >= err_a:
            slot["err"] = (slot["err"] or 0) + (err_b - err_a)

    out: list[dict] = []
    for idx in sorted(acc):
        slot = acc[idx]
        n = slot["n"]
        out.append(
            {
                "_bin": idx,
                "timestamp": int(start_ts + (idx + 0.5) * bin_width),
                "tx_pct": round(slot["tx"] / n, 2),
                "rx_pct": round(slot["rx"] / n, 2),
                "rx_errors": slot["err"],
            }
        )
    return out


def map_openhop_airtime_buckets(data: dict, crc_history: list[dict] | None = None) -> list[dict]:
    """Map OpenHop's ``airtime_chart_data`` payload to chart points.

    OpenHop returns pre-bucketed ``rx_ms``/``tx_ms`` per ``bucket_seconds`` slot
    (from its packet DB, so RX is real). Convert each bucket to channel
    utilization %: ``100 * ms / (bucket_seconds * 1000)``, capped at 100, in the
    same ``{timestamp, tx_pct, rx_pct}`` shape the local computation returns.

    ``crc_history`` is OpenHop's ``crc_error_history`` rows (``{timestamp,
    count}``, already limited to the window). When given, every point gets
    ``rx_errors``: the summed counts in its bucket, using OpenHop's own
    epoch-aligned bucketing (``floor(ts / bucket_seconds) * bucket_seconds``).
    OpenHop only stores a row when errors occurred, so a bucket without rows is
    0, and a bucket with errors but no packets becomes a 0 % airtime point.
    ``None`` (history unavailable) leaves ``rx_errors`` off the points.
    """
    bucket_seconds = data.get("bucket_seconds") or 0
    denom = bucket_seconds * 1000
    errors: dict[int, int] | None = None
    if crc_history is not None and bucket_seconds > 0:
        errors = {}
        for row in crc_history:
            ts = row.get("timestamp")
            count = row.get("count")
            if not isinstance(ts, int | float) or not isinstance(count, int):
                continue
            key = int(ts // bucket_seconds) * bucket_seconds
            errors[key] = errors.get(key, 0) + count
    out: list[dict] = []
    for bucket in data.get("buckets") or []:
        ts = bucket.get("timestamp")
        if ts is None:
            continue
        if denom > 0:
            tx_pct = min(100.0, 100.0 * (bucket.get("tx_ms", 0.0) / denom))
            rx_pct = min(100.0, 100.0 * (bucket.get("rx_ms", 0.0) / denom))
        else:
            tx_pct = rx_pct = 0.0
        point = {
            "timestamp": int(ts),
            "tx_pct": round(tx_pct, 2),
            "rx_pct": round(rx_pct, 2),
        }
        if errors is not None:
            point["rx_errors"] = errors.pop(int(ts), 0)
        out.append(point)
    if errors:
        # Error buckets with no packet row: no decoded traffic, so 0 % airtime.
        for ts, count in errors.items():
            out.append({"timestamp": ts, "tx_pct": 0.0, "rx_pct": 0.0, "rx_errors": count})
    out.sort(key=lambda p: p["timestamp"])
    return out
