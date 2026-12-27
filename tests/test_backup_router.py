"""Backup router: download snapshot and save-to-path behaviour."""

import asyncio
import io
import os
import sqlite3
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from starlette.datastructures import UploadFile

from app.repository import AppSettingsRepository
from app.routers.backup import (
    RestoreFromServerRequest,
    cancel_restore,
    check_download,
    download_backup,
    download_upstream_export,
    get_restore_status,
    list_backup_files_endpoint,
    restore_from_server,
    restore_from_upload,
    save_backup,
)
from tests.backup_helpers import fill_disk_during_vacuum

MIB = 1024 * 1024


@pytest.mark.asyncio
async def test_download_returns_valid_sqlite_file(test_db):
    async with test_db.tx() as conn:
        await conn.execute("CREATE TABLE t (id INTEGER)")
        await conn.execute("INSERT INTO t (id) VALUES (1), (2)")

    response = await download_backup()
    assert response.media_type == "application/octet-stream"
    assert "attachment" in response.headers["content-disposition"]
    assert response.filename.startswith("meshcore-backup-")
    assert response.filename.endswith(".db")

    snap = sqlite3.connect(response.path)
    assert snap.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
    assert snap.execute("SELECT COUNT(*) FROM t").fetchone()[0] == 2
    snap.close()


@pytest.mark.asyncio
async def test_save_writes_to_configured_dir(test_db, tmp_path):
    async with test_db.tx() as conn:
        await conn.execute("CREATE TABLE t (id INTEGER)")
        await conn.execute("INSERT INTO t (id) VALUES (1)")
    await AppSettingsRepository.update(
        backup_to_path_enabled=True,
        backup_destination_path=str(tmp_path),
    )

    result = await save_backup()
    assert result.size_bytes > 0
    assert result.path.startswith(str(tmp_path))
    snap = sqlite3.connect(result.path)
    assert snap.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
    snap.close()


@pytest.mark.asyncio
async def test_save_rejected_when_disabled(test_db, tmp_path):
    await AppSettingsRepository.update(
        backup_to_path_enabled=False,
        backup_destination_path=str(tmp_path),
    )
    with pytest.raises(HTTPException) as exc:
        await save_backup()
    assert exc.value.status_code == 409


@pytest.mark.asyncio
async def test_save_rejected_for_invalid_path(test_db):
    await AppSettingsRepository.update(
        backup_to_path_enabled=True,
        backup_destination_path="relative/not/absolute",
    )
    with pytest.raises(HTTPException) as exc:
        await save_backup()
    assert exc.value.status_code == 400


# --- Restore + server file listing -------------------------------------------


def _make_remoteterm_db(path, marker="backup"):
    conn = sqlite3.connect(path)
    for table in ("contacts", "channels", "messages", "app_settings"):
        conn.execute(f"CREATE TABLE {table} (id INTEGER PRIMARY KEY, note TEXT)")
    conn.execute("INSERT INTO app_settings (id, note) VALUES (1, ?)", (marker,))
    conn.commit()
    conn.close()


@pytest.fixture
def live_db_path(tmp_path, monkeypatch):
    """Point the router's restore staging at a file path (tests use :memory:)."""
    import app.routers.backup as backup_module

    (tmp_path / "data").mkdir()
    path = str(tmp_path / "data" / "meshcore.db")
    monkeypatch.setattr(backup_module, "_db_path", lambda: path)
    return path


@pytest.mark.asyncio
async def test_list_files_when_disabled(test_db):
    result = await list_backup_files_endpoint()
    assert result.enabled is False
    assert result.files == []


@pytest.mark.asyncio
async def test_list_files_in_configured_dir(test_db, tmp_path):
    await AppSettingsRepository.update(
        backup_to_path_enabled=True, backup_destination_path=str(tmp_path)
    )
    await save_backup()
    (tmp_path / "readme.txt").write_text("not a backup")

    result = await list_backup_files_endpoint()
    assert result.enabled is True
    assert result.error is None
    assert [f.kind for f in result.files] == ["manual"]


@pytest.mark.asyncio
async def test_restore_from_server_stages_file(test_db, tmp_path, live_db_path):
    backups = tmp_path / "backups"
    backups.mkdir()
    _make_remoteterm_db(backups / "old.db")
    await AppSettingsRepository.update(
        backup_to_path_enabled=True, backup_destination_path=str(backups)
    )

    status = await restore_from_server(RestoreFromServerRequest(filename="old.db"))
    assert status.pending is not None
    assert status.pending.source == "server"
    assert status.pending.original_name == "old.db"
    assert (await get_restore_status()).pending is not None


