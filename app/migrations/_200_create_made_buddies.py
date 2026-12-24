import aiosqlite


async def migrate(conn: aiosqlite.Connection) -> None:
    """Create ``made_buddies``: desktop buddies somebody made in the character editor.

    One row per buddy. ``id`` is a uuid4 hex, ``name`` what the buddy picker
    shows, ``code`` the buddy itself as the editor's share code (``ev1.`` and
    base64url; a look and a name, nothing that is run). The server stores the
    code as it is and only checks its shape and length; the frontend reads it.
    ``created_at`` and ``updated_at`` are unix seconds.

    Idempotent: ``IF NOT EXISTS``.
    """
    await conn.execute(
        """
        CREATE TABLE IF NOT EXISTS made_buddies (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            code TEXT NOT NULL,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL
        )
        """
    )
    await conn.commit()
