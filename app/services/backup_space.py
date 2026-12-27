"""Where the temporary snapshot of a database download goes.

A download first writes a full copy of the database. The system temp folder can
be far smaller than the database (a tmpfs ``/tmp``), so the copy then goes to a
temporary folder next to the database, where there is usually room.
"""

import errno
import logging
import os
import re
import shutil
import sqlite3
import tempfile
from dataclasses import dataclass

logger = logging.getLogger(__name__)

MIB = 1024 * 1024
# On top of 5 % of the database, for the SQLite page overhead of small files.
SPARE_BYTES = 16 * MIB
# The folder next to the database is "<database file name>.backup-tmp-XXXXXXXX".
WORK_DIR_MARKER = ".backup-tmp-"


class NotEnoughSpaceError(Exception):
    """Neither folder has room. The message is safe to show: it has no paths."""


@dataclass
class WorkDir:
    path: str
    needed: int
    free: int | None


def is_disk_full(err: BaseException) -> bool:
    if isinstance(err, OSError):
        return err.errno == errno.ENOSPC
    return isinstance(err, sqlite3.OperationalError) and "disk is full" in str(err)


def needed_bytes(db_path: str, copies: int) -> int:
    """Room for ``copies`` full copies of the database, its WAL included.

    Uses ``os.stat`` only: the live files must never be opened (app/AGENTS.md).
    """
    size = 0
    for path in (db_path, f"{db_path}-wal"):
        try:
            size += os.stat(path).st_size
        except OSError:
            pass  # ":memory:", or no WAL right now
    return (size + size // 20) * copies + SPARE_BYTES


def _free_bytes(folder: str) -> int:
    return shutil.disk_usage(folder).free


def _megabytes(value: int, *, up: bool = False) -> str:
    return f"{(value + MIB - 1 if up else value) // MIB} MB"


def disk_full_message(needed: int, free: int | None) -> str:
    message = (
        "Not enough free space for the backup: it needs about "
        f"{_megabytes(needed, up=True)} of temporary space"
    )
    if free is not None:
        message += f" and {_megabytes(free)} is free"
    return message + "."


def _database_dir(db_path: str) -> str | None:
    return None if db_path == ":memory:" else os.path.dirname(os.path.abspath(db_path))


def _candidates(db_path: str) -> list[tuple[str, str, str]]:
    """(label, parent folder, folder name prefix), in order of preference."""
    found = [("temporary folder", tempfile.gettempdir(), "meshcore-backup-")]
    data_dir = _database_dir(db_path)
    if data_dir is not None:
        prefix = os.path.basename(db_path) + WORK_DIR_MARKER
        found.append(("database folder", data_dir, prefix))
    return found


def _pick(db_path: str, copies: int, *, create: bool) -> WorkDir:
    needed = needed_bytes(db_path, copies)
    short: list[tuple[str, int]] = []
    error: OSError | None = None
    for label, parent, prefix in _candidates(db_path):
        try:
            free = _free_bytes(parent)
            if db_path != ":memory:" and free < needed:
                short.append((label, free))
                continue
            path = tempfile.mkdtemp(prefix=prefix, dir=parent) if create else parent
        except OSError as err:
            logger.warning("Cannot use the %s for a backup: %s", label, err)
            error = err
            continue
        return WorkDir(path=path, needed=needed, free=free)
    if short:
        have = " and ".join(f"the {label} has {_megabytes(free)} free" for label, free in short)
        raise NotEnoughSpaceError(
            "Not enough free space for the backup: it needs about "
            f"{_megabytes(needed, up=True)}, but {have}."
        )
    raise error or OSError("No folder for the backup")


def make_work_dir(db_path: str, copies: int) -> WorkDir:
    """Create a folder with room for the download. The caller removes it."""
    return _pick(db_path, copies, create=True)


def check_space(db_path: str, copies: int) -> None:
    """Raise like ``make_work_dir`` would, without creating anything."""
    _pick(db_path, copies, create=False)


def remove_leftover_work_dirs(db_path: str) -> None:
    """Remove folders next to the database that a crash left behind."""
    data_dir = _database_dir(db_path)
    if data_dir is None:
        return
    # The exact shape of a ``tempfile.mkdtemp`` name with our prefix.
    pattern = re.escape(os.path.basename(db_path) + WORK_DIR_MARKER) + r"[a-z0-9_]{8}"
    try:
        with os.scandir(data_dir) as entries:
            leftovers = [
                entry.path
                for entry in entries
                if re.fullmatch(pattern, entry.name) and entry.is_dir(follow_symlinks=False)
            ]
    except OSError:
        return
    for path in leftovers:
        logger.info("Removing a leftover temporary backup folder: %s", path)
        shutil.rmtree(path, ignore_errors=True)
