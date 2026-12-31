import logging
import time
from collections.abc import AsyncIterator, Collection
from hashlib import sha256

from app.database import db
from app.decoder import PayloadType, extract_payload, get_dm_hashes, get_packet_payload_type
from app.models import RadioStamp
from app.path_utils import packet_identity_digest
from app.repository.packet_type_minutes import PacketTypeMinutesRepository

logger = logging.getLogger(__name__)

UNDECRYPTED_PACKET_BATCH_SIZE = 500

# The unary ``+`` keeps SQLite off idx_raw_packets_message_id. Through that
# index the query read every undecrypted row (most of the table on a busy mesh,
# 2 to 29 s on a 150k-row database); without it the planner walks
# idx_raw_packets_timestamp from the oldest row and stops at the first match.
OLDEST_UNDECRYPTED_SQL = (
    "SELECT MIN(timestamp) as oldest FROM raw_packets WHERE +message_id IS NULL"
)


# 1-based position of the sender hash inside a stored TEXT_MESSAGE packet:
# header (1), transport codes (4, transport routes only), path byte (1), the
# path (hop_count * hop_byte_width), then dest hash (1) and the sender hash.
# Built from the route and hop columns stored with the packet at ingest.
_DM_SOURCE_BYTE_POSITION_SQL = (
    "4 + CASE WHEN route_type IN ('TransportFlood', 'TransportDirect') THEN 4 ELSE 0 END "
    "+ COALESCE(hop_count, 0) * COALESCE(hop_byte_width, 0)"
)


def payload_hash_for(data: bytes) -> bytes:
    """SHA-256 of the packet's identity (routing path excluded); full bytes if unparseable.

    The identity is what the firmware hashes: payload type, the path byte for a
    TRACE, and the payload. The dedup key of ``raw_packets`` and the grouping
    key of ``packet_receptions``. Rows stored before this included the type
    keep their old hash; only a packet heard on both sides of that change is
    stored twice.
    """
    digest = packet_identity_digest(data)
    if digest is not None:
        return digest
    payload = extract_payload(data)
    return sha256(payload).digest() if payload else sha256(data).digest()


