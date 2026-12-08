import time

import aiosqlite


async def migrate(conn: aiosqlite.Connection) -> None:
    """Create ``dashboards`` (user-built dashboard pages) and seed the built-in row.

    One row per dashboard. ``id`` is a uuid4 hex for user dashboards, ``name``
    the label shown in the sidebar, ``position`` the sidebar order, ``builtin``
    ``'my_node'`` for the built-in My Node dashboard and NULL for the rest.
    ``doc`` is the dashboard document as JSON (format id, version, time range
    and the cards with their grid position and opaque config); NULL means "use
    the frontend default layout", which is how the built-in row starts and what
    a reset returns it to. ``created_at`` and ``updated_at`` are unix seconds.

    Seeds ``('my-node', 'My Node', 0, 'my_node', NULL, now, now)``.

    Idempotent: ``IF NOT EXISTS`` and ``INSERT OR IGNORE``.
    """
    await conn.execute(
        """
        CREATE TABLE IF NOT EXISTS dashboards (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            position INTEGER NOT NULL DEFAULT 0,
            builtin TEXT,
            doc TEXT,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL
        )
        """
    )
    now = int(time.time())
    await conn.execute(
        """
        INSERT OR IGNORE INTO dashboards
            (id, name, position, builtin, doc, created_at, updated_at)
        VALUES ('my-node', 'My Node', 0, 'my_node', NULL, ?, ?)
        """,
        (now, now),
    )
    await conn.commit()
