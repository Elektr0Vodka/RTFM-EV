"""Database.optimize(): planner statistics upkeep on the writer connection."""

import asyncio

import pytest

from app import database as database_module
from app.database import Database
from app.services import retention_pruner


async def _stat_tables(db: Database) -> set[str]:
    async with db.readonly() as conn:
        async with conn.execute(
            "SELECT name FROM sqlite_master WHERE name = 'sqlite_stat1'"
        ) as cur:
            if await cur.fetchone() is None:
                return set()
        async with conn.execute("SELECT DISTINCT tbl FROM sqlite_stat1") as cur:
            return {r[0] for r in await cur.fetchall()}


@pytest.mark.asyncio
async def test_optimize_writes_statistics(tmp_path):
    db = Database(str(tmp_path / "opt.db"))
    await db.connect()
    try:
        async with db.tx() as conn:
            await conn.executemany(
                "INSERT INTO link_edge_events "
                "(raw_packet_id, ts, a_pubkey, b_pubkey, hop_width, confidence) "
                "VALUES (?, ?, 'a', 'b', 1, 'unique')",
                [(i, 1000 + i) for i in range(500)],
            )
        assert "link_edge_events" not in await _stat_tables(db)
        await db.optimize()
        assert "link_edge_events" in await _stat_tables(db)
    finally:
        await db.disconnect()


@pytest.mark.asyncio
async def test_optimize_failure_is_logged_and_swallowed(tmp_path, caplog):
    db = Database(str(tmp_path / "opt.db"))
    await db.connect()
    try:

        def boom(*_args, **_kwargs):
            raise RuntimeError("disk on fire")

        db._connection.execute = boom  # type: ignore[method-assign]
        await db.optimize()
        assert "PRAGMA optimize failed" in caplog.text
    finally:
        db._connection.execute = type(db._connection).execute.__get__(db._connection)  # type: ignore[method-assign]
        await db.disconnect()


@pytest.mark.asyncio
async def test_optimize_without_connection_is_a_noop():
    await Database(":memory:").optimize()


@pytest.mark.asyncio
async def test_startup_optimize_runs_in_background(tmp_path, monkeypatch):
    monkeypatch.setattr(database_module, "STARTUP_OPTIMIZE_DELAY_S", 0)
    db = Database(str(tmp_path / "opt.db"))
    await db.connect()
    try:
        task = db._optimize_task
        assert task is not None
        await asyncio.wait_for(task, timeout=10)
        # Empty tables get no stat rows; the seeded settings row does.
        assert "app_settings" in await _stat_tables(db)
    finally:
        await db.disconnect()


@pytest.mark.asyncio
async def test_disconnect_cancels_pending_startup_optimize(tmp_path):
    db = Database(str(tmp_path / "opt.db"))
    await db.connect()
    task = db._optimize_task
    await db.disconnect()
    assert task is not None and task.cancelled()


@pytest.mark.asyncio
async def test_retention_prune_runs_optimize(test_db, monkeypatch):
    calls = []

    async def fake_optimize():
        calls.append(True)

    monkeypatch.setattr(retention_pruner.db, "optimize", fake_optimize)
    await retention_pruner.prune_once(now=1_000_000)
    assert calls == [True]


async def _seed_edges(db: Database, n: int = 500) -> None:
    async with db.tx() as conn:
        await conn.executemany(
            "INSERT INTO link_edge_events "
            "(raw_packet_id, ts, a_pubkey, b_pubkey, hop_width, confidence) "
            "VALUES (?, ?, 'a', 'b', 1, 'unique')",
            [(i, 1000 + i) for i in range(n)],
        )


async def _index_names(db: Database, table: str) -> set[str]:
    async with db.readonly() as conn:
        async with conn.execute(
            "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = ? "
            "AND sql IS NOT NULL",
            (table,),
        ) as cur:
            return {r[0] for r in await cur.fetchall()}


def _spy_statements(db: Database, monkeypatch) -> list[str]:
    statements: list[str] = []
    real = db._write_locked

    async def spy(sql: str):
        statements.append(sql)
        return await real(sql)

    monkeypatch.setattr(db, "_write_locked", spy)
    return statements


@pytest.mark.asyncio
async def test_first_run_analyzes_each_index_in_its_own_hold(tmp_path, monkeypatch, caplog):
    db = Database(str(tmp_path / "opt.db"))
    await db.connect()
    try:
        await _seed_edges(db)
        statements = _spy_statements(db, monkeypatch)
        caplog.set_level("INFO", logger="app.database")
        await db.optimize()

        indexes = await _index_names(db, "link_edge_events")
        assert len(indexes) >= 2
        analyzed = {s.split('"')[1] for s in statements if s.startswith("ANALYZE")}
        # One statement (one lock hold) per index of the non-empty table; never
        # a whole-table or whole-database ANALYZE; empty tables are skipped.
        assert indexes <= analyzed
        assert "link_edge_events" not in analyzed
        assert not any(name.startswith("ix_contacts") for name in analyzed)
        assert statements[-1].startswith("PRAGMA optimize")
        async with db.readonly() as conn:
            async with conn.execute(
                "SELECT idx FROM sqlite_stat1 WHERE tbl = 'link_edge_events'"
            ) as cur:
                assert {r[0] for r in await cur.fetchall()} == indexes
        assert "longest write-lock hold" in caplog.text
    finally:
        await db.disconnect()


@pytest.mark.asyncio
async def test_steady_state_runs_only_pragma_optimize(tmp_path, monkeypatch):
    db = Database(str(tmp_path / "opt.db"))
    await db.connect()
    try:
        await _seed_edges(db)
        await db.optimize()
        statements = _spy_statements(db, monkeypatch)
        await db.optimize()
        assert statements == [f"PRAGMA optimize = {database_module.OPTIMIZE_MASK}"]
    finally:
        await db.disconnect()


@pytest.mark.asyncio
async def test_writes_get_the_lock_between_analyze_holds(tmp_path, monkeypatch):
    db = Database(str(tmp_path / "opt.db"))
    await db.connect()
    try:
        await _seed_edges(db)
        order: list[str] = []
        real = db._write_locked
        write_task: list[asyncio.Task] = []

        async def write() -> None:
            async with db.tx() as conn:
                await conn.execute("UPDATE app_settings SET id = id")
            order.append("write")

        async def spy(sql: str):
            if not write_task:
                # A write that arrives while statistics are being built.
                write_task.append(asyncio.create_task(write()))
                await asyncio.sleep(0)
            result = await real(sql)
            order.append(sql.split(" ")[0])
            return result

        monkeypatch.setattr(db, "_write_locked", spy)
        await db.optimize()
        await write_task[0]
        # The write ran after the first hold, before the run finished.
        assert order.index("write") < len(order) - 1
    finally:
        await db.disconnect()
