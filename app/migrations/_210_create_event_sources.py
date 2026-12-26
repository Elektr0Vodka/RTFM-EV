import aiosqlite


async def migrate(conn: aiosqlite.Connection) -> None:
    """Event log: ``event_sources``, one row per automatic source the user touched.

    No row is created: a source without a row is off. ``since`` is the time from
    which its events count, ``settings`` its levels and ``state`` what it
    remembers between runs (both JSON). ``last_error`` is shown on the Event log
    page until a run succeeds.

    ``event_marks.ongoing`` marks a period of a source that is still going on: it
    has no end yet, and it belongs on every graph after its start.

    Idempotent: ``IF NOT EXISTS``, the column only when missing, no data step.
    """
    await conn.execute(
        """
        CREATE TABLE IF NOT EXISTS event_sources (
            id TEXT PRIMARY KEY,
            enabled INTEGER NOT NULL DEFAULT 0,
            since INTEGER,
            lang TEXT,
            settings TEXT NOT NULL DEFAULT '{}',
            state TEXT NOT NULL DEFAULT '{}',
            last_run_at INTEGER,
            last_error TEXT,
            last_error_at INTEGER
        )
        """
    )
    async with conn.execute("PRAGMA table_info(event_marks)") as cursor:
        columns = {row[1] for row in await cursor.fetchall()}
    if columns:
        if "ongoing" not in columns:
            await conn.execute(
                "ALTER TABLE event_marks ADD COLUMN ongoing INTEGER NOT NULL DEFAULT 0"
            )
        await conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_event_marks_ongoing "
            "ON event_marks(starts_at) WHERE ongoing = 1"
        )
    await conn.commit()
