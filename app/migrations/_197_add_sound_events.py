import json

import aiosqlite


async def migrate(conn: aiosqlite.Connection) -> None:
    """Add ``app_settings.sound_events``: a sound switch and choice per event (JSON).

    Replaces the single "Mention & DM sound" switch. Seeded so nothing changes
    for an existing install: direct messages, mentions and room posts (which
    arrive as direct messages) keep the old switch and sound, the rest is off.
    The old ``mention_sound_enabled``/``mention_sound_choice`` columns are left
    in place for a downgrade.

    Idempotent: guards the table and the column, and only fills empty rows.
    """
    tables_cursor = await conn.execute("SELECT name FROM sqlite_master WHERE type='table'")
    if "app_settings" not in {row[0] for row in await tables_cursor.fetchall()}:
        await conn.commit()
        return

    col_cursor = await conn.execute("PRAGMA table_info(app_settings)")
    columns = {row[1] for row in await col_cursor.fetchall()}
    if "sound_events" not in columns:
        await conn.execute("ALTER TABLE app_settings ADD COLUMN sound_events TEXT")

    if {"mention_sound_enabled", "mention_sound_choice"} <= columns:
        cursor = await conn.execute(
            "SELECT id, mention_sound_enabled, mention_sound_choice FROM app_settings "
            "WHERE sound_events IS NULL"
        )
        for row_id, enabled, choice in await cursor.fetchall():
            carried = {"enabled": bool(enabled), "choice": choice or "beep"}
            events = {
                "dm": carried,
                "mention": {**carried, "mode": "on"},
                "room": carried,
                "channel": {"enabled": False, "choice": "beep"},
                "battery": {"enabled": False, "choice": "beep"},
                "tick": {"enabled": False, "choice": "tick"},
            }
            await conn.execute(
                "UPDATE app_settings SET sound_events = ? WHERE id = ?",
                (json.dumps(events), row_id),
            )

    await conn.commit()
