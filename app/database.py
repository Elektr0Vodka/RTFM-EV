import asyncio
import json
import logging
import os
import time
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from contextvars import ContextVar
from pathlib import Path

import aiosqlite

from app.config import settings
from app.location_payloads import may_contain_location
from app.mesh_names import sql_name_key
from app.perf.recorders import db_calls
from app.reaction_payloads import is_reaction_text

logger = logging.getLogger(__name__)

# The shared theme a new database starts with (THEMES in frontend/src/utils/theme.ts).
FRESH_INSTALL_THEME = "mceu-follow-os"

SCHEMA_TABLES = """
CREATE TABLE IF NOT EXISTS contacts (
    public_key TEXT PRIMARY KEY,
    name TEXT,
    type INTEGER DEFAULT 0,
    flags INTEGER DEFAULT 0,
    direct_path TEXT,
    direct_path_len INTEGER,
    direct_path_hash_mode INTEGER,
    direct_path_updated_at INTEGER,
    route_override_path TEXT,
    route_override_len INTEGER,
    route_override_hash_mode INTEGER,
    last_advert INTEGER,
    lat REAL,
    lon REAL,
    last_seen INTEGER,
    on_radio INTEGER DEFAULT 0,
    last_contacted INTEGER,
    first_seen INTEGER,
    last_read_at INTEGER,
    last_read_message_id INTEGER,
    flood_scope_override TEXT,
    favorite INTEGER DEFAULT 0,
    radio_policy TEXT NOT NULL DEFAULT 'auto',
    telemetry_perms INTEGER,
    notes TEXT,
    owner_info TEXT,
    owner_key TEXT,
    manual_lat REAL,
    manual_lon REAL
);

CREATE TABLE IF NOT EXISTS channels (
    key TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    is_hashtag INTEGER DEFAULT 0,
    on_radio INTEGER DEFAULT 0,
    flood_scope_override TEXT,
    path_hash_mode_override INTEGER,
    last_read_at INTEGER,
    last_read_message_id INTEGER,
    favorite INTEGER DEFAULT 0,
    muted INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type TEXT NOT NULL,
    conversation_key TEXT NOT NULL,
    text TEXT NOT NULL,
    sender_timestamp INTEGER,
    received_at INTEGER NOT NULL,
    paths TEXT,
    txt_type INTEGER DEFAULT 0,
    signature TEXT,
    outgoing INTEGER DEFAULT 0,
    acked INTEGER DEFAULT 0,
    send_status TEXT NOT NULL DEFAULT 'confirmed',
    sent_here INTEGER NOT NULL DEFAULT 0,
    sender_name TEXT,
    sender_key TEXT
    -- Deduplication: channel echoes/repeats use a content/time unique index so
    -- duplicate observations reconcile onto a single stored row. Legacy
    -- databases may also gain an incoming-DM content index via migration 44.
    -- Enforced via idx_messages_dedup_null_safe (unique index) rather than a table constraint
    -- to avoid the storage overhead of SQLite's autoindex duplicating every message text.
);

CREATE TABLE IF NOT EXISTS raw_packets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    timestamp INTEGER NOT NULL,
    data BLOB NOT NULL,
    message_id INTEGER,
    payload_hash BLOB,
    rssi INTEGER,
    snr REAL,
    payload_type TEXT,
    route_type TEXT,
    hop_count INTEGER,
    hop_byte_width INTEGER,
    path_signature TEXT,
    FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS contact_advert_paths (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    public_key TEXT NOT NULL,
    path_hex TEXT NOT NULL,
    path_len INTEGER NOT NULL,
    first_seen INTEGER NOT NULL,
    last_seen INTEGER NOT NULL,
    heard_count INTEGER NOT NULL DEFAULT 1,
    best_rssi REAL,
    best_snr REAL,
    last_primary_seen INTEGER,
    UNIQUE(public_key, path_hex, path_len),
    FOREIGN KEY (public_key) REFERENCES contacts(public_key) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS contact_name_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    public_key TEXT NOT NULL,
    name TEXT NOT NULL,
    first_seen INTEGER NOT NULL,
    last_seen INTEGER NOT NULL,
    UNIQUE(public_key, name),
    FOREIGN KEY (public_key) REFERENCES contacts(public_key) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS app_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    max_radio_contacts INTEGER DEFAULT 200,
    favorites TEXT DEFAULT '[]',
    auto_decrypt_dm_on_advert INTEGER DEFAULT 1,
    last_message_times TEXT DEFAULT '{}',
    preferences_migrated INTEGER DEFAULT 0,
    advert_interval INTEGER DEFAULT 0,
    last_advert_time INTEGER DEFAULT 0,
    flood_scope TEXT DEFAULT '',
    blocked_keys TEXT DEFAULT '[]',
    blocked_names TEXT DEFAULT '[]',
    discovery_blocked_types TEXT DEFAULT '[]',
    tracked_telemetry_repeaters TEXT DEFAULT '[]',
    auto_resend_channel INTEGER DEFAULT 0,
    telemetry_interval_hours INTEGER DEFAULT 8,
    vapid_private_key TEXT DEFAULT '',
    vapid_public_key TEXT DEFAULT '',
    push_conversations TEXT DEFAULT '[]',
    radio_presets TEXT DEFAULT ''
);
INSERT OR IGNORE INTO app_settings (id) VALUES (1);

CREATE TABLE IF NOT EXISTS fanout_configs (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL,
    name TEXT NOT NULL,
    enabled INTEGER DEFAULT 0,
    config TEXT NOT NULL DEFAULT '{}',
    scope TEXT NOT NULL DEFAULT '{}',
    sort_order INTEGER DEFAULT 0,
    created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS repeater_telemetry_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    public_key TEXT NOT NULL,
    timestamp INTEGER NOT NULL,
    data TEXT NOT NULL,
    FOREIGN KEY (public_key) REFERENCES contacts(public_key) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS push_subscriptions (
    id TEXT PRIMARY KEY,
    endpoint TEXT NOT NULL,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    label TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    last_success_at INTEGER,
    failure_count INTEGER DEFAULT 0,
    UNIQUE(endpoint)
);
"""