@pytest.mark.asyncio
@pytest.mark.parametrize("name", ["../x.db", "sub/x.db", "..", "x.txt", "missing.db"])
async def test_restore_from_server_rejects_bad_names(test_db, tmp_path, live_db_path, name):
    await AppSettingsRepository.update(
        backup_to_path_enabled=True, backup_destination_path=str(tmp_path)
    )
    with pytest.raises(HTTPException) as exc:
        await restore_from_server(RestoreFromServerRequest(filename=name))
    assert exc.value.status_code in (400, 404)


@pytest.mark.asyncio
async def test_restore_from_server_rejects_invalid_db(test_db, tmp_path, live_db_path):
    (tmp_path / "junk.db").write_bytes(b"junk" * 100)
    await AppSettingsRepository.update(
        backup_to_path_enabled=True, backup_destination_path=str(tmp_path)
    )
    with pytest.raises(HTTPException) as exc:
        await restore_from_server(RestoreFromServerRequest(filename="junk.db"))
    assert exc.value.status_code == 400
    assert "SQLite" in exc.value.detail


@pytest.mark.asyncio
async def test_upload_stages_and_cancel_clears(test_db, tmp_path, live_db_path):
    src = tmp_path / "upload.db"
    _make_remoteterm_db(src)
    upload = UploadFile(file=io.BytesIO(src.read_bytes()), filename="my-backup.db")

    status = await restore_from_upload(upload)
    assert status.pending is not None
    assert status.pending.source == "upload"
    assert status.pending.original_name == "my-backup.db"
    # The temporary upload file does not linger next to the database.
    assert sorted(os.listdir(os.path.dirname(live_db_path))) == [
        "meshcore.db.restore-pending",
        "meshcore.db.restore-pending.json",
    ]

    status = await cancel_restore()
    assert status.pending is None


@pytest.mark.asyncio
async def test_upload_rejects_non_database(test_db, live_db_path):
    upload = UploadFile(file=io.BytesIO(b"hello" * 100), filename="x.db")
    with pytest.raises(HTTPException) as exc:
        await restore_from_upload(upload)
    assert exc.value.status_code == 400
    assert (await get_restore_status()).pending is None
    assert os.listdir(os.path.dirname(live_db_path)) == []


# --- Where the download's temporary snapshot goes (issue #669) ---------------


@pytest.fixture
def work_dirs(tmp_path, monkeypatch):
    """A temp folder and a database folder with a controllable free space."""
    import app.routers.backup as backup_module
    import app.services.backup_space as space

    temp = tmp_path / "temp"
    data = tmp_path / "data"
    temp.mkdir()
    data.mkdir()
    db_file = data / "meshcore.db"
    db_file.write_bytes(b"x" * (2 * MIB))
    (data / "meshcore.db-wal").write_bytes(b"x" * MIB)
    free = {str(temp): 1024 * MIB, str(data): 1024 * MIB}
    monkeypatch.setattr(space.tempfile, "gettempdir", lambda: str(temp))
    monkeypatch.setattr(space, "_free_bytes", lambda folder: free[folder])
    monkeypatch.setattr(backup_module, "_db_path", lambda: str(db_file))

    def set_free(temp_mib: int, data_mib: int) -> None:
        free[str(temp)] = temp_mib * MIB
        free[str(data)] = data_mib * MIB

    def leftovers() -> list[str]:
        names = os.listdir(temp) + os.listdir(data)
        return sorted(n for n in names if not n.startswith("meshcore.db") or "tmp" in n)

    return SimpleNamespace(temp=temp, data=data, set_free=set_free, leftovers=leftovers)


async def _send_response(response, *, disconnect: bool = False) -> None:
    async def receive():
        await asyncio.sleep(10)
        return {"type": "http.disconnect"}

    async def send(message):
        if disconnect and message["type"] == "http.response.body":
            raise OSError("client went away")

    scope = {"type": "http", "method": "GET", "headers": [], "asgi": {"spec_version": "2.4"}}
    await response(scope, receive, send)


@pytest.mark.asyncio
@pytest.mark.parametrize("download", [download_backup, download_upstream_export])
async def test_download_uses_temp_folder_when_it_fits(test_db, work_dirs, download):
    response = await download()
    assert str(response.path).startswith(str(work_dirs.temp))
    await _send_response(response)
    assert work_dirs.leftovers() == []


