"""Cached counts behind /retention/stats, /antenna-register/status and /external-map/status.

Each cache must serve repeat calls without a new scan and must show the effect
of the user action that changes the number (a prune, a sync) on the next call.
"""

import pytest

from app.models import ExternalMapNode
from app.repository import antenna_register, external_map, retention
from app.repository.antenna_register import AntennaRegisterRepository
from app.repository.external_map import ExternalMapRepository
from app.repository.retention import RetentionRepository


async def _add_noise_sample(dbi, ts: int) -> None:
    async with dbi.tx() as conn:
        await conn.execute(
            "INSERT INTO noise_floor_samples (timestamp, noise_floor_dbm) VALUES (?, ?)",
            (ts, -110),
        )


class _CountReads:
    """Counts readonly() entries on a database."""

    def __init__(self, monkeypatch, dbi):
        self.n = 0
        real = dbi.readonly

        def counting():
            self.n += 1
            return real()

        monkeypatch.setattr(dbi, "readonly", counting)


@pytest.mark.asyncio
async def test_retention_stats_cached_and_dropped_by_prune(test_db, monkeypatch):
    retention.reset_stats_cache()
    await _add_noise_sample(test_db, 1000)
    first = await RetentionRepository.stats()
    assert first["noise_floor"] == {"rows": 1, "oldest_ts": 1000}

    reads = _CountReads(monkeypatch, test_db)
    await _add_noise_sample(test_db, 2000)
    cached = await RetentionRepository.stats()
    assert reads.n == 0
    assert cached["noise_floor"]["rows"] == 1  # cached
    cached["noise_floor"]["rows"] = 99  # callers get copies
    assert (await RetentionRepository.stats())["noise_floor"]["rows"] == 1

    deleted = await RetentionRepository.prune_older_than("noise_floor", 1500)
    assert deleted == 1
    after = await RetentionRepository.stats()
    assert after["noise_floor"] == {"rows": 1, "oldest_ts": 2000}


@pytest.mark.asyncio
async def test_retention_stats_expire(test_db, monkeypatch):
    retention.reset_stats_cache()
    clock = [1000.0]
    monkeypatch.setattr(retention.time, "monotonic", lambda: clock[0])
    assert (await RetentionRepository.stats())["noise_floor"]["rows"] == 0
    await _add_noise_sample(test_db, 1000)
    clock[0] += retention.STATS_CACHE_SECONDS - 1
    assert (await RetentionRepository.stats())["noise_floor"]["rows"] == 0
    clock[0] += 2
    assert (await RetentionRepository.stats())["noise_floor"]["rows"] == 1


@pytest.mark.asyncio
async def test_retention_stats_read_overlapping_a_prune_is_not_kept(test_db, monkeypatch):
    retention.reset_stats_cache()
    await _add_noise_sample(test_db, 1000)
    real_read = RetentionRepository._read_stats

    async def read_then_prune():
        result = await real_read()
        await RetentionRepository.prune_older_than("noise_floor", 1500)
        return result

    monkeypatch.setattr(RetentionRepository, "_read_stats", staticmethod(read_then_prune))
    assert (await RetentionRepository.stats())["noise_floor"]["rows"] == 1
    monkeypatch.setattr(RetentionRepository, "_read_stats", staticmethod(real_read))
    assert (await RetentionRepository.stats())["noise_floor"]["rows"] == 0


def _ext_node(pubkey: str) -> ExternalMapNode:
    return ExternalMapNode(
        pubkey=pubkey,
        name="n",
        role="Repeater",
        lat=52.0,
        lon=5.0,
        last_seen=1,
        advert_count=1,
        mobile=False,
    )


@pytest.mark.asyncio
async def test_external_map_status_cached_until_replace(test_db, monkeypatch):
    external_map.reset_status_cache()
    await ExternalMapRepository.replace_all([_ext_node("aa" * 32)], source="t", synced_at=10)
    assert await ExternalMapRepository.status() == (1, 10)
    reads = _CountReads(monkeypatch, test_db)
    assert await ExternalMapRepository.status() == (1, 10)
    assert reads.n == 0
    # Duplicate keys collapse in the table: the cache must hold the real count.
    await ExternalMapRepository.replace_all(
        [_ext_node("bb" * 32), _ext_node("bb" * 32), _ext_node("cc" * 32)],
        source="t",
        synced_at=20,
    )
    assert await ExternalMapRepository.status() == (2, 20)
    await ExternalMapRepository.replace_all([], source="t", synced_at=30)
    assert await ExternalMapRepository.status() == (0, None)


@pytest.mark.asyncio
async def test_antenna_register_status_cached_until_replace(test_db, monkeypatch):
    antenna_register.reset_status_cache()
    assert await AntennaRegisterRepository.status() == (0, None)
    row = (1, 52.0, 5.0, "m", "1234AB", "p", "k", "b", 10.0, 20.0, "[]")
    await AntennaRegisterRepository.replace_all_rows([row], synced_at=5)
    assert await AntennaRegisterRepository.status() == (1, 5)
    reads = _CountReads(monkeypatch, test_db)
    assert await AntennaRegisterRepository.status() == (1, 5)
    assert reads.n == 0
    await AntennaRegisterRepository.replace_all_rows([row, (2, *row[1:])], synced_at=6)
    assert await AntennaRegisterRepository.status() == (2, 6)


@pytest.mark.asyncio
async def test_status_cache_is_per_database(test_db):
    """A cache filled on one database is never served for another."""
    external_map.reset_status_cache()
    await ExternalMapRepository.replace_all([_ext_node("aa" * 32)], source="t", synced_at=10)
    assert await ExternalMapRepository.status() == (1, 10)
    cached = external_map._status_cache
    assert cached is not None and cached[0] is test_db
    external_map._status_cache = (object(), external_map._status_generation, (99, 99))
    assert await ExternalMapRepository.status() == (1, 10)
