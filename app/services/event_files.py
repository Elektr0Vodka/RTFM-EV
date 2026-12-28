"""Uploaded files of the Event log, in a folder next to the database.

The database holds only the name of each file (``event_attachments.stored``).
Nothing here looks for files without a row: a newer backup of the database may
still need them.
"""

import asyncio
import re
import secrets
from collections.abc import AsyncIterator, Iterable
from pathlib import Path
from typing import IO, NamedTuple

from app.database import db

NAME_MAX_LENGTH = 200
DOWNLOAD = "application/octet-stream"
_DISK_NAME_MAX_LENGTH = 100
_HEAD_BYTES = 1024
_TEXT_SUFFIXES = {".txt", ".log", ".md", ".csv", ".json"}


class TooLarge(Exception):
    """The file is over the limit."""


class EmptyFile(Exception):
    """There is nothing in it."""


class SavedFile(NamedTuple):
    stored: str
    size: int
    media_type: str


def folder() -> Path:
    """Named after the database file: two databases can share a directory."""
    return Path(f"{db.db_path}.attachments")


def _shorten(name: str, length: int) -> str:
    """Cut to ``length``, with the extension kept."""
    if len(name) <= length:
        return name
    suffix = Path(name).suffix[:12]
    return name[: length - len(suffix)] + suffix


def shown_name(name: str) -> str:
    """The name of an upload without its path, on one line."""
    name = re.split(r"[/\\]", name)[-1]
    name = "".join(c for c in name if c.isprintable()).strip()
    return _shorten(name, NAME_MAX_LENGTH) if name.strip(". ") else "file"


def _disk_name(name: str) -> str:
    """Random, so no upload replaces another; readable, for a file that is kept
    after its event is gone."""
    plain = re.sub(r"[^A-Za-z0-9._-]", "_", name)
    return f"{secrets.token_hex(8)}-{_shorten(plain, _DISK_NAME_MAX_LENGTH)}"


def media_type(head: bytes, name: str) -> str:
    """What a file is served as, by its first bytes. Only types that cannot run
    a script in the app get a type of their own; the rest is a download."""
    if head.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if head.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if head.startswith((b"GIF87a", b"GIF89a")):
        return "image/gif"
    if head.startswith(b"RIFF") and head[8:12] == b"WEBP":
        return "image/webp"
    if head.startswith(b"%PDF-"):
        return "application/pdf"
    if Path(name).suffix.lower() in _TEXT_SUFFIXES and b"\0" not in head:
        return "text/plain"
    return DOWNLOAD


def _write(out: IO[bytes], chunk: bytes) -> None:
    out.write(chunk)


async def save(chunks: AsyncIterator[bytes], name: str, max_bytes: int) -> SavedFile:
    """Store an upload while it comes in. Whatever goes wrong, no part of it stays.

    TooLarge as soon as it is over ``max_bytes``, EmptyFile, or the OSError of the disk.
    """
    directory = folder()
    await asyncio.to_thread(directory.mkdir, parents=True, exist_ok=True)
    path = directory / _disk_name(name)
    size = 0
    head = b""
    try:
        with path.open("xb") as out:
            async for chunk in chunks:
                size += len(chunk)
                if size > max_bytes:
                    raise TooLarge
                if len(head) < _HEAD_BYTES:
                    head += chunk[:_HEAD_BYTES]
                await asyncio.to_thread(_write, out, chunk)
        if size == 0:
            raise EmptyFile
    except BaseException:
        path.unlink(missing_ok=True)
        raise
    return SavedFile(path.name, size, media_type(head, name))


async def remove(names: Iterable[str]) -> None:
    """Delete files from the folder; ones that are gone already are fine."""
    paths = [folder() / name for name in names]
    for path in paths:
        await asyncio.to_thread(path.unlink, missing_ok=True)


async def missing(names: Iterable[str]) -> set[str]:
    """Those of ``names`` that are not on the disk."""
    wanted = list(names)
    if not wanted:
        return set()
    directory = folder()
    return await asyncio.to_thread(
        lambda: {name for name in wanted if not (directory / name).is_file()}
    )