class RawPacketRepository:
    @staticmethod
    async def create(
        data: bytes,
        timestamp: int | None = None,
        rssi: int | None = None,
        snr: float | None = None,
        freq_error: int | None = None,
        payload_type: str | None = None,
        route_type: str | None = None,
        hop_count: int | None = None,
        hop_byte_width: int | None = None,
        path_signature: str | None = None,
        policy_action: str | None = None,
        policy_rule: str | None = None,
        radio_stamp: RadioStamp | None = None,
    ) -> tuple[int, bool]:
        """
        Create a raw packet with payload-based deduplication.

        Returns (packet_id, is_new) tuple:
        - is_new=True: New packet stored, packet_id is the new row ID
        - is_new=False: Duplicate payload detected, packet_id is the existing row ID

        Deduplication is based on the SHA-256 hash of the packet payload
        (excluding routing/path information). Signal metadata (``rssi``/``snr``/
        ``freq_error``/``payload_type``) is persisted for the stored observation; on a duplicate
        payload the existing row is left unchanged. The same goes for
        ``policy_action`` / ``policy_rule``, the OpenHop policy verdict worked out
        for this reception (``app/services/policy_verdict.py``; migration _141):
        the row keeps the verdict of the first reception. ``radio_stamp`` is the
        LoRa settings the radio was on (migration _160); first reception wins too.
        """
        ts = timestamp if timestamp is not None else int(time.time())

        payload_hash = payload_hash_for(data)

        async with db.tx() as conn:
            async with conn.execute(
                "INSERT OR IGNORE INTO raw_packets "
                "(timestamp, data, payload_hash, rssi, snr, freq_error, payload_type, "
                "route_type, hop_count, hop_byte_width, path_signature, "
                "policy_action, policy_rule, radio_freq, radio_bw, radio_sf, radio_cr) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    ts,
                    data,
                    payload_hash,
                    rssi,
                    snr,
                    freq_error,
                    payload_type,
                    route_type,
                    hop_count,
                    hop_byte_width,
                    path_signature,
                    policy_action,
                    policy_rule,
                    radio_stamp.freq if radio_stamp else None,
                    radio_stamp.bw if radio_stamp else None,
                    radio_stamp.sf if radio_stamp else None,
                    radio_stamp.cr if radio_stamp else None,
                ),
            ) as cursor:
                rowcount = cursor.rowcount
                lastrowid = cursor.lastrowid

            if rowcount > 0:
                assert lastrowid is not None
                # The Packet types chart counts new packets per minute (migration _181).
                await PacketTypeMinutesRepository.add_packet(conn, lastrowid)
                return (lastrowid, True)

            # Duplicate payload - look up the existing row (same transaction).
            async with conn.execute(
                "SELECT id FROM raw_packets WHERE payload_hash = ?", (payload_hash,)
            ) as cursor:
                existing = await cursor.fetchone()
        assert existing is not None
        return (existing["id"], False)

    @staticmethod
    async def get_undecrypted_count() -> int:
        """Get count of undecrypted packets (those without a linked message)."""
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT COUNT(*) as count FROM raw_packets WHERE message_id IS NULL"
            ) as cursor:
                row = await cursor.fetchone()
        return row["count"] if row else 0

    @staticmethod
    async def get_oldest_undecrypted() -> int | None:
        """Get timestamp of oldest undecrypted packet, or None if none exist."""
        async with db.readonly() as conn:
            async with conn.execute(OLDEST_UNDECRYPTED_SQL) as cursor:
                row = await cursor.fetchone()
        return row["oldest"] if row and row["oldest"] is not None else None

    @staticmethod
    async def _stream_undecrypted_rows(
        batch_size: int,
    ) -> AsyncIterator[tuple[int, bytes, int]]:
        """Internal: keyset-paginated scan of every undecrypted raw packet.

        Yields ``(id, data, timestamp)`` for each row across all batches.
        Lock is acquired per batch only - concurrent writes can interleave
        at batch boundaries rather than being blocked for the full scan.
        Each batch opens a fresh cursor and consumes it fully with
        ``fetchall()`` before releasing, so no prepared statement is alive
        at a yield boundary.

        ``last_id`` advances per row, not per yield, so external filters
        (see ``stream_undecrypted_text_messages``) that drop rows do not
        cause a re-scan of skipped IDs.
        """
        last_id = -1
        while True:
            async with db.readonly() as conn:
                async with conn.execute(
                    "SELECT id, data, timestamp FROM raw_packets "
                    "WHERE message_id IS NULL AND id > ? ORDER BY id ASC LIMIT ?",
                    (last_id, batch_size),
                ) as cursor:
                    rows = await cursor.fetchall()
            if not rows:
                return
            for row in rows:
                last_id = row["id"]
                yield (row["id"], bytes(row["data"]), row["timestamp"])

    @staticmethod
    async def stream_undecrypted_group_text_newest_first(
        since: int | None = None,
        batch_size: int = UNDECRYPTED_PACKET_BATCH_SIZE,
    ) -> AsyncIterator[tuple[int, bytes, int]]:
        """Undecrypted GROUP_TEXT packets as ``(id, data, timestamp)``, newest first.

        Read only, on a reader connection, one batch at a time (keyset on
        ``id``), so a long scan never holds the write lock. Rows stored before
        ``payload_type`` was kept (NULL) are checked by their header.
        """
        last_id: int | None = None
        while True:
            sql = (
                "SELECT id, data, timestamp FROM raw_packets WHERE message_id IS NULL "
                "AND (payload_type = 'GROUP_TEXT' OR payload_type IS NULL)"
            )
            params: list[object] = []
            if since is not None:
                sql += " AND timestamp >= ?"
                params.append(since)
            if last_id is not None:
                sql += " AND id < ?"
                params.append(last_id)
            sql += " ORDER BY id DESC LIMIT ?"
            params.append(batch_size)
            async with db.readonly() as conn:
                async with conn.execute(sql, params) as cursor:
                    rows = await cursor.fetchall()
            if not rows:
                return
            for row in rows:
                last_id = row["id"]
                data = bytes(row["data"])
                if get_packet_payload_type(data) == PayloadType.GROUP_TEXT:
                    yield (row["id"], data, row["timestamp"])

    @staticmethod
    async def still_undecrypted(packet_ids: list[int]) -> list[int]:
        """The given packet ids that still have no message (in the given order)."""
        if not packet_ids:
            return []
        placeholders = ",".join("?" for _ in packet_ids)
        async with db.readonly() as conn:
            async with conn.execute(
                f"SELECT id FROM raw_packets WHERE message_id IS NULL AND id IN ({placeholders})",
                packet_ids,
            ) as cursor:
                rows = await cursor.fetchall()
        found = {row["id"] for row in rows}
        return [pid for pid in packet_ids if pid in found]

    @staticmethod
    async def ids_by_hash(payload_hashes: list[bytes]) -> dict[bytes, int]:
        """The packet id per ``payload_hash``, for those that are stored."""
        if not payload_hashes:
            return {}
        placeholders = ",".join("?" for _ in payload_hashes)
        async with db.readonly() as conn:
            async with conn.execute(
                f"SELECT payload_hash, id FROM raw_packets WHERE payload_hash IN ({placeholders})",
                payload_hashes,
            ) as cursor:
                return {bytes(row["payload_hash"]): row["id"] for row in await cursor.fetchall()}

    @staticmethod
    async def stream_all_undecrypted(
        batch_size: int = UNDECRYPTED_PACKET_BATCH_SIZE,
    ) -> AsyncIterator[tuple[int, bytes, int]]:
        """Yield all undecrypted packets as (id, data, timestamp) in bounded batches."""
        async for row in RawPacketRepository._stream_undecrypted_rows(batch_size):
            yield row

    @staticmethod
    async def stream_undecrypted_text_messages(
        batch_size: int = UNDECRYPTED_PACKET_BATCH_SIZE,
        source_bytes: Collection[int] | None = None,
    ) -> AsyncIterator[tuple[int, bytes, int]]:
        """Yield undecrypted TEXT_MESSAGE packets in bounded-size batches.

        With ``source_bytes`` only packets whose sender hash (the first byte of
        the sender's public key) is one of them: the database picks those rows,
        so a search for the messages of a few contacts does not read every
        stored packet. Rows stored before the payload type was kept
        (``payload_type`` NULL) are checked by their header instead.
        """
        if source_bytes is None:
            async for packet_id, data, timestamp in RawPacketRepository._stream_undecrypted_rows(
                batch_size
            ):
                if get_packet_payload_type(data) == PayloadType.TEXT_MESSAGE:
                    yield (packet_id, data, timestamp)
            return

        wanted = sorted({b & 0xFF for b in source_bytes})
        if not wanted:
            return
        marks = ",".join("?" * len(wanted))
        blobs = [bytes([b]) for b in wanted]
        # The first WHERE terms are spelled like idx_raw_packets_undecrypted_dm
        # (migration _198), which holds exactly these rows in id order.
        typed_sql = (
            "SELECT id, data, timestamp FROM raw_packets "
            "INDEXED BY idx_raw_packets_undecrypted_dm "
            "WHERE message_id IS NULL AND payload_type = 'TEXT_MESSAGE' AND id > ? "
            "AND (route_type IS NULL "
            f"OR substr(data, {_DM_SOURCE_BYTE_POSITION_SQL}, 1) IN ({marks})) "
            "ORDER BY id ASC LIMIT ?"
        )
        last_id = -1
        while True:
            async with db.readonly() as conn:
                async with conn.execute(typed_sql, (last_id, *blobs, batch_size)) as cursor:
                    rows = await cursor.fetchall()
            if not rows:
                break
            for row in rows:
                last_id = row["id"]
                data = bytes(row["data"])
                # Checked again on the bytes: the stored columns only narrow the read.
                hashes = get_dm_hashes(data)
                if hashes is not None and hashes[1] in wanted:
                    yield (row["id"], data, row["timestamp"])

        # Rows from before the payload type was stored: a fixed set that no
        # longer grows, read through the (payload_type, timestamp) index.
        last_ts, last_id = -1, -1
        while True:
            async with db.readonly() as conn:
                async with conn.execute(
                    "SELECT id, data, timestamp FROM raw_packets "
                    "WHERE payload_type IS NULL AND +message_id IS NULL "
                    "AND (timestamp > ? OR (timestamp = ? AND id > ?)) "
                    "ORDER BY timestamp ASC, id ASC LIMIT ?",
                    (last_ts, last_ts, last_id, batch_size),
                ) as cursor:
                    rows = await cursor.fetchall()
            if not rows:
                return
            for row in rows:
                last_ts, last_id = row["timestamp"], row["id"]
                data = bytes(row["data"])
                hashes = get_dm_hashes(data)
                if hashes is not None and hashes[1] in wanted:
                    yield (row["id"], data, row["timestamp"])

    @staticmethod
    async def count_undecrypted_text_messages(
        batch_size: int = UNDECRYPTED_PACKET_BATCH_SIZE,
    ) -> int:
        """Count undecrypted TEXT_MESSAGE packets without materializing them all."""
        count = 0
        async for _packet in RawPacketRepository.stream_undecrypted_text_messages(
            batch_size=batch_size
        ):
            count += 1
        return count

    @staticmethod
    async def mark_decrypted(packet_id: int, message_id: int) -> None:
        """Link a raw packet to its decrypted message."""
        async with db.tx() as conn:
            async with conn.execute(
                "UPDATE raw_packets SET message_id = ? WHERE id = ?",
                (message_id, packet_id),
            ):
                pass

    @staticmethod
    async def get_linked_message_id(packet_id: int) -> int | None:
        """Return the linked message ID for a raw packet, if any."""
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT message_id FROM raw_packets WHERE id = ?",
                (packet_id,),
            ) as cursor:
                row = await cursor.fetchone()
        if not row:
            return None
        return row["message_id"]

    @staticmethod
    async def get_by_id(packet_id: int) -> tuple[int, bytes, int, int | None] | None:
        """Return a raw packet row as (id, data, timestamp, message_id)."""
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT id, data, timestamp, message_id FROM raw_packets WHERE id = ?",
                (packet_id,),
            ) as cursor:
                row = await cursor.fetchone()
        if not row:
            return None
        return (row["id"], bytes(row["data"]), row["timestamp"], row["message_id"])

    @staticmethod
    async def prune_old_undecrypted(max_age_days: int) -> int:
        """Delete undecrypted packets older than max_age_days. Returns count deleted."""
        cutoff = int(time.time()) - (max_age_days * 86400)
        async with db.tx() as conn:
            async with conn.execute(
                "DELETE FROM raw_packets WHERE message_id IS NULL AND timestamp < ?",
                (cutoff,),
            ) as cursor:
                rowcount = cursor.rowcount
        return rowcount

    @staticmethod
    async def prune_older_than(cutoff_ts: int) -> int:
        """Delete ALL raw_packets with timestamp < cutoff_ts (decrypted and
        undecrypted alike). Returns rows deleted. Used by the retention task;
        the history browser's reachable horizon equals the configured window."""
        async with db.tx() as conn:
            async with conn.execute(
                "DELETE FROM raw_packets WHERE timestamp < ?", (cutoff_ts,)
            ) as cursor:
                return cursor.rowcount

    @staticmethod
    async def purge_linked_to_messages() -> int:
        """Delete raw packets that are already linked to a stored message."""
        async with db.tx() as conn:
            async with conn.execute(
                "DELETE FROM raw_packets WHERE message_id IS NOT NULL"
            ) as cursor:
                rowcount = cursor.rowcount
        return rowcount
