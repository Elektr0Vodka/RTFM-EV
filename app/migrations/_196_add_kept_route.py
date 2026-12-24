import aiosqlite

COLUMNS = (
    # Write the routing override back when the radio replaced it.
    ("route_keep", "INTEGER NOT NULL DEFAULT 0"),
    # When the current routing override was set. NULL for older overrides.
    ("route_override_set_at", "INTEGER"),
    # When the radio last had another route than the routing override.
    ("route_replaced_at", "INTEGER"),
    # When the routing override was last written back to the radio.
    ("route_written_back_at", "INTEGER"),
    # Where direct_path came from: 'reply' or 'discovery'. NULL = not known.
    ("direct_path_source", "TEXT"),
)


async def migrate(conn: aiosqlite.Connection) -> None:
    """Add the "keep this route" columns to ``contacts``.

    Idempotent: guards the table and each column before adding.
    """
    tables_cursor = await conn.execute("SELECT name FROM sqlite_master WHERE type='table'")
    if "contacts" not in {row[0] for row in await tables_cursor.fetchall()}:
        await conn.commit()
        return

    col_cursor = await conn.execute("PRAGMA table_info(contacts)")
    existing = {row[1] for row in await col_cursor.fetchall()}
    for name, definition in COLUMNS:
        if name not in existing:
            await conn.execute(f"ALTER TABLE contacts ADD COLUMN {name} {definition}")

    await conn.commit()
