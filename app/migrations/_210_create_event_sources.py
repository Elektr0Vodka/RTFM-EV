import aiosqlite


async def migrate(conn: aiosqlite.Connection) -> None:
    """Event log: ``event_sources``, one row per automatic source the user touched.

    No row is created: a source without a row is off. ``since`` is the time from
    which its events count, ``settings`` its levels and ``state`` what it
    remembers between runs (both JSON). ``last_error`` is shown on the Event log
    page until a run succeeds.

    Idempotent: ``CREATE TABLE IF NOT EXISTS``, no data step.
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
    await conn.commit()
