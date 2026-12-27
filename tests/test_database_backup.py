"""DatabaseManager.backup_to produces a consistent, valid snapshot."""

import errno
import sqlite3

import pytest

from app.database import Database
from app.services import backup_space


@pytest.mark.asyncio
async def test_backup_to_produces_valid_snapshot_with_same_rows(tmp_path):
    db = Database(":memory:")
    await db.connect()
    async with db.tx() as conn:
        await conn.execute("CREATE TABLE widget (id INTEGER PRIMARY KEY, name TEXT)")
        await conn.execute("INSERT INTO widget (name) VALUES ('a'), ('b'), ('c')")

    target = tmp_path / "snapshot.db"
    await db.backup_to(str(target))
    await db.disconnect()

    assert target.exists()
    snap = sqlite3.connect(str(target))
    assert snap.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
    assert snap.execute("SELECT COUNT(*) FROM widget").fetchone()[0] == 3
    snap.close()


@pytest.mark.asyncio
async def test_backup_to_rejects_existing_target(tmp_path):
    db = Database(":memory:")
    await db.connect()
    target = tmp_path / "exists.db"
    target.write_text("occupied")
    with pytest.raises(sqlite3.DatabaseError):
        await db.backup_to(str(target))
    await db.disconnect()


def test_is_disk_full():
    assert backup_space.is_disk_full(sqlite3.OperationalError("database or disk is full"))
    assert backup_space.is_disk_full(OSError(errno.ENOSPC, "No space left on device"))
    assert not backup_space.is_disk_full(sqlite3.OperationalError("database is locked"))
    assert not backup_space.is_disk_full(RuntimeError("boom"))


def test_leftover_removal_touches_only_our_pattern(tmp_path):
    ours = tmp_path / "meshcore.db.backup-tmp-ab12_cd3"
    ours.mkdir()
    (ours / "snapshot.db").write_bytes(b"x")
    keep_dirs = [
        "meshcore.db.backup-tmp-short",
        "meshcore.db.backup-tmp-ab12_cd3.old",
        "other.db.backup-tmp-ab12_cd3",
        "meshcore.db.backup-tmp-AB12-CD3",
        "backups",
    ]
    for name in keep_dirs:
        (tmp_path / name).mkdir()
    keep_file = tmp_path / "meshcore.db.backup-tmp-zz99zz99"
    keep_file.write_bytes(b"a file, not one of our folders")
    (tmp_path / "meshcore.db").write_bytes(b"db")

    backup_space.remove_leftover_work_dirs(str(tmp_path / "meshcore.db"))

    assert sorted(p.name for p in tmp_path.iterdir()) == sorted(
        [*keep_dirs, keep_file.name, "meshcore.db"]
    )


def test_leftover_removal_ignores_memory_and_missing_folder(tmp_path):
    backup_space.remove_leftover_work_dirs(":memory:")
    backup_space.remove_leftover_work_dirs(str(tmp_path / "missing" / "meshcore.db"))


def test_work_dir_skips_an_unwritable_temp_folder(tmp_path, monkeypatch):
    real = backup_space.tempfile.mkdtemp

    def mkdtemp(prefix, dir):
        if dir != str(tmp_path):
            raise PermissionError("read-only")
        return real(prefix=prefix, dir=dir)

    monkeypatch.setattr(backup_space.tempfile, "mkdtemp", mkdtemp)
    (tmp_path / "meshcore.db").write_bytes(b"db")
    work = backup_space.make_work_dir(str(tmp_path / "meshcore.db"), copies=1)
    assert work.path.startswith(str(tmp_path / "meshcore.db.backup-tmp-"))


def test_work_dir_for_memory_database_uses_the_temp_folder(tmp_path, monkeypatch):
    monkeypatch.setattr(backup_space.tempfile, "gettempdir", lambda: str(tmp_path))
    work = backup_space.make_work_dir(":memory:", copies=1)
    assert work.path.startswith(str(tmp_path))