@pytest.mark.asyncio
@pytest.mark.parametrize("download", [download_backup, download_upstream_export])
async def test_download_falls_back_to_database_folder(test_db, work_dirs, download):
    work_dirs.set_free(1, 1024)
    response = await download()
    folder = os.path.dirname(response.path)
    assert os.path.dirname(folder) == str(work_dirs.data)
    assert os.path.basename(folder).startswith("meshcore.db.backup-tmp-")
    await _send_response(response)
    assert work_dirs.leftovers() == []


@pytest.mark.asyncio
@pytest.mark.parametrize("download", [download_backup, download_upstream_export])
async def test_download_without_room_is_507_and_copies_nothing(
    test_db, work_dirs, monkeypatch, download
):
    async def never(_target):
        raise AssertionError("the copy must not start")

    monkeypatch.setattr(test_db, "backup_to", never)
    work_dirs.set_free(1, 2)
    with pytest.raises(HTTPException) as exc:
        await download()
    assert exc.value.status_code == 507
    assert "needs about" in exc.value.detail
    assert "1 MB" in exc.value.detail and "2 MB" in exc.value.detail
    assert str(work_dirs.data) not in exc.value.detail
    assert work_dirs.leftovers() == []


@pytest.mark.asyncio
async def test_upstream_export_needs_room_for_two_copies(test_db, work_dirs):
    # 3 MB of database and WAL: one copy fits in 24 MB, the export does not.
    work_dirs.set_free(21, 21)
    await _send_response(await download_backup())
    with pytest.raises(HTTPException) as exc:
        await download_upstream_export()
    assert exc.value.status_code == 507


def _disk_full_error() -> sqlite3.OperationalError:
    return sqlite3.OperationalError("database or disk is full")


@pytest.mark.asyncio
@pytest.mark.parametrize("download", [download_backup, download_upstream_export])
async def test_disk_full_during_copy_is_507(test_db, work_dirs, monkeypatch, download):
    async def fill(target):
        with open(target, "wb") as partial:
            partial.write(b"x")
        raise _disk_full_error()

    monkeypatch.setattr(test_db, "backup_to", fill)
    with pytest.raises(HTTPException) as exc:
        await download()
    assert exc.value.status_code == 507
    assert "needs about" in exc.value.detail
    assert work_dirs.leftovers() == []


@pytest.mark.asyncio
@pytest.mark.parametrize("error", [RuntimeError("boom"), asyncio.CancelledError()])
async def test_failed_copy_removes_the_folder(test_db, work_dirs, monkeypatch, error):
    async def fail(_target):
        raise error

    monkeypatch.setattr(test_db, "backup_to", fail)
    with pytest.raises((HTTPException, asyncio.CancelledError)):
        await download_backup()
    assert work_dirs.leftovers() == []


@pytest.mark.asyncio
async def test_aborted_download_removes_the_folder(test_db, work_dirs):
    work_dirs.set_free(1, 1024)
    response = await download_backup()
    with pytest.raises(OSError, match="client went away"):
        await _send_response(response, disconnect=True)
    assert work_dirs.leftovers() == []


@pytest.mark.asyncio
async def test_download_check_reports_room_without_copying(test_db, work_dirs, monkeypatch):
    async def never(_target):
        raise AssertionError("the copy must not start")

    monkeypatch.setattr(test_db, "backup_to", never)
    assert await check_download() == {"ok": True}
    work_dirs.set_free(1, 1)
    with pytest.raises(HTTPException) as exc:
        await check_download(upstream=True)
    assert exc.value.status_code == 507
    assert work_dirs.leftovers() == []


@pytest.mark.asyncio
async def test_save_gives_disk_full_reason_and_leaves_no_file(test_db, tmp_path, monkeypatch):
    backups = tmp_path / "backups"
    backups.mkdir()
    (backups / "meshcore-auto-20200101-000000.db").write_bytes(b"older")
    await AppSettingsRepository.update(
        backup_to_path_enabled=True, backup_destination_path=str(backups)
    )
    fill_disk_during_vacuum(test_db, monkeypatch)

    with pytest.raises(HTTPException) as exc:
        await save_backup()
    assert exc.value.status_code == 507
    assert "Not enough free space" in exc.value.detail
    assert [p.name for p in backups.iterdir()] == ["meshcore-auto-20200101-000000.db"]
