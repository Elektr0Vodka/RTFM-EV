"""SQLite page cache sizes follow host memory (CACHE_TIERS) or the env override."""

import pytest

import app.database as database_module
from app.database import (
    CACHE_TIERS,
    READER_POOL_SIZE,
    Database,
    cache_plan,
    total_memory_bytes,
)

GIB = 1024 * 1024 * 1024
MIB = 1024 * 1024


def _point_sources(monkeypatch, tmp_path, *, v2=None, v1=None, meminfo=None):
    def write(name, text):
        if text is None:
            return str(tmp_path / f"missing-{name}")
        path = tmp_path / name
        path.write_text(text, encoding="ascii")
        return str(path)

    monkeypatch.setattr(database_module, "CGROUP_V2_MEMORY_MAX", write("v2", v2))
    monkeypatch.setattr(database_module, "CGROUP_V1_MEMORY_LIMIT", write("v1", v1))
    monkeypatch.setattr(database_module, "PROC_MEMINFO", write("meminfo", meminfo))


def _meminfo(total_kb: int) -> str:
    return f"MemTotal:       {total_kb} kB\nMemFree:         1000 kB\n"


def test_no_sources_means_unknown(monkeypatch, tmp_path):
    _point_sources(monkeypatch, tmp_path)
    assert total_memory_bytes() is None


def test_meminfo_only(monkeypatch, tmp_path):
    _point_sources(monkeypatch, tmp_path, meminfo=_meminfo(948_304))
    assert total_memory_bytes() == 948_304 * 1024


def test_cgroup_v2_limit_below_meminfo_wins(monkeypatch, tmp_path):
    _point_sources(monkeypatch, tmp_path, v2=f"{512 * MIB}\n", meminfo=_meminfo(16_000_000))
    assert total_memory_bytes() == 512 * MIB


def test_cgroup_v2_max_means_no_limit(monkeypatch, tmp_path):
    _point_sources(monkeypatch, tmp_path, v2="max\n", meminfo=_meminfo(948_304))
    assert total_memory_bytes() == 948_304 * 1024


def test_cgroup_v1_unlimited_sentinel_ignored(monkeypatch, tmp_path):
    _point_sources(
        monkeypatch, tmp_path, v1="9223372036854771712\n", meminfo=_meminfo(948_304)
    )
    assert total_memory_bytes() == 948_304 * 1024


def test_cgroup_v1_limit_used(monkeypatch, tmp_path):
    _point_sources(monkeypatch, tmp_path, v1=f"{768 * MIB}\n")
    assert total_memory_bytes() == 768 * MIB


def test_cgroup_limit_above_meminfo_uses_meminfo(monkeypatch, tmp_path):
    _point_sources(monkeypatch, tmp_path, v2=f"{8 * GIB}\n", meminfo=_meminfo(948_304))
    assert total_memory_bytes() == 948_304 * 1024


def test_tiers_have_one_size_per_reader_and_first_reader_largest():
    for _min, writer_kb, readers in CACHE_TIERS:
        assert len(readers) == READER_POOL_SIZE
        assert readers[0] == max(readers)
        assert writer_kb <= readers[0]


@pytest.mark.parametrize(
    ("total", "writer", "readers"),
    [
        (None, 64000, [64000, 64000, 64000]),  # Windows / unknown: today's values
        (16 * GIB, 64000, [64000, 64000, 64000]),
        (3 * GIB, 64000, [64000, 64000, 64000]),
        (1900 * MIB, 32000, [64000, 32000, 32000]),  # Pi 4 / 5 with 2 GB
        (926 * MIB, 16000, [64000, 16000, 16000]),  # Pi 3 with 1 GB
        (430 * MIB, 8000, [32000, 8000, 8000]),  # Pi Zero 2 with 512 MB
    ],
)
def test_cache_plan_tiers(total, writer, readers):
    assert cache_plan(total) == (writer, readers)


def test_cache_plan_override_applies_to_every_connection():
    assert cache_plan(926 * MIB, override_kb=48000) == (48000, [48000] * READER_POOL_SIZE)
    assert cache_plan(None, override_kb=2000) == (2000, [2000] * READER_POOL_SIZE)


async def _cache_sizes(db: Database) -> tuple[int, list[int]]:
    async with db.conn.execute("PRAGMA cache_size") as cursor:
        writer = -(await cursor.fetchone())[0]
    readers = []
    for reader in db._readers:
        async with reader.execute("PRAGMA cache_size") as cursor:
            readers.append(-(await cursor.fetchone())[0])
    return writer, readers


@pytest.mark.asyncio
async def test_connect_applies_small_host_plan(monkeypatch, tmp_path):
    _point_sources(monkeypatch, tmp_path, meminfo=_meminfo(926 * 1024))
    db = Database(str(tmp_path / "cache.db"))
    await db.connect()
    try:
        assert await _cache_sizes(db) == (16000, [64000, 16000, 16000])
    finally:
        await db.disconnect()


@pytest.mark.asyncio
async def test_connect_applies_env_override(monkeypatch, tmp_path):
    _point_sources(monkeypatch, tmp_path, meminfo=_meminfo(926 * 1024))
    monkeypatch.setattr(database_module.settings, "sqlite_cache_kb", 64000)
    db = Database(str(tmp_path / "cache.db"))
    await db.connect()
    try:
        assert await _cache_sizes(db) == (64000, [64000, 64000, 64000])
    finally:
        await db.disconnect()


@pytest.mark.asyncio
async def test_sequential_reads_use_the_largest_reader(monkeypatch, tmp_path):
    _point_sources(monkeypatch, tmp_path, meminfo=_meminfo(926 * 1024))
    db = Database(str(tmp_path / "cache.db"))
    await db.connect()
    try:
        large = db._readers[0]
        # Take all three at once, release the large one first: a LIFO pool
        # would now hand out a small reader next.
        managers = [db.readonly() for _ in range(3)]
        conns = [await cm.__aenter__() for cm in managers]
        assert conns[0] is large
        assert {id(c) for c in conns} == {id(r) for r in db._readers}
        for cm in managers:
            await cm.__aexit__(None, None, None)
        for _ in range(3):
            async with db.readonly() as conn:
                assert conn is large
    finally:
        await db.disconnect()
