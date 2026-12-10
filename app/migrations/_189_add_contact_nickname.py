import aiosqlite


async def migrate(conn: aiosqlite.Connection) -> None:
    """Add a local nickname to contacts.

    ``contacts.nickname`` (nullable TEXT): a name the user gives a contact in
    this app. NULL means "use the advertised name" (``contacts.name``). It
    follows the ``power_source`` pattern (migration _126): absent from the
    radio-sync and advert upserts, written only by ``set_annotations``, so an
    advert never overwrites it. It is never sent over the air: mentions,
    replies and anything transmitted keep using ``contacts.name``.

    Idempotent: skips a column that already exists or a table that is absent.
    """
    tables_cursor = await conn.execute(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='contacts'"
    )
    if await tables_cursor.fetchone() is None:
        await conn.commit()
        return

    col_cursor = await conn.execute("PRAGMA table_info(contacts)")
    columns = {row[1] for row in await col_cursor.fetchall()}
    if "nickname" not in columns:
        await conn.execute("ALTER TABLE contacts ADD COLUMN nickname TEXT")

    await conn.commit()
