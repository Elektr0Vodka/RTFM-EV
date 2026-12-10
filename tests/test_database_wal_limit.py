"""The writer caps the WAL file size left behind after a spike (journal_size_limit)."""

import os

import pytest

import app.database as database_module
from app.database import WAL_SIZE_LIMIT_BYTES, Database


@pytest.mark.asyncio
async def test_writer_sets_journal_size_limit(tmp_path):
    db = Database(str(tmp_path / "wal.db"))
    await db.connect()
    try:
        async with db.conn.execute("PRAGMA journal_size_limit") as cursor:
            assert (await cursor.fetchone())[0] == WAL_SIZE_LIMIT_BYTES
        assert WAL_SIZE_LIMIT_BYTES == 64 * 1024 * 1024
    finally:
        await db.disconnect()


@pytest.mark.asyncio
async def test_wal_grown_behind_long_reader_is_cut_back(tmp_path, monkeypatch):
    # A small limit so the test does not need 64 MB of writes.
    limit = 256 * 1024
    monkeypatch.setattr(database_module, "WAL_SIZE_LIMIT_BYTES", limit)
    path = tmp_path / "wal.db"
    db = Database(str(path))
    await db.connect()
    wal = f"{path}-wal"
    try:
        async with db.tx() as conn:
            await conn.execute("CREATE TABLE blob (b BLOB)")
        # A long read pins its snapshot, so checkpoints cannot reset the WAL.
        async with db.readonly() as reader:
            await reader.execute("BEGIN")
            async with reader.execute("SELECT COUNT(*) FROM blob") as cursor:
                await cursor.fetchone()
            for _ in range(150):
                async with db.tx() as conn:
                    await conn.execute("INSERT INTO blob VALUES (randomblob(20000))")
            await reader.execute("COMMIT")
        grown = os.path.getsize(wal)
        assert grown > 2 * 1024 * 1024
        # The WAL is past 1000 pages, so the next commit runs the autocheckpoint
        # and the write after it restarts the log and truncates it.
        for _ in range(3):
            async with db.tx() as conn:
                await conn.execute("INSERT INTO blob VALUES (1)")
        assert os.path.getsize(wal) < grown / 2
    finally:
        await db.disconnect()