# Indexes are created after migrations so that legacy databases have all
# required columns (e.g. sender_key, added by migration 25) before index
# creation runs.
SCHEMA_INDEXES = """
CREATE INDEX IF NOT EXISTS idx_messages_received ON messages(received_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_messages_dedup_null_safe
    ON messages(type, conversation_key, text, COALESCE(sender_timestamp, 0))
    WHERE type = 'CHAN';
CREATE UNIQUE INDEX IF NOT EXISTS idx_messages_incoming_priv_dedup
    ON messages(type, conversation_key, text, COALESCE(sender_timestamp, 0), COALESCE(sender_key, ''))
    WHERE type = 'PRIV' AND outgoing = 0;
CREATE INDEX IF NOT EXISTS idx_messages_sender_key ON messages(sender_key);
CREATE INDEX IF NOT EXISTS idx_messages_pagination
    ON messages(type, conversation_key, received_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_messages_unread_covering
    ON messages(type, conversation_key, outgoing, received_at);
CREATE INDEX IF NOT EXISTS idx_raw_packets_message_id ON raw_packets(message_id);
CREATE INDEX IF NOT EXISTS idx_raw_packets_timestamp ON raw_packets(timestamp);
CREATE UNIQUE INDEX IF NOT EXISTS idx_raw_packets_payload_hash ON raw_packets(payload_hash);
CREATE INDEX IF NOT EXISTS idx_contacts_type_last_seen ON contacts(type, last_seen);
CREATE INDEX IF NOT EXISTS idx_messages_type_received_conversation
    ON messages(type, received_at, conversation_key);
CREATE INDEX IF NOT EXISTS idx_contact_advert_paths_recent
    ON contact_advert_paths(public_key, last_seen DESC);
CREATE INDEX IF NOT EXISTS idx_contact_name_history_key
    ON contact_name_history(public_key, last_seen DESC);
CREATE INDEX IF NOT EXISTS idx_repeater_telemetry_pk_ts
    ON repeater_telemetry_history(public_key, timestamp);
"""


# Reader connections for file databases. Each has its own page cache, so the
# worst-case extra memory is the sum of the reader caches (see CACHE_TIERS).
# The pool hands out the largest free reader first (lowest index on a tie), so
# sequential reads keep reusing one warm reader, and the others only fill
# their caches under concurrent reads. On a host with enough memory every
# cache matches the writer's so hot indexes fit; on a slow volume a cache miss
# is a real disk read.
READER_POOL_SIZE = 3
READER_CACHE_KB = 64000
WRITER_CACHE_KB = 64000

