"""Stand-ins for backup tests."""

import sqlite3


def fill_disk_during_vacuum(database, monkeypatch) -> None:
    """Make ``VACUUM INTO`` leave a partial file and journal, then report a full disk."""
    real = database.conn.execute

    async def fail(target):
        for path in (target, f"{target}-journal"):
            with open(path, "wb") as partial:
                partial.write(b"partial")
        raise sqlite3.OperationalError("database or disk is full")

    def execute(sql, *args):
        # Other statements keep their "async with" result.
        return fail(args[0][0]) if sql.startswith("VACUUM INTO") else real(sql, *args)

    monkeypatch.setattr(database.conn, "execute", execute)
