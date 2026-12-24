"""Migration 049 backs up the database without costing the app its file locks.

On Linux and macOS a process loses its locks on a file when it closes any handle
to it, also one opened outside SQLite. The backup used to copy the live files,
so after a first start the app held no locks, and the next program that opened
and closed the database deleted the write-ahead log the app was writing to.
"""

import sqlite3
import subprocess
import sys

import aiosqlite
import pytest

from app.database import Database
from app.migrations._049_foreign_key_cascade import migrate

READ_AND_CLOSE = (
    "import sqlite3, sys\n"
    "conn = sqlite3.connect(sys.argv[1])\n"
    "print(conn.execute('SELECT COUNT(*) FROM contacts').fetchone()[0])\n"
    "conn.close()\n"
)


def _count_contacts_in_other_process(path) -> int:
    result = subprocess.run(
        [sys.executable, "-c", READ_AND_CLOSE, str(path)],
        capture_output=True,
        text=True,
        check=True,
    )
    return int(result.stdout)


async def _add_contact(db: Database, key: str) -> None:
    async with db.tx() as conn:
        await conn.execute("INSERT INTO contacts (public_key, name) VALUES (?, ?)", (key, key[:4]))


@pytest.mark.asyncio
async def test_other_process_does_not_delete_the_log_after_a_first_start(tmp_path):
    path = tmp_path / "meshcore.db"
    db = Database(str(path))
    await db.connect()
    try:
        await _add_contact(db, "aa" * 32)
        assert _count_contacts_in_other_process(path) == 1
        assert (tmp_path / "meshcore.db-wal").exists()

        await _add_contact(db, "bb" * 32)
        assert _count_contacts_in_other_process(path) == 2
    finally:
        await db.disconnect()


@pytest.mark.asyncio
async def test_backup_holds_the_rows_from_before_the_migration(tmp_path):
    path = tmp_path / "meshcore.db"
    db = Database(str(path))
    await db.connect()
    await _add_contact(db, "aa" * 32)
    async with db.tx() as conn:
        await conn.execute("PRAGMA user_version = 48")
    await db.disconnect()

    # Left by an earlier attempt: must not end up in the new backup.
    backup = tmp_path / "meshcore.db.pre-fk-migration.bak"
    for suffix in ("", "-wal", "-shm"):
        (tmp_path / (backup.name + suffix)).write_bytes(b"stale")

    async with aiosqlite.connect(path) as conn:
        # One row only in the log, and one in a transaction left open.
        await conn.execute("INSERT INTO contacts (public_key) VALUES (?)", ("bb" * 32,))
        await conn.commit()
        await conn.execute("INSERT INTO contacts (public_key) VALUES (?)", ("cc" * 32,))
        await migrate(conn)

    assert not (tmp_path / (backup.name + "-wal")).exists()
    snapshot = sqlite3.connect(backup)
    try:
        assert snapshot.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
        assert snapshot.execute("PRAGMA user_version").fetchone()[0] == 48
        assert snapshot.execute("SELECT COUNT(*) FROM contacts").fetchone()[0] == 3
    finally:
        snapshot.close()
