import time

import aiosqlite

CONTACT_COLUMNS = (
    # The advertising node's own clock in the newest advert taken from it.
    ("advert_timestamp", "INTEGER"),
    # When an advert with an older clock than ``advert_timestamp`` was last left
    # out, that advert's clock, and how many were left out since the last advert
    # that was taken. NULL / 0 when none.
    ("advert_stale_at", "INTEGER"),
    ("advert_stale_timestamp", "INTEGER"),
    ("advert_stale_count", "INTEGER NOT NULL DEFAULT 0"),
)

SETTINGS_COLUMNS = (
    # Most new contacts made from adverts per hour; 0 = no limit.
    ("advert_new_contacts_per_hour", "INTEGER NOT NULL DEFAULT 500"),
    # Remove contacts nobody used that were not heard for 30 days. Off by default.
    ("contact_cleanup_enabled", "INTEGER NOT NULL DEFAULT 0"),
)

# A stored advert time more than this ahead of the clock at migration time is
# not carried over (the same margin as ``ADVERT_CLOCK_MARGIN_SECONDS`` in
# ``app/packet_processor.py``): the node's next advert then sets it.
ADVERT_CLOCK_MARGIN_SECONDS = 86400

# The same expression as ``TRIMMED_NAME_SQL`` in ``app/repository/contacts.py``:
# an index on an expression is only used by a query that spells it the same way.
TRIMMED_NAME_SQL = "TRIM(name, ' ' || char(9, 10, 13))"


async def _columns(conn: aiosqlite.Connection, table: str) -> set[str]:
    cursor = await conn.execute(f"PRAGMA table_info({table})")
    return {row[1] for row in await cursor.fetchall()}


async def migrate(conn: aiosqlite.Connection) -> None:
    """Limits on what received packets cost.

    ``contacts``: the clock of the newest advert taken from a node
    (``advert_timestamp``), filled from the newest stored advert where there is
    one (left empty when that time is more than a day ahead of now, so the
    node's next advert sets it), and the note of adverts left out for an older clock
    (``advert_stale_at``, ``advert_stale_timestamp``, ``advert_stale_count``).

    ``app_settings``: ``advert_new_contacts_per_hour`` (500, 0 = no limit) and
    ``contact_cleanup_enabled`` (off).

    Indexes, so three lookups read a fixed number of rows however many contacts
    or packets are stored: contacts by first key byte in the order they are
    tried for a direct message, contacts by name, and stored direct message
    packets without a message.

    Idempotent: guards each table and column; the indexes use IF NOT EXISTS.
    """
    tables_cursor = await conn.execute("SELECT name FROM sqlite_master WHERE type='table'")
    tables = {row[0] for row in await tables_cursor.fetchall()}

    if "contacts" in tables:
        existing = await _columns(conn, "contacts")
        added = False
        for name, definition in CONTACT_COLUMNS:
            if name not in existing:
                await conn.execute(f"ALTER TABLE contacts ADD COLUMN {name} {definition}")
                added = added or name == "advert_timestamp"
        has_advert_clock = "advert_events" in tables and "sender_timestamp" in await _columns(
            conn, "advert_events"
        )
        if added and has_advert_clock:
            await conn.execute(
                """
                UPDATE contacts SET advert_timestamp = (
                    SELECT a.sender_timestamp FROM advert_events a
                    WHERE a.public_key = contacts.public_key
                      AND a.sender_timestamp IS NOT NULL
                    ORDER BY a.first_seen DESC, a.transmission_id DESC LIMIT 1
                )
                """
            )
            await conn.execute(
                "UPDATE contacts SET advert_timestamp = NULL WHERE advert_timestamp > ?",
                (int(time.time()) + ADVERT_CLOCK_MARGIN_SECONDS,),
            )
        existing = await _columns(conn, "contacts")
        rank_columns = {"favorite", "last_contacted", "last_seen"}
        if rank_columns <= existing:
            await conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_contacts_first_byte_rank ON contacts("
                "substr(public_key, 1, 2), favorite, (last_contacted IS NOT NULL), last_seen)"
            )
        if rank_columns | {"name"} <= existing:
            await conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_contacts_trimmed_name_rank ON contacts("
                f"{TRIMMED_NAME_SQL}, favorite, (last_contacted IS NOT NULL), last_seen)"
            )
        if "name" in existing:
            await conn.execute("CREATE INDEX IF NOT EXISTS idx_contacts_name ON contacts(name)")

    if "app_settings" in tables:
        existing = await _columns(conn, "app_settings")
        for name, definition in SETTINGS_COLUMNS:
            if name not in existing:
                await conn.execute(f"ALTER TABLE app_settings ADD COLUMN {name} {definition}")

    if "raw_packets" in tables and {"message_id", "payload_type"} <= await _columns(
        conn, "raw_packets"
    ):
        await conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_raw_packets_undecrypted_dm ON raw_packets(id) "
            "WHERE message_id IS NULL AND payload_type = 'TEXT_MESSAGE'"
        )

    await conn.commit()
