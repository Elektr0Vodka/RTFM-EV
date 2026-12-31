"""Database access for LAN observers: the ``lan_*`` tables and nothing else."""

from dataclasses import dataclass, field

from app.database import db
from app.lan_observer import chat, counts, filters, mesh
from app.lan_observer.messages import PacketReport
from app.lan_observer.models import (
    LanConfig,
    LanConfigSnapshot,
    LanFilter,
    LanFilterSnapshot,
    LanObserver,
    LanObserverSettings,
    LanObserverSettingsUpdate,
    LanPacket,
    LanStatus,
    LanStatusSample,
    LanStatusSnapshot,
)

# A status arrives every 5 minutes by default, but the interval can be shorter.
HISTORY_SPACING_SECONDS = 240

# Packets removed per transaction. The commit costs far more than the rows, so not less.
PRUNE_CHUNK = 500


@dataclass(frozen=True)
class PendingPacket:
    """A checked report that waits for the next batch."""

    public_key: str
    received_at: int
    report: PacketReport


@dataclass(frozen=True)
class StoredSettings:
    """The settings as the subscriber needs them, password included."""

    enabled: bool = False
    broker_host: str = ""
    broker_port: int = 1883
    transport: str = "tcp"
    websocket_path: str = "/mqtt"
    username: str = ""
    password: str = field(default="", repr=False)
    use_tls: bool = False
    tls_insecure: bool = False
    topic_prefix: str = "meshcore"
    history_days: int = 7
    read_filter: bool = False
    read_packets: bool = False
    packet_days: int = 3
    packet_max_rows: int = 100_000
    viewpoints: bool = False
    add_contacts: bool = False
    reply: bool = False

    def public(self) -> LanObserverSettings:
        fields = {name: getattr(self, name) for name in LanObserverSettingsUpdate.model_fields}
        password_set = bool(fields.pop("password"))
        return LanObserverSettings(**fields, password_set=password_set)


def _to_observer(row) -> LanObserver:
    return LanObserver(
        public_key=row["public_key"],
        name=row["name"],
        color=row["color"],
        enabled=bool(row["enabled"]),
        created_at=row["created_at"],
        last_seen=row["last_seen"],
        reported_name=row["reported_name"],
        status=LanStatusSnapshot(
            received_at=row["status_received_at"],
            reported_at=row["status_reported_at"],
            data=LanStatus.model_validate_json(row["status"]),
        )
        if row["status"]
        else None,
        config=LanConfigSnapshot(
            received_at=row["config_received_at"],
            reported_at=row["config_reported_at"],
            data=LanConfig.model_validate_json(row["config"]),
        )
        if row["config"]
        else None,
        filter=LanFilterSnapshot(
            received_at=row["filter_received_at"],
            reported_at=row["filter_reported_at"],
            data=LanFilter.model_validate_json(row["filter_stats"]),
        )
        if row["filter_stats"]
        else None,
    )


_PACKET_COLUMNS = (
    "SELECT r.id, r.public_key, r.hash, r.direction, r.head, p.payload, r.snr, r.rssi, r.score, "
    "r.freq_error, r.received_at, r.reported_at "
    "FROM lan_receptions r JOIN lan_packets p ON p.hash = r.hash "
)


def _to_packet(row) -> LanPacket:
    return LanPacket(
        id=row["id"],
        public_key=row["public_key"],
        hash=row["hash"].hex(),
        direction=row["direction"],
        data=(row["head"] + row["payload"]).hex(),
        snr=row["snr"],
        rssi=row["rssi"],
        score=row["score"],
        freq_error=row["freq_error"],
        received_at=row["received_at"],
        reported_at=row["reported_at"],
    )


async def _delete_receptions(conn, rows: list) -> None:
    """Delete these receptions (``id``, ``hash``), and packets nobody reports any more."""
    await conn.executemany("DELETE FROM lan_receptions WHERE id = ?", [(r["id"],) for r in rows])
    await conn.executemany(
        "DELETE FROM lan_packets WHERE hash = ? "
        "AND NOT EXISTS (SELECT 1 FROM lan_receptions r WHERE r.hash = lan_packets.hash)",
        [(packet_hash,) for packet_hash in {r["hash"] for r in rows}],
    )
    if rows:
        await chat.reports_removed(conn)


