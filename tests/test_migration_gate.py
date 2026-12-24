"""The server answers while startup migrations run (app/migration_progress.py)."""

import asyncio
import importlib
import logging
import sqlite3
from contextlib import asynccontextmanager
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

import app.main as main
from app import migrations
from app.database import Database, db
from app.migration_progress import PAGE_HEADER, migration_progress, pick_language
from app.migrations import latest_version

LATEST = latest_version()
HTML = {"accept": "text/html,application/xhtml+xml"}


@asynccontextmanager
async def _database_only(app):
    """Stands in for main._services: the real database, no radio or loops."""
    await db.connect()
    yield
    await db.disconnect()


@pytest.fixture
async def database(tmp_path, monkeypatch):
    """The app's database as a file that is one schema version behind."""
    path = str(tmp_path / "gate.db")
    seed = Database(path)
    await seed.connect()
    await seed.disconnect()
    _set_version(path, LATEST - 1)
    monkeypatch.setattr(db, "db_path", path)
    monkeypatch.setattr(main, "_services", _database_only)
    yield path
    migration_progress.finish()
    await db.disconnect()


def _set_version(path: str, version: int) -> None:
    conn = sqlite3.connect(path)
    conn.execute(f"PRAGMA user_version = {version}")
    conn.commit()
    conn.close()


def _version(path: str) -> int:
    conn = sqlite3.connect(path)
    try:
        return conn.execute("PRAGMA user_version").fetchone()[0]
    finally:
        conn.close()


def _replace_latest_migration(monkeypatch, migrate) -> None:
    import pkgutil

    import app.migrations as migrations

    name = next(
        m.name
        for m in pkgutil.iter_modules(migrations.__path__)
        if m.name.startswith(f"_{LATEST:03d}_")
    )
    module = importlib.import_module(f"app.migrations.{name}")
    monkeypatch.setattr(module, "migrate", migrate)


@pytest.fixture
def slow_migration(monkeypatch):
    """The newest migration waits until the test sets the returned event."""
    release = asyncio.Event()

    async def migrate(_conn):
        await release.wait()

    _replace_latest_migration(monkeypatch, migrate)
    return release


def _client() -> httpx.AsyncClient:
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=main.app), base_url="http://test")


async def _until_open() -> None:
    async with asyncio.timeout(10):
        while migration_progress.active:
            await asyncio.sleep(0.01)


async def test_answers_during_a_migration_and_hands_over(database, slow_migration):
    async with main.lifespan(main.app), _client() as client:
        health = await client.get("/api/health")
        assert health.status_code == 200
        assert health.json()["status"] == "migrating"
        assert health.json()["migration"] == {
            "current_version": LATEST - 1,
            "target_version": LATEST,
            "running": LATEST,
            "step": 1,
            "total": 1,
        }

        for response in (
            await client.get("/api/channels", headers=HTML),
            await client.post("/api/messages/direct", json={}),
            await client.get("/site.webmanifest"),
        ):
            assert response.status_code == 503
            assert response.headers["retry-after"] == "5"
            assert response.json()["code"] == "database_migrating"

        for path in ("/", "/wardrive/"):
            page = await client.get(path, headers=HTML)
            assert page.status_code == 503
            assert page.headers["content-type"].startswith("text/html")
            assert page.headers["retry-after"] == "5"
            assert page.headers["cache-control"] == "no-store"
            assert page.headers[PAGE_HEADER] == "1"
            assert f"Step 1 of 1 (migration {LATEST})" in page.text
            assert "__" not in page.text
            assert "src=" not in page.text  # self-contained

        slow_migration.set()
        await _until_open()

        assert (await client.get("/api/health")).json()["status"] in {"ok", "degraded"}
        assert (await client.get("/api/channels")).status_code == 200
        assert PAGE_HEADER not in (await client.get("/", headers=HTML)).headers
    assert _version(database) == LATEST


async def test_counts_the_steps(database, slow_migration):
    # Migration numbers may skip, so take the last three from the files.
    before, previous, _ = sorted(
        int(path.name.split("_")[1]) for path in Path(migrations.__file__).parent.glob("_[0-9]*.py")
    )[-3:]
    _set_version(database, before)
    async with main.lifespan(main.app), _client() as client:
        async with asyncio.timeout(10):
            while migration_progress.step < 2:
                await asyncio.sleep(0.01)
        migration = (await client.get("/api/health")).json()["migration"]
        assert (migration["step"], migration["total"]) == (2, 2)
        assert migration["current_version"] == previous
        slow_migration.set()
        await _until_open()


