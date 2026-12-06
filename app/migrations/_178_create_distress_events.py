import aiosqlite


async def migrate(conn: aiosqlite.Connection) -> None:
    """Create ``distress_events`` and the ``app_settings.distress_alerts`` switch set.

    ``distress_events``: one row per received message recognised as a distress
    call (MECP, FieldMesh ``!SOS``, keyword). The row copies what the alert
    needs (conversation, sender, text, position), so it outlives message
    retention: ``message_id`` is ``ON DELETE SET NULL``, not a cascade.
    ``message_id`` is UNIQUE, so a message that is broadcast again (an extra
    path) never makes a second alert. ``alarm`` 1 means it raises an alarm
    (MECP MAYDAY/URGENT that is no drill, FieldMesh in an "sos" channel, the
    keyword); ``throttled`` 1 means it was stored without sound or push.
    ``acknowledged_at`` is set by the user. The index serves the open list.

    ``app_settings.distress_alerts`` (TEXT, JSON object, default ``'{}'``):
    which detectors run, the keyword and the push switch. Missing keys take the
    defaults in ``app/distress.py``.

    Idempotent: ``IF NOT EXISTS`` and a column check; skips a missing
    ``app_settings`` table.
    """
    await conn.execute(
        """
        CREATE TABLE IF NOT EXISTS distress_events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            message_id INTEGER UNIQUE
                REFERENCES messages(id) ON DELETE SET NULL,
            msg_type TEXT NOT NULL,
            conversation_key TEXT NOT NULL,
            conversation_name TEXT,
            sender_key TEXT,
            sender_name TEXT,
            kind TEXT NOT NULL,
            severity INTEGER,
            codes TEXT NOT NULL DEFAULT '',
            drill INTEGER NOT NULL DEFAULT 0,
            alarm INTEGER NOT NULL DEFAULT 0,
            throttled INTEGER NOT NULL DEFAULT 0,
            lat REAL,
            lon REAL,
            battery INTEGER,
            text TEXT NOT NULL,
            received_at INTEGER NOT NULL,
            acknowledged_at INTEGER
        )
        """
    )
    await conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_distress_events_open "
        "ON distress_events (acknowledged_at, alarm, received_at)"
    )
    tables_cursor = await conn.execute("SELECT name FROM sqlite_master WHERE type='table'")
    tables = {row[0] for row in await tables_cursor.fetchall()}
    if "app_settings" in tables:
        col_cursor = await conn.execute("PRAGMA table_info(app_settings)")
        if "distress_alerts" not in {row[1] for row in await col_cursor.fetchall()}:
            await conn.execute(
                "ALTER TABLE app_settings ADD COLUMN distress_alerts TEXT NOT NULL DEFAULT '{}'"
            )
    await conn.commit()