class LanObserverRepository:
    @staticmethod
    async def get_settings() -> StoredSettings:
        async with db.readonly() as conn:
            async with conn.execute("SELECT * FROM lan_observer_settings WHERE id = 1") as cursor:
                row = await cursor.fetchone()
        if row is None:
            return StoredSettings()
        return StoredSettings(
            enabled=bool(row["enabled"]),
            broker_host=row["broker_host"],
            broker_port=row["broker_port"],
            transport=row["transport"],
            websocket_path=row["websocket_path"],
            username=row["username"],
            password=row["password"],
            use_tls=bool(row["use_tls"]),
            tls_insecure=bool(row["tls_insecure"]),
            topic_prefix=row["topic_prefix"],
            history_days=row["history_days"],
            read_filter=bool(row["read_filter"]),
            read_packets=bool(row["read_packets"]),
            packet_days=row["packet_days"],
            packet_max_rows=row["packet_max_rows"],
            viewpoints=bool(row["viewpoints"]),
            add_contacts=bool(row["add_contacts"]),
            reply=bool(row["reply"]),
        )

    @staticmethod
    async def save_settings(settings: StoredSettings) -> None:
        async with db.tx() as conn:
            await conn.execute(
                "INSERT OR REPLACE INTO lan_observer_settings (id, enabled, broker_host, "
                "broker_port, transport, websocket_path, username, password, use_tls, "
                "tls_insecure, topic_prefix, history_days, read_packets, packet_days, "
                "packet_max_rows, viewpoints, add_contacts, reply, read_filter, rechecked_at) "
                "VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, "
                # No setting, so it stays as it is.
                "COALESCE((SELECT rechecked_at FROM lan_observer_settings WHERE id = 1), 0))",
                (
                    settings.enabled,
                    settings.broker_host,
                    settings.broker_port,
                    settings.transport,
                    settings.websocket_path,
                    settings.username,
                    settings.password,
                    settings.use_tls,
                    settings.tls_insecure,
                    settings.topic_prefix,
                    settings.history_days,
                    settings.read_packets,
                    settings.packet_days,
                    settings.packet_max_rows,
                    settings.viewpoints,
                    settings.add_contacts,
                    settings.reply,
                    settings.read_filter,
                ),
            )

    @staticmethod
    async def list_observers() -> list[LanObserver]:
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT * FROM lan_observers ORDER BY created_at, public_key"
            ) as cursor:
                return [_to_observer(row) for row in await cursor.fetchall()]

    @staticmethod
    async def get_observer(public_key: str) -> LanObserver | None:
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT * FROM lan_observers WHERE public_key = ?", (public_key,)
            ) as cursor:
                row = await cursor.fetchone()
        return _to_observer(row) if row else None

    @staticmethod
    async def add_observer(
        public_key: str, *, name: str, color: str | None, enabled: bool, now: int
    ) -> None:
        async with db.tx() as conn:
            await conn.execute(
                "INSERT INTO lan_observers (public_key, name, color, enabled, created_at) "
                "VALUES (?, ?, ?, ?, ?)",
                (public_key, name, color, enabled, now),
            )

    @staticmethod
    async def set_observer(public_key: str, *, name: str, color: str | None, enabled: bool) -> None:
        async with db.tx() as conn:
            await conn.execute(
                "UPDATE lan_observers SET name = ?, color = ?, enabled = ? WHERE public_key = ?",
                (name, color, enabled, public_key),
            )

    @staticmethod
    async def delete_observer(public_key: str) -> None:
        # Bounded by the row limit; the packets go in pieces, the observer last.
        while True:
            async with db.tx() as conn:
                async with conn.execute(
                    "SELECT id, hash FROM lan_receptions WHERE public_key = ? LIMIT ?",
                    (public_key, PRUNE_CHUNK),
                ) as cursor:
                    rows = list(await cursor.fetchall())
                await _delete_receptions(conn, rows)
            if len(rows) < PRUNE_CHUNK:
                break
        await counts.forget_observer(public_key)
        await mesh.forget_observer(public_key)
        await chat.forget_observer(public_key)
        await filters.forget_observer(public_key)
        async with db.tx() as conn:
            await conn.execute("DELETE FROM lan_status_history WHERE public_key = ?", (public_key,))
            await conn.execute("DELETE FROM lan_observers WHERE public_key = ?", (public_key,))

    @staticmethod
    async def save_status(
        public_key: str,
        status: LanStatus,
        *,
        name: str | None,
        reported_at: int | None,
        now: int,
        history_days: int,
    ) -> None:
        """Replace the newest status; add a history row when the last one is old enough."""
        async with db.tx() as conn:
            await conn.execute(
                "UPDATE lan_observers SET last_seen = ?, reported_name = COALESCE(?, reported_name), "
                "status = ?, status_received_at = ?, status_reported_at = ? WHERE public_key = ?",
                (
                    now,
                    name,
                    status.model_dump_json(exclude_none=True),
                    now,
                    reported_at,
                    public_key,
                ),
            )
            async with conn.execute(
                "SELECT MAX(received_at) FROM lan_status_history WHERE public_key = ?",
                (public_key,),
            ) as cursor:
                row = await cursor.fetchone()
            newest = row[0] if row else None
            # A newest row in the future (our clock was set back) does not block new ones.
            if newest is not None and 0 <= now - newest < HISTORY_SPACING_SECONDS:
                return
            await conn.execute(
                "INSERT OR REPLACE INTO lan_status_history "
                "(public_key, received_at, battery_mv, noise_floor, tx_air_secs, rx_air_secs) "
                "VALUES (?, ?, ?, ?, ?, ?)",
                (
                    public_key,
                    now,
                    status.battery_mv,
                    status.noise_floor,
                    status.tx_air_secs,
                    status.rx_air_secs,
                ),
            )
            await conn.execute(
                "DELETE FROM lan_status_history WHERE public_key = ? AND received_at < ?",
                (public_key, now - history_days * 86400),
            )

    @staticmethod
    async def save_config(
        public_key: str,
        config: LanConfig,
        *,
        name: str | None,
        reported_at: int | None,
        now: int,
    ) -> None:
        async with db.tx() as conn:
            await conn.execute(
                "UPDATE lan_observers SET last_seen = ?, reported_name = COALESCE(?, reported_name), "
                "config = ?, config_received_at = ?, config_reported_at = ? WHERE public_key = ?",
                (
                    now,
                    name,
                    config.model_dump_json(exclude_none=True),
                    now,
                    reported_at,
                    public_key,
                ),
            )

    @staticmethod
    async def prune_history(before: int) -> None:
        """For observers that stopped reporting: their rows are not pruned by a new one."""
        async with db.tx() as conn:
            await conn.execute("DELETE FROM lan_status_history WHERE received_at < ?", (before,))

    @staticmethod
    async def status_history(public_key: str, since: int) -> list[LanStatusSample]:
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT received_at, battery_mv, noise_floor, tx_air_secs, rx_air_secs "
                "FROM lan_status_history WHERE public_key = ? AND received_at >= ? "
                "ORDER BY received_at",
                (public_key, since),
            ) as cursor:
                return [LanStatusSample(**dict(row)) for row in await cursor.fetchall()]

    # ── packets ─────────────────────────────────────────────────────────

    @staticmethod
    async def save_packets(
        batch: list[PendingPacket], own: set[bytes] | None = None
    ) -> list[LanPacket]:
        """Store a batch; returns what is new, oldest first. A repeated report is not.

        ``own``: which of these packets our own radio has, to count them as well and
        take in their nodes and links; None when viewpoints are off.
        """
        last_seen: dict[str, int] = {}
        for item in batch:
            last_seen[item.public_key] = item.received_at
        async with db.tx() as conn:
            async with conn.execute("SELECT MAX(id) FROM lan_receptions") as cursor:
                row = await cursor.fetchone()
            newest = (row[0] if row else None) or 0
            await conn.executemany(
                "INSERT OR IGNORE INTO lan_packets (hash, payload, payload_type, first_seen) "
                "VALUES (?, ?, ?, ?)",
                [
                    (i.report.packet_hash, i.report.payload, i.report.payload_type, i.received_at)
                    for i in batch
                ],
            )
            await conn.executemany(
                "INSERT OR IGNORE INTO lan_receptions (hash, public_key, direction, head, snr, "
                "rssi, score, freq_error, received_at, reported_at) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                [
                    (
                        i.report.packet_hash,
                        i.public_key,
                        i.report.direction,
                        i.report.head,
                        i.report.snr,
                        i.report.rssi,
                        i.report.score,
                        i.report.freq_error,
                        i.received_at,
                        i.report.reported_at,
                    )
                    for i in batch
                ],
            )
            await conn.executemany(
                "UPDATE lan_observers SET last_seen = ? WHERE public_key = ?",
                [(seen, key) for key, seen in last_seen.items()],
            )
            if own is not None:
                await counts.count_new(conn, newest, own)
            async with conn.execute(
                f"{_PACKET_COLUMNS} WHERE r.id > ? ORDER BY r.id", (newest,)
            ) as cursor:
                return [_to_packet(row) for row in await cursor.fetchall()]

    @staticmethod
    async def prune_packets(before: int, max_rows: int) -> int:
        """Remove one piece of what is too old or too much; returns how many rows went.

        Called again until it returns less than ``PRUNE_CHUNK``.
        """
        async with db.tx() as conn:
            async with conn.execute(
                "SELECT id, hash FROM lan_receptions WHERE received_at < ? LIMIT ?",
                (before, PRUNE_CHUNK),
            ) as cursor:
                rows = list(await cursor.fetchall())
            if len(rows) < PRUNE_CHUNK:
                async with conn.execute("SELECT COUNT(*) FROM lan_receptions") as cursor:
                    row = await cursor.fetchone()
                excess = (row[0] if row else 0) - max_rows - len(rows)
                if excess > 0:
                    async with conn.execute(
                        "SELECT id, hash FROM lan_receptions WHERE received_at >= ? "
                        "ORDER BY id LIMIT ?",
                        (before, min(excess, PRUNE_CHUNK - len(rows))),
                    ) as cursor:
                        rows += await cursor.fetchall()
            await _delete_receptions(conn, rows)
        return len(rows)

    @staticmethod
    async def list_packets(
        *,
        limit: int,
        before_id: int | None,
        after_ts: int | None,
        before_ts: int | None,
        observers: list[str] | None = None,
    ) -> list[LanPacket]:
        """Newest first; ``observers``: only what these reported."""
        conditions = [
            (sql, value)
            for sql, value in (
                ("r.id < ?", before_id),
                ("r.received_at >= ?", after_ts),
                ("r.received_at <= ?", before_ts),
            )
            if value is not None
        ]
        wanted = [sql for sql, _ in conditions]
        if observers is not None:
            wanted.append(f"r.public_key IN ({','.join('?' * len(observers))})")
        where = f"WHERE {' AND '.join(wanted)} " if wanted else ""
        async with db.readonly() as conn:
            async with conn.execute(
                f"{_PACKET_COLUMNS} {where}ORDER BY r.id DESC LIMIT ?",
                [*(value for _, value in conditions), *(observers or []), limit],
            ) as cursor:
                return [_to_packet(row) for row in await cursor.fetchall()]

    @staticmethod
    async def packet_reports(packet_hash: bytes, limit: int) -> list[LanPacket]:
        """Every report of one packet, oldest first."""
        async with db.readonly() as conn:
            async with conn.execute(
                f"{_PACKET_COLUMNS} WHERE r.hash = ? ORDER BY r.id LIMIT ?", (packet_hash, limit)
            ) as cursor:
                return [_to_packet(row) for row in await cursor.fetchall()]