async def test_the_gate_stays_closed_until_the_rest_of_startup_is_done(
    database, slow_migration, monkeypatch
):
    release_services = asyncio.Event()

    @asynccontextmanager
    async def services(app):
        await db.connect()
        await release_services.wait()
        yield
        await db.disconnect()

    monkeypatch.setattr(main, "_services", services)
    slow_migration.set()
    async with main.lifespan(main.app), _client() as client:
        async with asyncio.timeout(10):
            while _version(database) != LATEST:
                await asyncio.sleep(0.01)
        assert (await client.get("/api/channels")).status_code == 503
        release_services.set()
        await _until_open()
        assert (await client.get("/api/channels")).status_code == 200


async def test_waiting_requests_do_not_fill_the_error_log(database, slow_migration, caplog):
    with caplog.at_level(logging.ERROR):
        async with main.lifespan(main.app), _client() as client:
            await client.get("/api/channels")
            slow_migration.set()
            await _until_open()
    assert "HTTP 503" not in caplog.text


async def test_no_pending_migration_starts_as_before(database, monkeypatch):
    _set_version(database, LATEST)
    started = False

    @asynccontextmanager
    async def services(app):
        nonlocal started
        async with _database_only(app):
            started = True
            yield

    monkeypatch.setattr(main, "_services", services)
    async with main.lifespan(main.app), _client() as client:
        # Everything is up before the server may listen, and the gate never closed.
        assert started
        assert not migration_progress.active
        assert (await client.get("/api/health")).json()["status"] in {"ok", "degraded"}


async def test_a_new_database_is_not_an_update(database, slow_migration, tmp_path, monkeypatch):
    monkeypatch.setattr(db, "db_path", str(tmp_path / "new.db"))
    slow_migration.set()
    async with main.lifespan(main.app):
        assert not migration_progress.active
        assert _version(db.db_path) == LATEST


async def test_a_failed_migration_stops_the_process(database, monkeypatch, caplog):
    release = asyncio.Event()
    exited = asyncio.Event()

    async def migrate(_conn):
        await release.wait()
        raise RuntimeError("no such luck")

    _replace_latest_migration(monkeypatch, migrate)
    monkeypatch.setattr(main, "_exit_failed_startup", exited.set)
    lifespan = main.lifespan(main.app)
    await lifespan.__aenter__()
    release.set()
    async with asyncio.timeout(10):
        await exited.wait()
    # Still closed: nothing may reach the half-migrated database on the way out.
    async with _client() as client:
        assert (await client.get("/api/channels")).status_code == 503
    assert "Database update or startup failed" in caplog.text
    assert _version(database) == LATEST - 1
    with pytest.raises(RuntimeError, match="no such luck"):
        await lifespan.__aexit__(None, None, None)


async def test_another_startup_failure_is_raised_as_before(database, monkeypatch):
    _set_version(database, LATEST)

    @asynccontextmanager
    async def services(app):
        raise RuntimeError("startup broke")
        yield

    monkeypatch.setattr(main, "_services", services)
    with pytest.raises(RuntimeError, match="startup broke"):
        async with main.lifespan(main.app):
            pass


def test_websocket_is_refused_during_a_migration():
    migration_progress.arm(__file__)
    migration_progress.begin(LATEST - 1, [LATEST])
    try:
        # No `with`: the lifespan is not run.
        with pytest.raises(WebSocketDisconnect) as refused:
            with TestClient(main.app).websocket_connect("/api/ws"):
                pass
        assert refused.value.status_code == 503  # type: ignore[attr-defined]
        assert refused.value.headers["retry-after"] == "5"  # type: ignore[attr-defined]
    finally:
        migration_progress.finish()


@pytest.mark.parametrize(
    ("header", "language"),
    [
        ("", "en"),
        ("nl-NL,nl;q=0.9,en;q=0.8", "nl"),
        ("fr-FR, de-AT;q=0.7, en;q=0.5", "de"),
        ("fr", "en"),
        ("en;q=0.4,de;q=nonsense,nl;q=0.6", "nl"),
    ],
)
def test_the_page_follows_the_browser_language(header, language):
    assert pick_language(header) == language