# Page cache per connection on small hosts (KB). Four connections at 64 MB can
# take 256 MB on a 1 GB Pi. Tiers by total memory (the cgroup limit when one is
# set, else MemTotal), largest first; at or above the first threshold, or when
# memory cannot be read (Windows, macOS), every connection keeps 64 MB.
# The writer shrinks first: it inserts at the right edge of the time indexes
# and needs only the interior pages of the random-key ones, a few MB per index.
# The first reader stays large, because the pool hands out the largest free
# reader first, so sequential reads (most of them) all run on it and the hot
# indexes stay cached there. A cache smaller than the hot index made queries
# about 10 times slower on a host without OS page cache (Docker Desktop bind
# mount); the other readers only serve concurrent reads. On Linux, memory left
# to the OS page cache still caches the same file pages.
# (min total bytes, writer KB, reader KB list) -- one entry per reader.
_GIB = 1024 * 1024 * 1024
CACHE_TIERS: list[tuple[int, int, list[int]]] = [
    (3 * _GIB, WRITER_CACHE_KB, [READER_CACHE_KB] * READER_POOL_SIZE),  # 256 MB
    (_GIB * 3 // 2, 32000, [64000, 32000, 32000]),  # 2 GB Pi: 160 MB
    (_GIB * 3 // 4, 16000, [64000, 16000, 16000]),  # 1 GB Pi: 112 MB
    (0, 8000, [32000, 8000, 8000]),  # 512 MB: 56 MB
]

# Linux memory sources, module-level so tests can point them at files.
CGROUP_V2_MEMORY_MAX = "/sys/fs/cgroup/memory.max"
CGROUP_V1_MEMORY_LIMIT = "/sys/fs/cgroup/memory/memory.limit_in_bytes"
PROC_MEMINFO = "/proc/meminfo"
# cgroup v1 reports "no limit" as a number near 2**63.
_CGROUP_NO_LIMIT = 1 << 60


def _read_text(path: str) -> str | None:
    try:
        with open(path, encoding="ascii") as f:
            return f.read()
    except (OSError, ValueError):
        return None


def total_memory_bytes() -> int | None:
    """Memory this process can use: the cgroup limit if set, else MemTotal.

    Returns the smaller of the two when both are known, None when neither can
    be read (non-Linux hosts).
    """
    found: list[int] = []
    for path in (CGROUP_V2_MEMORY_MAX, CGROUP_V1_MEMORY_LIMIT):
        text = _read_text(path)
        if text is None:
            continue
        value = text.strip()
        if value.isdigit() and 0 < int(value) < _CGROUP_NO_LIMIT:
            found.append(int(value))
            break
    meminfo = _read_text(PROC_MEMINFO)
    if meminfo is not None:
        for line in meminfo.splitlines():
            if line.startswith("MemTotal:"):
                parts = line.split()
                if len(parts) >= 2 and parts[1].isdigit():
                    found.append(int(parts[1]) * 1024)
                break
    return min(found) if found else None


def cache_plan(total_bytes: int | None, override_kb: int = 0) -> tuple[int, list[int]]:
    """(writer KB, reader KB per reader) for this host.

    ``override_kb`` > 0 (``MESHCORE_SQLITE_CACHE_KB``) sets every connection
    to that size, whatever the memory.
    """
    if override_kb > 0:
        return override_kb, [override_kb] * READER_POOL_SIZE
    if total_bytes is None:
        return WRITER_CACHE_KB, [READER_CACHE_KB] * READER_POOL_SIZE
    for min_bytes, writer_kb, reader_kbs in CACHE_TIERS:
        if total_bytes >= min_bytes:
            return writer_kb, list(reader_kbs)
    return CACHE_TIERS[-1][1], list(CACHE_TIERS[-1][2])


# Long analytics reads (map links, channel stats, retention stats, ...) use
# ``heavy_readonly()``. At most this many run at once, so one reader is always
# left for short reads (settings fallback, health, the packet path).
HEAVY_READ_LIMIT = READER_POOL_SIZE - 1

# Set while a task is inside heavy_readonly(), so a nested heavy read does not
# wait for a second permit (two outer heavy reads would deadlock on that).
_in_heavy_read: ContextVar[bool] = ContextVar("_in_heavy_read", default=False)
# ``time.monotonic()`` after which SQLite itself stops this task's reads.
# Cancelling a task does not: the statement runs on in its thread and the
# reader stays busy. Set by the MCP tools (app/mcp_server/server.py).
read_deadline: ContextVar[float | None] = ContextVar("read_deadline", default=None)
_DEADLINE_CHECK_STEPS = 20_000


@asynccontextmanager
async def _stopped_at_deadline(conn: aiosqlite.Connection) -> AsyncIterator[None]:
    """Abort statements on ``conn`` past ``read_deadline`` (OperationalError)."""
    deadline = read_deadline.get()
    if deadline is None:
        yield
        return
    await conn.set_progress_handler(lambda: int(time.monotonic() > deadline), _DEADLINE_CHECK_STEPS)
    try:
        yield
    finally:
        # Queued behind a running statement, so the reader is idle after this.
        await conn.set_progress_handler(None, 0)  # type: ignore[arg-type]


# Size the WAL file is cut back to when the writer restarts the log after a
# complete checkpoint. Without it a WAL that grew while a long read pinned an
# old snapshot (checkpoints cannot pass that reader) keeps its peak size on
# disk forever. Normal use stays far below this: autocheckpoint
# (wal_autocheckpoint, default 1000 pages = about 4 MB) resets the log long
# before, so the limit only trims after a spike and never causes a
# truncate/regrow cycle on every checkpoint. VACUUM INTO (backups) writes to
# its own file, and the retention pruner's incremental_vacuum steps are small
# write transactions, so neither is affected beyond normal WAL use.
WAL_SIZE_LIMIT_BYTES = 64 * 1024 * 1024

# Planner statistics upkeep (sqlite_stat1). Reads run on the reader pool, so
# the writer never "uses" stats itself; mask 0x10000 makes optimize check every
# table for a 10x row-count change, 0x10 keeps its own temporary analysis limit
# (SQLite 3.46+) and 0x02 runs ANALYZE where needed. ANALYZE_ROW_LIMIT caps the
# rows ANALYZE reads per index on older SQLite builds, so a 1 GB database on a
# Pi stays cheap. https://www.sqlite.org/pragma.html#pragma_optimize
OPTIMIZE_MASK = 0x10012
ANALYZE_ROW_LIMIT = 400
# Run after startup in the background (after migrations, which may add
# indexes), then again after every retention prune.
STARTUP_OPTIMIZE_DELAY_S = 30
# ANALYZE writes sqlite_stat1, so it needs the database write lock; on a
# second connection it makes the writer fail with "database is locked". It
# also counts every row of what it analyzes, whatever the analysis limit. On a
# database that was never analyzed, one ``PRAGMA optimize`` analyzes every
# table in a single statement: 85 s on the live 1 GB file after an update,
# with every write waiting. So ``optimize`` first analyzes each index (or
# index-less table) that has no statistics yet in its own short write-lock
# hold, then runs ``PRAGMA optimize`` for the 10x row-count checks.
_PENDING_ANALYSIS_SQL = """
    SELECT m.type, m.name, m.tbl_name FROM sqlite_master AS m
    WHERE m.tbl_name NOT LIKE 'sqlite_%'
      AND (
        (m.type = 'index' AND m.sql IS NOT NULL)
        OR (m.type = 'table' AND NOT EXISTS (
              SELECT 1 FROM sqlite_master AS i
              WHERE i.type = 'index' AND i.tbl_name = m.name))
      )
    ORDER BY m.tbl_name, m.name
"""


_PoolItem = tuple[int, int, aiosqlite.Connection]


def _remove_partial(path: str) -> None:
    try:
        os.remove(path)
    except FileNotFoundError:
        pass
    except OSError as err:
        logger.warning("Could not remove the unfinished backup %s: %s", path, err)


class Database:
    """aiosqlite wrapper: one locked writer connection plus a reader pool.

    Why the lock: aiosqlite runs one ``sqlite3.Connection`` on a background
    worker thread and serializes statement execution there. But SQLite's
    ``COMMIT`` fails with ``OperationalError: cannot commit transaction -
    SQL statements in progress`` whenever *any* cursor on the connection has
    a live prepared statement (a ``SELECT`` that returned ``SQLITE_ROW`` but
    hasn't been fully consumed or closed). Under concurrent coroutines, one
    task's in-flight ``fetchone()`` can still be in ``SQLITE_ROW`` state when
    another task's ``commit()`` runs on the worker - triggering the error.

    Fix: all DB work goes through ``tx()`` (writes) or ``readonly()`` (reads),
    both of which acquire ``self._lock``. The lock is non-reentrant (asyncio
    default) by design - nested ``tx()`` calls are a bug. Repository methods
    that compose multiple operations factor the raw SQL into private helpers
    that take a ``conn`` and don't lock; the public method acquires the lock
    once and calls those helpers.

    Why reads use separate connections: on a single connection, a read in
    ``SQLITE_ROW`` state is precisely the live statement that breaks a
    concurrent writer's commit, so reads used to hold the same lock and a
    slow analytics read stalled packet ingest. ``readonly()`` now hands out a
    connection from a small reader pool instead. WAL lets those readers run
    alongside the writer; each read sees the last committed state. Reader
    connections set ``query_only`` so a stray write fails loudly.

    ``:memory:`` databases (tests) cannot share data across connections, so
    there ``readonly()`` falls back to the writer under the lock, with
    ``query_only`` switched on for the duration of the block.
    """

    def __init__(self, db_path: str):
        self.db_path = db_path
        self._connection: aiosqlite.Connection | None = None
        self._lock = asyncio.Lock()
        self._readers: list[aiosqlite.Connection] = []
        # Items are (-cache KB, index, conn): the largest free reader first,
        # then the lowest index, so sequential reads reuse one warm reader.
        self._reader_pool: asyncio.PriorityQueue[_PoolItem] | None = None
        self.writer_cache_kb = WRITER_CACHE_KB
        self.reader_cache_kb: list[int] = [READER_CACHE_KB] * READER_POOL_SIZE
        self._cache_source = ""
        self._optimize_task: asyncio.Task[None] | None = None
        self._heavy_reads = asyncio.Semaphore(HEAVY_READ_LIMIT)

    @asynccontextmanager
    async def tx(self) -> AsyncIterator[aiosqlite.Connection]:
        """Acquire the connection for a write transaction.

        Commits on clean exit, rolls back on exception. Callers MUST close
        every cursor opened inside the block (use ``async with conn.execute(...)
        as cursor:``) so no prepared statement is alive when commit runs.

        The lock serializes concurrent writers AND ensures no reader's cursor
        is alive during the commit. Nested calls will deadlock - factor shared
        SQL into helpers that accept ``conn`` and do not re-enter ``tx()``.
        """
        waited = time.perf_counter()
        async with self._lock:
            if self._connection is None:
                raise RuntimeError("Database not connected")
            conn = self._connection
            held = time.perf_counter()
            failed = False
            try:
                yield conn
            except BaseException:
                failed = True
                await conn.rollback()
                raise
            else:
                await conn.commit()
            finally:
                done = time.perf_counter()
                db_calls.record_here(
                    "write",
                    wait_ms=(held - waited) * 1000,
                    hold_ms=(done - held) * 1000,
                    error=failed,
                )

    @asynccontextmanager
    async def readonly(self) -> AsyncIterator[aiosqlite.Connection]:
        """Acquire a connection for a read. No commit, no rollback.

        Does not wait for the write lock (see class docstring). Callers MUST
        fully consume or close cursors before the block exits (use
        ``async with conn.execute(...) as cursor:`` + ``fetchall`` /
        ``fetchone``): an open statement pins that reader to an old snapshot
        and holds back WAL checkpoints.
        """
        pool = self._reader_pool
        waited = time.perf_counter()
        failed = False
        if pool is not None:
            item = await pool.get()
            conn = item[2]
            held = time.perf_counter()
            try:
                async with _stopped_at_deadline(conn):
                    yield conn
            except BaseException:
                failed = True
                raise
            finally:
                pool.put_nowait(item)
                self._record_read(waited, held, failed)
            return

        async with self._lock:
            if self._connection is None:
                raise RuntimeError("Database not connected")
            conn = self._connection
            held = time.perf_counter()
            await conn.execute("PRAGMA query_only = ON")
            try:
                async with _stopped_at_deadline(conn):
                    yield conn
            except BaseException:
                failed = True
                raise
            finally:
                await conn.execute("PRAGMA query_only = OFF")
                self._record_read(waited, held, failed)

    @asynccontextmanager
    async def heavy_readonly(self) -> AsyncIterator[aiosqlite.Connection]:
        """``readonly()`` for long analytics reads, at most HEAVY_READ_LIMIT at once.

        Waits for a heavy-read permit before taking a reader, so these reads
        can hold at most two of the three readers and a short read never
        queues behind them all. The wait is a plain ``asyncio`` wait: cancelling
        the task (shutdown, a timeout) ends it. A heavy read nested in another
        one reuses the outer permit; a plain ``readonly()`` inside one takes a
        reader as usual. Same cursor rules as ``readonly()``.
        """
        if _in_heavy_read.get():
            async with self.readonly() as conn:
                yield conn
            return
        async with self._heavy_reads:
            token = _in_heavy_read.set(True)
            try:
                async with self.readonly() as conn:
                    yield conn
            finally:
                _in_heavy_read.reset(token)

    @staticmethod
    def _record_read(waited: float, held: float, failed: bool) -> None:
        done = time.perf_counter()
        db_calls.record_here(
            "read", wait_ms=(held - waited) * 1000, hold_ms=(done - held) * 1000, error=failed
        )

    async def backup_to(self, target_path: str) -> None:
        """Write a consistent snapshot of the database to ``target_path``.

        Runs ``VACUUM INTO`` on the live connection under the lock. VACUUM reads
        a single consistent transactional view, so the snapshot is safe against
        WAL torn writes (unlike a raw file copy) and needs no second connection.

        ``target_path`` MUST NOT already exist (VACUUM INTO refuses to overwrite).
        A ``commit()`` first clears any stray implicit transaction, since VACUUM
        cannot run inside one.

        A failed or cancelled run removes what it wrote (the file and its
        journal), never a file that was there before. Cancelling waits for the
        copy to end first: it runs on in the SQLite thread, which would keep
        writing the file, or only then create it.
        """
        async with self._lock:
            if self._connection is None:
                raise RuntimeError("Database not connected")
            await self._connection.commit()
            written = [
                path for path in (target_path, f"{target_path}-journal") if not os.path.exists(path)
            ]
            copy = asyncio.ensure_future(self._connection.execute("VACUUM INTO ?", (target_path,)))
            try:
                await asyncio.shield(copy)
            except BaseException:
                while not copy.done():
                    try:
                        await asyncio.wait([copy])
                    except asyncio.CancelledError:
                        pass  # asked again; the file still has to go
                if not copy.cancelled():
                    copy.exception()  # seen, so asyncio does not report it
                for path in written:
                    _remove_partial(path)
                raise

    async def optimize(self) -> None:
        """Refresh planner statistics on the writer.

        Indexes (and index-less tables) with rows but no sqlite_stat1 entry yet
        are analyzed one at a time, each in its own write-lock hold, so other
        writes get the lock in between. Then ``PRAGMA optimize`` re-analyzes
        tables whose row count changed 10x; usually a no-op. Best effort: a
        failure is logged and swallowed.
        """
        started = time.perf_counter()
        longest = (0.0, "")
        analyzed = 0
        try:
            for name in await self._pending_analysis():
                quoted = name.replace('"', '""')
                hold = await self._write_locked(f'ANALYZE "{quoted}"')
                if hold is None:
                    return
                analyzed += 1
                longest = max(longest, (hold, name))
            hold = await self._write_locked(f"PRAGMA optimize = {OPTIMIZE_MASK}")
            if hold is None:
                return
            longest = max(longest, (hold, "PRAGMA optimize"))
        except Exception as e:  # noqa: BLE001 - statistics upkeep is best-effort
            logger.warning("PRAGMA optimize failed: %s", e)
            return
        logger.info(
            "PRAGMA optimize took %.2f s (%d analyzed one by one, longest write-lock hold "
            "%.2f s: %s)",
            time.perf_counter() - started,
            analyzed,
            longest[0],
            longest[1],
        )

    async def _write_locked(self, sql: str) -> float | None:
        """Run one statistics statement under the write lock.

        Returns how long the lock was held, or None when not connected.
        """
        async with self._lock:
            if self._connection is None:
                return None
            held = time.perf_counter()
            await self._connection.commit()
            await self._connection.execute(f"PRAGMA analysis_limit = {ANALYZE_ROW_LIMIT}")
            async with self._connection.execute(sql):
                pass
            await self._connection.commit()
            return time.perf_counter() - held

    async def _pending_analysis(self) -> list[str]:
        """Indexes and index-less tables that have rows but no statistics yet."""
        if self._connection is None:
            return []
        pending: list[str] = []
        async with self.readonly() as conn:
            async with conn.execute(
                "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'sqlite_stat1'"
            ) as cur:
                has_stats = await cur.fetchone() is not None
            analyzed: set[str] = set()
            if has_stats:
                async with conn.execute("SELECT DISTINCT tbl, idx FROM sqlite_stat1") as cur:
                    for tbl, idx in await cur.fetchall():
                        analyzed.add(idx if idx is not None else tbl)
            async with conn.execute(_PENDING_ANALYSIS_SQL) as cur:
                candidates = list(await cur.fetchall())
            non_empty: dict[str, bool] = {}
            for _kind, name, table in candidates:
                if name in analyzed:
                    continue
                if table not in non_empty:
                    quoted = table.replace('"', '""')
                    async with conn.execute(f'SELECT 1 FROM "{quoted}" LIMIT 1') as cur:
                        non_empty[table] = await cur.fetchone() is not None
                if non_empty[table]:
                    pending.append(name)
        return pending

    async def _optimize_after_start(self) -> None:
        # Shortly after startup, so a first full ANALYZE does not delay it.
        await asyncio.sleep(STARTUP_OPTIMIZE_DELAY_S)
        await self.optimize()

    async def connect(self) -> None:
        logger.info("Connecting to database at %s", self.db_path)
        Path(self.db_path).parent.mkdir(parents=True, exist_ok=True)
        self._connection = await aiosqlite.connect(self.db_path)
        self._connection.row_factory = aiosqlite.Row

        # WAL mode: faster writes, concurrent readers during writes, no journal file churn.
        # Persists in the DB file but we set it explicitly on every connection.
        await self._connection.execute("PRAGMA journal_mode = WAL")

        # synchronous = NORMAL is safe with WAL - only the most recent
        # transaction can be lost on an OS crash (no corruption risk).
        # Reduces fsync overhead vs. the default FULL.
        await self._connection.execute("PRAGMA synchronous = NORMAL")

        # Per connection; only the writer restarts the WAL, so only it needs it.
        await self._connection.execute(f"PRAGMA journal_size_limit = {WAL_SIZE_LIMIT_BYTES}")

        # Retry for up to 5s on lock contention instead of failing instantly.
        # Matters when a second connection (e.g. VACUUM) touches the DB.
        await self._connection.execute("PRAGMA busy_timeout = 5000")

        # Page cache (negative value = KB), sized from host memory (CACHE_TIERS):
        # 64 MB per connection unless the host is small or the env overrides.
        total = total_memory_bytes()
        self.writer_cache_kb, self.reader_cache_kb = cache_plan(total, settings.sqlite_cache_kb)
        self._cache_source = (
            "MESHCORE_SQLITE_CACHE_KB"
            if settings.sqlite_cache_kb > 0
            else f"{total // (1024 * 1024)} MB memory"
            if total is not None
            else "memory unknown, defaults"
        )
        await self._connection.execute(f"PRAGMA cache_size = -{self.writer_cache_kb}")

        # Keep temp tables and sort spills in memory instead of on disk.
        await self._connection.execute("PRAGMA temp_store = MEMORY")

        # Incremental auto-vacuum: freed pages are reclaimable via
        # PRAGMA incremental_vacuum without a full VACUUM. Must be set before
        # the first table is created (for new databases); for existing databases
        # migration 20 handles the one-time VACUUM to restructure the file.
        await self._connection.execute("PRAGMA auto_vacuum = INCREMENTAL")

        # Foreign key enforcement: must be set per-connection (not persisted).
        # Disabled during schema init and migrations to avoid issues with
        # historical table-rebuild migrations that may temporarily violate
        # constraints, then re-enabled for all subsequent application queries.
        await self._connection.execute("PRAGMA foreign_keys = OFF")

        # Asked before the schema is created: a database without any table is a
        # new install. One that was ever used has tables, however old it is.
        async with self._connection.execute(
            "SELECT 1 FROM sqlite_master WHERE type = 'table' LIMIT 1"
        ) as cursor:
            new_install = await cursor.fetchone() is None

        await self._connection.executescript(SCHEMA_TABLES)
        await self._connection.commit()
        logger.debug("Database tables initialized")

        # Run any pending migrations before creating indexes, so that
        # legacy databases have all required columns first.
        from app.migrations import run_migrations

        await run_migrations(self._connection)

        # A new install starts with the MCEU look, as a shared setting that can be
        # changed like any other. An existing install is never given one: there
        # "nothing chosen" goes on meaning the theme it has always meant. A radio
        # added to a multi-radio install gets a new database in an existing one.
        if new_install and not settings.added_radio:
            await self._connection.execute(
                "UPDATE app_settings SET interface_settings = ? WHERE id = 1",
                (json.dumps({"theme": FRESH_INSTALL_THEME}),),
            )

        await self._connection.executescript(SCHEMA_INDEXES)
        await self._connection.commit()
        logger.debug("Database indexes initialized")

        # Enable FK enforcement for all application queries from this point on.
        await self._connection.execute("PRAGMA foreign_keys = ON")
        logger.debug("Foreign key enforcement enabled")

        await self._register_functions(self._connection)

        if self.db_path != ":memory:":
            pool: asyncio.PriorityQueue[_PoolItem] = asyncio.PriorityQueue()
            for index, cache_kb in enumerate(self.reader_cache_kb):
                reader = await self._open_reader(cache_kb)
                self._readers.append(reader)
                pool.put_nowait((-cache_kb, index, reader))
            self._reader_pool = pool
            logger.info(
                "SQLite page cache: writer %d KB, readers %s KB (%s)",
                self.writer_cache_kb,
                "/".join(str(kb) for kb in self.reader_cache_kb),
                self._cache_source,
            )
            self._optimize_task = asyncio.create_task(self._optimize_after_start())

    @staticmethod
    async def _register_functions(conn: aiosqlite.Connection) -> None:
        # SQL helper so the unread-mention query can skip reaction payloads
        # (a channel reaction names its target with "@[Name]").
        await conn.create_function("is_reaction_text", 1, is_reaction_text, deterministic=True)
        # SQL prefilter for the shared-locations scan.
        await conn.create_function(
            "may_contain_location", 1, may_contain_location, deterministic=True
        )
        # A name as a person reads it, for comparing with the user's lists.
        await conn.create_function("mesh_name_key", 1, sql_name_key, deterministic=True)

    async def _open_reader(self, cache_kb: int) -> aiosqlite.Connection:
        # Opened after migrations, so readers always see the final schema.
        # journal_mode (WAL) persists in the file; the rest is per-connection.
        reader = await aiosqlite.connect(self.db_path)
        reader.row_factory = aiosqlite.Row
        await reader.execute("PRAGMA busy_timeout = 5000")
        await reader.execute(f"PRAGMA cache_size = -{cache_kb}")
        await reader.execute("PRAGMA temp_store = MEMORY")
        await reader.execute("PRAGMA query_only = ON")
        await self._register_functions(reader)
        return reader

    async def disconnect(self) -> None:
        if self._optimize_task is not None:
            self._optimize_task.cancel()
            try:
                await self._optimize_task
            except asyncio.CancelledError:
                pass
            self._optimize_task = None
        self._reader_pool = None
        for reader in self._readers:
            await reader.close()
        self._readers = []
        if self._connection:
            await self._connection.close()
            self._connection = None
            logger.debug("Database connection closed")

    def reader_pool_status(self) -> tuple[int, int]:
        """(reader connections, readers busy right now) for the Performance page."""
        pool = self._reader_pool
        if pool is None:
            return 0, 0
        return len(self._readers), max(0, len(self._readers) - pool.qsize())

    @property
    def conn(self) -> aiosqlite.Connection:
        if not self._connection:
            raise RuntimeError("Database not connected")
        return self._connection


db = Database(settings.database_path)
