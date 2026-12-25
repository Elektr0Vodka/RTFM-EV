import aiosqlite

# (builtin key, English name, colour token, shape, shown by default). The frontend
# translates the name by its key; the stored one is for API users.
BUILTIN_CATEGORIES = (
    ("firmware", "Firmware", "blue", "arrow", 1),
    ("radio", "Radio settings", "violet", "diamond", 1),
    ("hardware", "Hardware", "teal", "square", 1),
    ("spam", "Spam", "orange", "triangle", 1),
    ("outage", "Outage", "red", "cross", 1),
    ("app", "App update", "emerald", "star", 1),
    ("note", "Note", "slate", "flag", 1),
)


async def migrate(conn: aiosqlite.Connection) -> None:
    """Event log: ``event_categories`` and ``event_marks``.

    No event is created: the log is empty until the user adds one.

    ``subject_type`` is ``install`` (key null), ``contact``, ``channel``, ``radio``
    or ``region``. ``source`` is ``manual`` or ``auto:<source id>``; ``source_ref``
    is unique within a source (null for manual events, which SQLite does not
    count as equal). ``edited`` marks an event found by the app that the user
    changed since. ``deleted`` is the tombstone of such an event: the row keeps
    only ``source`` and ``source_ref``, so its source cannot add it again. A
    manual event is really deleted.

    No foreign key to contacts or channels: an event outlives them.

    Idempotent: ``CREATE ... IF NOT EXISTS`` and built-ins only when missing.
    """
    await conn.execute(
        """
        CREATE TABLE IF NOT EXISTS event_categories (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            builtin TEXT UNIQUE,
            name TEXT NOT NULL,
            colour TEXT NOT NULL,
            shape TEXT NOT NULL,
            shown_by_default INTEGER NOT NULL DEFAULT 1,
            hidden INTEGER NOT NULL DEFAULT 0,
            sort INTEGER NOT NULL DEFAULT 0
        )
        """
    )
    await conn.execute(
        """
        CREATE TABLE IF NOT EXISTS event_marks (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            category_id INTEGER NOT NULL REFERENCES event_categories(id),
            title TEXT NOT NULL,
            note TEXT,
            starts_at INTEGER NOT NULL,
            ends_at INTEGER,
            subject_type TEXT NOT NULL DEFAULT 'install',
            subject_key TEXT,
            kind TEXT,
            source TEXT NOT NULL DEFAULT 'manual',
            source_ref TEXT,
            hidden INTEGER NOT NULL DEFAULT 0,
            edited INTEGER NOT NULL DEFAULT 0,
            deleted INTEGER NOT NULL DEFAULT 0,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL,
            UNIQUE (source, source_ref)
        )
        """
    )
    await conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_event_marks_starts_at ON event_marks(starts_at)"
    )
    await conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_event_marks_subject "
        "ON event_marks(subject_type, subject_key, starts_at)"
    )
    # Periods that began before the range a graph shows but reach into it.
    await conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_event_marks_ends_at "
        "ON event_marks(ends_at) WHERE ends_at IS NOT NULL"
    )
    for sort, (key, name, colour, shape, shown) in enumerate(BUILTIN_CATEGORIES):
        await conn.execute(
            "INSERT OR IGNORE INTO event_categories "
            "(builtin, name, colour, shape, shown_by_default, sort) VALUES (?, ?, ?, ?, ?, ?)",
            (key, name, colour, shape, shown, sort),
        )
    await conn.commit()
