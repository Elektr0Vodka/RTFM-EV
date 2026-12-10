"""heavy_readonly() keeps one reader free for short reads."""

import asyncio

import pytest

from app.database import HEAVY_READ_LIMIT, READER_POOL_SIZE, Database


async def _file_db(tmp_path) -> Database:
    db = Database(str(tmp_path / "heavy.db"))
    await db.connect()
    async with db.tx() as conn:
        await conn.execute("CREATE TABLE widget (id INTEGER PRIMARY KEY)")
        await conn.execute("INSERT INTO widget DEFAULT VALUES")
    return db


async def _count(conn) -> int:
    async with conn.execute("SELECT COUNT(*) FROM widget") as cursor:
        return (await cursor.fetchone())[0]


def test_limit_leaves_one_reader():
    assert HEAVY_READ_LIMIT == READER_POOL_SIZE - 1 == 2


@pytest.mark.asyncio
async def test_short_read_runs_while_two_heavy_reads_hold_and_a_third_waits(tmp_path):
    db = await _file_db(tmp_path)
    release = asyncio.Event()
    holding = 0
    started_third = asyncio.Event()
    third_done = asyncio.Event()

    async def heavy():
        nonlocal holding
        async with db.heavy_readonly() as conn:
            holding += 1
            await _count(conn)
            await release.wait()

    async def third_heavy():
        started_third.set()
        async with db.heavy_readonly() as conn:
            await _count(conn)
        third_done.set()

    try:
        tasks = [asyncio.create_task(heavy()) for _ in range(2)]
        while holding < 2:
            await asyncio.sleep(0.01)
        third = asyncio.create_task(third_heavy())
        await started_third.wait()
        await asyncio.sleep(0.05)
        assert not third_done.is_set()  # waits for a permit
        assert db.reader_pool_status() == (3, 2)

        async def short():
            async with db.readonly() as conn:
                return await _count(conn)

        assert await asyncio.wait_for(short(), timeout=2) == 1
        assert not third_done.is_set()

        release.set()
        await asyncio.wait_for(third, timeout=2)
        await asyncio.gather(*tasks)
        assert db.reader_pool_status() == (3, 0)
    finally:
        release.set()
        await db.disconnect()


@pytest.mark.asyncio
async def test_nested_heavy_reads_do_not_deadlock(tmp_path):
    db = await _file_db(tmp_path)
    try:

        async def outer():
            async with db.heavy_readonly() as conn:
                await asyncio.sleep(0.02)  # both outer reads hold a permit
                async with db.heavy_readonly() as inner:
                    assert inner is not conn
                    return await _count(conn) + await _count(inner)

        results = await asyncio.wait_for(asyncio.gather(outer(), outer()), timeout=3)
        assert results == [2, 2]
    finally:
        await db.disconnect()


@pytest.mark.asyncio
async def test_waiting_heavy_read_can_be_cancelled(tmp_path):
    db = await _file_db(tmp_path)
    release = asyncio.Event()
    holding = 0

    async def heavy():
        nonlocal holding
        async with db.heavy_readonly():
            holding += 1
            await release.wait()

    try:
        tasks = [asyncio.create_task(heavy()) for _ in range(2)]
        while holding < 2:
            await asyncio.sleep(0.01)
        waiter = asyncio.create_task(heavy())
        await asyncio.sleep(0.05)
        waiter.cancel()
        with pytest.raises(asyncio.CancelledError):
            await waiter
        release.set()
        await asyncio.gather(*tasks)
        # The cancelled waiter took no permit: two heavy reads still fit.
        release.clear()
        holding = 0
        tasks = [asyncio.create_task(heavy()) for _ in range(2)]
        await asyncio.wait_for(_until(lambda: holding == 2), timeout=2)
        release.set()
        await asyncio.gather(*tasks)
    finally:
        release.set()
        await db.disconnect()


async def _until(check) -> None:
    while not check():
        await asyncio.sleep(0.01)
